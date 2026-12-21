import { SearchService, type Database } from '@seedext/db';
import { searchTranscriptArgs, transcriptSearch, type Viewer } from '@seedext/contracts';
import type { Candidate, Line, normalize } from './core.js';
import type { MeetingExtractor } from './pipeline.js';

// Search only the authorized meeting. Use original turns for validation,
// never treat headline markup or a model-supplied reference as evidence.
export async function conflictContext(
  db: Database,
  viewer: Viewer,
  meetingId: string,
  turns: ReturnType<typeof normalize>,
  group: Candidate[],
  index: number,
  available: number,
  engine: MeetingExtractor,
) {
  const args = searchTranscriptArgs.parse({
    query: group[0]!.title.slice(0, 120).trim(),
    limit: 3,
  });
  const hits = await new SearchService(db, viewer).transcripts(
    transcriptSearch.parse({ ...args, meetingId }),
  );
  if (!hits.rows.length) return null;
  const cited = new Set(group.flatMap((item) => item.segmentIds));
  const ids = new Set([...cited, ...hits.rows.map((row) => row.id)]);
  if (ids.size > 10) return null;
  const selected = turns.filter((turn) => ids.has(turn.id));
  if (selected.length !== ids.size) return null;
  const lines: Line[] = selected.map((t) => [t.position, t.speakerId, t.text]);
  const retrievedTokens = engine.counter.count(JSON.stringify(lines));
  if (retrievedTokens > available) return null;
  const input =
    (engine.provider?.prefix ?? '') +
    JSON.stringify({
      task: 'review-v1: Return only the action with this exact title when the evidence resolves the disagreement unambiguously. Otherwise return empty arrays.',
      review: group[0]!.title,
      turns: lines,
    });
  return {
    turns: selected,
    lines,
    input,
    index,
    inputTokens: engine.counter.count(input) + (engine.provider?.inputOverhead ?? 0),
    retrievedTokens,
  };
}
