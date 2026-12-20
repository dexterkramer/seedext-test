import type { Viewer } from '@seedext/contracts';
import type { Database } from '@seedext/db';
import { meetingWhere } from '../authorization/meeting.js';
import { DomainError, requireMeeting, requireMember } from '../authorization/access.js';
import { audit } from '../audit/events.js';

export async function listShares(db: Database, viewer: Viewer, meetingId: string) {
  await requireMeeting(db, viewer, meetingId, 'manageShares');
  const rows = await db.meetingShare.findMany({
    where: {
      organizationId: viewer.organizationId,
      meeting: meetingWhere(viewer, 'manageShares', meetingId),
    },
    select: { recipientId: true, origin: true, grantedById: true, createdAt: true },
    orderBy: { recipientId: 'asc' },
  });
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

export function changeShare(
  db: Database,
  viewer: Viewer,
  meetingId: string,
  recipientId: string,
  operation: 'grant' | 'revoke',
) {
  return db.$transaction(async (tx) => {
    await requireMeeting(tx, viewer, meetingId, 'manageShares');
    await requireMember(tx, viewer, recipientId);
    const key = { organizationId: viewer.organizationId, meetingId, recipientId };
    const meeting = meetingWhere(viewer, 'manageShares', meetingId);
    if (operation === 'grant') {
      const participant = await tx.meetingParticipant.findFirst({
        where: { organizationId: viewer.organizationId, meeting, userId: recipientId },
        select: { userId: true },
      });
      if (participant || recipientId === viewer.id) throw new DomainError('BAD_REQUEST');
    }
    const { count } =
      operation === 'grant'
        ? await tx.meetingShare.createMany({
            data: [{ ...key, origin: 'USER', grantedById: viewer.id }],
            skipDuplicates: true,
          })
        : await tx.meetingShare.deleteMany({ where: { ...key, meeting } });
    if (count)
      await audit(tx, viewer, meetingId, {
        eventType: operation === 'grant' ? 'SHARE_GRANTED' : 'SHARE_REVOKED',
        targetType: 'USER',
        targetId: recipientId,
      });
    return { changed: count === 1 };
  });
}
