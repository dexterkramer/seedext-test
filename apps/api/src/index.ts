import { applicationName } from '@seedext/contracts';
import { apiConfig } from './config.js';
import { createServer } from './server.js';

try {
  const config = apiConfig(process.env);
  const server = await createServer(config);
  await server.listen({ host: config.API_HOST, port: config.API_PORT });
  server.log.info({ event: 'listening', service: applicationName.enum.api, port: config.API_PORT });
} catch (error) {
  console.error(
    error instanceof Error && error.message.startsWith('Invalid settings:')
      ? error.message
      : 'API startup failed',
  );
  process.exitCode = 1;
}
