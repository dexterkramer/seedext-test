import { expect, test } from 'vitest';
import { createLogger } from '@seedext/observability';
import { apiConfig } from './config.js';
import { createServer } from './server.js';

test('redacts private fields including nested HTTP headers', () => {
  let output = '';
  const logger = createLogger('info', {
    write(line) {
      output += line;
    },
  });
  logger.info({
    event: 'safe',
    req: { headers: { authorization: 'canary', cookie: 'canary' }, body: 'canary' },
    password: 'canary',
    token: 'canary',
    config: { key: 'canary' },
    err: new Error('canary'),
    prompt: 'canary',
    secrets: {
      providerError: 'canary',
      input: 'canary',
      messages: ['canary'],
      rawOutput: 'canary',
      credentials: 'canary',
    },
    LLM_API_KEY: 'canary',
    DATABASE_URL: 'canary',
    RABBITMQ_URL: 'canary',
  });
  expect(JSON.parse(output).event).toBe('safe');
  expect(output).not.toContain('canary');
});

test('real HTTP health, typed ping, safe errors and per-IP limits', async () => {
  let logs = '';
  const logger = createLogger('info', {
    write(line) {
      logs += line;
    },
  });
  const server = await createServer(
    apiConfig({
      APP_MODE: 'demo',
      DATABASE_URL: 'postgresql://localhost/api_test',
      API_RATE_LIMIT: '4',
    }),
    logger,
  );
  try {
    const base = await server.listen({ host: '127.0.0.1', port: 0 });
    const get = (path: string) =>
      fetch(base + path, {
        headers: {
          authorization: 'canary',
          cookie: 'canary',
          'x-request-id': 'canary',
          origin: 'https://example.invalid',
        },
        signal: AbortSignal.timeout(3000),
      });
    const live = await get('/health/live');
    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ status: 'ok' });
    expect(live.headers.get('x-content-type-options')).toBe('nosniff');
    expect(live.headers.get('content-security-policy')).toBeTruthy();
    expect(live.headers.has('access-control-allow-origin')).toBe(false);
    const ping = await get(
      '/trpc/ping?input=' + encodeURIComponent(JSON.stringify({ message: 'ping' })),
    );
    const id = ping.headers.get('x-request-id');
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    expect(id).not.toEqual(live.headers.get('x-request-id'));
    expect(ping.status).toBe(200);
    expect(await ping.json()).toEqual({ result: { data: { message: 'pong', requestId: id } } });
    const invalid = await get(
      '/trpc/ping?input=' + encodeURIComponent(JSON.stringify({ canary: 'canary' })),
    );
    expect(invalid.status).toBe(400);
    const body = await invalid.text();
    expect(JSON.parse(body)).toMatchObject({
      error: { message: 'BAD_REQUEST', data: { requestId: invalid.headers.get('x-request-id') } },
    });
    expect(body).not.toMatch(/canary|stack/);
    const missing = await get('/trpc/canary');
    expect(missing.status).toBe(404);
    expect(await missing.text()).not.toContain('canary');
    const limited = await get('/health/live');
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    expect(logs).toContain(id);
    expect(logs).not.toContain('canary');
  } finally {
    await server.close();
  }
});
