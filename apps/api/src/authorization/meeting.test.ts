import { subject } from '@casl/ability';
import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server';
import { expect, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import {
  meetingDetail,
  meetingInput,
  sharedMeeting,
  transcriptSchema,
  type Viewer,
} from '@seedext/contracts';
import type { AppRouter } from '../router.js';
import { meetingAbility, meetingWhere } from './meeting.js';

const viewer: Viewer = {
  id: '00000000-0000-4000-8000-000000000101',
  name: 'test',
  role: 'ADMIN',
  organizationId: 'org-a',
};
const org = { organizationId: viewer.organizationId };
const participant = { ...org, userId: viewer.id };
const grant = { ...org, recipientId: viewer.id };
const meeting = {
  ...org,
  externalId: 'm-001',
  sourceSystem: 'seedext',
  id: '00000000-0000-4000-8000-000000000001',
  title: 'test',
  ownerId: '00000000-0000-4000-8000-000000000102',
  startedAt: new Date(),
  durationMinutes: 1,
  language: 'fr',
  source: 'IMPORT' as const,
  transcriptHash: 'test',
  participants: [],
  shares: [],
};

test.each([
  ['owner', { ownerId: viewer.id }, true, true],
  ['participant', { participants: [participant] }, true, true],
  ['shared', { shares: [grant] }, true, false],
  ['unshared admin', {}, false, false],
  [
    'foreign owner and share',
    { organizationId: 'org-b', ownerId: viewer.id, shares: [grant] },
    false,
    false,
  ],
  ['invalid nested grant', { shares: [{ ...grant, organizationId: 'org-b' }] }, false, false],
] as const)('%s permission boundary', (_name, fields, read, readPrivate) => {
  const ability = meetingAbility(viewer);
  const row = subject('Meeting', { ...meeting, ...fields });
  expect(ability.can('read', row)).toBe(read);
  expect(ability.can('readPrivate', row)).toBe(readPrivate);
  expect(ability.can('edit', row)).toBe(readPrivate);
  expect(ability.can('manageShares', row)).toBe(_name === 'owner');
});

test('repository adds independent scope to the CASL query', () => {
  expect(meetingWhere(viewer, 'read', '00000000-0000-4000-8000-000000000010')).toMatchObject({
    organizationId: 'org-a',
    id: '00000000-0000-4000-8000-000000000010',
    AND: [expect.any(Object)],
  });
});

test('request and response contracts stay aligned with the router', () => {
  type Inputs = inferRouterInputs<AppRouter>['meetings'];
  type Outputs = inferRouterOutputs<AppRouter>['meetings'];
  expectTypeOf<Inputs['get']>().toEqualTypeOf<z.input<typeof meetingInput>>();
  expectTypeOf<Outputs['get']>().toEqualTypeOf<z.output<typeof meetingDetail>>();
  expectTypeOf<Outputs['transcript']>().toEqualTypeOf<z.output<typeof transcriptSchema>>();
  const valid = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'test',
    startedAt: '2026-01-01T00:00:00Z',
    access: 'shared',
    results: [],
  };
  expect(sharedMeeting.safeParse(valid).success).toBe(true);
  expect(sharedMeeting.safeParse({ ...valid, transcript: 'private' }).success).toBe(false);
  expect(
    meetingInput.safeParse({ meetingId: '00000000-0000-4000-8000-000000000001', role: 'ADMIN' })
      .success,
  ).toBe(false);
});
