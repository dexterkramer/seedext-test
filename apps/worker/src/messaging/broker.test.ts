import { randomUUID } from 'node:crypto';
import { extractionRequested } from '@seedext/db';
import { expect, test } from 'vitest';
import { initiationId } from './broker.js';

const event = { runId: randomUUID(), generation: 1, correlationId: randomUUID() };

test('only canonical IDs and positive database generations cross the broker', () => {
  expect(extractionRequested.parse(event)).toEqual(event);
  for (const change of [
    { runId: 'm-001' },
    { correlationId: undefined },
    { correlationId: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA' },
    { generation: 0 },
    { generation: 1.5 },
    { generation: 2147483648 },
    { transcript: true },
  ]) {
    expect(extractionRequested.safeParse({ ...event, ...change }).success).toBe(false);
  }
});

test('initiation identity is stable across retries and distinct per generation', () => {
  const retry = { ...event, correlationId: randomUUID() };
  expect(initiationId(retry)).toBe(initiationId(event));
  expect(initiationId({ ...event, generation: 2 })).not.toBe(initiationId(event));
});
