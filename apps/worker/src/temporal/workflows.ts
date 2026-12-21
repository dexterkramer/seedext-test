import { proxyActivities, ApplicationFailure } from '@temporalio/workflow';
import type { Execution } from '@seedext/db';
import type { extractionActivities } from '../extraction/activities.js';
import type * as activities from './activities.js';

const { probe } = proxyActivities<typeof activities>({
  startToCloseTimeout: '3s',
  scheduleToCloseTimeout: '45s',
  retry: {
    maximumAttempts: 3,
    initialInterval: '500ms',
    backoffCoefficient: 2,
    maximumInterval: '1s',
  },
});

export async function probeWorkflow(id: string) {
  return probe(id);
}

const extraction = proxyActivities<ReturnType<typeof extractionActivities>>({
  startToCloseTimeout: '10s',
  retry: { maximumAttempts: 3, initialInterval: '500ms', maximumInterval: '2s' },
});

// One Activity can process multiple chunks. Each external call is capped at
// seven seconds and the persistent run budget allows at most forty attempts.
const chunks = proxyActivities<ReturnType<typeof extractionActivities>>({
  startToCloseTimeout: '5m',
  heartbeatTimeout: '15s',
  retry: { maximumAttempts: 3, initialInterval: '500ms', maximumInterval: '2s' },
});

export async function extractionWorkflow(execution: Execution) {
  try {
    await extraction.prepareExtraction(execution);
    await chunks.simulateExtraction(execution);
    await extraction.consolidateResults(execution);
    await extraction.finalizeExtraction(execution);
  } catch {
    await extraction.failExtraction(execution);
    throw ApplicationFailure.nonRetryable('EXTRACTION_FAILED');
  }
}
