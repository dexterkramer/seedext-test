import { test, expect } from 'vitest';
import { operationsAddress } from './index.js';

test('operations listeners default to separate loopback ports and reject malformed overrides', () => {
  expect(operationsAddress({}, 'api')).toEqual({ host: '127.0.0.1', port: 9101 });
  expect(operationsAddress({}, 'worker')).toEqual({ host: '127.0.0.1', port: 9102 });
  for (const env of [{ OPS_PORT: '0' }, { OPS_PORT: '65536' }, { OPS_HOST: 'private-canary' }]) {
    const parse = () => operationsAddress(env, 'worker');
    expect(parse).toThrow(/Invalid settings/);
    expect(parse).not.toThrow(/private-canary/);
  }
});
