import { databaseUrl, logLevel, parseConfig, readSecret, type Env } from '@seedext/config';
import { z } from 'zod';

const infrastructure = {
  DATABASE_URL: databaseUrl,
  RABBITMQ_URL: z
    .url({ protocol: /^amqps?$/ })
    .pipe(z.string().refine((value) => Boolean(new URL(value).hostname))),
  LOG_LEVEL: logLevel,
};
const schema = z
  .discriminatedUnion('EXTRACTOR_MODE', [
    z.object({ EXTRACTOR_MODE: z.literal('simulated'), ...infrastructure }),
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
    RABBITMQ_URL: readSecret(env, 'RABBITMQ_URL'),
    EXTRACTOR_MODE: mode,
    LOG_LEVEL: env.LOG_LEVEL,
    LLM_MODEL: env.LLM_MODEL,
    LLM_API_KEY: readSecret(env, 'LLM_API_KEY', mode === 'llm'),
  });
}
