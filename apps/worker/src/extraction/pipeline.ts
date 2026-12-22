import type { Metrics, createLogger } from '@seedext/observability';
import { orchestrate } from './semantic.js';
import { conflictContext } from './retrieval.js';
import { z } from 'zod';
import {
  meetingWhere,
  extractionBudget,
  simulation,
  openAIProfile,
  simulatorBudget,
  initiationId,
  type Execution,
  type Database,
  type ExtractionBudget,
  type Prisma,
} from '@seedext/db';
import {
  EvidenceError,
  rejectionCode,
  schemaRejection,
  type RejectionCode,
  BudgetExhausted,
  ProviderQuotaExhausted,
  compact,
  plan,
  resolve,
  fingerprint,
  normalize,
  type Candidate,
  type Chunk,
  type Line,
  type TokenCounter,
} from './core.js';

const count = z.int().nonnegative();
const droppedDates = z.strictObject({ invalid: count, unsupported: count });
const reported = z
  .strictObject({
    inputTokens: count,
    outputTokens: count,
    cachedInputTokens: count.optional(),
  })
  .refine((value) => (value.cachedInputTokens ?? 0) <= value.inputTokens);
export interface MeetingExtractor {
  escalation?: MeetingExtractor;
  provider?: { model: string; prefix: string; inputOverhead: number };
  counter: TokenCounter;
  extract: (request: {
    input: string;
    lines: Line[];
    index: number;
    maxOutputTokens: number;
    signal: AbortSignal;
  }) => Promise<{
    output: unknown;
    rejection?: RejectionCode;
    droppedDates?: z.infer<typeof droppedDates>;
    finish: 'stop' | 'length';
    estimatedOutputTokens?: number;
    usage?: z.infer<typeof reported>;
  }>;
}
const accounting = z.strictObject({
  escalations: count.default(0),
  retrievalCalls: count.default(0),
  retrievedTokens: count.default(0),
  history: z
    .array(
      z.strictObject({
        model: z.string(),
        reason: z.enum(['primary', 'schema', 'conflict']),
        index: z.int(),
        inputTokens: count,
        outputTokens: count,
        cachedInputTokens: count.optional(),
        estimated: z.boolean().optional(),
        elapsedMs: count.optional(),
        rejection: rejectionCode.optional(),
        droppedDates: droppedDates.optional(),
        status: z.enum(['reserved', 'valid', 'incomplete', 'invalid']),
      }),
    )
    .default([]),
  model: z.string().optional(),
  calls: count,
  retries: count,
  cacheHits: count,
  attempts: z.record(z.string(), count),
  inputTokens: count,
  outputTokens: count,
  reportedInputTokens: count,
  reportedOutputTokens: count,
  cachedInputTokens: count,
  unsettled: count,
  estimated: z.boolean(),
  counter: z.string(),
  rawTokens: count,
  normalizedTokens: count,
});
type Usage = z.infer<typeof accounting>;

function reserve(u: Usage, b: ExtractionBudget, index: string, input: number) {
  const previous = u.attempts[index] ?? 0;
  if (
    input > b.maxInputTokensPerCall ||
    input + b.maxOutputTokensPerCall > b.contextTokens ||
    u.calls >= b.maxLlmCalls ||
    (previous && u.retries >= b.maxRetries) ||
    u.inputTokens + input > b.maxTotalInputTokens ||
    u.outputTokens + b.maxOutputTokensPerCall > b.maxTotalOutputTokens
  )
    return false;
  u.attempts[index] = previous + 1;
  if (previous) u.retries++;
  u.calls++;
  u.unsettled++;
  u.inputTokens += input;
  u.outputTokens += b.maxOutputTokensPerCall;
  return true;
}

function validate(chunk: Chunk, value: unknown) {
  const parsed = compact.safeParse(value);
  if (!parsed.success) return schemaRejection(parsed.error);
  try {
    return { data: parsed.data, resolved: resolve(chunk, parsed.data) };
  } catch (error) {
    return error instanceof EvidenceError ? error.code : 'RESOLUTION_FAILED';
  }
}

export const scope = (execution: Execution) => ({
  id: execution.runId,
  generation: execution.generation,
  workflowId: initiationId(execution),
  OR: [simulation, openAIProfile],
});

export async function processChunks(
  db: Database,
  execution: Execution,
  extractor: MeetingExtractor,
  signal: AbortSignal,
  metrics?: Metrics,
  logger?: ReturnType<typeof createLogger>,
) {
  const { provider } = extractor;
  const profile = provider ? openAIProfile : simulation;
  const where = { ...scope(execution), ...profile, state: 'PROCESSING', progress: 10 } as const;
  const found = await db.extractionRun.findFirst({
    where,
    include: {
      meeting: {
        select: {
          transcriptHash: true,
          segments: {
            orderBy: { position: 'asc' },
            select: {
              id: true,
              position: true,
              speaker: true,
              text: true,
              userId: true,
              externalId: true,
              start: true,
              end: true,
            },
          },
        },
      },
    },
  });
  if (!found) return;
  const run = found;
  if (run.transcriptHash !== run.meeting.transcriptHash) throw new Error('Transcript changed');
  // Pending simulations created before M11 had no token ledger or external calls.
  const legacy =
    !provider && z.strictObject({ maxProviderCalls: z.literal(0) }).safeParse(run.budget).success;
  const budget = legacy ? simulatorBudget : extractionBudget.parse(run.budget);
  const { counter } = extractor;
  const segments = run.meeting.segments;
  const chunks = plan(segments, budget, counter, provider);
  const initial: Usage = {
    model: provider?.model ?? run.model,
    history: [],
    escalations: 0,
    retrievalCalls: 0,
    retrievedTokens: 0,
    calls: 0,
    retries: 0,
    cacheHits: 0,
    attempts: {},
    unsettled: 0,
    inputTokens: 0,
    outputTokens: 0,
    reportedInputTokens: 0,
    reportedOutputTokens: 0,
    cachedInputTokens: 0,
    counter: counter.id,
    estimated: counter.estimated,
    rawTokens: counter.count(JSON.stringify(segments)),
    normalizedTokens: counter.count(
      JSON.stringify(normalize(segments).map((t) => [t.position, t.speakerId, t.text])),
    ),
  };
  // A short row lock serializes reservations and settlements, never an inference call.
  async function locked<T>(operation: (tx: Prisma.TransactionClient, usage: Usage) => Promise<T>) {
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ExtractionRun" WHERE id=${execution.runId} FOR UPDATE`;
      const current = await tx.extractionRun.findFirstOrThrow({ where, select: { usage: true } });
      const usage = z
        .strictObject({ providerCalls: z.literal(0).optional() })
        .safeParse(current.usage).success
        ? initial
        : accounting.parse(current.usage);
      if (usage.counter !== counter.id || (provider && usage.model !== provider.model))
        throw new Error('Incompatible token counter');
      const value = await operation(tx, usage);
      await tx.extractionRun.update({ where: { id: execution.runId }, data: { usage, budget } });
      return value;
    });
  }
  type Reason = 'primary' | 'schema' | 'conflict';
  const fallback = extractor.escalation;
  const alternative = fallback?.provider?.model ?? 'simulator-review';
  const turns = normalize(segments);
  // Re-read membership at the point of use. No scope comes from model output.
  async function authorize(tx: Prisma.TransactionClient) {
    const viewer = await tx.user.findFirstOrThrow({
      where: { id: run.requesterId, organizationId: run.organizationId },
      select: { id: true, organizationId: true, name: true, role: true },
    });
    await tx.meeting.findFirstOrThrow({
      where: meetingWhere(viewer, 'readPrivate', run.meetingId),
      select: { id: true },
    });
    return viewer;
  }

  async function invoke(chunk: Chunk, reason: Reason) {
    signal.throwIfAborted();
    const engine = reason === 'primary' ? extractor : fallback!;
    const model = reason === 'primary' ? (provider?.model ?? run.model) : alternative;
    const review = reason === 'conflict';
    const key = { runId: run.id, chunkIndex: chunk.index };
    const identity = {
      ...key,
      meetingId: run.meetingId,
      ...profile,
      firstSegmentId: chunk.turns[0]!.id,
      lastSegmentId: chunk.turns.at(-1)!.id,
      fingerprint: fingerprint(
        run,
        budget,
        { ...counter, id: counter.id + (fallback ? ':' + fallback.counter.id : '') },
        chunk,
      ),
    };
    const ticket = await locked(async (tx, usage) => {
      if (!review) {
        const saved = await tx.extractionChunk.findFirst({
          where: {
            ...identity,
            model: { in: fallback ? [provider?.model ?? run.model, alternative] : [model] },
          },
          select: { candidates: true },
        });
        const cached = saved && validate(chunk, saved.candidates);
        if (cached && typeof cached !== 'string') {
          usage.cacheHits++;
          return { items: cached.resolved };
        }
      }
      if (provider || reason !== 'primary') await authorize(tx);
      if (
        (reason !== 'primary' && usage.escalations >= budget.maxEscalations) ||
        !reserve(
          usage,
          budget,
          reason === 'primary' ? String(chunk.index) : reason + ':' + chunk.index,
          chunk.inputTokens,
        )
      ) {
        if (review) return { items: [] };
        throw new BudgetExhausted();
      }
      if (reason !== 'primary') usage.escalations++;
      const slot = usage.history.length;
      usage.history.push({
        model,
        reason,
        index: chunk.index,
        inputTokens: chunk.inputTokens,
        outputTokens: budget.maxOutputTokensPerCall,
        status: 'reserved',
      });
      return { slot };
    });
    if ('items' in ticket) return ticket.items!;
    const started = performance.now();
    const response = await engine
      .extract({
        input: chunk.input,
        lines: chunk.lines,
        index: chunk.index,
        maxOutputTokens: budget.maxOutputTokensPerCall,
        signal,
      })
      .catch((error: unknown) => {
        metrics?.duration.observe(
          { layer: provider ? 'model' : 'simulator', operation: reason, outcome: 'unsettled' },
          (performance.now() - started) / 1000,
        );
        throw error;
      });
    signal.throwIfAborted();
    const actual = response.usage && reported.parse(response.usage);
    const input = actual?.inputTokens ?? chunk.inputTokens;
    const output =
      actual?.outputTokens ??
      (response.finish === 'stop' && response.output !== null
        ? (response.estimatedOutputTokens ??
          engine.counter.count(JSON.stringify(response.output) ?? ''))
        : budget.maxOutputTokensPerCall);
    const exceeded = input > chunk.inputTokens || output > budget.maxOutputTokensPerCall;
    const complete =
      response.finish === 'stop' && !exceeded && output < budget.maxOutputTokensPerCall;
    const result = complete ? (response.rejection ?? validate(chunk, response.output)) : null;
    const rejection = typeof result === 'string' ? rejectionCode.parse(result) : undefined;
    const checked = typeof result === 'string' ? null : result;
    const discarded =
      checked && response.droppedDates ? droppedDates.parse(response.droppedDates) : undefined;
    const tokenUsage = {
      inputTokens: input,
      outputTokens: output,
      estimated: !actual,
      cachedInputTokens: actual?.cachedInputTokens ?? 0,
    };
    const repeated = await locked(async (tx, usage) => {
      usage.unsettled--;
      if (actual) {
        usage.reportedInputTokens += input;
        usage.reportedOutputTokens += output;
        usage.cachedInputTokens += actual.cachedInputTokens ?? 0;
      }
      usage.inputTokens += input - chunk.inputTokens;
      usage.outputTokens += output - budget.maxOutputTokensPerCall;
      Object.assign(usage.history[ticket.slot]!, tokenUsage, {
        ...(rejection && { rejection }),
        ...(discarded && { droppedDates: discarded }),
        elapsedMs: Math.round(performance.now() - started),
        status: checked ? 'valid' : complete ? 'invalid' : 'incomplete',
      });
      if (checked && !review) {
        const artifact = { ...identity, model, candidates: checked.data, usage: tokenUsage };
        await tx.extractionChunk.upsert({
          where: { runId_chunkIndex: key },
          create: artifact,
          update: artifact,
        });
      }
      return (
        usage.history.filter(
          (c) => c.index === chunk.index && c.reason === 'primary' && c.status === 'invalid',
        ).length >= 2
      );
    });
    if (discarded) {
      for (const reason of ['invalid', 'unsupported'] as const) {
        if (discarded[reason]) metrics?.droppedDates.inc({ reason }, discarded[reason]);
      }
      logger?.warn({
        event: 'extraction.dates_dropped',
        workflowId: initiationId(execution),
        chunkIndex: chunk.index,
        call: ticket.slot + 1,
        ...discarded,
      });
    }
    if (rejection) {
      metrics?.validationFailures.inc({ code: rejection });
      logger?.warn({
        event: 'extraction.validation_failed',
        workflowId: initiationId(execution),
        chunkIndex: chunk.index,
        call: ticket.slot + 1,
        operation: reason,
        code: rejection,
      });
    }
    metrics?.duration.observe(
      {
        layer: provider ? 'model' : 'simulator',
        operation: reason,
        outcome: checked ? 'valid' : complete ? 'invalid' : 'incomplete',
      },
      (performance.now() - started) / 1000,
    );
    if (exceeded) throw new BudgetExhausted();
    if (checked) return checked.resolved;
    if (review) return [];
    if (reason === 'primary' && complete && repeated && fallback && budget.maxEscalations)
      return null;
    throw new Error('Incomplete or invalid extraction');
  }

  let reviewQuotaExhausted = false;
  const results = await orchestrate(
    {
      groupLimit: fallback ? budget.maxRetrievalCalls : 0,
      async primary(start) {
        const items: Candidate[] = [];
        for (let i = start; i < chunks.length; i++) {
          const facts = await invoke(chunks[i]!, 'primary');
          if (!facts) return { items, repair: i };
          items.push(...facts);
        }
        return { items };
      },
      async repair(index) {
        const chunk = chunks[index]!;
        const inputTokens =
          fallback!.counter.count(chunk.input) + (fallback!.provider?.inputOverhead ?? 0);
        const facts = await invoke({ ...chunk, inputTokens }, 'schema');
        if (!facts) throw new Error('Invalid repair');
        return facts;
      },
      async retrieve(group, index) {
        if (reviewQuotaExhausted) return null;
        const reservation = await locked(async (tx, u) => {
          const available = budget.maxRetrievedTokens - u.retrievedTokens;
          if (
            !available ||
            u.retrievalCalls >= budget.maxRetrievalCalls ||
            u.escalations >= budget.maxEscalations ||
            u.calls >= budget.maxLlmCalls
          )
            return null;
          const viewer = await authorize(tx);
          u.retrievalCalls++;
          u.retrievedTokens += available;
          return { available, viewer };
        });
        if (!reservation) return null;
        const { available, viewer } = reservation;
        const started = performance.now();
        const context = await conflictContext(
          db,
          viewer,
          run.meetingId,
          turns,
          group,
          index,
          available,
          fallback!,
        );
        await locked(async (_, u) => {
          u.retrievedTokens -= available - (context?.retrievedTokens ?? 0);
        });
        metrics?.duration.observe(
          { layer: 'graph', operation: 'retrieve', outcome: context ? 'selected' : 'empty' },
          (performance.now() - started) / 1000,
        );
        return context;
      },
      async review(_, context) {
        try {
          return (await invoke(context, 'conflict')) ?? [];
        } catch (error) {
          signal.throwIfAborted();
          // Optional adjudication cannot erase valid drafts on provider failure.
          if (error instanceof ProviderQuotaExhausted) {
            reviewQuotaExhausted = true;
            return [];
          }
          if (error instanceof Error && error.message === 'PROVIDER_FAILED') return [];
          throw error;
        }
      },
    },
    signal,
  );
  await db.extractionRun.updateMany({ where, data: { result: results, progress: 60 } });
}
