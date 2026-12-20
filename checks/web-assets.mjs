import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import process from 'node:process';

test('production web assets exclude private variables and source maps', () => {
  const marker = 'm02-private-canary';
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
    cwd: 'apps/web',
    timeout: 60000,
    stdio: 'ignore',
    env: {
      ...process.env,
      VITE_API_PATH: '/trpc',
      LLM_API_KEY: marker,
      DATABASE_URL: marker,
      RABBITMQ_URL: marker,
      TEMPORAL_ADDRESS: marker,
      VITE_UNUSED: marker,
    },
  });
  const files = readdirSync('apps/web/dist', { recursive: true, withFileTypes: true }).filter(
    (file) => file.isFile(),
  );
  assert.ok(files.some((file) => file.name.endsWith('.js')));
  for (const file of files) {
    assert.ok(!file.name.endsWith('.map'));
    const bytes = readFileSync(file.parentPath + '/' + file.name);
    assert.ok(!bytes.includes(marker) && !bytes.includes('sourceMappingURL=data:'));
    for (const serverOnly of ['PrismaClient', '@prisma/client', 'DATABASE_URL', '@temporalio/']) {
      assert.ok(
        !bytes.includes(serverOnly),
        'Server dependency or configuration in browser bundle',
      );
    }
  }
});
