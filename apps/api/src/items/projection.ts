import { reviewItem } from '@seedext/contracts';
import type { Prisma } from '@seedext/db';

export const publicFields = {
  id: true,
  kind: true,
  title: true,
  description: true,
  assigneeUserId: true,
  assigneeLabel: true,
  dueDate: true,
  actionStatus: true,
} as const;
export const privateFields = {
  ...publicFields,
  runId: true,
  version: true,
  reviewState: true,
  sources: { select: { segmentId: true }, orderBy: { segmentId: 'asc' } },
} as const;
type Row = Prisma.MeetingItemGetPayload<{ select: typeof publicFields }>;

export function actionFields(row: Row) {
  if (row.kind !== 'ACTION' || !row.actionStatus) throw new Error('Invalid action');
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    description: row.description,
    actionStatus: row.actionStatus,
    dueDate: row.dueDate?.toISOString().slice(0, 10) ?? null,
    assignee: row.assigneeUserId
      ? { userId: row.assigneeUserId }
      : row.assigneeLabel
        ? { label: row.assigneeLabel }
        : null,
  } as const;
}

export function published(row: Row) {
  if (row.kind === 'ACTION') return actionFields(row);
  return { id: row.id, kind: row.kind, title: row.title, description: row.description } as const;
}

export function snapshot(row: Prisma.MeetingItemGetPayload<{ select: typeof privateFields }>) {
  return reviewItem.parse({
    ...published(row),
    creation: row.runId === null ? 'MANUAL' : 'EXTRACTION',
    reviewState: row.reviewState,
    version: row.version,
    sourceSegmentIds: row.sources.map((s) => s.segmentId),
  });
}
