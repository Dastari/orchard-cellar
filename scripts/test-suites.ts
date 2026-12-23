/** The one list of what runs where. `vitest.config.ts` reads it through ORCHARD_TEST_SUITE; without that variable a run
 * takes every test file, or those named on the command line. */

/** Wall-clock budgets and the heaviest map builds: one file at a time, never with coverage. */
export const EXHAUSTIVE_TESTS = [
  'packages/sim/src/survival-world.test.ts',
  'packages/tools/src/hearth-village-access.test.ts',
  'packages/studio/src/tools/map/editor-terrain-build.test.ts',
  'packages/ui/src/kit/runtime/app-performance.test.ts',
  'packages/studio/src/tools/build-canvas.test.ts',
  'packages/studio/src/tools/map/selection-inspection.test.ts',
] as const;

/** Generator and chunk parity over the whole island: every night and in every release, not on a pull request. */
export const NIGHTLY_TESTS = [
  'packages/sim/src/procedural-terrain.test.ts',
  'scripts/world-chunk-parity.test.ts',
  'scripts/chunk-render-window-parity.test.ts',
  'scripts/chunk-map-records-parity.test.ts',
  'scripts/chunk-collision-parity.test.ts',
  'scripts/chunk-collision-parity-authored.test.ts',
  'scripts/chunk-window-move-timing.test.ts',
  'scripts/world-chunk-authority.test.ts',
  'scripts/world-chunk-runtime-assembler.test.ts',
  'scripts/world-chunk-runtime-assembler-authored.test.ts',
  'scripts/world-chunk-authority-dispatch.test.ts',
  'scripts/world-chunk-combat-policy-parity.test.ts',
  'scripts/world-chunk-static-view-parity.test.ts',
  'scripts/traversal-runtime-parity.test.ts',
  'scripts/world-chunk-obstacle-density.test.ts',
  'scripts/precomputed-survival-collision.test.ts',
  'packages/engine/src/cell-parts-parity.test.ts',
  'scripts/legacy-cooking-release-gate.test.ts',
  'scripts/world-chunk-document-round-trip.test.ts',
  'scripts/world-chunk-document-idempotence.test.ts',
  'packages/studio/src/world-chunks/publication-materialize.test.ts',
  'packages/terrain-painter/src/rock-meets-2.test.ts',
  'packages/terrain-painter/src/rock-meets-3.test.ts',
] as const;

/** Left out of CI, which has no licensed vendor sheets (ORCHARD_TEST_LICENSED_ART=0). */
export const LICENSED_ART_TESTS = [
  'packages/tools/src/hearth-architecture-assets.test.ts',
  'packages/tools/src/hearth-bridge-assets.test.ts',
  'packages/tools/src/hearth-icon-assets.test.ts',
  'packages/tools/src/hearth-pavement-assets.test.ts',
  'packages/tools/src/empty-terrain-assets.test.ts',
  'packages/tools/src/hearth-resource-assets.test.ts',
  'packages/tools/src/hearth-seating-assets.test.ts',
  'packages/tools/src/hearth-village-assets.test.ts',
  'packages/tools/src/hearth-volcano-scenery-assets.test.ts',
] as const;

/** CI runs these files, but without the cases that need vendor sheets or archives of this computer. */
export const LOCAL_FILE_TESTS = [
  'packages/tools/src/assets/plain-icon-sources.test.ts',
  'packages/tools/src/assets/premium-icons.test.ts',
  'packages/tools/src/assets/food-alchemy-icons.test.ts',
  'packages/world/src/freight-transport.test.ts',
] as const;

/** Fails when the generated assets of this checkout are older than their sources. CI builds its own. */
const STALE_ASSET_TEST = 'packages/tools/src/export-hearth-map.test.ts';

/** Heavy enough to run alone in `npm test` as well. */
const LOCAL_EXHAUSTIVE_TESTS = ['packages/sim/src/procedural-terrain.test.ts', ...EXHAUSTIVE_TESTS] as const;

const ALL_TESTS = ['packages/**/*.test.ts', 'scripts/*.test.ts'] as const;
const SIM_TESTS = 'packages/sim/**/*.test.ts';

export interface TestSuite { readonly include: readonly string[]; readonly exclude: readonly string[] }

export const TEST_SUITES = {
  /** `npm test`, first part. */
  parallel: { include: ALL_TESTS, exclude: LOCAL_EXHAUSTIVE_TESTS },
  /** `npm test`, second part. */
  exhaustive: { include: LOCAL_EXHAUSTIVE_TESTS, exclude: [] },
  /** CI. Coverage nearly doubles the time of a test, and only packages/sim has thresholds, so only its own tests carry it. */
  'ci-sim': { include: [SIM_TESTS], exclude: [...EXHAUSTIVE_TESTS, ...NIGHTLY_TESTS] },
  'ci-rest': { include: ALL_TESTS, exclude: [SIM_TESTS, ...EXHAUSTIVE_TESTS, ...NIGHTLY_TESTS] },
  'ci-exhaustive': { include: EXHAUSTIVE_TESTS, exclude: [] },
  nightly: { include: NIGHTLY_TESTS, exclude: [] },
  /** What a release still runs itself after CI passed its commit (scripts/release-tests.ts). */
  release: { include: [...NIGHTLY_TESTS, ...LICENSED_ART_TESTS, ...LOCAL_FILE_TESTS, STALE_ASSET_TEST], exclude: [] },
} as const satisfies Record<string, TestSuite>;

export function testSuite(name = process.env['ORCHARD_TEST_SUITE']): TestSuite {
  if (name === undefined || name === '') return { include: ALL_TESTS, exclude: [] };
  const suite = (TEST_SUITES as Record<string, TestSuite>)[name];
  if (suite === undefined) throw new Error(`Unknown ORCHARD_TEST_SUITE ${name}`);
  return suite;
}
