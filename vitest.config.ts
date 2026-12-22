import { residentSheets } from './packages/client/src/gameplay-resident-build.js';
import { defineConfig } from 'vitest/config';
import { TimedSequencer } from './scripts/test-schedule.js';

export default defineConfig({
  plugins: [residentSheets()],
  test: {
    include: ['packages/**/*.test.ts', 'scripts/*.test.ts'],
    setupFiles: ['packages/world/src/account-characters.setup.ts'],
    sequence: { sequencer: TimedSequencer },
    // CI machines have four cores for this alone. Suites with wall-clock budgets run with
    // --no-file-parallelism (test:exhaustive, test:nightly). A local coverage run shares its
    // computer with other work, so there the CPU-heavy files keep running one at a time.
    fileParallelism: process.env.CI === 'true' || !process.argv.includes('--coverage'),
    // Coverage instruments large world-generation fixtures on hosted CPUs.
    // The limit only catches a hang. CI keeps it tight so slow tests are noticed; a
    // release runs on the shared game host, where the same tests can take three times as long.
    testTimeout: process.argv.includes('--coverage') ? 120_000 : process.env.CI === 'true' ? 15_000 : 60_000,
    exclude: process.env.ORCHARD_TEST_LICENSED_ART === '0' ? [
      'packages/tools/src/hearth-architecture-assets.test.ts',
      'packages/tools/src/hearth-bridge-assets.test.ts',
      'packages/tools/src/hearth-icon-assets.test.ts',
      'packages/tools/src/hearth-pavement-assets.test.ts',
      'packages/tools/src/empty-terrain-assets.test.ts',
      'packages/tools/src/hearth-resource-assets.test.ts',
      'packages/tools/src/hearth-seating-assets.test.ts',
      'packages/tools/src/hearth-village-assets.test.ts',
      'packages/tools/src/hearth-volcano-scenery-assets.test.ts',
    ] : [],
    coverage: {
      provider: 'v8',
      include: ['packages/sim/src/**/*.ts'],
      exclude: ['packages/sim/src/**/*.fixture.ts'],
      // CI shards each see part of the suite; thresholds are enforced once, on the
      // merged report (vitest --merge-reports --coverage). Local `npm run test:coverage`
      // runs never set ORCHARD_COVERAGE_SHARD; `npm test` and the release gates skip coverage.
      thresholds: process.env.ORCHARD_COVERAGE_SHARD === '1'
        ? undefined
        : { lines: 80, functions: 80, statements: 80, branches: 70 },
    },
  },
});
