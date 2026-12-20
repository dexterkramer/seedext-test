import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'journey.pw.ts',
  timeout: 120000,
  expect: { timeout: 15000 },
  workers: 1,
  use: {
    actionTimeout: 15000,
    channel: process.platform === 'win32' ? 'chrome' : undefined,
    locale: 'en-GB',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
});
