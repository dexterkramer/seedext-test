import { expect, test } from 'vitest';
import { createServer } from './server.js';
import { apiConfig } from './config.js';

test('Fastify answers over loopback without exposing application routes', async () => {
  const server = await createServer(
    apiConfig({
      APP_MODE: 'demo',
      DATABASE_URL: 'postgresql://localhost/api_test',
      LOG_LEVEL: 'silent',
    }),
  );
  try {
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    const response = await fetch(address + '/unknown', { signal: AbortSignal.timeout(3000) });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ statusCode: 404 });
  } finally {
    await server.close();
  }
});
