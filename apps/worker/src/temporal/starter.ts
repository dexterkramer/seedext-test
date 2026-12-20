import { Client, WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import type { Starter } from '../messaging/consume.js';
import type { extractionWorkflow } from './workflows.js';

export function workflowStarter(client: Client, taskQueue: string): Starter {
  return (workflowId, { runId, generation }, signal) =>
    client.connection.withAbortSignal(signal, async () => {
      const execution = { runId, generation };
      try {
        await client.workflow.start<typeof extractionWorkflow>('extractionWorkflow', {
          workflowId,
          taskQueue,
          args: [execution],
          memo: execution,
          workflowIdConflictPolicy: 'FAIL',
          workflowIdReusePolicy: 'REJECT_DUPLICATE',
        });
      } catch (error) {
        if (!(error instanceof WorkflowExecutionAlreadyStartedError)) throw error;
        const existing = await client.workflow.getHandle(workflowId).describe();
        if (
          existing.type !== 'extractionWorkflow' ||
          existing.taskQueue !== taskQueue ||
          existing.memo?.runId !== runId ||
          existing.memo.generation !== generation
        )
          throw new Error('Workflow identity mismatch', { cause: error });
      }
    });
}
