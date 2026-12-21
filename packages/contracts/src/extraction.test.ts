import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { extractionDetails, retryInput, runStatus, statusInput } from './extraction.js';

const key = {
  meetingId: '00000000-0000-4000-8000-000000000001',
  runId: randomUUID(),
  generation: 1,
};
test('retry requires a run, meeting and positive generation, with no authority fields', () => {
  expect(retryInput.parse(key)).toEqual(key);
  for (const change of [
    { generation: 0 },
    { generation: undefined },
    { runId: 'other' },
    { role: 'ADMIN' },
  ]) {
    expect(retryInput.safeParse({ ...key, ...change }).success).toBe(false);
  }
  expect(statusInput.safeParse({ ...key }).success).toBe(false);
});
test('run progress, state and safe error codes agree', () => {
  const pending = { ...key, state: 'PENDING', progress: 0, errorCode: null };
  expect(runStatus.parse(pending)).toEqual(pending);
  for (const change of [
    { state: 'FAILED' },
    { state: 'COMPLETED' },
    { progress: 100 },
    { progress: -1 },
    { result: {} },
    { state: 'FAILED', errorCode: 'private error' },
  ]) {
    expect(runStatus.safeParse({ ...pending, ...change }).success).toBe(false);
  }
});

test('details expose only bounded run aggregates, even for empty ledgers', () => {
  const summary = {
    mode: 'simulated',
    models: [],
    chunks: 0,
    actions: 0,
    decisions: 0,
    durationMs: null,
    usage: null,
  };
  expect(extractionDetails.parse(summary)).toEqual(summary);
  for (const change of [
    { chunks: -1 },
    { durationMs: -1 },
    { mode: 'other' },
    { result: [] },
    { usage: { history: [] } },
  ])
    expect(extractionDetails.safeParse({ ...summary, ...change }).success).toBe(false);
});
