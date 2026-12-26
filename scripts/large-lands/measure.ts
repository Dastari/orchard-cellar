/** What a larger land costs the world module, offline. One size per run:
 * node --expose-gc --import tsx scripts/large-lands/measure.ts <publication folder> <columns> <rows> [spaceId] [blob folder] */
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { TILE_SIZE_FIXED, zoneAt, type ZoneContentDefinition } from '@orchard/sim';
import { assembleChunkLiveIslandRuntime } from '../../packages/world/src/content/chunk-authority-runtime.js';
import { validateShadowPublication } from '../../packages/world/src/content/chunk-shadow-runtime.js';
import { composeLiveIslandCollision } from '../../packages/world/src/content/live-island-composition.js';
import { collisionWithinChunkScope, tickCollisionChunkScope } from '../../packages/world/src/tick-collision-scope.js';
import { syntheticLand } from './synthetic-land.js';

const [folder, columns, rows, space, blobFolder] = process.argv.slice(2);
const land = syntheticLand(folder!, Number(columns), Number(rows), { ...(space === undefined ? {} : { spaceId: Number(space) }), ...(blobFolder === undefined ? {} : { blobFolder }) });
const { manifest, blobs } = land, manifestJson = JSON.stringify(manifest), readBlob = (hash: string): Uint8Array | undefined => blobs.get(hash);
const MB = 1024 * 1024, round = (value: number, digits = 1): number => Number(value.toFixed(digits));
const middle = (samples: number[]): number => round([...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)]!, 2);
const worst = (samples: number[]): number => round([...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1]!, 2);
const memory = (): number => { globalThis.gc?.(); globalThis.gc?.(); const { heapUsed, arrayBuffers } = process.memoryUsage(); return heapUsed + arrayBuffers; };
const timed = <T>(work: () => T, times: number): { readonly ms: number[]; readonly last: T } => {
  const ms: number[] = []; let last!: T;
  for (let index = 0; index < times; index++) { const from = performance.now(); last = work(); ms.push(performance.now() - from); }
  return { ms, last };
};

const bytes = [...blobs.values()].reduce((sum, blob) => sum + blob.byteLength, 0);
let check: { ms: number[] } | string;
try { check = timed(() => validateShadowPublication({ manifestJson, contentHash: 'c', expectedRevision: 0 }, { mapRevision: manifest.sourceRevision, mapHash: manifest.sourceHash, contentHash: 'c', shadowRevision: 0 }, readBlob), 3); } catch (error) { check = (error as Error).message; }
const before = memory();
const assembled = timed(() => assembleChunkLiveIslandRuntime(manifest, readBlob, { contentHash: 'c' }), 3), runtime = assembled.last;
const kept = memory() - before;

const base = { width: manifest.width, height: manifest.height, blocked: runtime.ground.blocked, obstacles: [] };
const step = (players: readonly { chunkX: number; chunkY: number }[]): number => {
  const scope = new Set(tickCollisionChunkScope(players, []).keys());
  return (['ground', 'water'] as const).reduce((sum, medium) => sum + (collisionWithinChunkScope(composeLiveIslandCollision(base, runtime, medium, scope), scope).obstacles?.length ?? 0), 0);
};
const small = manifest.width / 16, high = manifest.height / 16;
step([{ chunkX: 3, chunkY: 3 }]);
const still = timed(() => step([{ chunkX: small >> 1, chunkY: high >> 1 }]), 200);
let tick = 0;
const walking = timed(() => { tick++; return step(Array.from({ length: 6 }, (_, who) => ({ chunkX: (tick + who * 17) % small, chunkY: (tick + who * 29) % high }))); }, 200);

// Thirty zones with a thousand corners each, asked for every enemy of a busy step.
const zones = new Map(Array.from({ length: 30 }, (_, index): [string, ZoneContentDefinition] => {
  const x = (index % 6) * 120, y = Math.floor(index / 6) * 120, id = `zone:z${index}` as const;
  return [id, { id, kind: 'zone', schemaVersion: 1, name: 'z', space: 'space:island', levels: [1, 2], biome: 'moor',
    areas: [Array.from({ length: 1_000 }, (_, at) => { const turn = at / 1_000 * Math.PI * 2, far = 40 + (at % 7) * 2; return [Math.round(x + 60 + Math.cos(turn) * far), Math.round(y + 60 + Math.sin(turn) * far)] as const; })] }];
})), content = { zones, spaces: new Map([['space:island', { spaceId: 0 }]]) };
const first = performance.now(); for (let y = 0; y < 720; y++) zoneAt(content, 0, 300, y); const everyRow = performance.now() - first;
const asks = timed(() => { let hits = 0; for (let index = 0; index < 100_000; index++) if (zoneAt(content, 0, index * 7 % 720, index * 13 % 720) !== null) hits++; return hits; }, 5);

console.log(JSON.stringify({
  tiles: `${manifest.width}x${manifest.height}`, chunks: manifest.chunks.length, complete: runtime.complete, issues: runtime.issues.slice(0, 2),
  published: { mb: round(bytes / MB), gzipMb: round([...blobs.values()].filter((_, index) => index % 5 === 0).reduce((sum, blob) => sum + gzipSync(blob, { level: 6 }).byteLength, 0) * 5 / MB), manifestMb: round(manifestJson.length / MB, 2) },
  checkMs: typeof check === 'string' ? check : middle(check.ms), assembleMs: middle(assembled.ms), keptMb: round(kept / MB),
  obstacles: (runtime.ground.obstacles?.length ?? 0) + runtime.baseObstacles.ground.length,
  stepMs: { still: middle(still.ms), sixWalking: middle(walking.ms), sixWalkingWorst: worst(walking.ms) },
  zones: { everyRowOnceMs: round(everyRow), microsecondsPerAsk: round(middle(asks.ms) / 100, 3) },
}));
void TILE_SIZE_FIXED;
