import type { Database } from './index.js';
import type { Fixtures } from './fixtures.js';

export async function importFixtures(db: Database, data: Fixtures) {
  return db.$transaction(
    async (tx) => {
      const sourceSystem = 'seedext';
      await tx.organization.createMany({
        data: data.organizations.map(({ id, ...org }) => ({
          ...org,
          externalId: id,
          sourceSystem,
        })),
        skipDuplicates: true,
      });
      const organizations = await tx.organization.findMany({
        where: { sourceSystem, externalId: { in: data.organizations.map((o) => o.id) } },
        select: { id: true, externalId: true },
      });
      const tenants = new Map(organizations.map((o) => [o.externalId, o.id]));
      function tenant(key: string) {
        const id = tenants.get(key);
        if (!id) throw new Error('Unknown fixture organization');
        return id;
      }
      await tx.user.createMany({
        data: data.users.map(({ id, organization_id, role, ...u }) => ({
          ...u,
          externalId: id,
          sourceSystem,
          organizationId: tenant(organization_id),
          role: role === 'admin' ? 'ADMIN' : 'MEMBER',
        })),
        skipDuplicates: true,
      });
      const stored = await tx.user.findMany({
        where: { sourceSystem, organizationId: { in: [...tenants.values()] } },
        select: { id: true, externalId: true, organizationId: true },
      });
      const accounts = new Map(stored.map((u) => [u.organizationId + ':' + u.externalId, u.id]));
      function account(organizationId: string, externalId: string) {
        const id = accounts.get(organizationId + ':' + externalId);
        if (!id) throw new Error('Unknown fixture account in organization');
        return id;
      }
      let created = 0;
      for (const { meeting: m, transcriptHash, segments, guests, recipients } of data.records) {
        const organizationId = tenant(m.organization_id);
        const user = (key: string) => account(organizationId, key);
        const identity = { organizationId, sourceSystem, externalId: m.id };
        // Only a new row may seed initial relationships, including shares.
        const inserted = await tx.meeting.createManyAndReturn({
          select: { id: true },
          data: [
            {
              ...identity,
              ownerId: user(m.owner_id),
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
        if (!inserted.length) {
          const existing = await tx.meeting.findUniqueOrThrow({
            where: { organizationId_sourceSystem_externalId: identity },
            select: { transcriptHash: true },
          });
          if (existing.transcriptHash !== transcriptHash)
            throw new Error('Conflicting meeting provenance');
          continue;
        }
        created++;
        const meetingId = inserted[0]!.id;
        const scope = { meetingId, organizationId };
        await tx.meetingParticipant.createMany({
          data: m.participant_ids.map((userId) => ({ ...scope, userId: user(userId) })),
        });
        if (guests.length)
          await tx.externalParticipant.createMany({
            data: guests.map((g) => ({ ...g, meetingId })),
          });
        await tx.transcriptSegment.createMany({
          data: segments.map((s) => ({
            ...s,
            meetingId,
            userId: s.userId ? user(s.userId) : null,
          })),
        });
        if (recipients.length)
          await tx.meetingShare.createMany({
            data: recipients.map((recipientId) => ({
              ...scope,
              recipientId: user(recipientId),
              origin: 'IMPORTED',
            })),
          });
      }
      return { ...data.report, createdMeetings: created };
    },
    { timeout: 30000 },
  );
}
