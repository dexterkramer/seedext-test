import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { apiConfig } from '../apps/api/src/config.js';
import { createServer } from '../apps/api/src/server.js';
import { database } from '../packages/db/src/index.js';
import { loadFixtures } from '../packages/db/src/fixtures.js';
import { importFixtures } from '../packages/db/src/import.js';

test('isolated PostgreSQL migration, ingestion and readiness', async (t) => {
  const project = 'seedext-test-' + randomUUID();
  function compose(...args: string[]) {
    return execFileSync('docker', ['compose', '-p', project, '-f', 'compose.test.yaml', ...args], {
      encoding: 'utf8',
      timeout: 120000,
    }).trim();
  }
  t.after(() => {
    compose('down', '--volumes');
  });
  compose('up', '--wait', '--wait-timeout', '60');
  const address = compose('port', 'postgres', '5432');
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const url = 'postgresql://seedext_test:isolated-test@' + address + '/seedext_test';
  const db = database(url);
  const server = await createServer(
    apiConfig({ APP_MODE: 'demo', DATABASE_URL: url, LOG_LEVEL: 'silent' }),
  );
  const base = await server.listen({ host: '127.0.0.1', port: 0 });
  const get = (route = 'ready') =>
    fetch(base + '/health/' + route, { signal: AbortSignal.timeout(6000) });
  function cli(command: string) {
    return execFileSync(process.execPath, ['packages/db/dist/cli.js', command], {
      env: { ...process.env, DATABASE_URL: url, DATABASE_URL_FILE: undefined },
      encoding: 'utf8',
      timeout: 100000,
    }).trim();
  }
  const data = loadFixtures();
  try {
    await t.test('missing schema fails readiness then migrations succeed twice', async () => {
      assert.equal((await get()).status, 503);
      cli('migrate');
      cli('migrate');
      assert.equal((await get()).status, 200);
    });
    await t.test('import reports only the known rejection and persists expected rows', async () => {
      const report = JSON.parse(cli('import'));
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
          where: { meetingId: 'm-010' },
          select: { recipientId: true, origin: true, grantedById: true },
        }),
        [{ recipientId: 'u-201', origin: 'IMPORTED', grantedById: null }],
      );
    });
    await t.test(
      'exact text, timing, IDs, internal, external and anonymous speaker links',
      async () => {
        for (const r of data.records) {
          const rows = await db.transcriptSegment.findMany({
            where: { meetingId: r.meeting.id },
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
        const anonymous = await db.transcriptSegment.findMany({ where: { meetingId: 'm-012' } });
        assert.equal(new Set(anonymous.map((s) => s.speaker)).size, 3);
        assert.ok(anonymous.every((s) => s.userId === null && s.externalId === null));
        const bilingual = await db.meeting.findUniqueOrThrow({ where: { id: 'm-006' } });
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
    const m = await db.meeting.findUniqueOrThrow({ where: { id: 'm-010' } });
    const scope = { meetingId: m.id, organizationId: m.organizationId };
    await t.test('database rejects invalid tenant, membership and provenance writes', async () => {
      for (const recipientId of ['u-103', 'u-999']) {
        await assert.rejects(
          db.meetingShare.create({ data: { ...scope, recipientId, origin: 'IMPORTED' } }),
          { code: 'P2003' },
        );
      }
      await assert.rejects(db.meetingParticipant.create({ data: { ...scope, userId: 'u-103' } }), {
        code: 'P2003',
      });
      await assert.rejects(db.meeting.update({ where: { id: m.id }, data: { ownerId: 'u-103' } }), {
        code: 'P2003',
      });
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
          data: { ...item, kind: 'ACTION', actionStatus: 'OPEN', assigneeUserId: 'u-103' },
        }),
        { code: 'P2003' },
      );
      await assert.rejects(
        db.meetingItem.create({ data: { ...item, kind: 'DECISION', actionStatus: 'DONE' } }),
      );
      const { id: itemId } = await db.meetingItem.create({ data: { ...item, kind: 'DECISION' } });
      await assert.rejects(
        db.itemSource.create({ data: { meetingId: 'm-004', itemId, segmentId: 's1' } }),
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
        where: { meetingId_recipientId: { meetingId: m.id, recipientId: 'u-201' } },
      });
      assert.equal(JSON.parse(cli('import')).createdMeetings, 0);
      assert.equal(
        (await db.meeting.findUniqueOrThrow({ where: { id: m.id } })).title,
        'human edit',
      );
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
  } finally {
    await server.close();
    await db.$disconnect();
  }
});
