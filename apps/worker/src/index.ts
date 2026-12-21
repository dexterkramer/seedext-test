import { operationsAddress } from '@seedext/config';
import { workerOperations } from './operations.js';
import type { Broker } from './messaging/broker.js';
import { applicationName } from '@seedext/contracts';
import { createLogger, Metrics } from '@seedext/observability';
import { workerConfig } from './config.js';
import { database } from '@seedext/db';
import { openBroker, publish } from './messaging/broker.js';
import { dispatchNext } from './messaging/dispatch.js';
import { consume, type Starter } from './messaging/consume.js';
import { setTimeout as delay } from 'node:timers/promises';

async function main() {
  const config = workerConfig(process.env);
  const logger = createLogger(config.LOG_LEVEL).child({
    service: applicationName.enum.worker,
    mode: config.EXTRACTOR_MODE,
  });
  const metrics = new Metrics();
  let active: Broker | undefined;
  const db = database(config.DATABASE_URL);
  const check = process.argv.includes('--check');
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  async function dispatch(start?: Starter) {
    while (!stop.signal.aborted) {
      try {
        const broker = await openBroker(config.RABBITMQ_URL);
        try {
          await db.outboxMessage.findFirst({ select: { id: true } });
          if (start) {
            const { failRun } = await import('./extraction/activities.js');
            await consume(broker, db, start, (event) =>
              failRun(db, event, 'START_FAILED', metrics),
            );
          }
          active = broker;
          logger.info({ event: 'worker.ready' });
          if (check) return;
          while (!stop.signal.aborted && !broker.closed.aborted) {
            const sent = await dispatchNext(db, (event) => publish(broker, event));
            if (!sent) await delay(1000);
          }
        } finally {
          active = undefined;
          await broker.close();
        }
      } catch {
        if (check) throw new Error('Connectivity check failed');
        logger.warn({ event: 'dispatcher.unavailable' });
      }
      if (!stop.signal.aborted) await delay(2000);
    }
  }
  try {
    const { checkTemporal } = await import('./temporal/check.js');
    await checkTemporal(config);
    const extractor =
      config.EXTRACTOR_MODE === 'llm'
        ? (await import('./extraction/provider.js')).openAIExtractor(config)
        : undefined;
    const escalation =
      config.EXTRACTOR_MODE === 'llm' &&
      config.LLM_ESCALATION_MODEL &&
      config.LLM_ESCALATION_MODEL !== config.LLM_MODEL
        ? (await import('./extraction/provider.js')).openAIExtractor({
            ...config,
            LLM_MODEL: config.LLM_ESCALATION_MODEL,
          })
        : undefined;
    if (check) return await dispatch();
    const { createWorker, installRuntime } = await import('./temporal/runtime.js');
    const { extractionActivities } = await import('./extraction/activities.js');
    const { workflowStarter } = await import('./temporal/starter.js');
    const { Client } = await import('@temporalio/client');
    installRuntime((severity) => logger.warn({ event: 'temporal.diagnostic', severity }));
    const { worker, connection } = await createWorker(
      config,
      extractionActivities(
        db,
        config.EXTRACTOR_MODE === 'simulated' ? config.SIMULATOR_MODE : 'success',
        extractor ? { ...extractor, escalation } : undefined,
        { metrics, logger },
      ),
    );
    const start = workflowStarter(
      new Client({ connection, namespace: config.TEMPORAL_NAMESPACE }),
      config.TEMPORAL_TASK_QUEUE,
    );
    const ops = workerOperations(
      metrics,
      db,
      () => active,
      async () => {
        if (worker.getState() !== 'RUNNING' || stop.signal.aborted) throw new Error('Not running');
        return connection.withDeadline(Date.now() + 2200, () =>
          connection.workflowService.describeNamespace({ namespace: config.TEMPORAL_NAMESPACE }),
        );
      },
    );
    const running = worker.run().finally(() => stop.abort());
    const shutdown = () => {
      if (worker.getState() === 'RUNNING') worker.shutdown();
    };
    stop.signal.addEventListener('abort', shutdown, { once: true });
    if (stop.signal.aborted) shutdown();
    try {
      await ops.listen(operationsAddress(process.env, 'worker'));
      await Promise.all([
        running,
        dispatch(async (workflowId, event, signal) => {
          const started = performance.now();
          let outcome = 'failed';
          try {
            await start(workflowId, event, signal);
            outcome = 'accepted';
          } finally {
            const durationMs = performance.now() - started;
            metrics.duration.observe(
              { layer: 'worker', operation: 'initiate', outcome },
              durationMs / 1000,
            );
            logger.info({
              event: 'workflow.start',
              workflowId,
              runId: event.runId,
              correlationId: event.correlationId,
              outcome,
              durationMs,
            });
          }
        }),
      ]);
    } finally {
      stop.abort();
      await ops.close();
      await running.catch(() => {
        process.exitCode = 1;
      });
      await connection.close();
      logger.info({ event: 'worker.stopped' });
    }
  } finally {
    await db.$disconnect();
  }
}

try {
  await main();
} catch {
  console.error('Worker configuration or connectivity check failed');
  process.exitCode = 1;
}
