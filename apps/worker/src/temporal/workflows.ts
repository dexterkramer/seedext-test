import { proxyActivities } from '@temporalio/workflow';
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
