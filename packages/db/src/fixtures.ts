import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const text = z.string().refine((value) => value.trim().length > 0);
const userId = z.string().regex(/^u-\d+$/);
const meetingId = z.string().regex(/^m-\d+$/);
const organization = z.strictObject({ id: text, name: text, sector: text });
const user = z.strictObject({
  id: userId,
  organization_id: text,
  name: text,
  email: z.email(),
  title: text,
  role: z.enum(['admin', 'member']),
});
const external = z.strictObject({ name: text, company: text.nullish(), title: text.nullish() });
const meeting = z.strictObject({
  id: meetingId,
  organization_id: text,
  owner_id: userId,
  title: text,
  started_at: z.iso.datetime({ offset: true }),
  duration_minutes: z.int().positive(),
  language: text,
  source: z.enum(['assistant', 'import']),
  participant_ids: z.array(userId),
  external_participants: z.array(external),
  shared_with: z.array(userId),
  transcript: text,
});
const transcript = z.strictObject({
  meeting_id: meetingId,
  turns: z
    .array(
      z.strictObject({
        speaker: text,
        start: z.number().nonnegative(),
        end: z.number().positive(),
        text,
      }),
    )
    .min(1),
});

function requireValid(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}

function decode<T extends z.ZodType>(schema: T, bytes: Buffer): z.output<T> {
  const result = schema.safeParse(JSON.parse(bytes.toString('utf8')));
  requireValid(result.success, 'Invalid fixture structure');
  return result.data;
}

export function loadFixtures(
  read = (path: string) => readFileSync('seedext-exercice-data/' + path),
) {
  const organizations = decode(z.array(organization).min(1), read('organizations.json'));
  const users = decode(z.array(user).min(1), read('users.json'));
  const meetings = decode(z.array(meeting).min(1), read('meetings.json'));
  for (const rows of [organizations, users, meetings]) {
    requireValid(new Set(rows.map((r) => r.id)).size === rows.length, 'Duplicate fixture ID');
  }
  const accounts = new Map(users.map((u) => [u.id, u]));
  for (const u of users)
    requireValid(
      organizations.some((o) => o.id === u.organization_id),
      'Unknown user organization',
    );
  const rejected: { meetingId: string; recipientId: string; reason: 'cross-organization' }[] = [];
  const records = meetings.map((m) => {
    requireValid(m.transcript === 'transcripts/' + m.id + '.json', 'Invalid transcript path');
    const bytes = read(m.transcript);
    const source = decode(transcript, bytes);
    requireValid(source.meeting_id === m.id, 'Mismatched transcript');
    const ids = [...m.participant_ids, ...m.shared_with];
    requireValid(new Set(ids).size === ids.length, 'Duplicate membership');
    requireValid(m.participant_ids.includes(m.owner_id), 'Owner must participate');
    const participants = m.participant_ids.map((id) => {
      const u = accounts.get(id);
      requireValid(u && u.organization_id === m.organization_id, 'Invalid participant');
      return u;
    });
    const recipients = m.shared_with.filter((id) => {
      const u = accounts.get(id);
      requireValid(u, 'Unknown recipient');
      if (u.organization_id === m.organization_id) return true;
      rejected.push({ meetingId: m.id, recipientId: id, reason: 'cross-organization' });
      return false;
    });
    const guests = m.external_participants.map((p, i) => ({
      ...p,
      meetingId: m.id,
      id: 'e' + (i + 1),
    }));
    let lastEnd = 0;
    const segments = source.turns.map((turn, i) => {
      requireValid(
        turn.start >= lastEnd && turn.end > turn.start && turn.end <= 60 * m.duration_minutes,
        'Invalid turn timing',
      );
      lastEnd = turn.end;
      const internal = participants.filter((p) => p.name === turn.speaker);
      const outside = guests.filter((p) => p.name === turn.speaker);
      const resolved =
        internal.length + outside.length === 1 && !/^Speaker \d+$/.test(turn.speaker);
      return {
        ...turn,
        meetingId: m.id,
        id: 's' + (i + 1),
        position: i + 1,
        userId: resolved ? internal[0]?.id : null,
        externalId: resolved ? outside[0]?.id : null,
      };
    });
    return {
      meeting: m,
      transcriptHash: createHash('sha256').update(bytes).digest('hex'),
      guests,
      segments,
      recipients,
    };
  });
  const report = {
    organizations: organizations.length,
    users: users.length,
    meetings: records.length,
    turns: records.reduce((n, r) => n + r.segments.length, 0),
    validGrants: records.reduce((n, r) => n + r.recipients.length, 0),
    rejected,
  };
  return { organizations, users, records, report };
}
export type Fixtures = ReturnType<typeof loadFixtures>;
