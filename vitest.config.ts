import { residentSheets } from './packages/client/src/gameplay-resident-build.js';
import { defineConfig } from 'vitest/config';
import { TimedSequencer } from './scripts/test-schedule.js';
import { testSuite } from './scripts/test-suites.js';

const suite = testSuite();

export default defineConfig({
  plugins: [residentSheets()],
  test: {
    include: [...suite.include],
    setupFiles: ['packages/world/src/account-characters.setup.ts'],
    sequence: { sequencer: TimedSequencer },
    // CI machines have four cores for this alone. Suites with wall-clock budgets run with
    // --no-file-parallelism (test:exhaustive, test:nightly). A local coverage run shares its
    // computer with other work, so there the CPU-heavy files keep running one at a time.
    fileParallelism: process.env.CI === 'true' || !process.argv.includes('--coverage'),
    // The limit only catches a hang: scripts/test-timings.json is where slow files show. A release
    // runs on the shared game host, where a test can take three times as long as in CI.
    testTimeout: process.argv.includes('--coverage') ? 120_000 : 60_000,
    exclude: [...suite.exclude, ...process.env.ORCHARD_TEST_LICENSED_ART === '0' ? [
      'packages/tools/src/hearth-architecture-assets.test.ts',
      'packages/tools/src/hearth-bridge-assets.test.ts',
      'packages/tools/src/hearth-icon-assets.test.ts',
      'packages/tools/src/hearth-pavement-assets.test.ts',
      'packages/tools/src/empty-terrain-assets.test.ts',
      'packages/tools/src/hearth-resource-assets.test.ts',
      'packages/tools/src/hearth-seating-assets.test.ts',
      'packages/tools/src/hearth-village-assets.test.ts',
      'packages/tools/src/hearth-volcano-scenery-assets.test.ts',
    ] : []],
    coverage: {
      provider: 'v8',
      include: ['packages/sim/src/**/*.ts'],
      exclude: ['packages/sim/src/**/*.fixture.ts'],
      // Enforced in CI on what packages/sim's own tests cover, and here on the whole suite (`npm run test:coverage`).
      thresholds: { lines: 80, functions: 80, statements: 80, branches: 70 },
    },
  },
});
