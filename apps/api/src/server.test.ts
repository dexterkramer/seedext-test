import { expect, test } from 'vitest';
import { createServer } from './server.js';

test('Fastify answers over loopback without exposing application routes', async () => {
  const server = createServer();
  try {
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    const response = await fetch(address + '/unknown', { signal: AbortSignal.timeout(3000) });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ statusCode: 404 });
  } finally {
    await server.close();
  }
});
