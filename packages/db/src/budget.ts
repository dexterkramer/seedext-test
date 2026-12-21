import { z } from 'zod';

const positive = z.int().positive();
const count = z.int().nonnegative();
export const extractionBudget = z.strictObject({
  version: z.literal(1),
  contextTokens: positive,
  maxInputTokensPerCall: positive,
  maxOutputTokensPerCall: positive,
  maxTotalInputTokens: positive,
  maxTotalOutputTokens: positive,
  maxLlmCalls: positive,
  maxRetries: count,
  overlapTurns: count.max(2),
  maxRetrievalCalls: count.max(3),
  maxRetrievedTokens: count.max(2048),
  maxEscalations: count.max(2),
});

export type ExtractionBudget = z.infer<typeof extractionBudget>;
export const simulatorBudget: ExtractionBudget = {
  version: 1,
  contextTokens: 8192,
  maxInputTokensPerCall: 7168,
  maxOutputTokensPerCall: 1024,
  maxTotalInputTokens: 200000,
  maxTotalOutputTokens: 16384,
  maxLlmCalls: 40,
  maxRetries: 5,
  overlapTurns: 1,
  maxRetrievalCalls: 0,
  maxRetrievedTokens: 0,
  maxEscalations: 0,
};

export const semanticBudget: ExtractionBudget = {
  ...simulatorBudget,
  maxRetrievalCalls: 3,
  maxRetrievedTokens: 2048,
  maxEscalations: 2,
};
