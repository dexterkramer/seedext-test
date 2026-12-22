import { fixtureIds } from '../../../tests/fixture-ids.js';
import { createLogger, Metrics } from '@seedext/observability';
import { collectJobs } from '../src/operations.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { initiationId, openAIProfile, semanticBudget, type ExtractionBudget } from '@seedext/db';
import { testStack } from '../../../tests/stack.js';
import { processChunks } from '../src/extraction/pipeline.js';
import { BudgetExhausted, candidates, type Line } from '../src/extraction/core.js';
import { openAIExtractor } from '../src/extraction/provider.js';

const action = (title: string, assignee: string | null) => ({
  title,
  assignee,
  dueDate: null,
  sources: [1],
});
const facts = (...actions: ReturnType<typeof action>[]) => ({ actions, decisions: [] });
const conflict = (title = 'le') =>
  facts(action(title, 'S1'), action(title, null), action(title, 'S1'));

test('bounded LangGraph with real PostgreSQL FTS and fake OpenAI transport', async (t) => {
  const { compose, db, cli } = await testStack(t);
  const metrics = new Metrics();
  let logs = '';
  const logger = createLogger('warn', {
    write: (line) => {
      logs += line;
    },
  });
  cli('migrate');
  cli('import');
  const uuid = fixtureIds(compose);
  async function scenario(
    meetingId: string,
    primary: () => unknown,
    review: (lines: Line[]) => unknown,
    limits: Partial<ExtractionBudget> = {},
    requester?: string,
  ) {
    const meeting = await db.meeting.findUniqueOrThrow({ where: { id: meetingId } });
    const execution = { runId: randomUUID(), generation: 1 };
    const id = execution.runId;
    const scope = { meetingId, organizationId: meeting.organizationId };
    await db.extractionRun.create({
      data: {
        ...scope,
        ...openAIProfile,
        id,
        requesterId: requester ?? meeting.ownerId,
        workflowId: initiationId(execution),
        transcriptHash: meeting.transcriptHash,
        budget: { ...semanticBudget, ...limits },
        state: 'PROCESSING',
        progress: 10,
      },
    });
    const calls: string[] = [];
    const engine = (model: string, second = false) =>
      openAIExtractor(
        { LLM_API_KEY: 'fake', LLM_MODEL: model, LLM_PROMPT_CACHE: 'off' },
        async (_, init) => {
          const body = JSON.parse(String(init?.body));
          calls.push(body.model);
          const input = JSON.parse(body.messages[1].content);
          const data = await (second ? review(input.turns ?? input) : primary());
          if (data instanceof Response) return data;
          return Response.json({
            model,
            choices: [
              {
                index: 0,
                finish_reason: 'stop',
                message: { role: 'assistant', content: JSON.stringify(data) },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
          });
        },
      );
    const model = { ...engine('gpt-4.1-mini'), escalation: engine('gpt-4.1', true) };
    return {
      calls,
      scope,
      id,
      run: () => processChunks(db, execution, model, AbortSignal.timeout(12000), metrics, logger),
      read: () => db.extractionRun.findUniqueOrThrow({ where: { id }, include: { chunks: true } }),
    };
  }
  await t.test(
    'a quota rejection during optional review preserves alternatives and stops further review',
    async (sub) => {
      const s = await scenario(
        uuid('m-012'),
        () => facts(...['le', 'la', 'de'].flatMap((title) => conflict(title).actions)),
        () =>
          Response.json(
            {
              error: {
                code: 'credit_balance_exhausted',
                type: 'insufficient_quota',
                message: 'private',
              },
            },
            { status: 429 },
          ),
      );
      // This suite only runs the chunk stage. Release the fixture's active-run slot.
      sub.after(async () => {
        await db.extractionRun.update({
          where: { id: s.id },
          data: { state: 'COMPLETED', progress: 100, finishedAt: new Date() },
        });
      });
      await s.run();
      const row = await s.read();
      assert.equal(candidates.parse(row.result).length, 6);
      assert.partialDeepStrictEqual(row.usage, { calls: 2, escalations: 1, retrievalCalls: 1 });
    },
  );
  await t.test('exact duplicates cost one call, no retrieval', async () => {
    logs = '';
    const item = action('le', 'S1');
    const s = await scenario(
      uuid('m-002'),
      () => ({
        actions: [
          { ...item, dueDate: 'private-deadline' },
          { ...item, dueDate: '2088-07-14' },
        ],
        decisions: [],
      }),
      () => assert.fail(),
    );
    await s.run();
    const state = await s.read();
    assert.equal(candidates.parse(state.result).length, 1);
    assert.equal(candidates.parse(state.result)[0]?.dueDate, null);
    assert.partialDeepStrictEqual(state.usage, {
      history: [{ status: 'valid', droppedDates: { invalid: 1, unsupported: 1 } }],
    });
    assert.partialDeepStrictEqual(JSON.parse(logs), {
      event: 'extraction.dates_dropped',
      invalid: 1,
      unsupported: 1,
    });
    const scrape = await metrics.registry.metrics();
    for (const reason of ['invalid', 'unsupported'])
      assert.ok(
        scrape.includes('seedext_extraction_dropped_dates_total{reason="' + reason + '"} 1'),
      );
    assert.doesNotMatch(logs + JSON.stringify(state) + scrape, /private-deadline|2088-07-14/);
    assert.partialDeepStrictEqual(state.usage, { calls: 1, retrievalCalls: 0, escalations: 0 });
  });
  await t.test(
    'conflict review sees only selected original turns and confirms an existing option',
    async () => {
      let evidence: Line[] = [];
      const s = await scenario(
        uuid('m-006'),
        () => conflict(),
        (lines) => {
          evidence = lines;
          return facts(action('le', 'S1'));
        },
      );
      await s.run();
      const state = await s.read();
      assert.ok(evidence.length > 1 && evidence.length <= 4);
      for (const [position, , text] of evidence) {
        const row = await db.transcriptSegment.findFirstOrThrow({
          where: { meetingId: uuid('m-006'), position },
        });
        assert.ok(text === row.text);
      }
      assert.deepEqual(s.calls, ['gpt-4.1-mini', 'gpt-4.1']);
      const items = candidates.parse(state.result);
      assert.equal(items.length, 1);
      assert.ok(items[0]!.assigneeUserId);
      assert.partialDeepStrictEqual(state.usage, {
        calls: 2,
        retrievalCalls: 1,
        escalations: 1,
        reportedInputTokens: 240,
        reportedOutputTokens: 40,
        history: [
          { model: 'gpt-4.1-mini', reason: 'primary' },
          { model: 'gpt-4.1', reason: 'conflict' },
        ],
      });
      const tokens = (state.usage as { retrievedTokens: number }).retrievedTokens;
      assert.ok(tokens > 0 && tokens <= semanticBudget.maxRetrievedTokens);
    },
  );
  for (const [meeting, title, limits, expected] of [
    [uuid('m-003'), 'zzznomatch', {}, 1],
    [uuid('m-005'), 'le', { maxRetrievedTokens: 1 }, 1],
    [uuid('m-007'), 'le', { maxLlmCalls: 1 }, 1],
    [uuid('m-008'), 'le', { maxEscalations: 0 }, 1],
    [uuid('m-009'), 'le', {}, 2],
  ] as const)
    await t.test(
      'retain alternatives on no match, exhausted limits or invalid review ' + meeting,
      async () => {
        const s = await scenario(
          meeting,
          () => conflict(title),
          () => facts(action('invented', 'S1')),
          limits,
        );
        await s.run();
        const state = await s.read();
        assert.equal(candidates.parse(state.result).length, 2);
        assert.equal(s.calls.length, expected);
        assert.partialDeepStrictEqual(state.usage, { escalations: expected - 1 });
      },
    );
  await t.test(
    'only repeated invalid output escalates, then exact repair is reusable',
    async () => {
      logs = '';
      let attempt = 0;
      const s = await scenario(
        uuid('m-010'),
        () =>
          ++attempt === 1
            ? { privateField: 'canary-input' }
            : facts(action('canary-input', 'S999')),
        () => facts(action('reviewed', null)),
      );
      await assert.rejects(s.run(), /invalid extraction/);
      assert.equal((await s.read()).chunks.length, 0);
      await s.run();
      const state = await s.read();
      assert.deepEqual(s.calls, ['gpt-4.1-mini', 'gpt-4.1-mini', 'gpt-4.1']);
      assert.equal(state.chunks[0]?.model, 'gpt-4.1');
      assert.partialDeepStrictEqual(state.usage, {
        history: [
          { status: 'invalid', rejection: 'INVALID_SCHEMA' },
          { status: 'invalid', rejection: 'UNSUPPORTED_SPEAKER' },
          { status: 'valid' },
        ],
      });
      const events = logs
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.deepEqual(
        events.map((e) => [e.event, e.call, e.code]),
        [
          ['extraction.validation_failed', 1, 'INVALID_SCHEMA'],
          ['extraction.validation_failed', 2, 'UNSUPPORTED_SPEAKER'],
        ],
      );
      const scrape = await metrics.registry.metrics();
      assert.match(
        scrape,
        /seedext_extraction_validation_failures_total\{code="UNSUPPORTED_SPEAKER"\} 1/,
      );
      assert.doesNotMatch(
        logs + JSON.stringify(state.usage) + scrape,
        /canary-input|privateField|S999/,
      );
      assert.partialDeepStrictEqual(state.usage, { calls: 3, escalations: 1, unsettled: 0 });
      await db.extractionRun.update({ where: { id: s.id }, data: { progress: 10 } });
      await s.run();
      assert.equal(s.calls.length, 3);
      assert.partialDeepStrictEqual((await s.read()).usage, { cacheHits: 1 });
    },
  );
  await t.test(
    'distinct conflicts sharing a source spend separate calls and no retry slots',
    async () => {
      const s = await scenario(
        uuid('m-012'),
        () => facts(...['le', 'la', 'de'].flatMap((title) => conflict(title).actions)),
        () => facts(),
        { maxRetries: 0 },
      );
      await s.run();
      const state = await s.read();
      assert.equal(candidates.parse(state.result).length, 6);
      assert.partialDeepStrictEqual(state.usage, {
        calls: 3,
        retries: 0,
        retrievalCalls: 2,
        escalations: 2,
      });
      assert.equal(s.calls.length, 3);
    },
  );
  await t.test('invalid repair never commits and cannot exceed the cumulative cap', async () => {
    const s = await scenario(
      uuid('m-011'),
      () => ({}),
      () => ({}),
      { maxLlmCalls: 3 },
    );
    await assert.rejects(s.run(), /invalid extraction/);
    await assert.rejects(s.run(), /invalid extraction/);
    await assert.rejects(s.run(), BudgetExhausted);
    assert.equal(s.calls.length, 3);
    assert.equal((await s.read()).chunks.length, 0);
  });
  await t.test(
    'loss of private access after primary prevents FTS and escalation even with a share',
    async () => {
      const meetingId = uuid('m-001'),
        userId = uuid('u-101');
      const s = await scenario(
        meetingId,
        async () => {
          await db.meetingParticipant.delete({
            where: { meetingId_userId: { meetingId, userId } },
          });
          return conflict();
        },
        () => assert.fail(),
        {},
        userId,
      );
      await db.meetingParticipant.create({ data: { ...s.scope, userId } });
      await assert.rejects(s.run());
      assert.equal(s.calls.length, 1);
      assert.partialDeepStrictEqual((await s.read()).usage, { retrievalCalls: 0, escalations: 0 });
      await assert.rejects(s.run());
      assert.equal(s.calls.length, 1);
    },
  );
  await t.test(
    'durable usage and stage metrics survive repeated scrapes without identifiers',
    async () => {
      await collectJobs(db, metrics);
      const text = await metrics.registry.metrics();
      await collectJobs(db, metrics);
      assert.equal(await metrics.registry.metrics(), text);
      for (const measure of [
        'retrieval_calls',
        'retrieved_tokens',
        'schema_calls',
        'conflict_calls',
        'escalations',
        'reported_input_tokens',
        'reported_output_tokens',
        'retries',
        'chunk_cache_hits',
      ]) {
        assert.ok(new RegExp('measure="' + measure + '"} [1-9]').test(text), measure);
      }
      for (const stage of ['primary', 'schema', 'conflict', 'retrieve'])
        assert.ok(text.includes('operation="' + stage + '"'), stage);
      assert.ok(!/m-00|u-10|gpt-4|invented/.test(text));
      assert.ok(!/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/i.test(text));
    },
  );
});
