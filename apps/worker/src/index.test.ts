import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('worker entry point fails closed without a broker URL', { timeout: 20000 }, () => {
  const entry = fileURLToPath(new URL('./index.ts', import.meta.url));
  const output = spawnSync(process.execPath, ['--import', 'tsx', entry, '--check'], {
    encoding: 'utf8',
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      DATABASE_URL: 'postgresql://canary/test',
      TEMPORAL_ADDRESS: 'localhost:7233',
      TEMPORAL_NAMESPACE: 'default',
      TEMPORAL_TASK_QUEUE: 'test',
    },
    timeout: 15000,
  });
  expect(output.error).toBeUndefined();
  expect(output.status).toBe(1);
  expect(output.stderr.trim()).toBe('Worker configuration or connectivity check failed');
  expect(output.stdout).toBe('');
});
