import Fastify from 'fastify';
import { Registry, Counter, Gauge, Histogram } from 'prom-client';
import { setTimeout as delay } from 'node:timers/promises';

type Checks = Partial<Record<'postgres' | 'rabbitmq' | 'temporal', () => Promise<unknown>>>;

// One registry per process, with no global collectors or resource identifiers.
export class Metrics {
  readonly registry = new Registry();
  readonly duration = new Histogram({
    name: 'seedext_operation_seconds',
    help: 'HTTP, procedure and worker operation duration in seconds',
    labelNames: ['layer', 'operation', 'outcome'] as const,
    registers: [this.registry],
    buckets: [0.005, 0.025, 0.1, 0.5, 1, 3, 10, 30, 120],
  });
  readonly denials = new Counter({
    name: 'seedext_access_denials_total',
    help: 'Authentication or permission denials, including hidden resources',
    labelNames: ['outcome'] as const,
    registers: [this.registry],
  });
  readonly droppedDates = new Counter({
    name: 'seedext_extraction_dropped_dates_total',
    help: 'Unusable deadlines cleared in validated extraction responses',
    labelNames: ['reason'] as const,
    registers: [this.registry],
  });
  readonly validationFailures = new Counter({
    name: 'seedext_extraction_validation_failures_total',
    help: 'Complete extraction responses rejected by first validation error',
    labelNames: ['code'] as const,
    registers: [this.registry],
  });
  readonly retries = new Counter({
    name: 'seedext_activity_retries_total',
    help: 'Activity attempts after the first',
    labelNames: ['operation'] as const,
    registers: [this.registry],
  });
  readonly up = new Gauge({
    name: 'seedext_dependency_up',
    help: 'Latest readiness check',
    labelNames: ['dependency'] as const,
    registers: [this.registry],
  });
  readonly snapshot = new Gauge({
    name: 'seedext_extraction',
    help: 'Current persisted job, outbox and usage totals',
    labelNames: ['measure'] as const,
    registers: [this.registry],
  });
}

// Listen separately from public application traffic. Concurrent scrapes and
// readiness probes share the same bounded checks.
export function operations(metrics: Metrics, checks: Checks) {
  const server = Fastify({
    requestTimeout: 5000,
    connectionTimeout: 6000,
    forceCloseConnections: 'idle',
  });
  let checking: Promise<boolean> | undefined;
  async function probe() {
    const results = await Promise.all(
      Object.entries(checks).map(async ([dependency, check]) => {
        let healthy = false;
        try {
          await Promise.race([
            check(),
            delay(3000, undefined, { ref: false }).then(() => {
              throw new Error('Probe timeout');
            }),
          ]);
          healthy = true;
        } catch {
          /* The endpoint exposes only a binary result. */
        }
        metrics.up.set({ dependency }, Number(healthy));
        return healthy;
      }),
    );
    return results.every(Boolean);
  }
  const ready = () =>
    (checking ??= probe().finally(() => {
      checking = undefined;
    }));
  server.addHook('onRequest', async (_, reply) => {
    reply.header('cache-control', 'no-store');
  });
  server.get('/health/live', async () => ({ status: 'ok' }));
  server.get('/health/ready', async (_, reply) =>
    (await ready()) ? { status: 'ready' } : reply.code(503).send({ status: 'unavailable' }),
  );
  server.get('/metrics', async (_, reply) => {
    await ready();
    return reply.type(metrics.registry.contentType).send(await metrics.registry.metrics());
  });
  return server;
}
