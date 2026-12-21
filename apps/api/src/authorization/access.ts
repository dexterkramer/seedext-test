import type { Viewer } from '@seedext/contracts';
import type { Prisma } from '@seedext/db';
import { meetingWhere } from './meeting.js';

export class DomainError extends Error {
  constructor(readonly code: 'NOT_FOUND' | 'FORBIDDEN' | 'BAD_REQUEST' | 'CONFLICT') {
    super(code);
  }
}

export async function requireMeeting(
  db: Prisma.TransactionClient,
  viewer: Viewer,
  meetingId: string,
  action: 'edit' | 'readPrivate' | 'manageShares' | 'extract',
) {
  const allowed = await db.meeting.findFirst({
    where: meetingWhere(viewer, action, meetingId),
    select: { id: true, transcriptHash: true },
  });
  if (allowed) return allowed;
  const visible = await db.meeting.findFirst({
    where: meetingWhere(viewer, 'read', meetingId),
    select: { id: true },
  });
  throw new DomainError(visible ? 'FORBIDDEN' : 'NOT_FOUND');
}

export async function requireMember(db: Prisma.TransactionClient, viewer: Viewer, id: string) {
  const member = await db.user.findFirst({
    where: { id, organizationId: viewer.organizationId },
    select: { id: true },
  });
  if (!member) throw new DomainError('BAD_REQUEST');
}
