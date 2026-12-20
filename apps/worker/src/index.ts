import { applicationName } from '@seedext/contracts';
import { createLogger } from '@seedext/observability';
import { workerConfig } from './config.js';
import { database } from '@seedext/db';
import { openBroker, publish } from './messaging/broker.js';
import { dispatchNext } from './messaging/dispatch.js';
import { setTimeout as delay } from 'node:timers/promises';

async function main() {
  const config = workerConfig(process.env);
  const logger = createLogger(config.LOG_LEVEL).child({
    service: applicationName.enum.worker,
    mode: config.EXTRACTOR_MODE,
  });
  const db = database(config.DATABASE_URL);
  const check = process.argv.includes('--check');
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  async function dispatch() {
    while (!stop.signal.aborted) {
      try {
        const broker = await openBroker(config.RABBITMQ_URL);
        try {
          await db.outboxMessage.findFirst({ select: { id: true } });
          logger.info({ event: 'worker.ready' });
          if (check) return;
          while (!stop.signal.aborted && !broker.closed.aborted) {
            const sent = await dispatchNext(db, (event) => publish(broker, event));
            if (!sent) await delay(1000);
          }
        } finally {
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
    if (check) return await dispatch();
    const { createProbeWorker, installRuntime } = await import('./temporal/runtime.js');
    installRuntime((severity) => logger.warn({ event: 'temporal.diagnostic', severity }));
    const { worker, connection } = await createProbeWorker(config);
    const running = worker.run().finally(() => stop.abort());
    const shutdown = () => {
      if (worker.getState() === 'RUNNING') worker.shutdown();
    };
    stop.signal.addEventListener('abort', shutdown, { once: true });
    if (stop.signal.aborted) shutdown();
    try {
      await Promise.all([running, dispatch()]);
    } finally {
      stop.abort();
      await connection.close();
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
