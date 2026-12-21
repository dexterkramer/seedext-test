import type { Viewer } from '@seedext/contracts';
import type { Database, Prisma } from '@seedext/db';
import { meetingWhere } from '../authorization/meeting.js';
import { requireMeeting } from '../authorization/access.js';

type Event =
  | { eventType: 'ITEM_CREATED'; targetType: 'ITEM'; targetId: string; metadata: { version: 1 } }
  | {
      eventType: 'EXTRACTION_REQUESTED' | 'EXTRACTION_RETRIED';
      targetType: 'RUN';
      targetId: string;
      metadata: { generation: number };
    }
  | { eventType: 'SHARE_GRANTED' | 'SHARE_REVOKED'; targetType: 'USER'; targetId: string }
  | {
      eventType: 'ITEM_UPDATED' | 'ITEM_APPROVED' | 'ITEM_REJECTED' | 'ACTION_STATUS_CHANGED';
      targetType: 'ITEM';
      targetId: string;
      metadata: { version: number; changedFields: string[] };
    };

export function audit(
  tx: Prisma.TransactionClient,
  viewer: Viewer,
  meetingId: string,
  event: Event,
) {
  return tx.auditEvent.create({
    data: {
      organizationId: viewer.organizationId,
      meetingId,
      actorId: viewer.id,
      actorType: 'USER',
      ...event,
    },
  });
}

export async function activity(db: Database, viewer: Viewer, meetingId: string) {
  await requireMeeting(db, viewer, meetingId, 'readPrivate');
  const events = await db.auditEvent.findMany({
    where: {
      organizationId: viewer.organizationId,
      meeting: meetingWhere(viewer, 'readPrivate', meetingId),
    },
    select: {
      id: true,
      eventType: true,
      actorId: true,
      actorType: true,
      targetId: true,
      targetType: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return events.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() }));
}
