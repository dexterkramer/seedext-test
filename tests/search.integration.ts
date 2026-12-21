import { fixtureIds } from './fixture-ids.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemPage, transcriptPage, viewerSchema } from '../packages/contracts/src/index.js';
import { evidenceTools } from '../apps/api/src/search/tools.js';
import { http } from './http.js';
import { testStack } from './stack.js';

test('scoped PostgreSQL search over HTTP and bound evidence tools', async (t) => {
  const { db, base, cli, compose } = await testStack(t);
  cli('migrate');
  cli('import');
  const uuid = fixtureIds(compose);
  const request = http(base);
  const items = async (user: string, input: object) =>
    itemPage.parse(await request('search.items', user, input));
  const transcript = async (user: string, meetingId: string, query = 'le', offset = 0) =>
    transcriptPage.parse(
      await request('search.transcripts', user, { meetingId, query, limit: 2, offset }),
    );
  const empty = { total: 0, rows: [] };
  for (const meetingId of [uuid('m-001'), uuid('m-010')]) {
    const m = await db.meeting.findUniqueOrThrow({ where: { id: meetingId } });
    const scope = { meetingId, organizationId: m.organizationId };
    const run = await db.extractionRun.create({
      data: {
        ...scope,
        requesterId: m.ownerId,
        transcriptHash: m.transcriptHash,
        model: 'fixture',
        configVersion: '1',
        promptVersion: '1',
        budget: {},
        state: 'COMPLETED',
      },
    });
    for (const reviewState of ['DRAFT', 'APPROVED', 'REJECTED'] as const) {
      const approved = reviewState === 'APPROVED';
      await db.meetingItem.create({
        data: {
          ...scope,
          runId: run.id,
          reviewState,
          title: approved ? 'Roadmap' : 'Roadmap hidden',
          description: approved ? 'launch launch launch' : 'launch',
          kind: approved ? 'ACTION' : 'DECISION',
          actionStatus: approved ? 'OPEN' : null,
          assigneeUserId: approved ? m.ownerId : null,
        },
      });
    }
  }
  const scope = { meetingId: uuid('m-001') };
  const query = { ...scope, query: 'launch' };
  await t.test(
    'both GIN indexes exist and invalid scopes, dates and limits fail closed',
    async () => {
      const indexes = await db.$queryRaw<
        unknown[]
      >`SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexdef LIKE '%USING gin%' AND indexname LIKE '%_fts'`;
      assert.equal(indexes.length, 2);
      await request('search.items', undefined, query, 'UNAUTHORIZED');
      for (const bad of [
        { organizationId: 'foreign' },
        { limit: 21 },
        { offset: -1 },
        { from: '2026-03-01', to: '2026-02-01' },
        { query: ' ' },
        { query: 'a'.repeat(121) },
      ])
        await request('search.items', uuid('u-102'), bad, 'BAD_REQUEST');
      assert.deepEqual(await items(uuid('u-102'), { query: "' OR 1=1 --" }), empty);
    },
  );
  await t.test(
    'bilingual stop words, pagination, private HR and shared transcript isolation',
    async () => {
      const first = await transcript(uuid('u-101'), uuid('m-006'), 'THE');
      assert.equal(first.rows.length, 2);
      assert.ok(first.total > 2);
      assert.match(first.rows[0]!.excerpt, /⟦the⟧/i);
      const next = await transcript(uuid('u-106'), uuid('m-006'), 'the', 2);
      assert.equal(first.total, next.total);
      assert.ok(next.rows.every((r) => !first.rows.some((other) => other.id === r.id)));
      assert.ok((await transcript(uuid('u-106'), uuid('m-006'), 'nous')).total > 0);
      assert.ok((await transcript(uuid('u-103'), uuid('m-001'))).total > 0);
      for (const [id, m] of [
        [uuid('u-101'), uuid('m-001')],
        [uuid('u-101'), uuid('m-005')],
        [uuid('u-103'), uuid('m-010')],
        [uuid('u-201'), uuid('m-010')],
        [uuid('u-106'), uuid('m-001')],
      ] as const)
        assert.deepEqual(await transcript(id, m), empty);
    },
  );
  await t.test('ranked and structured results, exact totals and grants at read time', async () => {
    const top = await items(uuid('u-103'), { ...query, limit: 1 });
    assert.equal(top.total, 3);
    assert.equal(top.rows[0]!.title, 'Roadmap');
    assert.match(top.rows[0]!.excerpt, /⟦launch⟧/);
    assert.equal(
      (await items(uuid('u-102'), { ...scope, kind: 'DECISION', reviewState: 'REJECTED' })).total,
      1,
    );
    assert.deepEqual(await items(uuid('u-102'), { ...query, offset: 3 }), { total: 3, rows: [] });
    const day = '2026-10-05';
    const filtered = await items(uuid('u-101'), {
      kind: 'ACTION',
      actionStatus: 'OPEN',
      assigneeId: uuid('u-102'),
      from: day,
      to: day,
    });
    assert.equal(filtered.total, 1);
    assert.deepEqual(await items(uuid('u-102'), { ...query, to: '2026-10-04' }), empty);
    assert.deepEqual(await items(uuid('u-101'), { query: 'hidden' }), empty);
    assert.deepEqual(await items(uuid('u-106'), query), empty);
    assert.deepEqual(await items(uuid('u-103'), { meetingId: uuid('m-010') }), empty);
    assert.equal((await items(uuid('u-201'), { query: 'roadmap' })).total, 1);
    assert.equal((await items(uuid('u-101'), query)).total, 1);
    await request('shares.revoke', uuid('u-102'), { ...scope, recipientId: uuid('u-101') });
    assert.deepEqual(await items(uuid('u-101'), query), empty);
    await db.meetingItem.update({
      where: { id: top.rows[0]!.id },
      data: { description: 'replacement' },
    });
    assert.equal((await items(uuid('u-103'), query)).total, 2);
    assert.equal((await items(uuid('u-103'), { query: 'replacement' })).total, 1);
  });
  const viewer = viewerSchema.parse(await request('viewer.me', uuid('u-101')));
  const tools = evidenceTools(db, viewer, uuid('m-006'));
  await t.test('bound scope, exact references, deduplication and cumulative limits', async () => {
    for (const bad of [
      { meetingId: uuid('m-005') },
      { organizationId: 'x' },
      { limit: 6 },
      { sql: 'select' },
    ])
      assert.throws(() => tools.searchTranscript({ query: 'the', ...bad }));
    assert.throws(() => tools.getSegments({ ids: ['s1'], meetingId: uuid('m-001') }));
    await assert.rejects(
      evidenceTools(db, viewer, uuid('m-005')).getSegments({ ids: ['s1'] }),
      /NOT_FOUND/,
    );
    await assert.rejects(
      evidenceTools(db, viewer, uuid('m-005')).searchTranscript({ query: 'le' }),
      /NOT_FOUND/,
    );
    const [row] = await tools.getSegments({ ids: ['s1', 's999999'] });
    const ref = await db.transcriptSegment.findFirstOrThrow({
      where: { meetingId: uuid('m-006'), id: 's1' },
    });
    assert.ok(row?.excerpt === ref.text);
    const hits = await tools.searchTranscript({ query: 'the', limit: 2 });
    assert.ok(hits.length > 0 && hits.length <= 2 && hits.every((r) => r.id !== 's1'));
    assert.deepEqual(await tools.searchTranscript({ query: 'the', limit: 2 }), []);
    await assert.rejects(tools.getSegments({ ids: ['s2'] }), /RETRIEVAL_LIMIT/);
    const bounded = evidenceTools(db, viewer, uuid('m-006'));
    let size = 0;
    for (let i = 1; i <= 11; i += 5) {
      const result = await bounded.getSegments({
        ids: Array.from({ length: 5 }, (_, j) => 's' + (i + j)),
      });
      size += Buffer.byteLength(JSON.stringify(result));
    }
    assert.ok(size <= 2048);
  });
  await t.test('database failure returns a safe API error', async () => {
    compose('stop', 'postgres');
    await request('search.items', uuid('u-102'), query, 'INTERNAL_SERVER_ERROR');
  });
});
