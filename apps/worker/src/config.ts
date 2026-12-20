import { databaseUrl, logLevel, parseConfig, readSecret, type Env } from '@seedext/config';
import { z } from 'zod';

const infrastructure = {
  TEMPORAL_ADDRESS: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]*:[1-9]\d{0,4}$/i)
    .refine((value) => Number(value.split(':')[1]) <= 65535),
  TEMPORAL_NAMESPACE: z.string().regex(/^[\w.-]{1,128}$/),
  TEMPORAL_TASK_QUEUE: z.string().regex(/^[\w.-]{1,128}$/),
  DATABASE_URL: databaseUrl,
  RABBITMQ_URL: z
    .url({ protocol: /^amqps?$/ })
    .pipe(z.string().refine((value) => Boolean(new URL(value).hostname))),
  LOG_LEVEL: logLevel,
};
const schema = z
  .discriminatedUnion('EXTRACTOR_MODE', [
    z.object({
      EXTRACTOR_MODE: z.literal('simulated'),
      SIMULATOR_MODE: z.enum(['success', 'fail-first-generation', 'transient']).default('success'),
      ...infrastructure,
    }),
    z.object({
      EXTRACTOR_MODE: z.literal('llm'),
      ...infrastructure,
      LLM_MODEL: z.string().trim().min(1),
      LLM_API_KEY: z.string().min(1),
    }),
  ])
  .readonly();

export function workerConfig(env: Env) {
  const mode = env.EXTRACTOR_MODE ?? 'simulated';
  return parseConfig(schema, {
    DATABASE_URL: readSecret(env, 'DATABASE_URL'),
    TEMPORAL_ADDRESS: env.TEMPORAL_ADDRESS,
    TEMPORAL_NAMESPACE: env.TEMPORAL_NAMESPACE,
    TEMPORAL_TASK_QUEUE: env.TEMPORAL_TASK_QUEUE,
    RABBITMQ_URL: readSecret(env, 'RABBITMQ_URL'),
    EXTRACTOR_MODE: mode,
    SIMULATOR_MODE: env.SIMULATOR_MODE,
    LOG_LEVEL: env.LOG_LEVEL,
    LLM_MODEL: env.LLM_MODEL,
    LLM_API_KEY: readSecret(env, 'LLM_API_KEY', mode === 'llm'),
  });
}
