import { applicationName } from '@seedext/contracts';
import { createLogger } from '@seedext/observability';
import { workerConfig } from './config.js';

try {
  const config = workerConfig(process.env);
  createLogger(config.LOG_LEVEL).info({
    event: 'worker scaffold ready',
    service: applicationName.enum.worker,
    mode: config.EXTRACTOR_MODE,
  });
} catch {
  console.error('Invalid worker configuration');
  process.exitCode = 1;
}
