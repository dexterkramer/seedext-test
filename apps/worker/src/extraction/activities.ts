import { Context, ApplicationFailure } from '@temporalio/activity';
import { initiationId, simulation, type Database, type Execution, type Prisma } from '@seedext/db';
import { reviewItem } from '@seedext/contracts';
import { candidates, simulate } from './simulator.js';

export type SimulatorMode = 'success' | 'fail-first-generation' | 'transient';
const scope = (execution: Execution) => ({
  id: execution.runId,
  generation: execution.generation,
  workflowId: initiationId(execution),
  ...simulation,
});
type Run = { organizationId: string; meetingId: string; id: string; generation: number };

function audit(tx: Prisma.TransactionClient, run: Run, eventType: string) {
  return tx.auditEvent.create({
    data: {
      organizationId: run.organizationId,
      meetingId: run.meetingId,
      actorType: 'SYSTEM',
      targetType: 'RUN',
      targetId: run.id,
      eventType,
      metadata: { generation: run.generation },
    },
  });
}

export function failRun(
  db: Database,
  execution: Execution,
  errorCode: 'EXTRACTION_FAILED' | 'START_FAILED',
) {
  return db.$transaction(async (tx) => {
    const [run] = await tx.extractionRun.updateManyAndReturn({
      where: {
        ...scope(execution),
        state: errorCode === 'START_FAILED' ? 'PENDING' : { in: ['PENDING', 'PROCESSING'] },
      },
      data: { state: 'FAILED', finishedAt: new Date(), errorCode },
    });
    if (run) await audit(tx, run, 'EXTRACTION_FAILED');
  });
}

// Never serialize Prisma errors, transcript content or candidates into Temporal history.
function activity(operation: (execution: Execution) => Promise<void>) {
  return async (execution: Execution) => {
    if (Context.current().info.workflowExecution?.workflowId !== initiationId(execution))
      throw ApplicationFailure.nonRetryable('INVALID_EXECUTION');
    try {
      await operation(execution);
    } catch {
      throw ApplicationFailure.retryable('EXTRACTION_ACTIVITY_FAILED');
    }
  };
}

export function extractionActivities(db: Database, mode: SimulatorMode) {
  return {
    prepareExtraction: activity(async (execution) => {
      await db.$transaction(async (tx) => {
        const [run] = await tx.extractionRun.updateManyAndReturn({
          where: { ...scope(execution), state: 'PENDING' },
          data: { state: 'PROCESSING', startedAt: new Date(), progress: 10 },
        });
        if (run) await audit(tx, run, 'EXTRACTION_STARTED');
      });
    }),
    simulateExtraction: activity(async (execution) => {
      const where = { ...scope(execution), state: 'PROCESSING', progress: 10 } as const;
      const run = await db.extractionRun.findFirst({
        where,
        select: {
          transcriptHash: true,
          meeting: {
            select: {
              transcriptHash: true,
              segments: {
                orderBy: { position: 'asc' },
                select: { id: true, text: true, userId: true },
              },
            },
          },
        },
      });
      if (!run) return;
      if (run.transcriptHash !== run.meeting.transcriptHash || !run.meeting.segments.length)
        throw new Error();
      const context = Context.current();
      await context.sleep(1000);
      if (
        (mode === 'fail-first-generation' && execution.generation === 1) ||
        (mode === 'transient' && context.info.attempt === 1)
      )
        throw new Error();
      const result = simulate(run.meeting.segments);
      await db.extractionRun.updateMany({
        where,
        data: { result, progress: 60, usage: { providerCalls: 0 } },
      });
    }),
    consolidateResults: activity(async (execution) => {
      const where = { ...scope(execution), state: 'PROCESSING', progress: 60 } as const;
      const run = await db.extractionRun.findFirst({ where, select: { result: true } });
      if (!run) return;
      const unique = new Map(
        candidates.parse(run.result).map((item) => [JSON.stringify(item), item]),
      );
      await db.extractionRun.updateMany({
        where,
        data: { result: [...unique.values()], progress: 85 },
      });
    }),
    finalizeExtraction: activity(async (execution) => {
      await db.$transaction(async (tx) => {
        // The conditional transition locks this generation. A rollback undoes every draft and audit write.
        const [run] = await tx.extractionRun.updateManyAndReturn({
          where: { ...scope(execution), state: 'PROCESSING', progress: 85 },
          data: { state: 'COMPLETED', progress: 100, finishedAt: new Date() },
        });
        if (!run) return;
        const { meetingId, organizationId } = run;
        for (const { kind, title, segmentId, assigneeUserId } of candidates.parse(run.result)) {
          const item = await tx.meetingItem.create({
            data: {
              organizationId,
              meetingId,
              runId: run.id,
              kind,
              title,
              assigneeUserId,
              actionStatus: kind === 'ACTION' ? 'OPEN' : null,
            },
          });
          await tx.itemSource.create({ data: { meetingId, itemId: item.id, segmentId } });
          const snapshot = reviewItem.parse({
            id: item.id,
            title,
            kind,
            description: null,
            version: 1,
            reviewState: 'DRAFT',
            sourceSegmentIds: [segmentId],
            ...(kind === 'ACTION'
              ? {
                  actionStatus: 'OPEN',
                  dueDate: null,
                  assignee: assigneeUserId ? { userId: assigneeUserId } : null,
                }
              : {}),
          });
          await tx.itemRevision.create({
            data: { organizationId, itemId: item.id, version: 1, snapshot, origin: 'SYSTEM' },
          });
        }
        await audit(tx, run, 'EXTRACTION_COMPLETED');
      });
    }),
    failExtraction: activity((execution) => failRun(db, execution, 'EXTRACTION_FAILED')),
  };
}
