import { expect, test } from 'vitest';
import { updateInput, publishedItem } from './items.js';

const key = {
  meetingId: '00000000-0000-4000-8000-000000000005',
  itemId: 'action',
  expectedVersion: 1,
};
test.each([
  { type: 'edit', fields: { kind: 'ACTION' } },
  { type: 'edit', fields: { kind: 'ACTION', title: ' ' } },
  { type: 'edit', fields: { kind: 'ACTION', dueDate: '2026-02-30' } },
  {
    type: 'edit',
    fields: {
      kind: 'ACTION',
      assignee: { label: 'test', userId: '00000000-0000-4000-8000-000000000101' },
    },
  },
  { type: 'edit', fields: { kind: 'DECISION', dueDate: null } },
  { type: 'edit', fields: { kind: 'ACTION', sourceSegmentIds: ['s2'] } },
  { type: 'review', reviewState: 'APPROVED', version: 4 },
  { type: 'status', actionStatus: 'INVALID' },
])('reject invalid change %#', (change) => {
  expect(updateInput.safeParse({ ...key, change }).success).toBe(false);
});
test('writes need positive expected versions and cannot supply an actor', () => {
  const command = { ...key, change: { type: 'review', reviewState: 'APPROVED' } };
  expect(updateInput.safeParse(command).success).toBe(true);
  expect(updateInput.safeParse({ ...command, expectedVersion: 0 }).success).toBe(false);
  expect(
    updateInput.safeParse({ ...command, actorId: '00000000-0000-4000-8000-000000000105' }).success,
  ).toBe(false);
});
test('public results exclude evidence and internal review data', () => {
  const result = { id: 'one', kind: 'DECISION', title: 'title', description: null };
  expect(publishedItem.safeParse(result).success).toBe(true);
  for (const extra of [
    { sourceSegmentIds: [] },
    { version: 1 },
    { reviewState: 'DRAFT' },
    { actionStatus: 'OPEN' },
  ])
    expect(publishedItem.safeParse({ ...result, ...extra }).success).toBe(false);
});
