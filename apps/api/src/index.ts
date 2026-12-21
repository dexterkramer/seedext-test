import type { FastifyInstance } from 'fastify';
import { operationsAddress } from '@seedext/config';
import { applicationName } from '@seedext/contracts';
import { apiConfig } from './config.js';
import { createServer } from './server.js';

try {
  const config = apiConfig(process.env);
  const server = await createServer(config);
  const stop = async () => {
    server.log.info({ event: 'api.stopping' });
    await server.close();
  };
  try {
    await server
      .getDecorator<FastifyInstance>('operations')
      .listen(operationsAddress(process.env, 'api'));
    await server.listen({ host: config.API_HOST, port: config.API_PORT });
  } catch (error) {
    await stop();
    throw error;
  }
  for (const name of ['SIGINT', 'SIGTERM'] as const)
    process.once(name, () => {
      void stop().catch(() => {
        process.exitCode = 1;
      });
    });
  server.log.info({ event: 'listening', service: applicationName.enum.api, port: config.API_PORT });
} catch (error) {
  console.error(
    error instanceof Error && error.message.startsWith('Invalid settings:')
      ? error.message
      : 'API startup failed',
  );
  process.exitCode = 1;
}
