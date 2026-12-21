import { readFileSync } from 'node:fs';
import { fixtureIds } from './fixture-ids.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadFixtures } from '../packages/db/src/fixtures.js';
import { importFixtures } from '../packages/db/dist/import.js';
import { testStack, isolatedCompose } from './stack.js';

test('isolated PostgreSQL migration, ingestion and readiness', async (t) => {
  const { compose, db, base, cli } = await testStack(t);
  const get = (route = 'ready') =>
    fetch(base + '/health/' + route, { signal: AbortSignal.timeout(6000) });
  const data = loadFixtures();
  await t.test('missing schema fails readiness then migrations succeed twice', async () => {
    assert.equal((await get()).status, 503);
    cli('migrate');
    cli('migrate');
    assert.equal((await get()).status, 200);
  });
  let uuid!: ReturnType<typeof fixtureIds>;
  await t.test('import reports only the known rejection and persists expected rows', async () => {
    const report = JSON.parse(cli('import'));
    uuid = fixtureIds(compose);
    assert.deepEqual(report, {
      organizations: 2,
      users: 22,
      meetings: 12,
      createdMeetings: 12,
      turns: 1435,
      validGrants: 10,
      rejected: [{ meetingId: 'm-010', recipientId: 'u-103', reason: 'cross-organization' }],
    });
    assert.deepEqual(
      await Promise.all([
        db.organization.count(),
        db.user.count(),
        db.meeting.count(),
        db.meetingParticipant.count(),
        db.externalParticipant.count(),
        db.transcriptSegment.count(),
        db.meetingShare.count(),
      ]),
      [2, 22, 12, 44, 5, 1435, 10],
    );
    assert.deepEqual(
      await db.meetingShare.findMany({
        where: { meetingId: uuid('m-010') },
        select: { recipientId: true, origin: true, grantedById: true },
      }),
      [{ recipientId: uuid('u-201'), origin: 'IMPORTED', grantedById: null }],
    );
  });
  await t.test(
    'exact text, timing, IDs, internal, external and anonymous speaker links',
    async () => {
      for (const r of data.records) {
        const rows = await db.transcriptSegment.findMany({
          where: { meetingId: uuid(r.meeting.id) },
          orderBy: { position: 'asc' },
        });
        assert.equal(rows.length, r.segments.length);
        assert.ok(
          rows.every((row, i) => {
            const s = r.segments[i]!;
            return (
              row.id === 's' + (i + 1) &&
              row.text === s.text &&
              row.speaker === s.speaker &&
              row.start === s.start &&
              row.end === s.end
            );
          }),
        );
      }
      const anonymous = await db.transcriptSegment.findMany({
        where: { meetingId: uuid('m-012') },
      });
      assert.equal(new Set(anonymous.map((s) => s.speaker)).size, 3);
      assert.ok(anonymous.every((s) => s.userId === null && s.externalId === null));
      const bilingual = await db.meeting.findUniqueOrThrow({ where: { id: uuid('m-006') } });
      assert.equal(bilingual.language, 'fr,en');
      const guests = await db.transcriptSegment.findMany({
        where: { externalId: { not: null } },
        include: { external: true },
      });
      assert.ok(
        guests.length > 0 && guests.every((s) => s.speaker === s.external?.name && !s.userId),
      );
      assert.equal(new Set(guests.map((g) => g.meetingId + g.externalId)).size, 5);
      const participants = await db.transcriptSegment.findMany({
        where: { userId: { not: null } },
        include: { participant: { include: { user: true } } },
      });
      assert.equal(participants.length + guests.length + anonymous.length, 1435);
      assert.ok(participants.every((s) => s.speaker === s.participant?.user.name));
    },
  );
  const m = await db.meeting.findUniqueOrThrow({ where: { id: uuid('m-010') } });
  await t.test('external keys are unique within each tenant and source system', async () => {
    const { id, ...copy } = m;
    assert.equal(id, uuid('m-010'));
    await assert.rejects(db.meeting.create({ data: copy }), { code: 'P2002' });
    await assert.rejects(
      db.meeting.create({ data: { ...copy, id: 'm-010', sourceSystem: 'other' } }),
    );
    const otherTenant = await db.meeting.findUniqueOrThrow({ where: { id: uuid('m-001') } });
    await assert.rejects(
      db.$transaction(async (tx) => {
        const bySource = await tx.meeting.create({ data: { ...copy, sourceSystem: 'other' } });
        const byTenant = await tx.meeting.create({
          data: {
            ...copy,
            organizationId: otherTenant.organizationId,
            ownerId: otherTenant.ownerId,
          },
        });
        assert.equal(new Set([id, bySource.id, byTenant.id]).size, 3);
        throw new Error('rollback temporary fixtures');
      }),
      /rollback temporary fixtures/,
    );
  });
  const scope = { meetingId: m.id, organizationId: m.organizationId };
  await t.test('database rejects invalid tenant, membership and provenance writes', async () => {
    for (const recipientId of [uuid('u-103'), '00000000-0000-4000-8000-000000000999']) {
      await assert.rejects(
        db.meetingShare.create({ data: { ...scope, recipientId, origin: 'IMPORTED' } }),
        { code: 'P2003' },
      );
    }
    await assert.rejects(
      db.meetingParticipant.create({ data: { ...scope, userId: uuid('u-103') } }),
      {
        code: 'P2003',
      },
    );
    await assert.rejects(
      db.meeting.update({ where: { id: m.id }, data: { ownerId: uuid('u-103') } }),
      {
        code: 'P2003',
      },
    );
    await assert.rejects(
      db.transcriptSegment.updateMany({ where: { meetingId: m.id }, data: { text: 'changed' } }),
    );
  });
  await t.test('active runs, assignments, decision fields and evidence stay scoped', async () => {
    const run = {
      ...scope,
      requesterId: m.ownerId,
      transcriptHash: m.transcriptHash,
      model: 'test',
      configVersion: '1',
      promptVersion: '1',
      budget: {},
    };
    const { id: runId } = await db.extractionRun.create({ data: run });
    await assert.rejects(db.extractionRun.create({ data: run }), { code: 'P2002' });
    const item = { ...scope, runId, title: 'test' };
    await assert.rejects(
      db.meetingItem.create({
        data: { ...item, kind: 'ACTION', actionStatus: 'OPEN', assigneeUserId: uuid('u-103') },
      }),
      { code: 'P2003' },
    );
    await assert.rejects(
      db.meetingItem.create({ data: { ...item, kind: 'DECISION', actionStatus: 'DONE' } }),
    );
    const { id: itemId } = await db.meetingItem.create({ data: { ...item, kind: 'DECISION' } });
    await assert.rejects(
      db.itemSource.create({ data: { meetingId: uuid('m-004'), itemId, segmentId: 's1' } }),
      { code: 'P2003' },
    );
  });
  await t.test('transaction rolls back a late conflict', async () => {
    const bad = structuredClone(data);
    bad.organizations.push({ id: 'extra', name: 'test', sector: 'test' });
    bad.records.at(-1)!.transcriptHash = 'conflict';
    await assert.rejects(importFixtures(db, bad), /Conflicting meeting provenance/);
    assert.equal(await db.organization.count(), 2);
  });
  await t.test('reimport preserves human edits and revoked grants', async () => {
    await db.meeting.update({ where: { id: m.id }, data: { title: 'human edit' } });
    await db.meetingShare.delete({
      where: { meetingId_recipientId: { meetingId: m.id, recipientId: uuid('u-201') } },
    });
    assert.equal(JSON.parse(cli('import')).createdMeetings, 0);
    assert.equal((await db.meeting.findUniqueOrThrow({ where: { id: m.id } })).title, 'human edit');
    assert.equal(await db.meetingShare.count({ where: { meetingId: m.id } }), 0);
    assert.equal(await db.meetingShare.count(), 9);
    assert.equal(await db.transcriptSegment.count(), 1435);
    assert.equal(await db.meetingItem.count(), 1);
  });
  await t.test(
    'outage returns safe 503 while liveness stays up, then readiness recovers',
    async () => {
      // Suspend the actual server without changing the ephemeral host port.
      compose('pause', 'postgres');
      try {
        const response = await get();
        assert.equal(response.status, 503);
        assert.deepEqual(await response.json(), { status: 'unavailable' });
        assert.equal((await get('live')).status, 200);
      } finally {
        compose('unpause', 'postgres');
      }
      assert.equal((await get()).status, 200);
    },
  );
});

test('upgrade an existing database without losing reviewed data or source links', async (t) => {
  const compose = isolatedCompose(t);
  const sql = (query: string) =>
    compose(
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'seedext_test',
      '-d',
      'seedext_test',
      '-v',
      'ON_ERROR_STOP=1',
      '-Atc',
      query,
    );
  const migration = (name: string) =>
    readFileSync('packages/db/prisma/migrations/' + name + '/migration.sql', 'utf8');
  for (const name of ['202612200001_initial', '202612200002_outbox', '202612200003_search'])
    sql(migration(name));
  sql(`
    INSERT INTO "Organization" VALUES ('org','Org','test');
    INSERT INTO "User" VALUES ('u-001','org','A','a@example.test','A','MEMBER'),
      ('u-002','org','B','b@example.test','B','MEMBER');
    INSERT INTO "Meeting" VALUES ('m-001','org','u-001','edited',now(),1,'fr','IMPORT','hash');
    INSERT INTO "MeetingParticipant" VALUES ('org','m-001','u-001');
    INSERT INTO "MeetingShare" ("organizationId","meetingId","recipientId",origin,"grantedById")
      VALUES ('org','m-001','u-002','USER','u-001');
    INSERT INTO "TranscriptSegment" VALUES ('m-001','s1',1,'A','u-001',NULL,'unchanged',0,1);
    INSERT INTO "ExtractionRun" (id,"organizationId","meetingId","requesterId","transcriptHash","promptVersion",model,"configVersion",budget,result)
      VALUES ('run','org','m-001','u-001','hash','1','test','1','{}','[{"assigneeUserId":"u-001"}]');
    INSERT INTO "ExtractionChunk" VALUES ('run','m-001',0,'s1','s1','hash','[{"assigneeUserId":"u-001"}]','test','1','1','{}');
    INSERT INTO "MeetingItem" (id,"organizationId","meetingId","runId",kind,title,"assigneeUserId","actionStatus","updatedAt")
      VALUES ('item','org','m-001','run','ACTION','edited','u-001','OPEN',now());
    INSERT INTO "ItemSource" VALUES ('m-001','item','s1');
    INSERT INTO "ItemRevision" ("organizationId","itemId",version,snapshot,"actorId",origin)
      VALUES ('org','item',1,'{"assignee":{"userId":"u-001"},"title":"u-001"}','u-001','USER');
    INSERT INTO "AuditEvent" (id,"organizationId","meetingId","actorType","actorId","eventType","targetType","targetId")
      VALUES ('event','org','m-001','USER','u-001','SHARE_GRANTED','USER','u-002');
  `);
  const upgrade = migration('202612210001_internal_ids');
  assert.throws(() => sql(upgrade), /Finish active extractions/);
  assert.equal(sql('SELECT id FROM "Meeting"'), 'm-001');
  sql(`UPDATE "ExtractionRun" SET state='COMPLETED'`);
  sql(upgrade);
  assert.equal(
    sql(`
    SELECT count(*) FROM "Meeting" m
    JOIN "Organization" o ON o.id=m."organizationId"
    JOIN "User" u ON u.id=m."ownerId"
    JOIN "MeetingShare" s ON s."meetingId"=m.id AND s."grantedById"=u.id
    JOIN "User" v ON v.id=s."recipientId"
    JOIN "TranscriptSegment" t ON t."meetingId"=m.id AND t."userId"=u.id
    JOIN "ExtractionRun" r ON r."meetingId"=m.id AND r."requesterId"=u.id
    JOIN "ExtractionChunk" c ON c."meetingId"=m.id AND c."runId"=r.id
    JOIN "MeetingItem" i ON i."meetingId"=m.id AND i."assigneeUserId"=u.id
    JOIN "ItemSource" src ON src."itemId"=i.id AND src."meetingId"=m.id AND src."segmentId"=t.id
    JOIN "ItemRevision" rev ON rev."itemId"=i.id AND rev."actorId"=u.id
    JOIN "AuditEvent" a ON a."meetingId"=m.id AND a."actorId"=u.id AND a."targetId"=v.id
    WHERE o."externalId"='org' AND m."externalId"='m-001' AND m.title='edited'
      AND u."externalId"='u-001' AND v."externalId"='u-002' AND t.text='unchanged'
      AND rev.snapshot #>> '{assignee,userId}'=u.id AND rev.snapshot->>'title'='u-001'
      AND r.result #>> '{0,assigneeUserId}'=u.id AND c.candidates #>> '{0,assigneeUserId}'=u.id
  `),
    '1',
  );
  for (const table of ['TranscriptSegment', 'ItemRevision', 'AuditEvent'])
    assert.throws(() => sql(`DELETE FROM "${table}"`), /Immutable record/);
});
