import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { apiConfig } from '../apps/api/src/config.js';
import { createServer } from '../apps/api/src/server.js';
import { database } from '../packages/db/dist/index.js';

type Cleanup = { after: (callback: () => void | Promise<void>) => void };
export function isolatedCompose(t: Cleanup, profile?: 'messaging' | 'temporal') {
  const project = 'seedext-test-' + randomUUID();
  function compose(...args: string[]) {
    return execFileSync(
      'docker',
      [
        'compose',
        '-p',
        project,
        '-f',
        'compose.test.yaml',
        ...(profile ? ['--profile', profile] : []),
        ...args,
      ],
      {
        encoding: 'utf8',
        timeout: 120000,
      },
    ).trim();
  }
  t.after(() => {
    compose('down', '--volumes');
  });
  compose('up', '--wait', '--wait-timeout', '90', ...(profile === 'temporal' ? ['temporal'] : []));
  return compose;
}

export async function testStack(t: Cleanup, profile?: 'messaging') {
  const compose = isolatedCompose(t, profile);
  const address = compose('port', 'postgres', '5432');
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const url = 'postgresql://seedext_test:isolated-test@' + address + '/seedext_test';
  const db = database(url);
  const server = await createServer(
    apiConfig({ APP_MODE: 'demo', DATABASE_URL: url, LOG_LEVEL: 'silent' }),
  );
  t.after(async () => {
    await server.close();
    await db.$disconnect();
  });
  const base = await server.listen({ host: '127.0.0.1', port: 0 });
  function cli(command: string) {
    return execFileSync(process.execPath, ['packages/db/dist/cli.js', command], {
      env: { ...process.env, DATABASE_URL: url, DATABASE_URL_FILE: undefined },
      encoding: 'utf8',
      timeout: 100000,
    }).trim();
  }
  return { compose, db, base, cli, url };
}
