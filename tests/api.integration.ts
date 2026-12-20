import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  demoUser,
  viewerSchema,
  meetingSummary,
  privateMeeting,
  sharedMeeting,
  transcriptSchema,
} from '../packages/contracts/src/index.js';
import { loadFixtures } from '../packages/db/src/fixtures.js';
import { testStack } from './stack.js';

function record(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value));
}

test('protected tRPC reads over HTTP against seeded PostgreSQL', async (t) => {
  const { base, db, cli } = await testStack(t);
  cli('migrate');
  cli('import');
  const fixtures = loadFixtures();
  const forbiddenHeaders = { 'x-organization-id': 'org-trois-rivieres', 'x-role': 'ADMIN' };

  async function request(
    path: string,
    user?: string,
    input?: unknown,
    error?: 'UNAUTHORIZED' | 'BAD_REQUEST' | 'FORBIDDEN' | 'NOT_FOUND',
  ): Promise<unknown> {
    const url = new URL('/trpc/' + path, base);
    if (input !== undefined) url.searchParams.set('input', JSON.stringify(input));
    const headers = new Headers(forbiddenHeaders);
    if (user) headers.set('x-demo-user-id', user);
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(6000) });
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    const body = await response.json();
    record(body);
    if (error) {
      const status = { UNAUTHORIZED: 401, BAD_REQUEST: 400, FORBIDDEN: 403, NOT_FOUND: 404 }[error];
      assert.equal(response.status, status, path);
      assert.deepEqual(Object.keys(body), ['error']);
      record(body.error);
      assert.equal(body.error.message, error);
      assert.deepEqual(body.error.data, {
        code: error,
        httpStatus: status,
        requestId: response.headers.get('x-request-id'),
      });
      return;
    }
    assert.equal(response.status, 200, path);
    assert.deepEqual(Object.keys(body), ['result']);
    record(body.result);
    assert.deepEqual(Object.keys(body.result), ['data']);
    return body.result.data;
  }
  const get = (id: string) => ({ meetingId: id });
  await t.test('selector is minimal and membership always comes from the server', async () => {
    const users = demoUser.array().parse(await request('demo.listUsers'));
    assert.equal(users.length, 22);
    assert.deepEqual(
      users.map((u) => u.id),
      fixtures.users.map((u) => u.id).sort(),
    );
    const viewer = viewerSchema.parse(await request('viewer.me', 'u-103'));
    assert.equal(viewer.id, 'u-103');
    assert.equal(viewer.organizationId, 'org-tilleul');
    assert.equal(viewer.role, 'MEMBER');
  });
  await t.test(
    'reject missing, malformed, unknown identities and extra authority claims',
    async () => {
      for (const id of [undefined, 'invalid', 'u-999', 'u-101,u-103']) {
        await request('viewer.me', id, undefined, 'UNAUTHORIZED');
      }
      await request('meetings.list', undefined, undefined, 'UNAUTHORIZED');
      await request('meetings.get', undefined, get('m-005'), 'UNAUTHORIZED');
      await request('meetings.transcript', undefined, get('m-005'), 'UNAUTHORIZED');
      await request(
        'meetings.list',
        'u-103',
        { organizationId: 'org-trois-rivieres' },
        'BAD_REQUEST',
      );
      await request('meetings.get', 'u-103', { ...get('m-005'), role: 'ADMIN' }, 'BAD_REQUEST');
      await request('meetings.transcript', 'u-103', get('bad'), 'BAD_REQUEST');
    },
  );
  await t.test('all 22 lists equal authorized relationships without metadata leaks', async () => {
    for (const u of fixtures.users) {
      const list = meetingSummary.array().parse(await request('meetings.list', u.id));
      const allowed = fixtures.records
        .map((r) => r.meeting)
        .filter(
          (m) =>
            m.organization_id === u.organization_id &&
            (m.owner_id === u.id ||
              m.participant_ids.includes(u.id) ||
              m.shared_with.includes(u.id)),
        );
      assert.deepEqual(list.map((m) => m.id).sort(), allowed.map((m) => m.id).sort());
    }
  });
  await t.test(
    'admin, foreign, unshared and missing resources use indistinguishable denials',
    async () => {
      for (const [user, id] of [
        ['u-101', 'm-005'],
        ['u-103', 'm-005'],
        ['u-103', 'm-010'],
        ['u-201', 'm-001'],
        ['u-201', 'm-999'],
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
        ['u-105', 'owner'],
        ['u-104', 'participant'],
      ] as const) {
        const detail = privateMeeting.parse(await request('meetings.get', user, get('m-005')));
        assert.equal(detail.access, access);
        assert.equal(detail.canReadActivity, true);
        assert.equal(detail.canReadTranscript, true);
        const transcript = transcriptSchema.parse(
          await request('meetings.transcript', user, get('m-005')),
        );
        const original = fixtures.records.find((r) => r.meeting.id === 'm-005')!;
        assert.equal(transcript.meetingId, 'm-005');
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
      const meetingId = 'm-010';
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
      const shared = sharedMeeting.parse(await request('meetings.get', 'u-201', get(meetingId)));
      assert.deepEqual(
        shared.results.map((i) => i.title),
        ['APPROVED'],
      );
      const member = privateMeeting.parse(await request('meetings.get', 'u-206', get(meetingId)));
      assert.deepEqual(member.results.map((i) => i.reviewState).sort(), [
        'APPROVED',
        'DRAFT',
        'REJECTED',
      ]);
      await request('meetings.transcript', 'u-201', get(meetingId), 'FORBIDDEN');
      await db.meetingShare.delete({
        where: { meetingId_recipientId: { meetingId, recipientId: 'u-201' } },
      });
      await request('meetings.get', 'u-201', get(meetingId), 'NOT_FOUND');
      await request('meetings.transcript', 'u-201', get(meetingId), 'NOT_FOUND');
      const list = meetingSummary.array().parse(await request('meetings.list', 'u-201'));
      assert.ok(!list.some((row) => row.id === meetingId));
    },
  );
});
