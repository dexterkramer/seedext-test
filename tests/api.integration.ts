import { fixtureIds } from './fixture-ids.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  demoUser,
  colleague,
  viewerSchema,
  meetingSummary,
  privateMeeting,
  sharedMeeting,
  transcriptSchema,
} from '../packages/contracts/src/index.js';
import { loadFixtures } from '../packages/db/src/fixtures.js';
import { testStack } from './stack.js';

import { http } from './http.js';

test('protected tRPC reads over HTTP against seeded PostgreSQL', async (t) => {
  const { compose, base, db, cli } = await testStack(t);
  cli('migrate');
  cli('import');
  const uuid = fixtureIds(compose);
  const fixtures = loadFixtures();
  const request = http(base);
  const get = (id: string) => ({ meetingId: id });
  await t.test('meeting colleagues are private and scoped to the viewer organization', async () => {
    for (const user of [uuid('u-102'), uuid('u-103')]) {
      const members = colleague
        .array()
        .parse(await request('meetings.colleagues', user, get(uuid('m-001'))));
      assert.deepEqual(
        members.map((m) => m.id).sort(),
        [
          uuid('u-101'),
          uuid('u-102'),
          uuid('u-103'),
          uuid('u-104'),
          uuid('u-105'),
          uuid('u-106'),
          uuid('u-107'),
          uuid('u-108'),
        ].sort(),
      );
      assert.deepEqual(
        members
          .filter((m) => m.participant)
          .map((m) => m.id)
          .sort(),
        [uuid('u-102'), uuid('u-103'), uuid('u-104'), uuid('u-107')].sort(),
      );
    }
    await request('meetings.colleagues', uuid('u-101'), get(uuid('m-001')), 'FORBIDDEN');
    await request('meetings.colleagues', uuid('u-201'), get(uuid('m-001')), 'NOT_FOUND');
    await request('meetings.colleagues', uuid('u-106'), get(uuid('m-001')), 'NOT_FOUND');
  });
  await t.test('selector is minimal and membership always comes from the server', async () => {
    const users = demoUser.array().parse(await request('demo.listUsers'));
    assert.equal(users.length, 22);
    assert.deepEqual(
      users.map((u) => u.id),
      fixtures.users
        .map((u) => u.id)
        .sort()
        .map(uuid),
    );
    const viewer = viewerSchema.parse(await request('viewer.me', uuid('u-103')));
    assert.equal(viewer.id, uuid('u-103'));
    assert.equal(viewer.organizationId, uuid('org-tilleul'));
    assert.equal(viewer.role, 'MEMBER');
  });
  await t.test(
    'reject missing, malformed, unknown identities and extra authority claims',
    async () => {
      for (const id of [
        undefined,
        'invalid',
        '00000000-0000-4000-8000-000000000999',
        'u-101,u-103',
      ]) {
        await request('viewer.me', id, undefined, 'UNAUTHORIZED');
      }
      await request('meetings.list', undefined, undefined, 'UNAUTHORIZED');
      await request('meetings.get', undefined, get(uuid('m-005')), 'UNAUTHORIZED');
      await request('meetings.transcript', undefined, get(uuid('m-005')), 'UNAUTHORIZED');
      await request(
        'meetings.list',
        uuid('u-103'),
        { organizationId: 'org-trois-rivieres' },
        'BAD_REQUEST',
      );
      await request(
        'meetings.get',
        uuid('u-103'),
        { ...get(uuid('m-005')), role: 'ADMIN' },
        'BAD_REQUEST',
      );
      await request('viewer.me', 'u-103', undefined, 'UNAUTHORIZED');
      await request('meetings.get', uuid('u-103'), get('m-001'), 'BAD_REQUEST');
      await request('meetings.transcript', uuid('u-103'), get('bad'), 'BAD_REQUEST');
    },
  );
  await t.test('all 22 lists equal authorized relationships without metadata leaks', async () => {
    for (const u of fixtures.users) {
      const list = meetingSummary.array().parse(await request('meetings.list', uuid(u.id)));
      const allowed = fixtures.records
        .map((r) => r.meeting)
        .filter(
          (m) =>
            m.organization_id === u.organization_id &&
            (m.owner_id === u.id ||
              m.participant_ids.includes(u.id) ||
              m.shared_with.includes(u.id)),
        );
      assert.deepEqual(list.map((m) => m.id).sort(), allowed.map((m) => uuid(m.id)).sort());
    }
  });
  await t.test(
    'admin, foreign, unshared and missing resources use indistinguishable denials',
    async () => {
      for (const [user, id] of [
        [uuid('u-101'), uuid('m-005')],
        [uuid('u-103'), uuid('m-005')],
        [uuid('u-103'), uuid('m-010')],
        [uuid('u-201'), uuid('m-001')],
        [uuid('u-201'), '00000000-0000-4000-8000-000000000999'],
      ] as const) {
        for (const path of ['meetings.get', 'meetings.transcript'])
          await request(path, user, get(id), 'NOT_FOUND');
      }
    },
  );
  await t.test(
    'owner and participant read exact source segments and have activity access',
    async () => {
      for (const [user, access] of [
        [uuid('u-105'), 'owner'],
        [uuid('u-104'), 'participant'],
      ] as const) {
        const detail = privateMeeting.parse(
          await request('meetings.get', user, get(uuid('m-005'))),
        );
        assert.equal(detail.access, access);
        assert.equal(detail.canReadActivity, true);
        assert.equal(detail.canReadTranscript, true);
        const transcript = transcriptSchema.parse(
          await request('meetings.transcript', user, get(uuid('m-005'))),
        );
        const original = fixtures.records.find((r) => r.meeting.id === 'm-005')!;
        assert.equal(transcript.meetingId, uuid('m-005'));
        assert.equal(transcript.segments.length, original.segments.length);
        assert.ok(
          transcript.segments.every(
            (s, i) => s.id === original.segments[i]!.id && s.text === original.segments[i]!.text,
          ),
        );
      }
    },
  );
  await t.test(
    'shared user sees only approved summaries, no evidence, then loses access on revocation',
    async () => {
      const meetingId = uuid('m-010');
      const m = await db.meeting.findUniqueOrThrow({ where: { id: meetingId } });
      const scope = { meetingId, organizationId: m.organizationId };
      const run = await db.extractionRun.create({
        data: {
          ...scope,
          requesterId: m.ownerId,
          transcriptHash: m.transcriptHash,
          model: 'test',
          configVersion: '1',
          promptVersion: '1',
          budget: {},
          result: { private: 'canary' },
        },
      });
      for (const reviewState of ['DRAFT', 'REJECTED', 'APPROVED'] as const) {
        const item = await db.meetingItem.create({
          data: { ...scope, runId: run.id, kind: 'DECISION', title: reviewState, reviewState },
        });
        await db.itemSource.create({ data: { meetingId, itemId: item.id, segmentId: 's1' } });
      }
      const shared = sharedMeeting.parse(
        await request('meetings.get', uuid('u-201'), get(meetingId)),
      );
      assert.deepEqual(
        shared.results.map((i) => i.title),
        ['APPROVED'],
      );
      const member = privateMeeting.parse(
        await request('meetings.get', uuid('u-206'), get(meetingId)),
      );
      assert.deepEqual(member.results.map((i) => i.reviewState).sort(), [
        'APPROVED',
        'DRAFT',
        'REJECTED',
      ]);
      await request('meetings.transcript', uuid('u-201'), get(meetingId), 'FORBIDDEN');
      await db.meetingShare.delete({
        where: { meetingId_recipientId: { meetingId, recipientId: uuid('u-201') } },
      });
      await request('meetings.get', uuid('u-201'), get(meetingId), 'NOT_FOUND');
      await request('meetings.transcript', uuid('u-201'), get(meetingId), 'NOT_FOUND');
      const list = meetingSummary.array().parse(await request('meetings.list', uuid('u-201')));
      assert.ok(!list.some((row) => row.id === meetingId));
    },
  );
});
