import { z } from 'zod';
import type { Prisma } from './generated/client.js';

export const eventType = 'extraction.requested';
export const extractionRequested = z.strictObject({
  runId: z.guid().lowercase(),
  generation: z.int().positive().max(2147483647),
  correlationId: z.guid().lowercase(),
});
export type ExtractionRequested = z.infer<typeof extractionRequested>;

// Call inside the same transaction that writes the run and request audit.
export function enqueueExtraction(tx: Prisma.TransactionClient, event: ExtractionRequested) {
  const data = extractionRequested.parse(event);
  return tx.outboxMessage.create({ data: { ...data, eventType } });
}
