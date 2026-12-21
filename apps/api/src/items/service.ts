import { revision, type CreateInput, type UpdateInput, type Viewer } from '@seedext/contracts';
import type { Database, Prisma } from '@seedext/db';
import { audit } from '../audit/events.js';
import { DomainError, requireMeeting, requireMember } from '../authorization/access.js';
import { meetingWhere } from '../authorization/meeting.js';
import { actionFields, publicFields, privateFields, snapshot } from './projection.js';

type Key = Pick<UpdateInput, 'meetingId' | 'itemId'>;

async function privateItem(
  db: Prisma.TransactionClient,
  viewer: Viewer,
  { meetingId, itemId }: Key,
  action: 'edit' | 'readPrivate',
) {
  const key = { organizationId: viewer.organizationId, meetingId, id: itemId };
  const where = { ...key, meeting: meetingWhere(viewer, action, meetingId) };
  const row = await db.meetingItem.findFirst({ where, select: privateFields });
  if (row) return { row, where };
  const disclosed = await db.meetingItem.findFirst({
    where: { ...key, reviewState: 'APPROVED', meeting: meetingWhere(viewer, 'read', meetingId) },
    select: { id: true },
  });
  throw new DomainError(disclosed ? 'FORBIDDEN' : 'NOT_FOUND');
}

export async function revisions(db: Database, viewer: Viewer, key: Key) {
  const { where } = await privateItem(db, viewer, key, 'readPrivate');
  const rows = await db.itemRevision.findMany({
    where: { organizationId: viewer.organizationId, item: where },
    orderBy: { version: 'desc' },
    select: { version: true, origin: true, actorId: true, createdAt: true, snapshot: true },
  });
  return rows.map((row) => revision.parse({ ...row, createdAt: row.createdAt.toISOString() }));
}

export async function myActions(db: Database, viewer: Viewer) {
  const rows = await db.meetingItem.findMany({
    where: {
      organizationId: viewer.organizationId,
      kind: 'ACTION',
      assigneeUserId: viewer.id,
      OR: [
        { reviewState: 'APPROVED', meeting: meetingWhere(viewer, 'read') },
        { reviewState: 'DRAFT', meeting: meetingWhere(viewer, 'readPrivate') },
      ],
    },
    select: { ...publicFields, meetingId: true, meeting: { select: { title: true } } },
    orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
  });
  return rows.map((row) => ({
    ...actionFields(row),
    meetingId: row.meetingId,
    meetingTitle: row.meeting.title,
  }));
}

type Current = Prisma.MeetingItemGetPayload<{ select: typeof privateFields }>;

async function assignment(
  tx: Prisma.TransactionClient,
  viewer: Viewer,
  assignee: Extract<CreateInput['fields'], { kind: 'ACTION' }>['assignee'],
) {
  const assigneeUserId = assignee && 'userId' in assignee ? assignee.userId : null;
  if (assigneeUserId) await requireMember(tx, viewer, assigneeUserId);
  return { assigneeUserId, assigneeLabel: assignee && 'label' in assignee ? assignee.label : null };
}

export function createItem(
  db: Database,
  viewer: Viewer,
  { meetingId, fields, segmentId }: CreateInput,
) {
  return db.$transaction(async (tx) => {
    await requireMeeting(tx, viewer, meetingId, 'edit');
    if (segmentId) {
      const segment = await tx.transcriptSegment.findFirst({
        where: { meetingId, id: segmentId, meeting: meetingWhere(viewer, 'edit', meetingId) },
        select: { id: true },
      });
      if (!segment) throw new DomainError('BAD_REQUEST');
    }
    const organizationId = viewer.organizationId;
    const row = await tx.meetingItem.create({
      data: {
        organizationId,
        meetingId,
        kind: fields.kind,
        title: fields.title,
        description: fields.description,
        ...(fields.kind === 'ACTION'
          ? {
              actionStatus: 'OPEN',
              dueDate: fields.dueDate ? new Date(fields.dueDate) : null,
              ...(await assignment(tx, viewer, fields.assignee)),
            }
          : {}),
        ...(segmentId ? { sources: { create: { segmentId } } } : {}),
      },
      select: privateFields,
    });
    const result = snapshot(row);
    await tx.itemRevision.create({
      data: {
        organizationId,
        itemId: row.id,
        version: 1,
        snapshot: result,
        origin: 'USER',
        actorId: viewer.id,
      },
    });
    await audit(tx, viewer, meetingId, {
      eventType: 'ITEM_CREATED',
      targetType: 'ITEM',
      targetId: row.id,
      metadata: { version: 1 },
    });
    return result;
  });
}

async function changes(
  tx: Prisma.TransactionClient,
  viewer: Viewer,
  row: Current,
  change: UpdateInput['change'],
) {
  if (change.type === 'status') {
    if (row.kind !== 'ACTION') throw new DomainError('BAD_REQUEST');
    return {
      eventType: 'ACTION_STATUS_CHANGED',
      data: { actionStatus: change.actionStatus },
    } as const;
  }
  if (change.type === 'review') {
    return {
      eventType: change.reviewState === 'APPROVED' ? 'ITEM_APPROVED' : 'ITEM_REJECTED',
      data: { reviewState: change.reviewState },
    } as const;
  }
  const fields = change.fields;
  if (fields.kind !== row.kind) throw new DomainError('BAD_REQUEST');
  const data: Partial<
    Pick<
      Current,
      'title' | 'description' | 'dueDate' | 'assigneeUserId' | 'assigneeLabel' | 'reviewState'
    >
  > = {};
  if (fields.title !== undefined) data.title = fields.title;
  if (fields.description !== undefined) data.description = fields.description;
  if (fields.kind === 'ACTION') {
    if (fields.dueDate !== undefined)
      data.dueDate = fields.dueDate ? new Date(fields.dueDate) : null;
    if (fields.assignee !== undefined) {
      Object.assign(data, await assignment(tx, viewer, fields.assignee));
    }
  }
  return { eventType: 'ITEM_UPDATED', data } as const;
}

export function updateItem(db: Database, viewer: Viewer, input: UpdateInput) {
  return db.$transaction(async (tx) => {
    const { row, where } = await privateItem(tx, viewer, input, 'edit');
    if (row.version !== input.expectedVersion) throw new DomainError('CONFLICT');
    const change = await changes(tx, viewer, row, input.change);
    const changedFields = Object.entries(change.data)
      .filter(([field, value]) => {
        const old = row[field as keyof Current];
        return old instanceof Date && value instanceof Date
          ? old.getTime() !== value.getTime()
          : old !== value;
      })
      .map(([field]) => field);
    if (!changedFields.length) return snapshot(row);
    if (change.eventType === 'ITEM_UPDATED' && row.reviewState !== 'DRAFT') {
      change.data.reviewState = 'DRAFT';
      changedFields.push('reviewState');
    }
    // The conditional write, not the earlier read, resolves concurrent edits.
    const { count } = await tx.meetingItem.updateMany({
      where: { ...where, version: input.expectedVersion },
      data: { ...change.data, version: { increment: 1 } },
    });
    if (count !== 1) throw new DomainError('CONFLICT');
    const result = snapshot(
      await tx.meetingItem.findFirstOrThrow({ where, select: privateFields }),
    );
    await tx.itemRevision.create({
      data: {
        organizationId: viewer.organizationId,
        itemId: row.id,
        version: result.version,
        snapshot: result,
        origin: 'USER',
        actorId: viewer.id,
      },
    });
    await audit(tx, viewer, input.meetingId, {
      eventType: change.eventType,
      targetType: 'ITEM',
      targetId: row.id,
      metadata: { version: result.version, changedFields },
    });
    return result;
  });
}
