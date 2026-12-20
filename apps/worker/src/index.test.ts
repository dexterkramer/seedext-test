import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('worker entry point loads the workspace contract and exits successfully', () => {
  const entry = fileURLToPath(new URL('./index.ts', import.meta.url));
  const output = execFileSync(process.execPath, ['--import', 'tsx', entry], {
    encoding: 'utf8',
    timeout: 5000,
  });
  expect(output.trim()).toBe('worker scaffold ready');
});
