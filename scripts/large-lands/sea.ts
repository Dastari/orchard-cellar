/**
 * How much open sea lies along each edge of a published map: the tiles to the nearest thing that is no sea.
 *   npx tsx scripts/large-lands/sea.ts <publication folder> <blob folder>
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SURVIVAL_BIOMES } from '@orchard/sim';
import { assembleChunkLiveIslandRuntime } from '../../packages/world/src/content/chunk-authority-runtime.js';

const [folder, blobs] = process.argv.slice(2) as [string, string], manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
const { staticView } = assembleChunkLiveIslandRuntime(manifest, (hash) => new Uint8Array(readFileSync(join(blobs, `${hash}.bin`))), { contentHash: 'look' });
const { width, height } = manifest as { width: number; height: number }, sea = (x: number, y: number) => staticView.biomeAt(x, y) === 'water';
const depth = (inner: number, across: number, at: (step: number, along: number) => [number, number]) => { for (let step = 0; step < inner; step++) for (let along = 0; along < across; along++) if (!sea(...at(step, along))) return { tiles: step, first: at(step, along), biome: staticView.biomeAt(...at(step, along)) }; return { tiles: inner }; };
console.log(JSON.stringify({ biomes: SURVIVAL_BIOMES.length, north: depth(height, width, (s, a) => [a, s]), south: depth(height, width, (s, a) => [a, height - 1 - s]), west: depth(width, height, (s, a) => [s, a]), east: depth(width, height, (s, a) => [width - 1 - s, a]) }));
