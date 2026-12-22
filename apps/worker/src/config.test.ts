import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { workerConfig } from './config.js';

const temporal = {
  TEMPORAL_ADDRESS: 'localhost:7233',
  TEMPORAL_NAMESPACE: 'default',
  TEMPORAL_TASK_QUEUE: 'seedext-probe',
};
const services = {
  ...temporal,
  DATABASE_URL: 'postgresql://localhost/test',
  RABBITMQ_URL: 'amqp://localhost',
};
const llm = { ...services, EXTRACTOR_MODE: 'llm', LLM_MODEL: 'gpt-4.1-mini' };
test('simulator defaults do not resolve or retain credentials', () => {
  expect(workerConfig({ ...services, LLM_API_KEY_FILE: 'missing' })).toEqual({
    ...services,
    EXTRACTOR_MODE: 'simulated',
    SIMULATOR_MODE: 'success',
    LOG_LEVEL: 'info',
    tracing: false,
  });
});
test('direct and mounted secrets are equivalent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'seedext-m02-'));
  const file = join(dir, 'key');
  try {
    writeFileSync(file, 'canary\r\n');
    const config = workerConfig({ ...llm, LLM_API_KEY_FILE: file });
    expect(config).toMatchObject({ ...llm, LLM_API_KEY: 'canary' });
    expect(config).toEqual(workerConfig({ ...llm, LLM_API_KEY: 'canary' }));
    expect(Object.isFrozen(config)).toBe(true);
  } finally {
    unlinkSync(file);
    rmdirSync(dir);
  }
});

test.each([
  { ...services, SIMULATOR_MODE: 'canary' },
  { ...services, LANGSMITH_TRACING: 'true' },
  llm,
  { ...llm, LLM_API_KEY: 'canary', LLM_MODEL: 'gpt-6-luna-unknown' },
  { ...llm, LLM_API_KEY: 'canary', LLM_MODEL: 'unsupported' },
  { ...llm, LLM_API_KEY: 'canary', LLM_ESCALATION_MODEL: 'bad model' },
  { ...llm, LLM_API_KEY: 'canary', LLM_PROMPT_CACHE: 'true' },
  { ...llm, LLM_API_KEY: 'canary', LANGSMITH_TRACING: 'true' },
  { ...llm, LLM_API_KEY: 'canary', LANGCHAIN_TRACING_V2: 'true' },
  { ...llm, LLM_API_KEY: ' ' },
  { ...llm, LLM_API_KEY: 'canary', LLM_MODEL: '' },
  { ...llm, LLM_API_KEY_FILE: 'missing-canary' },
  { ...llm, LLM_API_KEY: 'canary', LLM_API_KEY_FILE: 'canary' },
  { ...services, EXTRACTOR_MODE: 'canary' },
  { ...temporal, DATABASE_URL: services.DATABASE_URL },
  { ...temporal, RABBITMQ_URL: services.RABBITMQ_URL },
  { ...services, TEMPORAL_ADDRESS: undefined },
  { ...services, TEMPORAL_ADDRESS: 'http://canary:7233' },
  { ...services, TEMPORAL_ADDRESS: 'canary:65536' },
  { ...services, TEMPORAL_NAMESPACE: '' },
  { ...services, TEMPORAL_TASK_QUEUE: 'bad queue' },
  { ...services, RABBITMQ_URL: 'http://canary' },
  { ...services, RABBITMQ_URL_FILE: 'canary' },
])('rejects invalid worker settings safely %#', (env) => {
  const parse = () => workerConfig(env);
  expect(parse).toThrow(/Invalid settings|Cannot read|Conflicting/);
  expect(parse).not.toThrow(/canary/);
});
test('worker-only model selection defaults to no cache hint', () => {
  expect(
    workerConfig({ ...llm, LLM_API_KEY: 'canary', LLM_ESCALATION_MODEL: 'gpt-4.1' }),
  ).toMatchObject({ LLM_PROMPT_CACHE: 'off', LLM_ESCALATION_MODEL: 'gpt-4.1' });
});
