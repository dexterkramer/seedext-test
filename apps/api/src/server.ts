import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyRequest } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from '@trpc/server/adapters/fastify';
import { createLogger, Metrics, operations } from '@seedext/observability';
import { database } from '@seedext/db';
import type { ApiConfig } from './config.js';
import { router } from './router.js';
import { resolveViewer } from './auth/demo.js';

export async function createServer(config: ApiConfig, logger = createLogger(config.LOG_LEVEL)) {
  const metrics = new Metrics();
  const server = Fastify({
    forceCloseConnections: 'idle',
    loggerInstance: logger,
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    bodyLimit: 65536,
    requestTimeout: 10000,
    connectionTimeout: 15000,
  });
  server.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
    reply.header('cache-control', 'private, no-store');
  });
  server.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url;
    const operation = route?.startsWith('/trpc/')
      ? 'trpc'
      : route === '/health/live' || route === '/health/ready'
        ? route
        : 'unknown';
    metrics.duration.observe(
      { layer: 'http', operation, outcome: String(reply.statusCode) },
      reply.elapsedTime / 1000,
    );
    request.log.info({
      operation,
      event: 'http.response',
      status: reply.statusCode,
      durationMs: reply.elapsedTime,
    });
  });
  server.setNotFoundHandler((_request, reply) => reply.code(404).send({ statusCode: 404 }));
  server.setErrorHandler((error, _request, reply) => {
    const status = error instanceof Error && 'statusCode' in error ? error.statusCode : undefined;
    const code = typeof status === 'number' && status >= 400 && status < 500 ? status : 500;
    reply.code(code).send({ statusCode: code });
  });
  await server.register(helmet);
  await server.register(rateLimit, { max: config.API_RATE_LIMIT, timeWindow: '1 minute' });
  const identity = new WeakMap<FastifyRequest, string>();
  function limit(max: number) {
    return server.createRateLimit({
      max,
      timeWindow: '1 minute',
      keyGenerator: (req) => identity.get(req)!,
    });
  }
  const limits = { search: limit(60), extraction: limit(12) };
  server.get('/health/live', async () => ({ status: 'ok' }));
  const db = database(config.DATABASE_URL);
  const postgres = () => db.organization.findFirst({ select: { id: true } });
  const ops = operations(metrics, { postgres });
  server.addHook('onClose', async () => {
    await ops.close();
    await db.$disconnect();
  });
  server.get('/health/ready', async (_request, reply) => {
    try {
      await postgres();
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
  await server.register(fastifyTRPCPlugin, {
    prefix: '/trpc',
    trpcOptions: {
      router,
      allowBatching: false,
      createContext: ({ req }: CreateFastifyContextOptions) => ({
        requestId: req.id,
        metrics,
        log: req.log,
        allow: async (operation: keyof typeof limits, userId: string) => {
          identity.set(req, userId);
          const result = await limits[operation](req);
          return result.isAllowed || !result.isExceeded;
        },
        mode: config.EXTRACTOR_MODE ?? 'simulated',
        db,
        resolveViewer: () => resolveViewer(db, req.headers['x-demo-user-id']),
      }),
    },
  });
  server.decorate('operations', ops);
  return server;
}
