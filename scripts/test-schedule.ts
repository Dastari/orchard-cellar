import { readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

/** Seconds each slow test file took in CI (import and tests, with coverage). Refresh with
 * `npm run test:timings -- <run id>`. Old numbers only make the shards less even; they never skip a file. */
export type TestTimings = Readonly<Record<string, number>>;

/** Files under a second are not listed. */
const UNLISTED_SECONDS = 0.5;

export function readTestTimings(): TestTimings {
  return JSON.parse(readFileSync(new URL('./test-timings.json', import.meta.url), 'utf8')) as TestTimings;
}

export function testSeconds(path: string, timings: TestTimings): number {
  return timings[path] ?? UNLISTED_SECONDS;
}

/** Longest first, by path when equal, so every machine works from the same order. */
export function slowestFirst(paths: readonly string[], timings: TestTimings): string[] {
  return [...paths].sort((left, right) => testSeconds(right, timings) - testSeconds(left, timings) || (left < right ? -1 : left > right ? 1 : 0));
}

/** Gives each file, longest first, to the shard with the least work so far. */
export function balanceShards(paths: readonly string[], count: number, timings: TestTimings): string[][] {
  const shards = Array.from({ length: count }, () => ({ seconds: 0, paths: [] as string[] }));
  for (const path of slowestFirst(paths, timings)) {
    const shard = shards.reduce((least, candidate) => candidate.seconds < least.seconds ? candidate : least);
    shard.paths.push(path);
    shard.seconds += testSeconds(path, timings);
  }
  return shards.map((shard) => shard.paths);
}

/** Shards by measured time, and starts the longest files of a shard first so no worker ends on a long one. */
export class TimedSequencer extends BaseSequencer {
  private readonly timings = readTestTimings();

  private path(file: TestSpecification): string {
    return relative(this.ctx.config.root, file.moduleId).split(sep).join('/');
  }

  private pick(files: TestSpecification[], paths: readonly string[]): TestSpecification[] {
    const byPath = new Map(files.map((file) => [this.path(file), file]));
    return paths.map((path) => byPath.get(path)!);
  }

  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    return this.pick(files, balanceShards(files.map((file) => this.path(file)), count, this.timings)[index - 1]!);
  }

  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    return this.pick(files, slowestFirst(files.map((file) => this.path(file)), this.timings));
  }
}
