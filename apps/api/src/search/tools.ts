import { searchTerm, transcriptSearch, type Viewer } from '@seedext/contracts';
import type { Database } from '@seedext/db';
import { z } from 'zod';
import { requireMeeting } from '../authorization/access.js';
import { meetingWhere } from '../authorization/meeting.js';
import { SearchService } from './service.js';

const lookup = z.strictObject({ query: searchTerm, limit: z.int().min(1).max(5).default(3) });
const exact = z.strictObject({
  ids: z
    .array(z.string().regex(/^s[1-9]\d{0,6}$/))
    .min(1)
    .max(5),
});
type Evidence = { id: string; speaker: string; start: number; end: number; excerpt: string };

// One server-bound session. The simulator never calls these tools.
// Charge serialized UTF-8 bytes conservatively until a provider tokenizer exists.
export function evidenceTools(db: Database, viewer: Viewer, meetingId: string) {
  const search = new SearchService(db, viewer);
  let calls = 3;
  let remaining = 2048;
  const seen = new Set<string>();
  async function execute(read: () => Promise<Evidence[]>) {
    if (calls <= 0 || remaining < 2) throw new Error('RETRIEVAL_LIMIT');
    calls--;
    await requireMeeting(db, viewer, meetingId, 'readPrivate');
    const candidates = await read();
    const rows: Evidence[] = [];
    for (const candidate of candidates) {
      if (seen.has(candidate.id)) continue;
      if (Buffer.byteLength(JSON.stringify([...rows, candidate])) > remaining) continue;
      rows.push(candidate);
      seen.add(candidate.id);
    }
    const size = Buffer.byteLength(JSON.stringify(rows));
    if (size > remaining) throw new Error('RETRIEVAL_LIMIT');
    remaining -= size;
    return rows;
  }
  return {
    searchTranscript(args: unknown) {
      const params = lookup.parse(args);
      return execute(async () => {
        const result = await search.transcripts(transcriptSearch.parse({ ...params, meetingId }));
        return result.rows.map(({ id, speaker, start, end, excerpt }) => ({
          id,
          speaker,
          start,
          end,
          excerpt,
        }));
      });
    },
    getSegments(args: unknown) {
      const { ids } = exact.parse(args);
      return execute(async () => {
        const rows = await db.transcriptSegment.findMany({
          where: {
            meetingId,
            meeting: meetingWhere(viewer, 'readPrivate', meetingId),
            id: { in: ids },
          },
          select: { id: true, speaker: true, start: true, end: true, text: true },
          orderBy: { position: 'asc' },
        });
        return rows.map(({ text, ...row }) => ({ ...row, excerpt: text }));
      });
    },
  };
}
