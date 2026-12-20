import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { loadFixtures } from './fixtures.js';

function editedMeeting(changes: Record<string, unknown>) {
  return loadFixtures((path) => {
    const bytes = readFileSync('seedext-exercice-data/' + path);
    if (path !== 'meetings.json') return bytes;
    const meetings = JSON.parse(bytes.toString());
    Object.assign(meetings[0], changes);
    return Buffer.from(JSON.stringify(meetings));
  });
}

test.each([
  [{ owner_id: 'u-999' }, 'Owner'],
  [{ participant_ids: ['u-999'], owner_id: 'u-999' }, 'Invalid participant'],
  [{ participant_ids: ['u-201'], owner_id: 'u-201' }, 'Invalid participant'],
  [{ shared_with: ['u-999'] }, 'Unknown recipient'],
  [{ transcript: '../private.json' }, 'Invalid transcript path'],
] as const)('reject invalid fixture links %#', (changes, reason) => {
  expect(() => editedMeeting(changes)).toThrow(reason);
});

test('ambiguous speakers stay unresolved', () => {
  const first = loadFixtures().records[0]!.segments[0]!;
  const record = editedMeeting({ external_participants: [{ name: first.speaker }] }).records[0]!;
  expect(record.segments[0]).toMatchObject({ userId: null, externalId: null });
});
