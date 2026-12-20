import { fileURLToPath } from 'node:url';
import { DefaultLogger, NativeConnection, Runtime, Worker } from '@temporalio/worker';
import { probe } from './activities.js';
import type { TemporalConfig } from './check.js';

// Native diagnostics can contain task tokens. Only forward severity.
export function installRuntime(report: (level: string) => void) {
  Runtime.install({
    shutdownSignals: [],
    telemetryOptions: { logging: { forward: {}, filter: { core: 'WARN', other: 'WARN' } } },
    logger: new DefaultLogger('WARN', ({ level }) => report(level)),
  });
}

export async function createProbeWorker(config: TemporalConfig, activity = probe) {
  const connection = await NativeConnection.connect({ address: config.TEMPORAL_ADDRESS });
  try {
    const worker = await Worker.create({
      connection,
      namespace: config.TEMPORAL_NAMESPACE,
      taskQueue: config.TEMPORAL_TASK_QUEUE,
      workflowsPath: fileURLToPath(
        new URL(
          import.meta.url.endsWith('.ts') ? './workflows.ts' : './workflows.js',
          import.meta.url,
        ),
      ),
      activities: { probe: activity },
      maxConcurrentActivityTaskExecutions: 2,
      maxConcurrentWorkflowTaskExecutions: 4,
      shutdownGraceTime: '4s',
      shutdownForceTime: '8s',
    });
    return { worker, connection };
  } catch (error) {
    await connection.close();
    throw error;
  }
}
