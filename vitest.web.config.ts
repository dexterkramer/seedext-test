import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/web/test/*.integration.tsx'],
    environment: 'jsdom',
    globalSetup: ['./tests/web-stack.ts'],
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
