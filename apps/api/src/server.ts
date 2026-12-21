import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from '@trpc/server/adapters/fastify';
import { createLogger } from '@seedext/observability';
import { database } from '@seedext/db';
import type { ApiConfig } from './config.js';
import { router } from './router.js';
import { resolveViewer } from './auth/demo.js';

export async function createServer(config: ApiConfig, logger = createLogger(config.LOG_LEVEL)) {
  const server = Fastify({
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
    request.log.info({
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
  server.get('/health/live', async () => ({ status: 'ok' }));
  const db = database(config.DATABASE_URL);
  server.addHook('onClose', async () => {
    await db.$disconnect();
  });
  server.get('/health/ready', async (_request, reply) => {
    try {
      await db.organization.findFirst({ select: { id: true } });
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
        mode: config.EXTRACTOR_MODE ?? 'simulated',
        db,
        resolveViewer: () => resolveViewer(db, req.headers['x-demo-user-id']),
      }),
    },
  });
  return server;
}
