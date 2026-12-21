import { z } from 'zod';
import {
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
  BudgetExhausted,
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
const reported = z
  .strictObject({
    inputTokens: count,
    outputTokens: count,
    cachedInputTokens: count.optional(),
  })
  .refine((value) => (value.cachedInputTokens ?? 0) <= value.inputTokens);
export interface MeetingExtractor {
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
    finish: 'stop' | 'length';
    estimatedOutputTokens?: number;
    usage?: z.infer<typeof reported>;
  }>;
}
const accounting = z.strictObject({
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

function reserve(u: Usage, b: ExtractionBudget, index: number, input: number) {
  const previous = u.attempts[index] ?? 0;
  if (
    u.calls >= b.maxLlmCalls ||
    (previous && u.retries >= b.maxRetries) ||
    u.inputTokens + input > b.maxTotalInputTokens ||
    u.outputTokens + b.maxOutputTokensPerCall > b.maxTotalOutputTokens
  )
    throw new BudgetExhausted();
  u.attempts[index] = previous + 1;
  if (previous) u.retries++;
  u.calls++;
  u.unsettled++;
  u.inputTokens += input;
  u.outputTokens += b.maxOutputTokensPerCall;
}

function validate(chunk: Chunk, value: unknown) {
  const parsed = compact.safeParse(value);
  if (!parsed.success) return null;
  try {
    return { data: parsed.data, resolved: resolve(chunk, parsed.data) };
  } catch {
    return null;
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
) {
  const { provider } = extractor;
  const profile = provider ? openAIProfile : simulation;
  const where = { ...scope(execution), ...profile, state: 'PROCESSING', progress: 10 } as const;
  const run = await db.extractionRun.findFirst({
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
  if (!run) return;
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
  const results: Candidate[] = [];
  for (const chunk of chunks) {
    signal.throwIfAborted();
    const key = { runId: run.id, chunkIndex: chunk.index };
    const identity = {
      ...key,
      meetingId: run.meetingId,
      ...profile,
      model: provider?.model ?? run.model,
      firstSegmentId: chunk.turns[0]!.id,
      lastSegmentId: chunk.turns.at(-1)!.id,
      fingerprint: fingerprint(run, budget, counter, chunk),
    };
    const hit = await locked(async (tx, usage) => {
      const saved = await tx.extractionChunk.findFirst({
        where: identity,
        select: { candidates: true },
      });
      const cached = saved && validate(chunk, saved.candidates);
      if (cached) {
        usage.cacheHits++;
        return cached.resolved;
      }
      reserve(usage, budget, chunk.index, chunk.inputTokens);
      return null;
    });
    if (hit) {
      results.push(...hit);
      continue;
    }
    const response = await extractor.extract({
      input: chunk.input,
      lines: chunk.lines,
      index: chunk.index,
      maxOutputTokens: budget.maxOutputTokensPerCall,
      signal,
    });
    signal.throwIfAborted();
    const actual = response.usage && reported.parse(response.usage);
    const input = actual?.inputTokens ?? chunk.inputTokens;
    // A truncated response may contain only a fragment of the generated output.
    const output =
      actual?.outputTokens ??
      (response.finish === 'stop' && response.output !== null
        ? (response.estimatedOutputTokens ?? counter.count(JSON.stringify(response.output) ?? ''))
        : budget.maxOutputTokensPerCall);
    const exceeded = input > chunk.inputTokens || output > budget.maxOutputTokensPerCall;
    const valid = response.finish === 'stop' && !exceeded && output < budget.maxOutputTokensPerCall;
    const checked = valid ? validate(chunk, response.output) : null;
    await locked(async (tx, usage) => {
      usage.unsettled--;
      if (actual) {
        usage.reportedInputTokens += input;
        usage.reportedOutputTokens += output;
        usage.cachedInputTokens += actual.cachedInputTokens ?? 0;
      }
      usage.inputTokens += input - chunk.inputTokens;
      usage.outputTokens += output - budget.maxOutputTokensPerCall;
      if (!checked) return;
      const artifact = {
        ...identity,
        candidates: checked.data,
        usage: {
          inputTokens: input,
          outputTokens: output,
          estimated: !actual,
          cachedInputTokens: actual?.cachedInputTokens ?? 0,
        },
      };
      await tx.extractionChunk.upsert({
        where: { runId_chunkIndex: key },
        create: artifact,
        update: artifact,
      });
    });
    if (exceeded) throw new BudgetExhausted();
    if (!checked) throw new Error('Incomplete or invalid extraction');
    results.push(...checked.resolved);
  }
  await db.extractionRun.updateMany({ where, data: { result: results, progress: 60 } });
}
