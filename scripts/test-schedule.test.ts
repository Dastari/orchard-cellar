import { existsSync, globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { balanceShards, slowestFirst } from './test-schedule.js';
import { LICENSED_ART_TESTS, testSuite, TEST_SUITES } from './test-suites.js';
import { reportFiles, shardTimings, timingsOf } from './update-test-timings.js';

const timings = { 'a.test.ts': 90, 'b.test.ts': 60, 'c.test.ts': 40, 'd.test.ts': 30 };
const paths = ['new.test.ts', 'd.test.ts', 'c.test.ts', 'b.test.ts', 'a.test.ts', 'other.test.ts'];

describe('test shards', () => {
  it('runs every file exactly once, whatever order the files come in and whether they have a timing', () => {
    for (const count of [1, 2, 3, 5, 9]) {
      const shards = balanceShards(paths, count, timings);
      expect(shards).toHaveLength(count);
      expect(shards.flat().sort()).toEqual([...paths].sort());
      expect(balanceShards([...paths].reverse(), count, timings)).toEqual(shards);
    }
  });

  it('spreads the measured time and starts with the longest file', () => {
    expect(slowestFirst(paths, timings).slice(0, 4)).toEqual(['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts']);
    expect(balanceShards(paths, 2, timings)).toEqual([
      ['a.test.ts', 'd.test.ts'], ['b.test.ts', 'c.test.ts', 'new.test.ts', 'other.test.ts']]);
  });

  it('compares files at the same runner speed, keeping real outliers and new files', () => {
    const group = (prefix: string, ms: number) => Array.from({ length: 11 }, (_, i) => ({
      name: prefix + i, collectDuration: ms / 4, result: { duration: ms * 3 / 4 },
    }));
    const fast = group('f', 6000), slow = group('s', 12000);
    const previous = Object.fromEntries([...fast, ...slow].map(file => [file.name, 9]));
    slow[0]!.result.duration += 12000;
    const next = shardTimings([fast, [...slow, { name: 'new', collectDuration: 4000 }]], previous);
    expect(next).toEqual({ ...previous, s0: 18, new: 3 });
    expect(shardTimings([slow, fast], {})).toEqual(timingsOf([...slow, ...fast]));
    expect(shardTimings([fast, slow.slice(0, 2)], previous)).toEqual(timingsOf([...fast, ...slow.slice(0, 2)]));
  });

  it('reads the times of a vitest report', () => {
    // [[files]] where one file object holds strings and a nested result, in flatted form.
    const blob = JSON.stringify([['1'], ['2'], { filepath: '3', name: '4', collectDuration: 500, result: '5' }, '/x/a.test.ts', 'a.test.ts', { duration: 1250 }]);
    expect(timingsOf(reportFiles(blob))).toEqual({ 'a.test.ts': 1.8 });
    expect(timingsOf([{ name: 'quick.test.ts', collectDuration: 100, result: { duration: 200 } }])).toEqual({});
  });
});

describe('test suites', () => {
  const root = new URL('..', import.meta.url);
  const all = testSuite('').include.flatMap((pattern) => globSync(pattern, { cwd: root, exclude: (name) => name === 'node_modules' }));
  const files = (name: string): string[] => {
    const { include, exclude } = testSuite(name);
    const matches = (patterns: readonly string[]) => new Set(patterns.flatMap((pattern) => globSync(pattern, { cwd: root, exclude: (entry) => entry === 'node_modules' })));
    const left = matches(exclude);
    return [...matches(include)].filter((path) => !left.has(path));
  };

  it('runs every test file in exactly one CI job or in the nightly run', () => {
    expect(all.length).toBeGreaterThan(1000);
    expect(['ci-sim', 'ci-rest', 'ci-exhaustive', 'nightly'].flatMap(files).sort()).toEqual([...all].sort());
  });

  it('leaves nothing to CI alone in a release: what CI skips or cannot fully run is in the release suite', () => {
    const release = files('release');
    for (const path of [...files('nightly'), ...LICENSED_ART_TESTS]) expect(release, path).toContain(path);
    // A case that needs licensed sheets, or files of this computer, is skipped in CI without a word.
    const skipping = all.filter((path) => path !== 'scripts/test-schedule.test.ts'
      && /ORCHARD_TEST_LICENSED_ART|(?:skipIf|runIf)\((?:!localSourcesPresent|existsSync)/u.test(readFileSync(new URL(path, root), 'utf8')));
    expect(skipping.length).toBeGreaterThan(3);
    expect(skipping.filter((path) => !release.includes(path))).toEqual([]);
  });

  it('runs every test file once in `npm test`, and lists no file that is gone', () => {
    expect([...files('parallel'), ...files('exhaustive')].sort()).toEqual([...all].sort());
    const listed = Object.values(TEST_SUITES).flatMap(({ include, exclude }) => [...include, ...exclude]).filter((path) => !path.includes('*'));
    expect(listed.filter((path) => !existsSync(new URL(path, root)))).toEqual([]);
    expect(() => testSuite('nihgtly')).toThrow('Unknown ORCHARD_TEST_SUITE nihgtly');
  });
});

describe('asset cache in CI', () => {
  it('has every source file of the asset build in its key', () => {
    const action = readFileSync(new URL('../.github/actions/setup/action.yml', import.meta.url), 'utf8');
    const listed = /hashFiles\(([^)]*)\)/.exec(action)![1]!.split(',').map((part) => part.trim().replace(/^'|'$/g, ''));
    const covered = (path: string): boolean => listed.some((glob) => glob.endsWith('/**') ? path.startsWith(glob.slice(0, -2)) : glob === path);
    const visited = new Set<string>();
    const visit = (path: string): void => {
      if (visited.has(path)) return;
      visited.add(path);
      const url = new URL(`../${path}`, import.meta.url);
      for (const [, specifier] of readFileSync(url, 'utf8').matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
        const shared = /^@orchard\/ui\/(.+)$/.exec(specifier!)?.[1];
        if (shared !== undefined) { visit(`packages/ui/src/${shared}.ts`); continue; }
        expect(specifier!.startsWith('.') || specifier!.startsWith('node:'), `${path} imports ${specifier}`).toBe(true);
        if (specifier!.startsWith('.')) visit(new URL(specifier!.replace(/\.js$/, '.ts'), url).pathname.slice(new URL('..', import.meta.url).pathname.length));
      }
    };
    visit('packages/tools/src/build-atlas.ts');
    visit('packages/tools/src/copy-ui-public.ts');
    expect(visited.size).toBeGreaterThan(10);
    expect([...visited].filter((path) => !covered(path))).toEqual([]);
  });
});
