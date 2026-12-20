import { expect, test } from 'vitest';
import { applicationName } from './index.js';

test('only workspace applications have valid names', () => {
  expect(applicationName.options).toEqual(['api', 'web', 'worker']);
  expect(applicationName.safeParse('unknown').success).toBe(false);
});
