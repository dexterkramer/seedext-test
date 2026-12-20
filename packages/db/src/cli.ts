import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { databaseUrl, parseConfig, readSecret } from '@seedext/config';
import { database } from './index.js';
import { loadFixtures } from './fixtures.js';
import { importFixtures } from './import.js';

const command = process.argv[2];
try {
  const url = parseConfig(databaseUrl, readSecret(process.env, 'DATABASE_URL'));
  if (command === 'migrate') {
    // Keep CLI diagnostics containing deployment details out of container logs.
    const require = createRequire(import.meta.url);
    const manifest = require.resolve('prisma/package.json');
    const cli = join(dirname(manifest), require(manifest).bin.prisma);
    execFileSync(process.execPath, [cli, 'migrate', 'deploy'], {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe',
      timeout: 90000,
    });
    console.log('Database migrations applied');
  } else if (command === 'import') {
    const data = loadFixtures();
    const db = database(url);
    try {
      const report = await importFixtures(db, data);
      console.log(JSON.stringify(report));
    } finally {
      await db.$disconnect();
    }
  } else throw new Error('Unsupported command');
} catch (error) {
  const code =
    error instanceof Error && 'code' in error && /^P\d{4}$/.test(String(error.code))
      ? error.code
      : '';
  console.error(
    command === 'migrate' ? 'Database migration failed' : 'Fixture import failed',
    code,
  );
  process.exitCode = 1;
}
