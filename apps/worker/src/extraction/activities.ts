import type { Metrics, createLogger } from '@seedext/observability';
import { Context, ApplicationFailure } from '@temporalio/activity';
import {
  simulation,
  openAIProfile,
  initiationId,
  type Database,
  type Execution,
  type Prisma,
} from '@seedext/db';
import { z } from 'zod';
import { reviewItem } from '@seedext/contracts';
import { BudgetExhausted, candidates, consolidate } from './core.js';
import { simulator } from './simulator.js';
import { processChunks, scope, type MeetingExtractor } from './pipeline.js';

const finalResult = z.strictObject({
  items: candidates,
  conflicts: z.array(z.array(z.int().nonnegative())),
});

export type SimulatorMode = 'success' | 'fail-first-generation' | 'transient';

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

// Observe only transitions that committed, including across duplicate delivery.
function observeJob(
  metrics: Metrics | undefined,
  run: { createdAt: Date; startedAt: Date | null; finishedAt: Date | null } | undefined,
  outcome: string,
) {
  if (run?.finishedAt)
    metrics?.duration.observe(
      { layer: 'job', operation: 'extract', outcome },
      Math.max(0, run.finishedAt.getTime() - (run.startedAt ?? run.createdAt).getTime()) / 1000,
    );
}
export async function failRun(
  db: Database,
  execution: Execution,
  errorCode: 'EXTRACTION_FAILED' | 'START_FAILED' | 'BUDGET_EXHAUSTED',
  metrics?: Metrics,
) {
  const failed = await db.$transaction(async (tx) => {
    const [run] = await tx.extractionRun.updateManyAndReturn({
      where: {
        ...scope(execution),
        state: errorCode === 'START_FAILED' ? 'PENDING' : { in: ['PENDING', 'PROCESSING'] },
      },
      data: { state: 'FAILED', finishedAt: new Date(), errorCode },
    });
    if (run) await audit(tx, run, 'EXTRACTION_FAILED');
    return run;
  });
  observeJob(metrics, failed, errorCode);
}

// Never serialize Prisma errors, transcript content or candidates into Temporal history.
type Telemetry = { metrics: Metrics; logger: ReturnType<typeof createLogger> };
function activity(
  db: Database,
  telemetry: Telemetry | undefined,
  operation: (execution: Execution) => Promise<void>,
) {
  return async (execution: Execution) => {
    if (Context.current().info.workflowExecution?.workflowId !== initiationId(execution))
      throw ApplicationFailure.nonRetryable('INVALID_EXECUTION');
    const { attempt, activityType } = Context.current().info;
    const start = performance.now();
    let outcome = 'ok';
    if (attempt > 1) telemetry?.metrics.retries.inc({ operation: activityType });
    try {
      await operation(execution);
    } catch (error) {
      outcome = error instanceof BudgetExhausted ? 'budget' : 'failed';
      if (error instanceof BudgetExhausted) {
        await failRun(db, execution, 'BUDGET_EXHAUSTED', telemetry?.metrics).catch(() => {
          throw ApplicationFailure.retryable('FAILURE_WRITE_FAILED');
        });
        throw ApplicationFailure.nonRetryable('BUDGET_EXHAUSTED');
      }
      throw ApplicationFailure.retryable('EXTRACTION_ACTIVITY_FAILED');
    } finally {
      const durationMs = performance.now() - start;
      telemetry?.metrics.duration.observe(
        { layer: 'activity', operation: activityType, outcome },
        durationMs / 1000,
      );
      telemetry?.logger.info({
        event: 'activity.finished',
        workflowId: initiationId(execution),
        operation: activityType,
        attempt,
        outcome,
        durationMs,
      });
    }
  };
}

export function extractionActivities(
  db: Database,
  mode: SimulatorMode,
  extractor: MeetingExtractor = simulator,
  telemetry?: Telemetry,
) {
  const profile = extractor.provider ? openAIProfile : simulation;
  return {
    prepareExtraction: activity(db, telemetry, async (execution) => {
      await db.$transaction(async (tx) => {
        const [run] = await tx.extractionRun.updateManyAndReturn({
          where: { ...scope(execution), ...profile, state: 'PENDING' },
          data: { state: 'PROCESSING', startedAt: new Date(), progress: 10 },
        });
        if (run) await audit(tx, run, 'EXTRACTION_STARTED');
        else if (
          await tx.extractionRun.findFirst({
            where: { ...scope(execution), state: { in: ['PENDING', 'PROCESSING'] }, NOT: profile },
            select: { id: true },
          })
        )
          throw new Error('Extractor mismatch');
      });
    }),
    simulateExtraction: activity(db, telemetry, async (execution) => {
      const context = Context.current();
      context.heartbeat();
      if (!extractor.provider) await context.sleep(1000);
      await processChunks(
        db,
        execution,
        {
          ...extractor,
          escalation: extractor.escalation && {
            ...extractor.escalation,
            async extract(request) {
              context.heartbeat();
              return extractor.escalation!.extract(request);
            },
          },
          async extract(request) {
            context.heartbeat();
            if (
              (mode === 'fail-first-generation' && execution.generation === 1) ||
              (mode === 'transient' && context.info.attempt === 1)
            )
              throw new Error();
            return extractor.extract(request);
          },
        },
        context.cancellationSignal,
        telemetry?.metrics,
      );
    }),
    consolidateResults: activity(db, telemetry, async (execution) => {
      const where = { ...scope(execution), ...profile, state: 'PROCESSING', progress: 60 } as const;
      const run = await db.extractionRun.findFirst({ where, select: { result: true } });
      if (!run) return;
      await db.extractionRun.updateMany({
        where,
        data: { result: consolidate(candidates.parse(run.result)), progress: 85 },
      });
    }),
    finalizeExtraction: activity(db, telemetry, async (execution) => {
      const completed = await db.$transaction(async (tx) => {
        // The conditional transition locks this generation. A rollback undoes every draft and audit write.
        const [run] = await tx.extractionRun.updateManyAndReturn({
          where: { ...scope(execution), ...profile, state: 'PROCESSING', progress: 85 },
          data: { state: 'COMPLETED', progress: 100, finishedAt: new Date() },
        });
        if (!run) return;
        const { meetingId, organizationId } = run;
        for (const {
          kind,
          title,
          segmentIds,
          assigneeUserId,
          assigneeLabel,
          dueDate,
        } of finalResult.parse(run.result).items) {
          const item = await tx.meetingItem.create({
            data: {
              organizationId,
              meetingId,
              runId: run.id,
              kind,
              title,
              assigneeUserId,
              assigneeLabel,
              dueDate: dueDate ? new Date(dueDate) : null,
              actionStatus: kind === 'ACTION' ? 'OPEN' : null,
            },
          });
          await tx.itemSource.createMany({
            data: segmentIds.map((segmentId) => ({ meetingId, itemId: item.id, segmentId })),
          });
          const snapshot = reviewItem.parse({
            id: item.id,
            title,
            kind,
            description: null,
            version: 1,
            reviewState: 'DRAFT',
            sourceSegmentIds: segmentIds,
            ...(kind === 'ACTION'
              ? {
                  actionStatus: 'OPEN',
                  dueDate,
                  assignee: assigneeUserId
                    ? { userId: assigneeUserId }
                    : assigneeLabel
                      ? { label: assigneeLabel }
                      : null,
                }
              : {}),
          });
          await tx.itemRevision.create({
            data: { organizationId, itemId: item.id, version: 1, snapshot, origin: 'SYSTEM' },
          });
        }
        await audit(tx, run, 'EXTRACTION_COMPLETED');
        return run;
      });
      observeJob(telemetry?.metrics, completed, 'completed');
    }),
    failExtraction: activity(db, telemetry, (execution) =>
      failRun(db, execution, 'EXTRACTION_FAILED', telemetry?.metrics),
    ),
  };
}
