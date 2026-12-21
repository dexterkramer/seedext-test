import { z } from 'zod';
import { meetingInput } from './ids.js';

const runId = z.uuid();
const generation = z.int().positive().max(2147483647);
export const retryInput = meetingInput.extend({ runId, generation });
export const statusInput = meetingInput.extend({ runId: runId.optional() });
export const runStatus = retryInput
  .extend({
    state: z.enum(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']),
    progress: z.int().min(0).max(100),
    errorCode: z
      .enum(['EXTRACTION_FAILED', 'START_FAILED', 'BUDGET_EXHAUSTED', 'PROVIDER_QUOTA_EXHAUSTED'])
      .nullable(),
  })
  .refine(
    (value) =>
      (value.state === 'FAILED') === (value.errorCode !== null) &&
      (value.state === 'COMPLETED') === (value.progress === 100),
  );
export type RetryInput = z.infer<typeof retryInput>;

const count = z.int().nonnegative();
export const extractionDetails = z.strictObject({
  mode: z.enum(['simulated', 'llm']),
  models: z.array(z.string().max(64)),
  durationMs: count.nullable(),
  chunks: count,
  actions: count,
  decisions: count,
  usage: z
    .strictObject({
      calls: count,
      retries: count,
      cacheHits: count,
      unsettled: count,
      inputTokens: count,
      outputTokens: count,
      cachedInputTokens: count,
      incomplete: z.boolean(),
    })
    .nullable(),
});
