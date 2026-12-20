import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  ActivityFailure,
  Client,
  Connection,
  WorkflowExecutionAlreadyStartedError,
  WorkflowFailedError,
} from '@temporalio/client';
import { isolatedCompose } from '../../../tests/stack.js';
import { probe } from '../src/temporal/activities.js';
import { checkTemporal } from '../src/temporal/check.js';
import { createWorker, installRuntime } from '../src/temporal/runtime.js';
import type { probeWorkflow } from '../src/temporal/workflows.js';

test('isolated Temporal runtime', { timeout: 180000 }, async (t) => {
  const compose = isolatedCompose(t, 'temporal');
  const address = () => {
    const endpoint = compose('port', 'temporal', '7233');
    assert.match(endpoint, /^127\.0\.0\.1:\d+$/);
    return endpoint;
  };
  const config = {
    TEMPORAL_ADDRESS: address(),
    TEMPORAL_NAMESPACE: 'default',
    TEMPORAL_TASK_QUEUE: 'probe-' + randomUUID(),
  };
  await checkTemporal(config);
  installRuntime((level) => t.diagnostic('Temporal SDK ' + level));
  async function connect() {
    const connection = await Connection.connect({
      address: config.TEMPORAL_ADDRESS,
      connectTimeout: 5000,
    });
    return new Client({ connection, namespace: config.TEMPORAL_NAMESPACE });
  }
  let client = await connect();
  const workflowId = (id: string) => 'probe:' + id;
  const start = (id: string) =>
    client.workflow.start<typeof probeWorkflow>('probeWorkflow', {
      args: [id],
      taskQueue: config.TEMPORAL_TASK_QUEUE,
      workflowId: workflowId(id),
      workflowIdConflictPolicy: 'FAIL',
      workflowIdReusePolicy: 'REJECT_DUPLICATE',
      workflowExecutionTimeout: '75s',
    });
  async function launch(activity = probe) {
    const { worker, connection } = await createWorker(config, { probe: activity });
    const running = worker.run();
    return async () => {
      if (worker.getState() === 'RUNNING') worker.shutdown();
      try {
        await running;
      } finally {
        await connection.close();
      }
    };
  }
  const transient = randomUUID();
  const exhausted = randomUUID();
  const timeout = randomUUID();
  const recovery = randomUUID();
  const attempts = new Map<string, number[]>();
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let release!: () => void;
  const draining = new Promise<void>((resolve) => {
    release = resolve;
  });
  let stop: (() => Promise<void>) | undefined;
  try {
    stop = await launch(async (id) => {
      const result = await probe(id);
      attempts.set(id, [...(attempts.get(id) ?? []), result.attempt]);
      if (id === recovery) {
        entered();
        await draining;
        throw new Error('retry on replacement worker');
      }
      if (id === exhausted || (id === transient && result.attempt === 1))
        throw new Error('test failure');
      // Deliberately exceed start-to-close. The server must discard this late success.
      if (id === timeout && result.attempt === 1) await delay(4500);
      return result;
    });

    await t.test('completes and refuses reuse of a completed ID', async () => {
      const id = randomUUID();
      const handle = await start(id);
      assert.deepEqual(await handle.result(), { id, attempt: 1 });
      await assert.rejects(start(id), WorkflowExecutionAlreadyStartedError);
      assert.deepEqual(attempts.get(id), [1]);
    });
    await t.test('Temporal retries a transient Activity failure', async () => {
      assert.deepEqual(await (await start(transient)).result(), { id: transient, attempt: 2 });
      assert.deepEqual(attempts.get(transient), [1, 2]);
    });
    await t.test('a persistent Activity failure stops after three attempts', async () => {
      const handle = await start(exhausted);
      await assert.rejects(
        handle.result(),
        (error) => error instanceof WorkflowFailedError && error.cause instanceof ActivityFailure,
      );
      assert.deepEqual(attempts.get(exhausted), [1, 2, 3]);
      assert.equal((await handle.describe()).status.name, 'FAILED');
    });
    await t.test('start-to-close timeout retries and ignores the late result', async () => {
      assert.deepEqual(await (await start(timeout)).result(), { id: timeout, attempt: 2 });
      assert.deepEqual(attempts.get(timeout), [1, 2]);
    });

    const handle = await start(recovery);
    await t.test('rejects concurrent duplicate while the Activity is running', async () => {
      await Promise.race([
        started,
        delay(15000, undefined, { ref: false }).then(() => assert.fail('Activity did not start')),
      ]);
      await assert.rejects(start(recovery), WorkflowExecutionAlreadyStartedError);
      assert.deepEqual(attempts.get(recovery), [1]);
    });
    const stopping = stop();
    stop = undefined;
    release();
    await stopping;
    assert.equal((await handle.describe()).status.name, 'RUNNING');
    await client.connection.close();
    compose('stop', 'temporal');
    await assert.rejects(checkTemporal(config));
    compose('up', '--wait', '--wait-timeout', '60', 'temporal');
    config.TEMPORAL_ADDRESS = address();
    client = await connect();
    stop = await launch();
    await t.test('replacement worker resumes the same run after server restart', async () => {
      const resumed = client.workflow.getHandle(workflowId(recovery));
      assert.equal((await resumed.describe()).runId, handle.firstExecutionRunId);
      assert.deepEqual(await resumed.result(), { id: recovery, attempt: 2 });
      await assert.rejects(start(recovery), WorkflowExecutionAlreadyStartedError);
    });
  } finally {
    release();
    try {
      await stop?.();
    } finally {
      await client.connection.close();
    }
  }
});
