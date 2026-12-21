import { test, expect } from 'vitest';
import { operations, Metrics } from './operations.js';

test('probes fail closed without diagnostics, recover and never share registries', async () => {
  const metrics = new Metrics();
  let online = false;
  const app = operations(metrics, {
    postgres: async () => {
      if (!online) throw new Error('private-canary');
    },
  });
  try {
    expect((await app.inject('/health/live')).statusCode).toBe(200);
    expect((await app.inject('/health/ready')).statusCode).toBe(503);
    const down = await app.inject('/metrics');
    expect(down.statusCode).toBe(200);
    expect(down.body).toContain('seedext_dependency_up{dependency="postgres"} 0');
    expect(down.body).not.toContain('private-canary');
    online = true;
    expect((await app.inject('/health/ready')).statusCode).toBe(200);
    expect((await app.inject('/metrics')).body).toContain(
      'seedext_dependency_up{dependency="postgres"} 1',
    );
    expect(await new Metrics().registry.metrics()).not.toContain('dependency="postgres"');
  } finally {
    await app.close();
  }
});
