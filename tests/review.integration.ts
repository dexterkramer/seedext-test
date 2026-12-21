import { fixtureIds } from './fixture-ids.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activityEvent,
  myAction,
  privateMeeting,
  reviewItem,
  revision,
  share,
  sharedMeeting,
} from '../packages/contracts/src/index.js';
import { privateFields, snapshot } from '../apps/api/src/items/projection.js';
import { http } from './http.js';
import { testStack } from './stack.js';

test('review and sharing over tRPC and PostgreSQL', async (t) => {
  const { compose, base, db, cli } = await testStack(t);
  cli('migrate');
  cli('import');
  const uuid = fixtureIds(compose);
  const owner = uuid('u-105'),
    participant = uuid('u-104'),
    recipient = uuid('u-101'),
    foreign = uuid('u-201');
  const meeting = { meetingId: uuid('m-005') };
  const grant = { ...meeting, recipientId: recipient };
  const action = { ...meeting, itemId: 'action' };
  const decision = { ...meeting, itemId: 'decision' };
  const approve = { type: 'review', reviewState: 'APPROVED' };
  const done = { type: 'status', actionStatus: 'DONE' };
  const edit = (fields: object) => ({ type: 'edit', fields: { kind: 'ACTION', ...fields } });
  const command = (key: typeof action, expectedVersion: number, change: object) => ({
    ...key,
    expectedVersion,
    change,
  });

  const request = http(base);
  const update = async (user: string, input: object) =>
    reviewItem.parse(await request('items.update', user, input));
  const mine = async (user: string) =>
    myAction.array().parse(await request('items.myActions', user));
  const visible = async () =>
    sharedMeeting.parse(await request('meetings.get', recipient, meeting));
  const history = async (itemId: string) =>
    revision.array().parse(await request('items.revisions', participant, { ...meeting, itemId }));
  const events = async () =>
    activityEvent.array().parse(await request('meetings.activity', participant, meeting));

  // Deterministic generated-state fixtures, isolated from the real importer.
  for (const meetingId of [uuid('m-005'), uuid('m-006')]) {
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
    for (const id of meetingId === uuid('m-005') ? ['action', 'decision'] : ['other']) {
      const isAction = id !== 'decision';
      const item = await db.meetingItem.create({
        data: {
          ...scope,
          id,
          runId: run.id,
          kind: isAction ? 'ACTION' : 'DECISION',
          title: 'original',
          actionStatus: isAction ? 'OPEN' : null,
          assigneeUserId: id === 'other' ? recipient : null,
        },
      });
      await db.itemSource.create({ data: { meetingId, itemId: item.id, segmentId: 's1' } });
      const row = await db.meetingItem.findUniqueOrThrow({ where: { id }, select: privateFields });
      await db.itemRevision.create({
        data: {
          itemId: id,
          organizationId: m.organizationId,
          origin: 'AI',
          version: 1,
          snapshot: snapshot(row),
        },
      });
    }
  }

  await t.test('reject unauthorized reads, edits and tenant or type violations', async () => {
    for (const user of [recipient, foreign]) {
      await request('items.update', user, command(action, 1, approve), 'NOT_FOUND');
      await request('items.revisions', user, action, 'NOT_FOUND');
      await request('meetings.activity', user, meeting, 'NOT_FOUND');
      await request('shares.grant', user, grant, 'NOT_FOUND');
    }
    await request('items.update', undefined, command(action, 1, approve), 'UNAUTHORIZED');
    await request(
      'items.update',
      owner,
      command({ ...action, meetingId: uuid('m-006') }, 1, approve),
      'NOT_FOUND',
    );
    await request('items.update', owner, command(decision, 1, done), 'BAD_REQUEST');
    await request(
      'items.update',
      owner,
      command(decision, 1, edit({ title: 'fake action' })),
      'BAD_REQUEST',
    );
    await request(
      'items.update',
      owner,
      command(action, 1, edit({ assignee: { userId: foreign } })),
      'BAD_REQUEST',
    );
    await request(
      'items.update',
      owner,
      command(action, 1, edit({ sourceSegmentIds: ['s2'] })),
      'BAD_REQUEST',
    );
    for (const path of ['shares.grant', 'shares.revoke'])
      await request(path, participant, grant, 'FORBIDDEN');
    await request('shares.list', participant, meeting, 'FORBIDDEN');
    for (const recipientId of [foreign, owner, participant, '00000000-0000-4000-8000-000000000999'])
      await request('shares.grant', owner, { ...meeting, recipientId }, 'BAD_REQUEST');
    assert.equal((await events()).length, 0);
    assert.equal((await history('action')).length, 1);
  });

  await t.test('unresolved labels stay labels, assignment alone never grants access', async () => {
    const label = await update(
      participant,
      command(
        action,
        1,
        edit({ title: 'corrected', assignee: { label: 'Speaker 1' }, dueDate: '2026-12-28' }),
      ),
    );
    assert.equal(label.kind, 'ACTION');
    assert.deepEqual(label.assignee, { label: 'Speaker 1' });
    assert.equal(label.dueDate, '2026-12-28');
    assert.equal(await db.user.count(), 22);
    const assigned = await update(
      owner,
      command(action, 2, edit({ assignee: { userId: recipient } })),
    );
    assert.equal(assigned.kind, 'ACTION');
    assert.deepEqual(assigned.assignee, { userId: recipient });
    assert.equal(assigned.version, 3);
    assert.deepEqual(assigned.sourceSegmentIds, ['s1']);
    await update(participant, command(action, 3, approve));
    await request('meetings.get', recipient, meeting, 'NOT_FOUND');
    assert.deepEqual(
      (await mine(recipient)).map((i) => i.id),
      ['other'],
    );
  });

  await t.test('only owners manage shares, with live approved-only results', async () => {
    assert.deepEqual(await request('shares.grant', owner, grant), { changed: true });
    assert.deepEqual(await request('shares.grant', owner, grant), { changed: false });
    const rows = share.array().parse(await request('shares.list', owner, meeting));
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.grantedById, owner);
    assert.equal(rows[0]!.recipientId, recipient);
    assert.equal(rows[0]!.origin, 'USER');
    const view = await visible();
    assert.deepEqual(
      view.results.map((i) => i.id),
      ['action'],
    );
    assert.deepEqual((await mine(recipient)).map((i) => i.id).sort(), ['action', 'other']);
    await request('items.revisions', recipient, action, 'FORBIDDEN');
    await request('items.update', recipient, command(action, 4, done), 'FORBIDDEN');
    await request('items.revisions', recipient, decision, 'NOT_FOUND');
    await request('items.update', recipient, command(decision, 1, approve), 'NOT_FOUND');
    await request('meetings.activity', recipient, meeting, 'FORBIDDEN');
    await request('shares.list', recipient, meeting, 'FORBIDDEN');
    await request('shares.revoke', recipient, grant, 'FORBIDDEN');
    await request('meetings.transcript', recipient, meeting, 'FORBIDDEN');
  });

  await t.test(
    'completion preserves approval, correction hides content until reapproval',
    async () => {
      const completed = await update(participant, command(action, 4, done));
      assert.equal(completed.reviewState, 'APPROVED');
      const unchanged = await update(
        owner,
        command(action, 5, edit({ title: 'corrected', dueDate: '2026-12-28' })),
      );
      assert.deepEqual(unchanged, completed);
      const result = (await visible()).results[0]!;
      assert.equal(result.kind, 'ACTION');
      assert.equal(result.actionStatus, 'DONE');
      const corrected = await update(
        owner,
        command(action, 5, edit({ description: 'private correction', dueDate: null })),
      );
      assert.equal(corrected.reviewState, 'DRAFT');
      assert.deepEqual((await visible()).results, []);
      assert.deepEqual(
        (await mine(recipient)).map((i) => i.id),
        ['other'],
      );
      await request('items.update', participant, command(action, 5, approve), 'CONFLICT');
      const approved = await update(participant, command(action, 6, approve));
      assert.equal((await visible()).results[0]!.description, 'private correction');
      const revisions = await history('action');
      assert.deepEqual(
        revisions.map((r) => r.version),
        [7, 6, 5, 4, 3, 2, 1],
      );
      assert.deepEqual(revisions[0]!.snapshot, approved);
      assert.equal(revisions[0]!.actorId, participant);
      assert.equal(revisions[0]!.origin, 'USER');
      assert.equal(revisions[6]!.snapshot.title, 'original');
      const activity = await events();
      assert.equal(activity.length, 7);
      assert.equal(activity.filter((e) => e.eventType === 'SHARE_GRANTED').length, 1);
      assert.ok(
        activity.some((e) => e.eventType === 'ACTION_STATUS_CHANGED' && e.actorId === participant),
      );
      assert.ok(!JSON.stringify(await db.auditEvent.findMany()).includes('private correction'));
      const approval = await db.auditEvent.findFirstOrThrow({
        where: {
          targetId: 'action',
          eventType: 'ITEM_APPROVED',
          metadata: { path: ['version'], equals: 7 },
        },
      });
      assert.deepEqual(approval.metadata, { version: 7, changedFields: ['reviewState'] });
      await assert.rejects(db.itemRevision.updateMany({ data: { snapshot: {} } }));
      await assert.rejects(db.auditEvent.deleteMany());
    },
  );

  await t.test(
    'two concurrent decision corrections commit one revision and one audit event',
    async () => {
      const write = (user: string) =>
        fetch(base + '/trpc/items.update', {
          method: 'POST',
          headers: { 'x-demo-user-id': user, 'content-type': 'application/json' },
          body: JSON.stringify(
            command(decision, 1, {
              type: 'edit',
              fields: { kind: 'DECISION', title: 'decision ' + user },
            }),
          ),
          signal: AbortSignal.timeout(6000),
        });
      const responses = await Promise.all([write(owner), write(participant)]);
      assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
      const stale = responses.find((r) => r.status === 409)!;
      assert.match(await stale.text(), /CONFLICT/);
      const revisions = await history('decision');
      assert.deepEqual(
        revisions.map((r) => r.version),
        [2, 1],
      );
      assert.equal(revisions[0]!.snapshot.title, 'decision ' + revisions[0]!.actorId);
      assert.equal((await events()).filter((e) => e.targetId === 'decision').length, 1);
      const rejected = await update(
        participant,
        command(decision, 2, { type: 'review', reviewState: 'REJECTED' }),
      );
      assert.equal(rejected.reviewState, 'REJECTED');
      assert.deepEqual(
        (await visible()).results.map((i) => i.id),
        ['action'],
      );
      await update(owner, command(decision, 3, approve));
      assert.equal((await visible()).results.length, 2);
    },
  );

  const manual = {
    ...meeting,
    segmentId: 's1',
    fields: {
      kind: 'ACTION',
      title: '  Follow up  ',
      assignee: { userId: recipient },
      dueDate: '2027-01-08',
    },
  };
  await t.test('manual drafts enforce access, membership and meeting-local evidence', async () => {
    await request('items.create', undefined, manual, 'UNAUTHORIZED');
    await request('items.create', foreign, manual, 'NOT_FOUND');
    await request('items.create', recipient, manual, 'FORBIDDEN');
    await request('items.create', owner, { ...manual, segmentId: 's1141' }, 'BAD_REQUEST');
    await request(
      'items.create',
      participant,
      { ...manual, fields: { ...manual.fields, assignee: { userId: foreign } } },
      'BAD_REQUEST',
    );
    await request('items.create', owner, { ...manual, reviewState: 'APPROVED' }, 'BAD_REQUEST');
    assert.equal((await events()).filter((e) => e.eventType === 'ITEM_CREATED').length, 0);
  });

  await t.test('audit failure rolls back both item plus revision and share changes', async () => {
    const count = (await events()).length;
    // Fail only new audit inserts in this disposable database.
    await db.$executeRaw`ALTER TABLE "AuditEvent" ADD CONSTRAINT fail_test_audit CHECK (false) NOT VALID`;
    try {
      await request(
        'items.update',
        owner,
        command(action, 7, edit({ title: 'rollback' })),
        'INTERNAL_SERVER_ERROR',
      );
      await request('items.create', owner, manual, 'INTERNAL_SERVER_ERROR');
      assert.equal(await db.meetingItem.count({ where: { ...meeting, runId: null } }), 0);
      await request('shares.revoke', owner, grant, 'INTERNAL_SERVER_ERROR');
    } finally {
      await db.$executeRaw`ALTER TABLE "AuditEvent" DROP CONSTRAINT fail_test_audit`;
    }
    assert.equal((await events()).length, count);
    assert.equal((await history('action')).length, 7);
    const detail = privateMeeting.parse(await request('meetings.get', owner, meeting));
    const saved = detail.results.find((i) => i.id === 'action')!;
    assert.equal(saved.version, 7);
    assert.equal(saved.title, 'corrected');
    assert.equal((await visible()).results.length, 2);
  });

  await t.test(
    'participants and owners add private drafts with independent provenance and approval',
    async () => {
      const draft = reviewItem.parse(await request('items.create', participant, manual));
      assert.deepEqual(draft, {
        id: draft.id,
        kind: 'ACTION',
        title: 'Follow up',
        description: null,
        creation: 'MANUAL',
        version: 1,
        reviewState: 'DRAFT',
        sourceSegmentIds: ['s1'],
        actionStatus: 'OPEN',
        assignee: { userId: recipient },
        dueDate: '2027-01-08',
      });
      const choice = reviewItem.parse(
        await request('items.create', owner, {
          ...meeting,
          fields: { kind: 'DECISION', title: 'New choice' },
        }),
      );
      assert.deepEqual(choice.sourceSegmentIds, []);
      assert.equal(choice.creation, 'MANUAL');
      assert.equal(choice.kind, 'DECISION');
      assert.equal(await db.meetingItem.count({ where: { ...meeting, runId: null } }), 2);
      const [first] = await history(draft.id);
      assert.equal(first?.actorId, participant);
      assert.equal(first?.origin, 'USER');
      assert.deepEqual(first?.snapshot, draft);
      assert.ok(
        (await events()).some(
          (e) =>
            e.eventType === 'ITEM_CREATED' && e.targetId === draft.id && e.actorId === participant,
        ),
      );
      assert.equal((await visible()).results.length, 2);
      assert.ok(!(await mine(recipient)).some((item) => item.id === draft.id));
      const key = { ...meeting, itemId: draft.id };
      await update(owner, command(key, 1, approve));
      const shared = (await visible()).results.find((i) => i.id === draft.id);
      assert.ok(shared && !('creation' in shared) && !('sourceSegmentIds' in shared));
      const changed = await update(
        participant,
        command(key, 2, edit({ title: 'Follow up again' })),
      );
      assert.equal(changed.creation, 'MANUAL');
      assert.deepEqual(changed.sourceSegmentIds, ['s1']);
      assert.equal(changed.reviewState, 'DRAFT');
      assert.equal((await visible()).results.length, 2);
    },
  );

  await t.test(
    'revocation removes meeting, assigned results and history access immediately',
    async () => {
      assert.deepEqual(await request('shares.revoke', owner, grant), { changed: true });
      assert.deepEqual(await request('shares.revoke', owner, grant), { changed: false });
      await request('meetings.get', recipient, meeting, 'NOT_FOUND');
      await request('items.revisions', recipient, action, 'NOT_FOUND');
      assert.deepEqual(
        (await mine(recipient)).map((i) => i.id),
        ['other'],
      );
      assert.equal((await events()).filter((e) => e.eventType === 'SHARE_REVOKED').length, 1);
      const imported = { meetingId: uuid('m-010'), recipientId: uuid('u-201') };
      await request('shares.revoke', uuid('u-207'), imported);
      cli('import');
      await request('meetings.get', uuid('u-201'), { meetingId: uuid('m-010') }, 'NOT_FOUND');
    },
  );
});
