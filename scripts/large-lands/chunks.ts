/**
 * Puts drafted zones into their land and writes the chunk publication of it, for a private world (`trial.ts … publish:<folder>`). Nothing goes live from here.
 *   npx tsx scripts/large-lands/chunks.ts <zones.json> <out directory> <space id> <directory of a draft...> [--hubs hubs.json] [--pictures directory]
 * Writes manifest.json, the .bin files it names, map.json (the whole land), land.json (its row for the content, places to stand) and says what fits.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bootstrapContentRegistry, mapRegionAt, mapRegionRows, parseMapDocumentV3, resolvedMapBiomeAt, worldChunkMapRegions, serializeMapDocumentV3, type CombatRegion } from '@orchard/sim';
import { chunkMapRecordsReach, chunkMapViewAllowanceTiles } from '@orchard/engine/chunk-map-records';
import { mapRecordsExtent } from '@orchard/engine/map-records-extent';
import { canonicalChunkJson } from '@orchard/sim/world-chunk';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import { assembleChunkLiveIslandRuntime } from '../../packages/world/src/content/chunk-authority-runtime.js';
import { landPublication, landTerrain, placedInLand } from './land-chunks.js';
import { readPlan, wildOfZones, type Box } from './plan.js';
import { quayContent } from './quay-content.js';
import { checkQuay, QUAY } from './north-quay.js';
import { checkShore, checkShoreFoes, checkShoreWindows } from './check-shore.js';
import { thingsOnLand } from './things.js';

const option = (name: string): string | undefined => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };
const [planFile, outArg, spaceText, ...drafts] = process.argv.slice(2, process.argv.findIndex((arg) => arg.startsWith('--')) < 0 ? undefined : process.argv.findIndex((arg) => arg.startsWith('--')));
const plan = readPlan(planFile!), out = resolve(outArg!), spaceId = Number(spaceText), registry = bootstrapContentRegistry(); mkdirSync(out, { recursive: true });
/** Whole chunks, and enough open sea past the line where the sea runs on in that of the island. */
const whole = (tiles: number): number => Math.ceil(tiles / 64) * 64, width = whole(plan.width), height = whole(plan.height + 28);
interface Hub { readonly id: string; readonly at: readonly [number, number]; readonly radius: number }
const zones = drafts.map((folder) => { const { zones: own, box } = JSON.parse(readFileSync(join(folder, 'draft.json'), 'utf8')) as { zones: string[]; box: Box }; return { own, left: box.left, top: box.top, document: parseMapDocumentV3(readFileSync(join(folder, 'map.json'), 'utf8')) }; });
const hubs = option('hubs') === undefined ? [] : (JSON.parse(readFileSync(option('hubs')!, 'utf8')) as { zones: readonly { zone: string; hubs: readonly Hub[] }[] }).zones.filter(({ zone }) => zones.some((part) => part.own.includes(zone))).flatMap((zone) => zone.hubs);
const keep = hubs.map(({ at: [tileX, tileY], radius }) => ({ tileX: Math.round(tileX), tileY: Math.round(tileY), radius: radius + 4 }));
// Enemies may be anywhere but at a hub.
const regions: readonly CombatRegion[] = hubs.length === 0 ? [] : [{ id: 'wilds', spaceId, policy: 'hostile', minX: 0, minY: 0, maxX: width - 1, maxY: height - 1 },
  ...keep.map(({ tileX, tileY, radius }, index): CombatRegion => ({ id: `hub-${index + 1}`, spaceId, policy: 'sanctuary', parentId: 'wilds', minX: tileX - radius, minY: tileY - radius, maxX: tileX + radius, maxY: tileY + radius }))];
const north = process.argv.includes('--steinseng') ? quayContent() : null;
if (north && (spaceId !== 1 || north.width !== width || north.height !== height)) throw new Error('unexpected northern space');
const land = placedInLand(zones, { id: `land-${spaceId}`, title: north?.name ?? 'Northern Lands', width, height });
const wild = wildOfZones(plan, zones.flatMap(({ own }) => own), { left: 0, top: 0, width, height });
const shore = north && plan.zones.find(zone => zone.id === 'zone:south_shore');
// The plan predates the two piers. Include the quay footprint, but never name the water between its planks.
const document = { ...land, combatRegions: regions, ...(shore ? { regions: [{
  id: 'south-shore', name: shore.name, kind: 'region' as const,
  rows: mapRegionRows(width, height, (x, y) => (wild[y * width + x] === 'shore'
    || Math.abs(x - QUAY.tileX) <= 16 && Math.abs(y - QUAY.tileY) <= 11) && resolvedMapBiomeAt(land, x, y) !== 'water'),
}] } : {}) };
const { compiled, terrain } = landTerrain(document, spaceId, registry), open = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && !compiled.blocked[y * width + x];
if (north) {
  const reach = chunkMapRecordsReach(document.prefabs, registry, chunkMapViewAllowanceTiles(terrain), mapRecordsExtent(document));
  if (!reach.fits) throw new Error(`Land exceeds the client window: ${JSON.stringify(reach)}`);
}
const things = thingsOnLand(document, spaceId, open, keep, (x, y) => wild[y * width + x] ?? null), picturesFolder = option('pictures');
const pictures = picturesFolder === undefined ? [] : JSON.parse(readFileSync(join(picturesFolder, 'pictures.json'), 'utf8')) as TerrainPicture[];
const { manifest, blobs, fit } = landPublication({ document, spaceId, registry, things, pictures });
blobs.forEach((bytes, index) => writeFileSync(join(out, `${manifest.chunks[index]!.contentHash}.bin`), bytes));
writeFileSync(join(out, 'manifest.json'), canonicalChunkJson(manifest as never)); writeFileSync(join(out, 'map.json'), serializeMapDocumentV3(document));
/** The next open tile to a place. */
const stand = (x: number, y: number): [number, number] => { for (let far = 0; far < 12; far += 1) for (let dy = -far; dy <= far; dy += 1) for (let dx = -far; dx <= far; dx += 1) if (Math.max(Math.abs(dx), Math.abs(dy)) === far && [-1, 0, 1].every((i) => open(x + dx + i, y + dy) && open(x + dx + i, y + dy - 1))) return [x + dx, y + dy]; throw new Error(`nowhere to stand at ${x},${y}`); };
const places = keep.map(({ tileX, tileY, radius }) => [...stand(tileX, tileY), radius]);
writeFileSync(join(out, 'land.json'), JSON.stringify(north ?? { width, height, knockoutPlaces: places, seaJoin: [0, 'south', 1092, -272, -1064] }));
// The world itself must be able to put the ground together from exactly these files.
const byHash = new Map(manifest.chunks.map((head, index) => [head.contentHash, blobs[index]!])), runtime = assembleChunkLiveIslandRuntime(manifest, (hash) => byHash.get(hash), registry), counts = new Map<string, number>();
if (north && runtime.complete) {
  checkQuay(runtime.ground, runtime.water);
  checkShore(runtime.ground);
  checkShoreFoes(runtime, document);
  checkShoreWindows(manifest);
  const names = worldChunkMapRegions(manifest);
  for (const [x, y] of [[QUAY.tileX, QUAY.tileY], [658, 986], [667, 986]] as const) {
    if (mapRegionAt(names, x, y, 'region')?.name !== 'The South Shore') throw Error('Missing South Shore name');
  }
  if (mapRegionAt(names, 660, 986, 'region')) throw Error('The water is not the pier');
}
for (const { kind } of things) counts.set(kind, (counts.get(kind) ?? 0) + 1);
let open_ = 0; for (const blocked of runtime.ground.blocked) if (!blocked) open_ += 1;
console.log(JSON.stringify({ width, height, chunks: blobs.length, mb: Number((blobs.reduce((sum, { length }) => sum + length, 0) / 2 ** 20).toFixed(1)), whole: runtime.complete, issues: runtime.issues.slice(0, 3), open: open_, things: Object.fromEntries(counts), regions: regions.length, places, pictures: { fit: fit.pictures.length, older: fit.older.length, stale: fit.stale.length } }));
process.exitCode = runtime.complete ? 0 : 3;
