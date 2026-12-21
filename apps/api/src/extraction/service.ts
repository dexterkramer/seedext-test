import { randomUUID } from 'node:crypto';
import {
  enqueueExtraction,
  initiationId,
  simulation,
  openAIProfile,
  semanticBudget,
  type Database,
} from '@seedext/db';
import { runStatus, type Viewer, type RetryInput } from '@seedext/contracts';
import { requireMeeting, DomainError } from '../authorization/access.js';
import { meetingWhere } from '../authorization/meeting.js';
import { audit } from '../audit/events.js';

const select = {
  id: true,
  meetingId: true,
  state: true,
  generation: true,
  progress: true,
  errorCode: true,
} as const;
function status({
  id,
  ...fields
}: {
  id: string;
  meetingId: string;
  state: string;
  generation: number;
  progress: number;
  errorCode: string | null;
}) {
  return runStatus.parse({ runId: id, ...fields });
}

export async function extractionStatus(
  db: Database,
  viewer: Viewer,
  meetingId: string,
  runId?: string,
) {
  await requireMeeting(db, viewer, meetingId, 'readPrivate');
  const row = await db.extractionRun.findFirst({
    where: {
      id: runId,
      organizationId: viewer.organizationId,
      meeting: meetingWhere(viewer, 'readPrivate', meetingId),
    },
    orderBy: { createdAt: 'desc' },
    select,
  });
  if (!row && runId) throw new DomainError('NOT_FOUND');
  return row ? status(row) : null;
}

export function requestExtraction(
  db: Database,
  viewer: Viewer,
  meetingId: string,
  retry: RetryInput | undefined,
  mode: 'simulated' | 'llm',
  correlationId: string,
) {
  return db.$transaction(async (tx) => {
    const { transcriptHash } = await requireMeeting(tx, viewer, meetingId, 'extract');
    const organizationId = viewer.organizationId;
    // Serialize creation and explicit retries while keeping broker I/O outside this transaction.
    await tx.$queryRaw`SELECT id FROM "Meeting" WHERE id=${meetingId} AND "organizationId"=${organizationId} FOR UPDATE`;
    const fingerprint = {
      meetingId,
      organizationId,
      transcriptHash,
      ...(mode === 'llm' ? openAIProfile : simulation),
    };
    const previous = await tx.extractionRun.findFirst({
      where: { ...fingerprint, meeting: meetingWhere(viewer, 'extract', meetingId) },
      orderBy: { createdAt: 'desc' },
      select,
    });
    if (!retry && previous) return status(previous);
    if (retry && (!previous || previous.id !== retry.runId)) throw new DomainError('NOT_FOUND');
    if (
      retry &&
      (previous?.state !== 'FAILED' ||
        previous.generation !== retry.generation ||
        previous.errorCode === 'BUDGET_EXHAUSTED')
    )
      throw new DomainError('CONFLICT');
    const runId = previous?.id ?? randomUUID();
    const generation = (previous?.generation ?? 0) + 1;
    const workflowId = initiationId({ runId, generation });
    const requesterId = viewer.id;
    const row = previous
      ? await tx.extractionRun.update({
          where: {
            id: runId,
            organizationId,
            meetingId,
            state: 'FAILED',
            generation: previous.generation,
          },
          data: {
            workflowId,
            generation,
            requesterId,
            state: 'PENDING',
            progress: 0,
            result: [],
            startedAt: null,
            finishedAt: null,
            errorCode: null,
          },
          select,
        })
      : await tx.extractionRun.create({
          data: {
            ...fingerprint,
            id: runId,
            workflowId,
            requesterId,
            budget: semanticBudget,
          },
          select,
        });
    await audit(tx, viewer, meetingId, {
      eventType: retry ? 'EXTRACTION_RETRIED' : 'EXTRACTION_REQUESTED',
      targetType: 'RUN',
      targetId: runId,
      metadata: { generation },
    });
    await enqueueExtraction(tx, { runId, generation, correlationId });
    return status(row);
  });
}
