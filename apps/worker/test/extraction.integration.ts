import { fixtureIds } from '../../../tests/fixture-ids.js';
import { Metrics } from '@seedext/observability';
import { collectJobs } from '../src/operations.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, Connection, WorkflowFailedError } from '@temporalio/client';
import {
  extractionDetails,
  privateMeeting,
  sharedMeeting,
  runStatus,
  revision,
  reviewItem,
} from '@seedext/contracts';
import { simulatorBudget, initiationId, type ExtractionRequested } from '@seedext/db';
import type { MeetingExtractor } from '../src/extraction/pipeline.js';
import { simulator } from '../src/extraction/simulator.js';
import { createServer } from '../../api/src/server.js';
import { apiConfig } from '../../api/src/config.js';
import { testStack } from '../../../tests/stack.js';
import { http } from '../../../tests/http.js';
import { openBroker, publish } from '../src/messaging/broker.js';
import { consume } from '../src/messaging/consume.js';
import { dispatchNext } from '../src/messaging/dispatch.js';
import { createWorker, installRuntime } from '../src/temporal/runtime.js';
import { workflowStarter } from '../src/temporal/starter.js';
import { extractionActivities, failRun, type SimulatorMode } from '../src/extraction/activities.js';

async function until(condition: () => Promise<boolean>) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await delay(500);
  }
  assert.fail('Timed out waiting for extraction state');
}

test(
  'authorized HTTP through PostgreSQL, RabbitMQ and Temporal back to HTTP',
  { timeout: 240000 },
  async (t) => {
    const { db, base, compose, cli, url } = await testStack(t, 'messaging');
    cli('migrate');
    cli('import');
    const uuid = fixtureIds(compose);
    const request = http(base);
    const meeting = { meetingId: uuid('m-001') };
    const owner = uuid('u-102'),
      participant = uuid('u-103'),
      recipient = uuid('u-101');
    const status = async () =>
      runStatus.parse(await http(base)('extraction.status', participant, meeting));
    const detail = async () =>
      privateMeeting.parse(await http(base)('meetings.get', owner, meeting));
    const begin = async () => runStatus.parse(await request('extraction.request', owner, meeting));
    const endpoint = (service: string, port: string) => {
      const value = compose('port', service, port);
      assert.match(value, /^127\.0\.0\.1:\d+$/);
      return value;
    };
    const brokerUrl = () => 'amqp://seedext_test:isolated-test@' + endpoint('rabbitmq', '5672');
    const queue = 'extract.' + randomUUID();
    const config = {
      TEMPORAL_ADDRESS: endpoint('temporal', '7233'),
      TEMPORAL_NAMESPACE: 'default',
      TEMPORAL_TASK_QUEUE: 'extract-' + randomUUID(),
    };
    installRuntime((level) => t.diagnostic('Temporal SDK ' + level));
    const connection = await Connection.connect({
      address: config.TEMPORAL_ADDRESS,
      connectTimeout: 5000,
    });
    const client = new Client({ connection });
    const start = workflowStarter(client, config.TEMPORAL_TASK_QUEUE);
    async function launch(mode: SimulatorMode, extractor?: MeetingExtractor) {
      const runtime = await createWorker(config, extractionActivities(db, mode, extractor));
      const running = runtime.worker.run();
      return async () => {
        runtime.worker.shutdown();
        try {
          await running;
        } finally {
          await runtime.connection.close();
        }
      };
    }
    let stop: (() => Promise<void>) | undefined;
    let broker = await openBroker(brokerUrl(), queue);
    try {
      await t.test(
        'reject unauthorized or malformed extraction and roll back failed enqueue',
        async () => {
          assert.equal(await request('extraction.status', owner, meeting), null);
          await request('extraction.request', undefined, meeting, 'UNAUTHORIZED');
          await request(
            'extraction.request',
            owner,
            { ...meeting, organizationId: 'forged' },
            'BAD_REQUEST',
          );
          await request('extraction.request', recipient, { meetingId: uuid('m-005') }, 'NOT_FOUND');
          await db.$executeRaw`ALTER TABLE "OutboxMessage" ADD CONSTRAINT reject_insert CHECK (false)`;
          try {
            await request('extraction.request', participant, meeting, 'INTERNAL_SERVER_ERROR');
          } finally {
            await db.$executeRaw`ALTER TABLE "OutboxMessage" DROP CONSTRAINT reject_insert`;
          }
          assert.equal(await db.extractionRun.count(), 0);
          assert.equal(await db.auditEvent.count(), 0);
          assert.equal(await db.outboxMessage.count(), 0);
        },
      );

      await broker.close();
      const offline = brokerUrl();
      compose('stop', 'rabbitmq');
      const before = Date.now();
      const [first, second] = await Promise.all([
        begin(),
        request('extraction.request', participant, meeting),
      ]);
      const elapsed = Date.now() - before;
      const retry = { ...meeting, runId: first.runId, generation: 1 };
      const id = initiationId(retry);
      const handle = client.workflow.getHandle(id);
      await t.test(
        'concurrent requests return the same committed pending run during broker outage',
        async () => {
          assert.ok(elapsed < 3000, 'request took ' + elapsed + 'ms');
          t.diagnostic('two concurrent HTTP requests in ' + elapsed + 'ms');
          assert.deepEqual(first, second);
          assert.equal(first.state, 'PENDING');
          assert.equal(await db.extractionRun.count(), 1);
          assert.equal(
            await db.auditEvent.count({ where: { eventType: 'EXTRACTION_REQUESTED' } }),
            1,
          );
          assert.equal(await db.outboxMessage.count(), 1);
          await assert.rejects(
            dispatchNext(db, async (event) => {
              const sender = await openBroker(offline, queue);
              try {
                await publish(sender, event);
              } finally {
                await sender.close();
              }
            }),
          );
          assert.equal((await db.outboxMessage.findFirstOrThrow()).publishedAt, null);
          assert.deepEqual(await status(), first);
          await request('extraction.retry', owner, retry, 'CONFLICT');
          for (const [user, error] of [
            [recipient, 'FORBIDDEN'],
            [uuid('u-201'), 'NOT_FOUND'],
            [uuid('u-105'), 'NOT_FOUND'],
          ] as const) {
            await request('extraction.request', user, meeting, error);
            await request('extraction.status', user, { ...meeting, runId: first.runId }, error);
            await request('extraction.retry', user, retry, error);
            await request('extraction.details', user, retry, error);
          }
          await request(
            'extraction.status',
            owner,
            { meetingId: uuid('m-002'), runId: first.runId },
            'NOT_FOUND',
          );
        },
      );
      compose('up', '--wait', '--wait-timeout', '90', 'rabbitmq');
      const connect = () => openBroker(brokerUrl(), queue);
      broker = await connect();
      const send = () => dispatchNext(db, (event) => publish(broker, event));
      assert.equal(await send(), true);
      const row = await db.outboxMessage.findFirstOrThrow();
      assert.ok(row.publishedAt);
      const event: ExtractionRequested = {
        runId: first.runId,
        generation: 1,
        correlationId: row.correlationId,
      };
      await t.test('failed real initiation is not ACKed and disconnect redelivers', async () => {
        const bad = workflowStarter(
          new Client({ connection, namespace: 'missing-' + randomUUID() }),
          config.TEMPORAL_TASK_QUEUE,
        );
        let refused = false;
        await consume(broker, db, async (...args) => {
          try {
            await bad(...args);
          } catch (error) {
            refused = true;
            await broker.close();
            throw error;
          }
        });
        await until(async () => refused && broker.closed.aborted);
        broker = await connect();
        await until(async () => (await broker.channel.checkQueue(queue)).messageCount === 1);
        const message = await broker.channel.get(queue, { noAck: false });
        assert.ok(message && message.fields.redelivered);
        assert.deepEqual(JSON.parse(message.content.toString()), event);
        broker.channel.nack(message, false, true);
      });
      await t.test(
        'ACK follows acceptance, before any worker polls, including duplicate delivery',
        async () => {
          const accepted: string[] = [];
          await consume(broker, db, async (...args) => {
            await start(...args);
            accepted.push(args[0]);
          });
          await publish(broker, event);
          await until(async () => accepted.length === 2);
          assert.deepEqual(accepted, [id, id]);
          const workflow = await handle.describe();
          assert.equal(workflow.status.name, 'RUNNING');
          assert.deepEqual(workflow.memo, { runId: first.runId, generation: 1 });
          assert.equal((await status()).state, 'PENDING');
          await broker.close();
          broker = await connect();
          assert.equal((await broker.channel.checkQueue(queue)).messageCount, 0);
          assert.equal((await broker.channel.checkQueue(broker.dead)).messageCount, 0);
          await assert.rejects(
            workflowStarter(client, 'wrong-queue')(id, event, AbortSignal.timeout(5000)),
            /identity mismatch/,
          );
        },
      );
      const listen = () => consume(broker, db, start, (e) => failRun(db, e, 'START_FAILED'));
      await listen();
      stop = await launch('transient');
      await t.test(
        'processing is observable, activity retries and completion persists across fresh requests',
        async () => {
          await until(async () => (await status()).state === 'PROCESSING');
          assert.equal((await detail()).results.length, 0);
          await until(async () => (await status()).state === 'COMPLETED');
          await handle.result();
          const history = await handle.fetchHistory();
          const simulated = history.events?.find(
            (e) =>
              e.activityTaskScheduledEventAttributes?.activityType?.name === 'simulateExtraction',
          );
          assert.ok(simulated);
          const started = history.events?.find(
            (e) =>
              e.activityTaskStartedEventAttributes?.scheduledEventId?.toString() ===
              simulated.eventId?.toString(),
          );
          assert.equal(started?.activityTaskStartedEventAttributes?.attempt, 2);
          const result = await detail();
          assert.equal(result.results.length, 2);
          assert.equal((await status()).progress, 100);
          await request('extraction.details', undefined, retry, 'UNAUTHORIZED');
          await request(
            'extraction.details',
            owner,
            { ...retry, meetingId: uuid('m-002') },
            'NOT_FOUND',
          );
          await request('extraction.details', owner, { ...retry, generation: 2 }, 'NOT_FOUND');
          const stats = extractionDetails.parse(
            await request('extraction.details', participant, retry),
          );
          assert.partialDeepStrictEqual(stats, {
            mode: 'simulated',
            models: [],
            chunks: 1,
            actions: 1,
            decisions: 1,
          });
          assert.ok(stats.durationMs !== null && stats.usage && stats.usage.inputTokens > 0);
          for (const item of result.results) {
            assert.equal(item.reviewState, 'DRAFT');
            assert.deepEqual(item.sourceSegmentIds, [item.kind === 'ACTION' ? 's20' : 's6']);
            const revisions = revision
              .array()
              .parse(
                await request('items.revisions', participant, { ...meeting, itemId: item.id }),
              );
            assert.equal(revisions.length, 1);
            assert.deepEqual(revisions[0]?.snapshot, item);
          }
          assert.equal(
            sharedMeeting.parse(await request('meetings.get', recipient, meeting)).results.length,
            0,
          );
        },
      );
      await t.test(
        'duplicate completed event and repeated request preserve human edits',
        async () => {
          const item = (await detail()).results.find((x) => x.kind === 'ACTION');
          assert.ok(item);
          const changed = reviewItem.parse(
            await request('items.update', participant, {
              ...meeting,
              itemId: item.id,
              expectedVersion: 1,
              change: { type: 'edit', fields: { kind: 'ACTION', title: 'Human correction' } },
            }),
          );
          const previous = await handle.describe();
          await publish(broker, event);
          // A following invalid event cannot be consumed until the previous delivery settles (prefetch one).
          await publish(broker, { ...event, correlationId: randomUUID() });
          await until(async () => (await broker.channel.checkQueue(broker.dead)).messageCount >= 1);
          assert.equal((await broker.channel.checkQueue(broker.dead)).messageCount, 1);
          assert.equal((await handle.describe()).runId, previous.runId);
          assert.deepEqual(await begin(), await status());
          await request('extraction.retry', participant, retry, 'CONFLICT');
          const items = (await detail()).results;
          assert.equal(items.length, 2);
          assert.deepEqual(
            items.find((x) => x.id === item.id),
            changed,
          );
          assert.equal(await db.itemRevision.count(), 3);
          assert.equal(
            await db.auditEvent.count({ where: { eventType: 'EXTRACTION_COMPLETED' } }),
            1,
          );
        },
      );
      await t.test(
        'a completion audit failure rolls back drafts, evidence and revisions',
        async () => {
          const key = { meetingId: uuid('m-002') };
          await db.$executeRaw`ALTER TABLE "AuditEvent" ADD CONSTRAINT reject_completion CHECK ("eventType" <> 'EXTRACTION_COMPLETED') NOT VALID`;
          try {
            const run = runStatus.parse(await request('extraction.request', owner, key));
            assert.equal(await send(), true);
            await until(
              async () =>
                (await db.extractionRun.findUniqueOrThrow({ where: { id: run.runId } })).state ===
                'FAILED',
            );
            await assert.rejects(
              client.workflow.getHandle(initiationId(run)).result(),
              WorkflowFailedError,
            );
            const failed = runStatus.parse(await request('extraction.status', owner, key));
            assert.equal(failed.progress, 85);
            assert.equal(failed.errorCode, 'EXTRACTION_FAILED');
            assert.equal(await db.meetingItem.count({ where: key }), 0);
            assert.equal(await db.itemSource.count({ where: key }), 0);
            assert.equal(await db.itemRevision.count(), 3);
          } finally {
            await db.$executeRaw`ALTER TABLE "AuditEvent" DROP CONSTRAINT reject_completion`;
          }
        },
      );
      await stop();
      stop = undefined;
      stop = await launch('fail-first-generation');
      await t.test(
        'terminal failure is visible and only an explicit retry can advance generation',
        async () => {
          const other = { meetingId: uuid('m-003') };
          const failed = runStatus.parse(await request('extraction.request', owner, other));
          assert.equal(await send(), true);
          const firstWorkflow = client.workflow.getHandle(initiationId(failed));
          await until(
            async () =>
              runStatus.parse(await request('extraction.status', owner, other)).state === 'FAILED',
          );
          await assert.rejects(firstWorkflow.result(), WorkflowFailedError);
          const failure = runStatus.parse(await request('extraction.status', owner, other));
          assert.equal(failure.state, 'FAILED');
          assert.equal(failure.errorCode, 'EXTRACTION_FAILED');
          assert.deepEqual(await request('extraction.request', owner, other), failure);
          assert.equal(await db.meetingItem.count({ where: other }), 0);
          const input = { ...other, runId: failed.runId, generation: 1 };
          const next = runStatus.parse(await request('extraction.retry', owner, input));
          assert.equal(next.generation, 2);
          assert.equal(next.runId, failed.runId);
          await request('extraction.retry', owner, input, 'CONFLICT');
          assert.equal(await send(), true);
          await until(
            async () =>
              runStatus.parse(await request('extraction.status', owner, other)).state ===
              'COMPLETED',
          );
          await client.workflow.getHandle(initiationId(next)).result();
          assert.equal(
            runStatus.parse(await request('extraction.status', owner, other)).state,
            'COMPLETED',
          );
          assert.equal(await db.meetingItem.count({ where: other }), 2);
          assert.equal(await db.outboxMessage.count({ where: { runId: failed.runId } }), 2);
          assert.equal(
            await db.auditEvent.count({ where: { ...other, eventType: 'EXTRACTION_FAILED' } }),
            1,
          );
        },
      );
      await t.test(
        'exhausted initiation failure is dead-lettered and visible for explicit retry',
        async () => {
          await broker.close();
          broker = await connect();
          const invalid = workflowStarter(
            new Client({ connection, namespace: 'missing-' + randomUUID() }),
            config.TEMPORAL_TASK_QUEUE,
          );
          await consume(broker, db, invalid, (e) => failRun(db, e, 'START_FAILED'));
          const key = { meetingId: uuid('m-004') };
          const pending = runStatus.parse(await request('extraction.request', owner, key));
          const dead = async () => (await broker.channel.checkQueue(broker.dead)).messageCount;
          const before = await dead();
          assert.equal(await send(), true);
          await until(async () => (await dead()) === before + 1);
          const failed = runStatus.parse(await request('extraction.status', owner, key));
          assert.deepEqual(failed, { ...pending, state: 'FAILED', errorCode: 'START_FAILED' });
          assert.equal(await db.meetingItem.count({ where: key }), 0);
        },
      );
      await broker.close();
      broker = await connect();
      await listen();
      await stop();
      stop = undefined;
      const calls: number[] = [];
      let truncate = false;
      stop = await launch('success', {
        counter: simulator.counter,
        async extract(input) {
          calls.push(input.index);
          if (truncate) return { finish: 'length', output: { actions: [], decisions: [] } };
          if (input.index === 6 && calls.length === 7) throw new Error('injected interruption');
          return simulator.extract(input);
        },
      });
      await t.test(
        'a real Temporal retry reuses six validated chunks after a middle failure on m-004',
        async () => {
          const key = { meetingId: uuid('m-004') };
          const failed = runStatus.parse(await request('extraction.status', owner, key));
          const retry = runStatus.parse(
            await request('extraction.retry', owner, {
              ...key,
              runId: failed.runId,
              generation: failed.generation,
            }),
          );
          assert.equal(await send(), true);
          const runId = retry.runId;
          await until(
            async () =>
              (await db.extractionChunk.count({ where: { runId } })) === 6 && calls.length === 7,
          );
          assert.equal(await db.meetingItem.count({ where: { runId } }), 0);
          await until(
            async () =>
              runStatus.parse(await request('extraction.status', owner, key)).state === 'COMPLETED',
          );
          await client.workflow.getHandle(initiationId(retry)).result();
          const run = await db.extractionRun.findUniqueOrThrow({ where: { id: runId } });
          assert.deepEqual(calls, [0, 1, 2, 3, 4, 5, 6, 6, 7, 8, 9, 10, 11, 12, 13]);
          assert.equal(await db.extractionChunk.count({ where: { runId } }), 14);
          assert.partialDeepStrictEqual(run.usage, {
            calls: 15,
            retries: 1,
            cacheHits: 6,
            unsettled: 1,
            estimated: true,
          });
          const detail = privateMeeting.parse(await request('meetings.get', owner, key));
          assert.equal(detail.extractionMode, 'simulated');
          const stats = extractionDetails.parse(
            await request('extraction.details', owner, {
              ...key,
              runId,
              generation: retry.generation,
            }),
          );
          assert.partialDeepStrictEqual(stats, {
            chunks: 14,
            actions: 1,
            decisions: 0,
            usage: { calls: 15, retries: 1, cacheHits: 6, unsettled: 1, incomplete: true },
          });
          assert.deepEqual(
            detail.results.map((i) => i.sourceSegmentIds),
            [['s1141']],
          );
        },
      );
      await t.test(
        'truncation never becomes a cache hit and exhausted budgets stop automatic and explicit retries',
        async () => {
          truncate = true;
          const key = { meetingId: uuid('m-006') };
          const pending = runStatus.parse(await request('extraction.request', uuid('u-101'), key));
          const runId = pending.runId;
          await db.extractionRun.update({
            where: { id: runId },
            data: { budget: { ...simulatorBudget, maxLlmCalls: 1 } },
          });
          const before = calls.length;
          assert.equal(await send(), true);
          await until(
            async () =>
              runStatus.parse(await request('extraction.status', uuid('u-101'), key)).state ===
              'FAILED',
          );
          await assert.rejects(
            client.workflow.getHandle(initiationId(pending)).result(),
            WorkflowFailedError,
          );
          const failed = runStatus.parse(await request('extraction.status', uuid('u-101'), key));
          assert.equal(failed.errorCode, 'BUDGET_EXHAUSTED');
          const metrics = new Metrics();
          await collectJobs(db, metrics);
          const text = await metrics.registry.metrics();
          assert.ok(text.includes('measure="budget_exhausted"} 1'));
          assert.ok(text.includes('measure="cached_input_tokens"} 0'));
          assert.equal(calls.length - before, 1);
          assert.equal(await db.extractionChunk.count({ where: { runId } }), 0);
          assert.equal(await db.meetingItem.count({ where: { runId } }), 0);
          await request(
            'extraction.retry',
            uuid('u-101'),
            { ...key, runId, generation: pending.generation },
            'CONFLICT',
          );
        },
      );
      await stop();
      stop = undefined;
      const { openAIExtractor } = await import('../src/extraction/provider.js');
      let attempts = 0;
      const model = 'gpt-4.1-mini';
      const selected = { title: 'le', assignee: 'S1', dueDate: null, sources: [1] };
      let conflict = false;
      let rejection: 'credit_balance_exhausted' | 'rate_limit_exceeded' | undefined;
      const adapter = openAIExtractor(
        { LLM_API_KEY: 'fake', LLM_MODEL: model, LLM_PROMPT_CACHE: 'off' },
        async (_, init) => {
          attempts++;
          const body = JSON.parse(String(init?.body));
          assert.equal(body.model, model);
          assert.equal(body.prompt_cache_key, undefined);
          assert.equal(body.max_tokens, 1024);
          if (rejection) {
            const code = rejection;
            rejection = undefined;
            return Response.json(
              {
                error: {
                  code,
                  type: code === 'credit_balance_exhausted' ? 'insufficient_quota' : 'tokens',
                  message: 'private-provider-canary',
                },
              },
              { status: 429 },
            );
          }
          const facts = conflict
            ? { actions: [selected, { ...selected, assignee: null }], decisions: [] }
            : { actions: [], decisions: [{ title: 'Synthetic decision', sources: [1] }] };
          return Response.json({
            model,
            choices: [
              {
                index: 0,
                finish_reason: attempts === 1 ? 'length' : 'stop',
                message: { role: 'assistant', content: JSON.stringify(facts) },
              },
            ],
            usage: {
              prompt_tokens: 200,
              completion_tokens: 22,
              total_tokens: 222,
              prompt_tokens_details: { cached_tokens: 30 },
            },
          });
        },
      );
      let reviews = 0;
      const escalation = openAIExtractor(
        { LLM_API_KEY: 'fake', LLM_MODEL: 'gpt-4.1', LLM_PROMPT_CACHE: 'off' },
        async (_, init) => {
          reviews++;
          const body = JSON.parse(String(init?.body));
          assert.equal(body.model, 'gpt-4.1');
          const context = JSON.parse(body.messages[1].content);
          assert.equal(context.review, selected.title);
          assert.ok(context.turns.length <= 4);
          return Response.json({
            model: body.model,
            choices: [
              {
                index: 0,
                finish_reason: 'stop',
                message: {
                  role: 'assistant',
                  content: JSON.stringify({ actions: [selected], decisions: [] }),
                },
              },
            ],
          });
        },
      );
      stop = await launch('success', { ...adapter, escalation });
      await t.test('a provider worker cannot transmit a pending simulation', async () => {
        const key = { meetingId: uuid('m-005') };
        await request('extraction.request', uuid('u-105'), key);
        assert.equal(await send(), true);
        await until(
          async () =>
            runStatus.parse(await request('extraction.status', uuid('u-105'), key)).state ===
            'FAILED',
        );
        assert.equal(attempts, 0);
      });
      await t.test(
        'worker uses LangChain through fake HTTP, Temporal retries truncation and persists one validated draft',
        async (sub) => {
          const server = await createServer(
            apiConfig({
              APP_MODE: 'demo',
              DATABASE_URL: url,
              EXTRACTOR_MODE: 'llm',
              LOG_LEVEL: 'silent',
            }),
          );
          try {
            const api = http(await server.listen({ host: '127.0.0.1', port: 0 }));
            const key = { meetingId: uuid('m-006') };
            const pending = runStatus.parse(await api('extraction.request', uuid('u-101'), key));
            assert.equal(pending.state, 'PENDING');
            assert.equal(await send(), true);
            await until(
              async () =>
                runStatus.parse(await api('extraction.status', uuid('u-101'), key)).state ===
                'COMPLETED',
            );
            const run = await db.extractionRun.findUniqueOrThrow({
              where: { id: pending.runId },
              include: { chunks: true },
            });
            assert.equal(attempts, 2);
            assert.partialDeepStrictEqual(run.usage, {
              model,
              calls: 2,
              retries: 1,
              unsettled: 1,
              reportedInputTokens: 200,
              reportedOutputTokens: 22,
              cachedInputTokens: 30,
              outputTokens: 1046,
            });
            assert.equal(run.chunks.length, 1);
            assert.equal(run.chunks[0]?.model, model);
            const view = privateMeeting.parse(await api('meetings.get', uuid('u-101'), key));
            assert.equal(view.extractionMode, 'llm');
            const stats = extractionDetails.parse(
              await api('extraction.details', uuid('u-101'), {
                ...key,
                runId: pending.runId,
                generation: pending.generation,
              }),
            );
            assert.deepEqual(stats.models, [model]);
            assert.partialDeepStrictEqual(stats, {
              mode: 'llm',
              chunks: 1,
              actions: 0,
              decisions: 1,
              usage: {
                calls: 2,
                inputTokens: 200,
                outputTokens: 22,
                cachedInputTokens: 30,
                incomplete: true,
                unsettled: 1,
              },
            });
            assert.equal(view.results.length, 1);
            assert.partialDeepStrictEqual(view.results[0], {
              title: 'Synthetic decision',
              sourceSegmentIds: ['s1'],
              reviewState: 'DRAFT',
            });
            assert.equal(reviews, 0);
            await sub.test(
              'billing rejection stops after one call, manual recovery still retries transient throttling',
              async () => {
                const scope = { meetingId: uuid('m-008') };
                const before = attempts;
                rejection = 'credit_balance_exhausted';
                const first = runStatus.parse(
                  await api('extraction.request', uuid('u-210'), scope),
                );
                assert.equal(await send(), true);
                await until(
                  async () =>
                    runStatus.parse(await api('extraction.status', uuid('u-210'), scope)).state ===
                    'FAILED',
                );
                const workflow = client.workflow.getHandle(initiationId(first));
                await assert.rejects(workflow.result(), WorkflowFailedError);
                const failed = runStatus.parse(
                  await api('extraction.status', uuid('u-210'), scope),
                );
                assert.equal(failed.errorCode, 'PROVIDER_QUOTA_EXHAUSTED');
                assert.equal(attempts, before + 1);
                assert.equal(reviews, 0);
                const run = await db.extractionRun.findUniqueOrThrow({
                  where: { id: first.runId },
                });
                assert.partialDeepStrictEqual(run.usage, { calls: 1, retries: 0, unsettled: 1 });
                assert.equal(await db.meetingItem.count({ where: { runId: first.runId } }), 0);
                assert.equal(
                  await db.auditEvent.count({
                    where: { targetId: first.runId, eventType: 'EXTRACTION_FAILED' },
                  }),
                  1,
                );
                const history = await workflow.fetchHistory();
                assert.ok(!JSON.stringify(history).includes('private-provider-canary'));
                const failedTask = history.events?.find(
                  (event) => event.activityTaskFailedEventAttributes,
                )?.activityTaskFailedEventAttributes;
                const cause = failedTask?.failure?.applicationFailureInfo;
                assert.equal(cause?.type, 'PROVIDER_QUOTA_EXHAUSTED');
                assert.equal(cause?.nonRetryable, true);
                rejection = 'rate_limit_exceeded';
                const next = runStatus.parse(
                  await api('extraction.retry', uuid('u-210'), {
                    ...scope,
                    runId: first.runId,
                    generation: 1,
                  }),
                );
                assert.equal(next.generation, 2);
                assert.equal(next.errorCode, null);
                assert.equal(await send(), true);
                await until(
                  async () =>
                    runStatus.parse(await api('extraction.status', uuid('u-210'), scope)).state ===
                    'COMPLETED',
                );
                assert.equal(attempts, before + 3);
                assert.equal(await db.meetingItem.count({ where: { runId: first.runId } }), 1);
              },
            );
            await sub.test(
              'Temporal routes one conflicting group through scoped FTS and the second model',
              async () => {
                conflict = true;
                const scope = { meetingId: uuid('m-005') };
                const job = runStatus.parse(await api('extraction.request', uuid('u-105'), scope));
                assert.equal(await send(), true);
                await until(
                  async () =>
                    runStatus.parse(await api('extraction.status', uuid('u-105'), scope)).state ===
                    'COMPLETED',
                );
                const saved = await db.extractionRun.findUniqueOrThrow({
                  where: { id: job.runId },
                });
                assert.partialDeepStrictEqual(saved.usage, {
                  calls: 2,
                  escalations: 1,
                  retrievalCalls: 1,
                  unsettled: 0,
                });
                assert.equal(reviews, 1);
                const detail = privateMeeting.parse(
                  await api('meetings.get', uuid('u-105'), scope),
                );
                assert.equal(detail.results.length, 1);
                assert.partialDeepStrictEqual(detail.results[0], {
                  title: selected.title,
                  reviewState: 'DRAFT',
                });
              },
            );
          } finally {
            await server.close();
          }
        },
      );
    } finally {
      await broker.close();
      try {
        await stop?.();
      } finally {
        await connection.close();
      }
    }
  },
);
