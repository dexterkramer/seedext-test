import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { apiConfig } from './config.js';

test('demo API requires no infrastructure credentials and drops unrelated settings', () => {
  const config = apiConfig({
    APP_MODE: 'demo',
    NODE_ENV: 'production',
    API_PORT: '4000',
    LLM_API_KEY: 'private',
  });
  expect(config).toEqual({
    APP_MODE: 'demo',
    API_PORT: 4000,
    API_HOST: '127.0.0.1',
    API_RATE_LIMIT: 120,
    LOG_LEVEL: 'info',
  });
  expect(Object.isFrozen(config)).toBe(true);
});

test.each([
  { APP_MODE: undefined },
  { APP_MODE: 'private' },
  { API_PORT: '65536' },
  { API_PORT: '1.2' },
  { API_HOST: 'private' },
  { API_RATE_LIMIT: '0' },
  { LOG_LEVEL: 'private' },
])('rejects invalid API settings without values %#', (env) => {
  const parse = () => apiConfig({ APP_MODE: 'demo', ...env });
  expect(parse).toThrow(/^Invalid settings: [A-Z_]+$/);
});

test('API process fails closed outside demo mode', () => {
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', fileURLToPath(new URL('./index.ts', import.meta.url))],
    {
      encoding: 'utf8',
      timeout: 8000,
      env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, APP_MODE: 'private' },
    },
  );
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr.trim()).toBe('Invalid settings: APP_MODE');
}, 10000);
