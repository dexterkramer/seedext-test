import { expect, test } from 'vitest';
import { webConfig } from './config';
test('web only accepts the same-origin tRPC path', () => {
  expect(webConfig(undefined)).toEqual({ apiPath: '/trpc' });
  expect(webConfig('/trpc')).toEqual({ apiPath: '/trpc' });
  expect(() => webConfig('https://private.invalid')).toThrow(/^Invalid VITE_API_PATH$/);
});
