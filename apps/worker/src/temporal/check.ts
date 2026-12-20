import { Connection } from '@temporalio/client';
import type { workerConfig } from '../config.js';

export type TemporalConfig = Pick<
  ReturnType<typeof workerConfig>,
  'TEMPORAL_ADDRESS' | 'TEMPORAL_NAMESPACE' | 'TEMPORAL_TASK_QUEUE'
>;

export async function checkTemporal(config: TemporalConfig) {
  const connection = await Connection.connect({
    address: config.TEMPORAL_ADDRESS,
    connectTimeout: 2500,
  });
  try {
    await connection.withDeadline(Date.now() + 2500, () =>
      connection.workflowService.describeNamespace({ namespace: config.TEMPORAL_NAMESPACE }),
    );
  } finally {
    await connection.close();
  }
}
