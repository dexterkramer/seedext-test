import { readFileSync } from 'node:fs';
import { z } from 'zod';

export type Env = Readonly<Record<string, string | undefined>>;
export const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).pipe(
  z.string().refine((value) => {
    const url = new URL(value);
    return Boolean(url.hostname && url.pathname.length > 1);
  }),
);
export const logLevel = z
  .enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'])
  .default('info');
export const positiveInt = (max: number) =>
  z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.int().positive().max(max));

export function parseConfig<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.') || 'configuration');
    throw new Error('Invalid settings: ' + fields.join(', '));
  }
  return result.data;
}

export function readSecret(env: Env, name: string, enabled = true) {
  const value = env[name];
  const file = env[name + '_FILE'];
  if (file !== undefined && value !== undefined) throw new Error('Conflicting sources for ' + name);
  if (!enabled) return undefined;
  if (file === undefined) return value?.trim();
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    throw new Error('Cannot read ' + name + '_FILE');
  }
}
