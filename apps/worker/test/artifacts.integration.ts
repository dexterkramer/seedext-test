import { fixtureIds } from '../../../tests/fixture-ids.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { initiationId, simulation, simulatorBudget, type ExtractionBudget } from '@seedext/db';
import { testStack } from '../../../tests/stack.js';
import { processChunks, type MeetingExtractor } from '../src/extraction/pipeline.js';
import { BudgetExhausted, byteEstimate } from '../src/extraction/core.js';
import { simulator } from '../src/extraction/simulator.js';

test('durable chunk validation and concurrent run accounting in PostgreSQL', async (t) => {
  const { compose, db, cli } = await testStack(t);
  cli('migrate');
  cli('import');
  const uuid = fixtureIds(compose);
  async function create(id: string, limits: Partial<ExtractionBudget> = {}) {
    const meeting = await db.meeting.findUniqueOrThrow({ where: { id } });
    const runId = randomUUID();
    const execution = { runId, generation: 1 };
    await db.extractionRun.create({
      data: {
        id: runId,
        workflowId: initiationId(execution),
        meetingId: meeting.id,
        organizationId: meeting.organizationId,
        requesterId: meeting.ownerId,
        transcriptHash: meeting.transcriptHash,
        ...simulation,
        progress: 10,
        state: 'PROCESSING',
        budget: { ...simulatorBudget, ...limits },
      },
    });
    return {
      runId,
      execute: (extract: MeetingExtractor['extract']) =>
        processChunks(
          db,
          execution,
          { counter: byteEstimate, extract },
          AbortSignal.timeout(10000),
        ),
      state: () =>
        db.extractionRun.findUniqueOrThrow({
          where: { id: runId },
          include: { chunks: { orderBy: { chunkIndex: 'asc' } } },
        }),
    };
  }
  await t.test(
    'reject stale fingerprints and invalid cached evidence, retain only the matching artifacts',
    async () => {
      const run = await create(uuid('m-001'), { maxInputTokensPerCall: 850 });
      await assert.rejects(
        run.execute(async (input) => {
          if (input.index === 3) throw new Error('interrupted');
          return simulator.extract(input);
        }),
        /interrupted/,
      );
      const before = await run.state();
      assert.equal(before.chunks.length, 3);
      assert.equal(before.result, null);
      const key = (chunkIndex: number) => ({ runId_chunkIndex: { runId: run.runId, chunkIndex } });
      await db.extractionChunk.update({ where: key(0), data: { fingerprint: 'obsolete' } });
      await db.extractionChunk.update({
        where: key(1),
        data: { candidates: { actions: [], decisions: [{ title: 'invalid', sources: [999] }] } },
      });
      const calls: number[] = [];
      await run.execute((input) => {
        calls.push(input.index);
        return simulator.extract(input);
      });
      const after = await run.state();
      assert.deepEqual(
        calls,
        after.chunks.map((c) => c.chunkIndex).filter((i) => i !== 2),
      );
      assert.equal(after.chunks[0]?.fingerprint, before.chunks[0]?.fingerprint);
      assert.deepEqual(after.chunks[1]?.candidates, before.chunks[1]?.candidates);
      assert.partialDeepStrictEqual(after.usage, {
        cacheHits: 1,
        calls: calls.length + 4,
        retries: 3,
        unsettled: 1,
      });
    },
  );
  await t.test('invalid outputs are charged but never persisted as artifacts', async () => {
    const run = await create(uuid('m-002'));
    for (const output of [{}, { actions: [], decisions: [{ title: 'missing', sources: [99] }] }]) {
      await assert.rejects(
        run.execute(async () => ({
          output,
          finish: 'stop',
          usage: { inputTokens: 230, outputTokens: 20, cachedInputTokens: 50 },
        })),
        /invalid extraction/,
      );
    }
    const state = await run.state();
    assert.equal(state.chunks.length, 0);
    assert.equal(state.progress, 10);
    assert.partialDeepStrictEqual(state.usage, {
      inputTokens: 460,
      outputTokens: 40,
      reportedInputTokens: 460,
      reportedOutputTokens: 40,
      cachedInputTokens: 100,
      calls: 2,
    });
  });
  await t.test(
    'account for ambiguous failures and stop at cumulative input, output or retry limits',
    async () => {
      for (const [id, limits] of [
        [uuid('m-003'), { maxTotalInputTokens: 4000 }],
        [uuid('m-005'), { maxTotalOutputTokens: 1500 }],
        [uuid('m-006'), { maxRetries: 0 }],
      ] as const) {
        const run = await create(id, limits);
        let calls = 0;
        const fail = async () => {
          calls++;
          throw new Error('timeout');
        };
        await assert.rejects(run.execute(fail), /timeout/);
        await assert.rejects(run.execute(fail), BudgetExhausted);
        assert.equal(calls, 1);
        assert.partialDeepStrictEqual((await run.state()).usage, {
          unsettled: 1,
          calls: 1,
          outputTokens: simulatorBudget.maxOutputTokensPerCall,
        });
      }
    },
  );
  await t.test(
    'settles reported usage without double-counting cached input and bounds the next call',
    async () => {
      const run = await create(uuid('m-009'), {
        maxInputTokensPerCall: 850,
        maxTotalOutputTokens: 1050,
      });
      let calls = 0;
      await assert.rejects(
        run.execute(async (input) => {
          calls++;
          return {
            ...(await simulator.extract(input)),
            usage: { inputTokens: 150, cachedInputTokens: 50, outputTokens: 30 },
          };
        }),
        BudgetExhausted,
      );
      const state = await run.state();
      assert.equal(calls, 1);
      assert.equal(state.chunks.length, 1);
      assert.equal(state.result, null);
      assert.partialDeepStrictEqual(state.usage, {
        inputTokens: 150,
        outputTokens: 30,
        cachedInputTokens: 50,
        unsettled: 0,
      });
      assert.partialDeepStrictEqual(state.chunks[0]?.usage, {
        inputTokens: 150,
        outputTokens: 30,
        estimated: false,
      });
    },
  );
  await t.test('a response at its output cap is incomplete and does not publish', async () => {
    const run = await create(uuid('m-007'));
    await assert.rejects(
      run.execute(async () => ({
        output: { actions: [], decisions: [] },
        finish: 'stop',
        usage: { inputTokens: 80, outputTokens: 1024 },
      })),
      /invalid extraction/,
    );
    const state = await run.state();
    assert.equal(state.chunks.length, 0);
    assert.partialDeepStrictEqual(state.usage, { reportedOutputTokens: 1024 });
  });
  await t.test(
    'concurrent attempts cannot spend the same reservation or hold locks across calls',
    async () => {
      const run = await create(uuid('m-008'), { maxLlmCalls: 1 });
      let calls = 0;
      const extract: MeetingExtractor['extract'] = async (input) => {
        calls++;
        const state = await run.state();
        assert.partialDeepStrictEqual(state.usage, { calls: 1, unsettled: 1 });
        await assert.rejects(run.execute(simulator.extract), BudgetExhausted);
        return simulator.extract(input);
      };
      await run.execute(extract);
      assert.equal(calls, 1);
      const state = await run.state();
      assert.equal(state.chunks.length, 1);
      assert.equal(state.progress, 60);
      assert.partialDeepStrictEqual(state.usage, { calls: 1, unsettled: 0 });
    },
  );
});
