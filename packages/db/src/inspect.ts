import { loadFixtures } from './fixtures.js';
try {
  console.log(JSON.stringify(loadFixtures().report));
} catch {
  console.error('Fixture validation failed');
  process.exitCode = 1;
}
