import { fixtureIds } from './fixture-ids.js';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  enqueueExtraction,
  eventType,
  type ExtractionRequested,
} from '../packages/db/dist/index.js';
import { initiationId, openBroker, publish } from '../apps/worker/src/messaging/broker.js';
import { consume } from '../apps/worker/src/messaging/consume.js';
import { dispatchNext } from '../apps/worker/src/messaging/dispatch.js';
import { testStack } from './stack.js';

async function eventually(condition: () => Promise<boolean>, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await delay(50);
  }
  assert.fail('Timed out waiting for messaging state');
}

test('PostgreSQL outbox to RabbitMQ and stub starter', async (t) => {
  const { compose, db, cli, base, url } = await testStack(t, 'messaging');
  await t.test('fresh broker volume has a cookie readable by the service account', () => {
    compose(
      'exec',
      '-T',
      '--user',
      'rabbitmq',
      'rabbitmq',
      'test',
      '-r',
      '/var/lib/rabbitmq/.erlang.cookie',
    );
  });
  cli('migrate');
  cli('import');
  const uuid = fixtureIds(compose);
  function endpoint() {
    const address = compose('port', 'rabbitmq', '5672');
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    return 'amqp://seedext_test:isolated-test@' + address;
  }
  let amqp = endpoint();
  function restart() {
    compose('up', '--wait', '--wait-timeout', '90', 'rabbitmq');
    amqp = endpoint();
  }
  const worker = ['--import', 'tsx', 'apps/worker/src/index.ts'];
  const temporal = compose('port', 'temporal', '7233');
  assert.match(temporal, /^127\.0\.0\.1:\d+$/);
  const taskQueue = 'test-' + randomUUID();
  const env = () => ({
    SystemRoot: process.env.SystemRoot,
    PATH: process.env.PATH,
    DATABASE_URL: url,
    RABBITMQ_URL: amqp,
    TEMPORAL_ADDRESS: temporal,
    TEMPORAL_NAMESPACE: 'default',
    TEMPORAL_TASK_QUEUE: taskQueue,
  });
  const check = (namespace = 'default') =>
    spawnSync(process.execPath, [...worker, '--check'], {
      env: { ...env(), TEMPORAL_NAMESPACE: namespace },
      timeout: 15000,
      encoding: 'utf8',
    });

  await t.test('worker readiness rejects an unknown Temporal namespace safely', () => {
    const result = check('absent-' + randomUUID());
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), 'Worker configuration or connectivity check failed');
    assert.equal(result.stdout, '');
  });

  const meeting = await db.meeting.findUniqueOrThrow({ where: { id: uuid('m-001') } });
  const runId = randomUUID();
  const event = { runId, generation: 1, correlationId: randomUUID() };
  const run = {
    id: runId,
    workflowId: initiationId(event),
    organizationId: meeting.organizationId,
    meetingId: meeting.id,
    requesterId: meeting.ownerId,
    transcriptHash: meeting.transcriptHash,
    model: 'fixture',
    promptVersion: '1',
    configVersion: '1',
    budget: {},
  };
  const row = () => db.outboxMessage.findFirstOrThrow({ where: event });
  const queue = 'test.' + randomUUID();
  const connect = () => openBroker(amqp, queue);
  await t.test('run and event commit together, with one event per generation', async () => {
    await assert.rejects(
      db.$transaction(async (tx) => {
        await tx.extractionRun.create({ data: run });
        await enqueueExtraction(tx, event);
        throw new Error('rollback');
      }),
      /rollback/,
    );
    assert.equal(await db.extractionRun.count(), 0);
    assert.equal(await db.outboxMessage.count(), 0);
    await db.$transaction(async (tx) => {
      await tx.extractionRun.create({ data: run });
      await enqueueExtraction(tx, event);
    });
    await assert.rejects(
      db.$transaction((tx) => enqueueExtraction(tx, event)),
      { code: 'P2002' },
    );
    assert.equal((await row()).publishedAt, null);
  });

  await t.test('unroutable and offline publications stay pending', async () => {
    const ready = check();
    assert.equal(ready.status, 0, ready.stderr);
    const log = JSON.parse(ready.stdout);
    assert.equal(log.event, 'worker.ready');
    assert.equal(log.mode, 'simulated');
    assert.equal(log.service, 'worker');
    const broker = await connect();
    try {
      await broker.channel.unbindQueue(queue, broker.exchange, eventType);
      await assert.rejects(
        dispatchNext(db, (e) => publish(broker, e)),
        /Publication not confirmed/,
      );
      assert.equal((await row()).publishedAt, null);
      assert.equal((await broker.channel.checkQueue(queue)).messageCount, 0);
    } finally {
      await broker.close();
    }
    compose('stop', 'rabbitmq');
    const offline = check();
    assert.equal(offline.status, 1);
    assert.equal(offline.stderr.trim(), 'Worker configuration or connectivity check failed');
    assert.equal((await fetch(base + '/health/ready')).status, 200);
    await assert.rejects(
      dispatchNext(db, async (e) => {
        const sender = await connect();
        try {
          await publish(sender, e);
        } finally {
          await sender.close();
        }
      }),
    );
    assert.equal((await row()).publishedAt, null);
    assert.equal((await row()).attempts, 2);
    restart();
  });

  await t.test(
    'confirmation precedes marking, interrupted update permits duplicate publication',
    async () => {
      const broker = await connect();
      try {
        await assert.rejects(
          dispatchNext(db, async (e) => {
            await publish(broker, e);
            throw new Error('interrupted after confirm');
          }),
          /interrupted after confirm/,
        );
        assert.equal((await row()).publishedAt, null);
        assert.equal((await broker.channel.checkQueue(queue)).messageCount, 1);
        const send = async (e: ExtractionRequested) => {
          await publish(broker, e);
          assert.equal((await row()).publishedAt, null);
        };
        assert.equal(await dispatchNext(db, send), true);
        assert.ok((await row()).publishedAt);
        assert.equal((await row()).attempts, 4);
        assert.equal(await dispatchNext(db, send), false);
      } finally {
        await broker.close();
      }
      compose('stop', 'rabbitmq');
      restart();
    },
  );

  await t.test(
    'persistent identifier-only deliveries survive restart, manual NACK and disconnect before ACK',
    async () => {
      const broker = await connect();
      const effects = new Set<string>();
      try {
        const { channel } = broker;
        assert.equal((await channel.checkQueue(queue)).messageCount, 2);
        const message = await channel.get(queue, { noAck: false });
        assert.ok(message);
        assert.deepEqual(JSON.parse(message.content.toString()), event);
        assert.equal(message.properties.deliveryMode, 2);
        assert.equal(message.properties.type, eventType);
        assert.equal(message.properties.messageId, initiationId(event));
        assert.equal(message.properties.correlationId, event.correlationId);
        channel.nack(message, false, true);
        await consume(broker, db, async (id, _, signal) => {
          effects.add(id);
          await new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), { once: true }),
          );
        });
        await eventually(
          async () => effects.size === 1 && (await channel.checkQueue(queue)).messageCount === 1,
        );
      } finally {
        await broker.close();
      }
      const retry = await connect();
      try {
        const { channel } = retry;
        assert.equal((await channel.checkQueue(queue)).messageCount, 2);
        const redelivery = await channel.get(queue, { noAck: false });
        assert.ok(redelivery && redelivery.fields.redelivered);
        channel.nack(redelivery, false, true);
        const calls: string[] = [];
        const { consumerTag } = await consume(retry, db, async (id) => {
          calls.push(id);
          if (calls.length === 1) throw new Error('temporary');
          effects.add(id);
        });
        await eventually(async () => calls.length === 3);
        await channel.cancel(consumerTag);
        assert.deepEqual(calls, Array(3).fill(initiationId(event)));
        assert.deepEqual([...effects], [initiationId(event)]);
      } finally {
        await retry.close();
      }
      const probe = await connect();
      try {
        assert.equal((await probe.channel.checkQueue(queue)).messageCount, 0);
        assert.equal((await probe.channel.checkQueue(probe.dead)).messageCount, 0);
      } finally {
        await probe.close();
      }
    },
  );

  await t.test(
    'invalid contracts and unmatched identifiers bypass starter, exhausted retries dead-letter',
    async () => {
      const broker = await connect();
      const { channel, dead } = broker;
      try {
        let calls = 0;
        await consume(broker, db, async () => {
          calls++;
          throw new Error('unavailable');
        });
        for (const [body, correlationId] of [
          ['{', event.correlationId],
          [JSON.stringify({ ...event, extra: true }), event.correlationId],
          [JSON.stringify(event), randomUUID()],
        ] as const) {
          channel.publish(broker.exchange, eventType, Buffer.from(body), {
            type: eventType,
            contentType: 'application/json',
            messageId: initiationId(event),
            correlationId,
          });
        }
        await channel.waitForConfirms();
        await publish(broker, { ...event, runId: randomUUID() });
        await publish(broker, { ...event, generation: 2 });
        await eventually(async () => (await channel.checkQueue(dead)).messageCount === 5);
        assert.equal(calls, 0);
        await publish(broker, event);
        await eventually(async () => (await channel.checkQueue(dead)).messageCount === 6);
        assert.equal(calls, 3);
        const rejected = await channel.get(dead, { noAck: false });
        assert.ok(rejected);
        assert.equal(rejected.properties.headers?.['x-death']?.[0]?.reason, 'rejected');
        channel.ack(rejected);
      } finally {
        await broker.close();
      }
    },
  );

  await t.test('a timed-out starter is aborted and retried with the same identity', async () => {
    const broker = await connect();
    try {
      const attempts: string[] = [];
      let interrupted = false;
      await consume(broker, db, async (id, _, signal) => {
        attempts.push(id);
        if (attempts.length === 1) {
          signal.addEventListener(
            'abort',
            () => {
              interrupted = true;
            },
            { once: true },
          );
          await new Promise<never>(() => {});
        }
      });
      await publish(broker, event);
      await eventually(async () => attempts.length === 2);
      assert.equal(interrupted, true);
      assert.deepEqual(attempts, [initiationId(event), initiationId(event)]);
    } finally {
      await broker.close();
    }
  });

  await t.test(
    'running dispatcher publishes the next generation on the default queue',
    async () => {
      const next = { ...event, generation: 2, correlationId: randomUUID() };
      await db.$transaction(async (tx) => {
        await tx.extractionRun.update({
          where: { id: run.id },
          data: { generation: 2, workflowId: initiationId(next) },
        });
        await enqueueExtraction(tx, next);
      });
      const broker = await openBroker(amqp);
      // Observe the default exchange independently of the live consumer.
      const copy = await broker.channel.assertQueue('', { exclusive: true });
      await broker.channel.bindQueue(copy.queue, broker.exchange, eventType);
      // Separate cold Temporal bundle startup from the publication deadline.
      const probe = createServer().listen(0, '127.0.0.1');
      await once(probe, 'listening');
      const address = probe.address();
      assert.ok(address && typeof address !== 'string');
      probe.close();
      await once(probe, 'close');
      const child = spawn(process.execPath, worker, {
        env: { ...env(), OPS_PORT: String(address.port) },
        stdio: 'ignore',
      });
      try {
        await eventually(async () => {
          assert.equal(child.exitCode, null, 'worker exited during startup');
          const response = await fetch('http://127.0.0.1:' + address.port + '/health/ready', {
            signal: AbortSignal.timeout(4000),
          }).catch(() => undefined);
          return response?.ok === true;
        }, 45000);
        await eventually(
          async () => !!(await db.outboxMessage.findFirstOrThrow({ where: next })).publishedAt,
        );
        const message = await broker.channel.get(copy.queue, { noAck: false });
        assert.ok(message);
        assert.deepEqual(JSON.parse(message.content.toString()), next);
        broker.channel.ack(message);
      } finally {
        child.kill();
        await broker.close();
      }
    },
  );
});
