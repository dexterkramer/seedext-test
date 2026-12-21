import { Prisma } from './generated/client.js';
import type { Database } from './index.js';
import {
  itemPage,
  transcriptPage,
  type itemSearch,
  type transcriptSearch,
  type Viewer,
} from '@seedext/contracts';
import type { z } from 'zod';
import { meetingWhere } from './meeting.js';

const { sql, empty } = Prisma;
type Items = z.output<typeof itemSearch>;
type Transcripts = z.output<typeof transcriptSearch>;

export class SearchService {
  constructor(
    private readonly db: Database,
    private readonly viewer: Viewer,
  ) {}

  async items(input: Items) {
    const filters = sql`
    AND r."organizationId"=m."organizationId"
    ${input.kind ? sql`AND r.kind=${input.kind}::"ItemKind"` : empty}
    ${input.actionStatus ? sql`AND r."actionStatus"=${input.actionStatus}::"ActionStatus"` : empty}
    ${input.reviewState ? sql`AND r."reviewState"=${input.reviewState}::"ReviewState"` : empty}
    ${input.assigneeId ? sql`AND r."assigneeUserId"=${input.assigneeId}` : empty}`;
    return itemPage.parse(await this.search(input, 'items', filters));
  }

  async transcripts(input: Transcripts) {
    return transcriptPage.parse(await this.search(input, 'transcripts', empty));
  }

  private async search(
    input: Items | Transcripts,
    target: 'items' | 'transcripts',
    filters: Prisma.Sql,
  ) {
    const items = target === 'items';
    const viewer = this.viewer;
    const meetings = await this.db.meeting.findMany({
      where: meetingWhere(viewer, items ? 'read' : 'readPrivate', input.meetingId),
      select: { id: true },
    });
    if (!meetings.length) return { total: 0, rows: [] };

    // Recheck live grants in the statement reading the content, including revocations
    // between the CASL lookup and this query. Only approved items can use a share.
    const share = items
      ? sql`OR (r."reviewState"='APPROVED' AND EXISTS (
   SELECT 1 FROM "MeetingShare" s WHERE s."meetingId"=m.id
   AND s."organizationId"=m."organizationId" AND s."recipientId"=${viewer.id}))`
      : empty;
    const table = items ? sql`"MeetingItem"` : sql`"TranscriptSegment"`;
    const projection = items
      ? sql`r.title,r.kind,r."actionStatus"`
      : sql`r.speaker,r.start,r."end"`;
    const content = items ? sql`r.title || ' ' || coalesce(r.description,'')` : sql`r.text`;
    const vector = sql`to_tsvector('simple',${content})`;
    const headline = input.query
      ? sql`ts_headline('simple',body,q,
    'StartSel=⟦, StopSel=⟧, MaxWords=28, MinWords=8, MaxFragments=1')`
      : sql`body`;

    // Rank and count only authorized matches. Generate excerpts only for the page.
    const [result] = await this.db.$queryRaw<unknown[]>(sql`
    WITH matches AS MATERIALIZED (
      SELECT m.id AS "meetingId",m.title AS "meetingTitle",m."startedAt",r.id,
        ${projection},${content} AS body,q,${input.query ? sql`ts_rank_cd(${vector},q)` : sql`0`} AS score
      FROM "Meeting" m JOIN ${table} r ON r."meetingId"=m.id
      CROSS JOIN plainto_tsquery('simple',${input.query ?? ''}) AS q
      WHERE m."organizationId"=${viewer.organizationId}
        AND m.id IN (${Prisma.join(meetings.map((m) => m.id))})
        AND (m."ownerId"=${viewer.id} OR EXISTS (
          SELECT 1 FROM "MeetingParticipant" p WHERE p."meetingId"=m.id
          AND p."organizationId"=m."organizationId" AND p."userId"=${viewer.id})
          ${share})
        ${filters}
        ${input.from ? sql`AND m."startedAt" >= (${input.from}::date::timestamp AT TIME ZONE 'Europe/Paris')` : empty}
        ${input.to ? sql`AND m."startedAt" < ((${input.to}::date+1)::timestamp AT TIME ZONE 'Europe/Paris')` : empty}
        ${input.query ? sql`AND ${vector} @@ q` : empty}
    ), page AS (
      SELECT "meetingId","meetingTitle",id,${items ? sql`title,kind,"actionStatus"` : sql`speaker,start,"end"`},
        left(${headline},320) AS excerpt
      FROM matches ORDER BY score DESC,"startedAt" DESC,"meetingId",id
      LIMIT ${input.limit} OFFSET ${input.offset}
    )
    SELECT (SELECT count(*)::int FROM matches) AS total,
      coalesce((SELECT json_agg(page) FROM page),'[]') AS rows`);
    return result;
  }
}
