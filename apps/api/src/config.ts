import { logLevel, parseConfig, positiveInt, type Env } from '@seedext/config';
import { z } from 'zod';

const schema = z
  .object({
    APP_MODE: z.literal('demo'),
    API_HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
    API_PORT: positiveInt(65535).default(3000),
    API_RATE_LIMIT: positiveInt(10000).default(120),
    LOG_LEVEL: logLevel,
  })
  .readonly();

export function apiConfig(env: Env) {
  return parseConfig(schema, env);
}
export type ApiConfig = ReturnType<typeof apiConfig>;
