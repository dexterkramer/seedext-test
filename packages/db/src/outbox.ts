import { z } from 'zod';
import type { Prisma } from './generated/client.js';

export const eventType = 'extraction.requested';
export const extractionRequested = z.strictObject({
  runId: z.guid().lowercase(),
  generation: z.int().positive().max(2147483647),
  correlationId: z.guid().lowercase(),
});
export type ExtractionRequested = z.infer<typeof extractionRequested>;
export type Execution = Pick<ExtractionRequested, 'runId' | 'generation'>;
export const initiationId = ({ runId, generation }: Execution) =>
  'extraction:' + runId + ':' + generation;
export const simulation = {
  model: 'simulator',
  promptVersion: 'rules-1',
  configVersion: '1',
} as const;

// The API selects the profile only. The worker pins the actual model in the ledger.
export const openAIProfile = {
  model: 'openai',
  promptVersion: 'extract-1',
  configVersion: '1',
} as const;

// Call inside the same transaction that writes the run and request audit.
export function enqueueExtraction(tx: Prisma.TransactionClient, event: ExtractionRequested) {
  const data = extractionRequested.parse(event);
  return tx.outboxMessage.create({ data: { ...data, eventType } });
}
