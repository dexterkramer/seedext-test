import type { Database } from './index.js';
import type { Fixtures } from './fixtures.js';

export async function importFixtures(db: Database, data: Fixtures) {
  return db.$transaction(
    async (tx) => {
      await tx.organization.createMany({ data: data.organizations, skipDuplicates: true });
      await tx.user.createMany({
        data: data.users.map(({ organization_id, role, ...u }) => ({
          ...u,
          organizationId: organization_id,
          role: role === 'admin' ? 'ADMIN' : 'MEMBER',
        })),
        skipDuplicates: true,
      });
      const stored = await tx.user.findMany({
        where: { id: { in: data.users.map((u) => u.id) } },
        select: { id: true, organizationId: true },
      });
      const tenants = new Map(stored.map((u) => [u.id, u.organizationId]));
      if (data.users.some((u) => tenants.get(u.id) !== u.organization_id))
        throw new Error('Conflicting account organization');
      let created = 0;
      for (const { meeting: m, transcriptHash, segments, guests, recipients } of data.records) {
        const scope = { meetingId: m.id, organizationId: m.organization_id };
        // The insert is the once-only gate for all initial relationships, including shares.
        const inserted = await tx.meeting.createMany({
          data: [
            {
              id: m.id,
              organizationId: m.organization_id,
              ownerId: m.owner_id,
              title: m.title,
              startedAt: new Date(m.started_at),
              durationMinutes: m.duration_minutes,
              language: m.language,
              source: m.source === 'assistant' ? 'ASSISTANT' : 'IMPORT',
              transcriptHash,
            },
          ],
          skipDuplicates: true,
        });
        if (!inserted.count) {
          const existing = await tx.meeting.findUniqueOrThrow({
            where: { id: m.id },
            select: { organizationId: true, transcriptHash: true },
          });
          if (
            existing.organizationId !== m.organization_id ||
            existing.transcriptHash !== transcriptHash
          )
            throw new Error('Conflicting meeting provenance');
          continue;
        }
        created++;
        await tx.meetingParticipant.createMany({
          data: m.participant_ids.map((userId) => ({ ...scope, userId })),
        });
        if (guests.length) await tx.externalParticipant.createMany({ data: guests });
        await tx.transcriptSegment.createMany({ data: segments });
        if (recipients.length)
          await tx.meetingShare.createMany({
            data: recipients.map((recipientId) => ({ ...scope, recipientId, origin: 'IMPORTED' })),
          });
      }
      return { ...data.report, createdMeetings: created };
    },
    { timeout: 30000 },
  );
}
