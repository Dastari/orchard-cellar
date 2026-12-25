// Opt-in from repo root: node --import tsx scripts/benchmark-world-collision-runtime.ts /path/to/live-map.json
// Measures atomic publication validation, cold chunk runtime assembly, and per-tick scoped collision rebuilds.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  activeSurvivalLandmarks, bootstrapContentRegistry, liveMapHeadSource, parseMapDocumentV3,
  SURVIVAL_CHUNK_TILES, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID,
} from '@orchard/sim';
import { materializeWorldChunksFromRows } from './materialize-world-chunks.js';
import { assembleChunkLiveIslandRuntime } from '../packages/world/src/content/chunk-authority-runtime.js';
import { checkedChunk } from '../packages/world/src/content/checked-chunks.js';
import { validateShadowBlob, validateShadowPublication } from '../packages/world/src/content/chunk-shadow-runtime.js';
import { composeLiveIslandCollision } from '../packages/world/src/content/live-island-composition.js';
import { collisionWithinChunkScope, tickCollisionChunkScope } from '../packages/world/src/tick-collision-scope.js';

const archive = process.argv[2];
assert(archive, 'Pass a local read-only live-map.json archive path');

const registry = bootstrapContentRegistry();
const document = parseMapDocumentV3(
  readFileSync(archive, 'utf8'),
  activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID),
);
const { contentHash, documentJson } = liveMapHeadSource(document, document.revision);
const { result: { manifest, blobs } } = materializeWorldChunksFromRows({
  row: { mapId: 'live-island', revision: document.revision, contentHash, documentJson },
  contentRows: null,
});
const blobMap = new Map(manifest.chunks.map((head, index) => [head.contentHash, blobs[index]!]));
const readBlob = (hash: string) => blobMap.get(hash);
const manifestJson = JSON.stringify(manifest);

function summarize(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (p: number) => Number(sorted[Math.ceil(sorted.length * p) - 1]!.toFixed(3));
  return { p50: at(0.5), p95: at(0.95), max: at(1) };
}

// 1. Atomic chunk publication validation (169 chunks), over the checks made at the hand-in.
const checks = new Map(manifest.chunks.map(({ contentHash }) => { const bytes = readBlob(contentHash)!; return [contentHash, checkedChunk(validateShadowBlob(bytes), bytes.length)] as const; }));
validateShadowPublication(
  { manifestJson, contentHash: registry.contentHash, expectedRevision: 0 },
  { mapRevision: document.revision, mapHash: contentHash, contentHash: registry.contentHash, shadowRevision: 0 },
  hash => checks.get(hash),
);
const publicationMs: number[] = [];
for (let i = 0; i < 10; i += 1) {
  const started = performance.now();
  const validated = validateShadowPublication(
    { manifestJson, contentHash: registry.contentHash, expectedRevision: 0 },
    { mapRevision: document.revision, mapHash: contentHash, contentHash: registry.contentHash, shadowRevision: 0 },
    hash => checks.get(hash),
  );
  publicationMs.push(performance.now() - started);
  assert.equal(validated.chunks.length, manifest.chunks.length);
}

// 2. Cold chunk runtime assembly (169 chunks + resource digest verification).
let runtime = assembleChunkLiveIslandRuntime(manifest, readBlob, registry, { shadowRevision: 1, shadowContentHash: registry.contentHash });
assert.equal(runtime.complete, true);
const assembleMs: number[] = [];
for (let i = 0; i < 10; i += 1) {
  const started = performance.now();
  runtime = assembleChunkLiveIslandRuntime(manifest, readBlob, registry, { shadowRevision: 1, shadowContentHash: registry.contentHash });
  assembleMs.push(performance.now() - started);
  assert.equal(runtime.complete, true);
}

// 3. Per-tick scoped collision rebuilds (stationary, moving single-player, moving 6-player).
const chunkSize = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;
const liveObstacles = Array.from({ length: 120 }, (_, i) => ({
  left: 20 * chunkSize + (i % 15) * TILE_SIZE_FIXED,
  top: 20 * chunkSize + Math.floor(i / 15) * TILE_SIZE_FIXED,
  right: 20 * chunkSize + (i % 15) * TILE_SIZE_FIXED + 100,
  bottom: 20 * chunkSize + Math.floor(i / 15) * TILE_SIZE_FIXED + 100,
}));
const baseGround = { width: document.width, height: document.height, blocked: runtime.ground.blocked, obstacles: liveObstacles };
const baseWater = { width: document.width, height: document.height, blocked: runtime.water.blocked, obstacles: [] };

const stationaryMs: number[] = [];
const movingMs: number[] = [];
const multiPlayerMs: number[] = [];
let stationaryCounts = { ground: 0, water: 0, chunks: 0 };
let movingChecksum = 0;
let multiChecksum = 0;

for (let i = -20; i < 200; i += 1) {
  const started = performance.now();
  const scopeMap = tickCollisionChunkScope([{ chunkX: 20, chunkY: 20 }], []);
  const scopeSet = new Set(scopeMap.keys());
  const ground = collisionWithinChunkScope(composeLiveIslandCollision(baseGround, runtime, 'ground', scopeSet), scopeSet);
  const water = collisionWithinChunkScope(composeLiveIslandCollision(baseWater, runtime, 'water', scopeSet), scopeSet);
  const elapsed = performance.now() - started;
  if (i >= 0) stationaryMs.push(elapsed);
  if (i === 0) stationaryCounts = { ground: ground.obstacles?.length ?? 0, water: water.obstacles?.length ?? 0, chunks: scopeSet.size };
}

for (let i = -20; i < 200; i += 1) {
  const cx = 10 + (i % 30), cy = 10 + (Math.floor(i / 3) % 30);
  const started = performance.now();
  const scopeMap = tickCollisionChunkScope([{ chunkX: cx, chunkY: cy }], [{ chunkX: cx + 2, chunkY: cy }]);
  const scopeSet = new Set(scopeMap.keys());
  const ground = collisionWithinChunkScope(composeLiveIslandCollision(baseGround, runtime, 'ground', scopeSet), scopeSet);
  const water = collisionWithinChunkScope(composeLiveIslandCollision(baseWater, runtime, 'water', scopeSet), scopeSet);
  const elapsed = performance.now() - started;
  if (i >= 0) {
    movingMs.push(elapsed);
    movingChecksum += (ground.obstacles?.length ?? 0) + (water.obstacles?.length ?? 0);
  }
}

for (let i = -20; i < 200; i += 1) {
  const players = Array.from({ length: 6 }, (_, p) => ({
    chunkX: 5 + ((i + p * 7) % 40),
    chunkY: 5 + ((Math.floor(i / 2) + p * 5) % 40),
  }));
  const started = performance.now();
  const scopeMap = tickCollisionChunkScope(players, []);
  const scopeSet = new Set(scopeMap.keys());
  const ground = collisionWithinChunkScope(composeLiveIslandCollision(baseGround, runtime, 'ground', scopeSet), scopeSet);
  const water = collisionWithinChunkScope(composeLiveIslandCollision(baseWater, runtime, 'water', scopeSet), scopeSet);
  const elapsed = performance.now() - started;
  if (i >= 0) {
    multiPlayerMs.push(elapsed);
    multiChecksum += (ground.obstacles?.length ?? 0) + (water.obstacles?.length ?? 0);
  }
}

console.log(JSON.stringify({
  chunks: manifest.chunks.length,
  contentHash,
  counts: {
    groundBase: runtime.baseObstacles.ground.length,
    groundAuthored: runtime.ground.obstacles?.length ?? 0,
    waterBase: runtime.baseObstacles.water.length,
    waterAuthored: runtime.water.obstacles?.length ?? 0,
    resources: runtime.generatedResources().length,
    stationaryScoped: stationaryCounts,
    movingChecksum,
    multiChecksum,
  },
  validateShadowPublicationMs: summarize(publicationMs),
  assembleChunkLiveIslandRuntimeMs: summarize(assembleMs),
  scopedStationaryTickMs: summarize(stationaryMs),
  scopedMovingTickMs: summarize(movingMs),
  scopedMultiPlayerTickMs: summarize(multiPlayerMs),
}));
