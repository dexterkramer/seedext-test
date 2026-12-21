import { fixtureIds } from './fixture-ids.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import type { TestProject } from 'vitest/node';
import { testStack } from './stack.js';

export default async function setup(project: TestProject) {
  const cleanup: (() => void | Promise<void>)[] = [];
  async function close() {
    const errors: unknown[] = [];
    for (const fn of cleanup.reverse()) {
      try {
        await fn();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, 'Web stack teardown failed');
  }
  try {
    const { url, base, compose, cli } = await testStack(
      { after: (fn) => cleanup.push(fn) },
      'messaging',
    );
    cli('migrate');
    cli('import');
    const uuid = fixtureIds(compose);
    project.provide('ids', {
      week: uuid('m-001'),
      bilingual: uuid('m-006'),
      owner: uuid('u-102'),
      recipient: uuid('u-101'),
      foreign: uuid('u-201'),
    });
    function endpoint(service: string, port: string) {
      const address = compose('port', service, port);
      assert.match(address, /^127\.0\.0\.1:\d+$/);
      return address;
    }
    const worker = spawn(process.execPath, ['--import', 'tsx', 'apps/worker/src/index.ts'], {
      env: {
        SystemRoot: process.env.SystemRoot,
        PATH: process.env.PATH,
        DATABASE_URL: url,
        RABBITMQ_URL: 'amqp://seedext_test:isolated-test@' + endpoint('rabbitmq', '5672'),
        TEMPORAL_ADDRESS: endpoint('temporal', '7233'),
        TEMPORAL_NAMESPACE: 'default',
        TEMPORAL_TASK_QUEUE: 'web-' + randomUUID(),
        SIMULATOR_MODE: 'fail-first-generation',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    cleanup.push(async () => {
      if (worker.exitCode === null && worker.signalCode === null) {
        const closed = once(worker, 'close', { signal: AbortSignal.timeout(15000) });
        worker.kill();
        await closed;
      }
    });
    const lines = createInterface({ input: worker.stdout });
    const ready = await once(lines, 'line', { signal: AbortSignal.timeout(30000) });
    assert.equal(JSON.parse(ready[0]).event, 'worker.ready');
    project.provide('apiBase', base);
    return close;
  } catch (error) {
    await close();
    throw error;
  }
}
