import { logLevel, parseConfig, readSecret, type Env } from '@seedext/config';
import { z } from 'zod';

const schema = z
  .discriminatedUnion('EXTRACTOR_MODE', [
    z.object({ EXTRACTOR_MODE: z.literal('simulated'), LOG_LEVEL: logLevel }),
    z.object({
      EXTRACTOR_MODE: z.literal('llm'),
      LOG_LEVEL: logLevel,
      LLM_MODEL: z.string().trim().min(1),
      LLM_API_KEY: z.string().min(1),
    }),
  ])
  .readonly();

export function workerConfig(env: Env) {
  const mode = env.EXTRACTOR_MODE ?? 'simulated';
  return parseConfig(schema, {
    EXTRACTOR_MODE: mode,
    LOG_LEVEL: env.LOG_LEVEL,
    LLM_MODEL: env.LLM_MODEL,
    LLM_API_KEY: readSecret(env, 'LLM_API_KEY', mode === 'llm'),
  });
}
