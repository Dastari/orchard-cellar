/**
 * Sets plants people can stand in on the main island of the live map of the day: bushes and tall grass, in small groups, so that
 * somebody can go from one to the next unseen. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/hides.ts <directory with live-state.json> --rows rows.json
 * Writes candidate-map.json, candidate-delta.json, way-back-map.json (the map as it was, for an undo) and hides.json beside it.
 * `scripts/willowharbour-village/publish.ts --change hides` runs this against a world, with a dry run and an undo.
 * The plants block nothing. They stand on level grass at the edge of a wood, a water or a way, and keep clear of everything that is there already.
 * The ground, all things of players and all wild trees stay as they are. Refuses when the map has such plants already.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRows, buildContentRegistry, createMapDocumentDelta, generateSurvivalProceduralDecorations, mapDocumentSemanticHash, normalizeMapDocumentV3, parseMapDocumentV3, standIn, SURVIVAL_WORLD_SEED, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2 } from '../../packages/sim/src/index.js';
import { solidTiles, takenTiles } from '../map-change-room.js';
import type { RowTables } from '../map-change-rows.js';
import type { ArtEntry } from './change.js';
import { GroundPlan, inMainIsland, key, MAIN_ISLAND } from './ground.js';
import { FRAME as TOWER_HILL } from './tower-hill.js';

export type HidePlant = 'bush_berries' | 'bush_green' | 'grass_green';
export interface Hide { readonly plant: HidePlant; readonly tileX: number; readonly tileY: number }
/** So many groups at most, this far from each other. */
const GROUPS = 40, APART = 20;
/** A group has one plant and up to two more, a few steps away. */
const STEPS: readonly (readonly [number, number])[] = [[5, 1], [-5, 1], [4, 4], [-4, 4], [5, -3], [-5, -3], [0, 5], [1, -5]];
/** The place a plant takes, seen from the tile of its front half: the widest drawing and a tile of air round it. */
const ROOM = { left: -2, right: 2, up: -3, down: 1 } as const;
/** Small growth that a bush may stand among. */
const SMALL = /^nature_(grass|flower|flower_grass|mushroom)$/u;
export const HIDE_MARK = 'isle-hide-';
const MARK = HIDE_MARK;

/** The same number for the same tile on every machine, spread evenly. */
const chance = (x: number, y: number, salt: number): number => {
  let value = Math.imul(x, 0x9e37_79b1) ^ Math.imul(y, 0x85eb_ca77) ^ Math.imul(salt, 0xc2b2_ae3d);
  value = Math.imul(value ^ (value >>> 15), 0x2545_f491); value ^= value >>> 13;
  return (value >>> 0) / 0x1_0000_0000;
};

/** Ground that other plans are drawn for. No plant of this change goes there. */
export const LEFT_OUT: readonly { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }[] = [
  { minX: 413, minY: 430, maxX: 493, maxY: 498 },
  TOWER_HILL,
];
const leftOut = (x: number, y: number): boolean => LEFT_OUT.some(area => x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY);

/** Tiles that already hold something: rows of the world, things of the map, places of the story, and wild growth of some size. */
export function fullTiles(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry): ReadonlySet<string> {
  const full = new Set(takenTiles(tables)), gone = new Set(map.generatedSuppressions), prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab]));
  for (const { id, tileX, tileY } of map.resourcePlacements ?? []) if (!gone.has(`resource-${id}`) && inMainIsland(tileX, tileY)) full.add(key(tileX, tileY));
  const fill = (left: number, top: number, right: number, bottom: number) => { for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) full.add(key(x, y)); };
  for (const { tileX, tileY, prefabId, enabled } of map.objects) if (enabled && inMainIsland(tileX, tileY)) {
    const prefab = prefabs.get(prefabId), left = tileX - (prefab?.pivot.tileX ?? 0), top = tileY - (prefab?.pivot.tileY ?? 0);
    fill(left, top, left + (prefab?.width ?? 1) - 1, top + (prefab?.height ?? 1) - 1);
  }
  const groups = new Map<string, [number, number, number, number]>();
  for (const { groupId, tileX, tileY } of map.landmarks) { const box = groups.get(groupId); groups.set(groupId, box === undefined ? [tileX, tileY, tileX, tileY] : [Math.min(box[0], tileX), Math.min(box[1], tileY), Math.max(box[2], tileX), Math.max(box[3], tileY)]); }
  for (const [left, top, right, bottom] of groups.values()) fill(left - 4, top - 4, right + 4, bottom + 4);
  for (const { id, kind, tileX, tileY } of generateSurvivalProceduralDecorations(map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, registry)) if (!SMALL.test(kind) && !gone.has(`decoration-${id}`)) full.add(key(tileX, tileY));
  return full;
}

/** Where the plants go. The same map and the same rows always give the same places. */
export function chooseHides(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry): Hide[] {
  const ground = new GroundPlan(map), full = fullTiles(map, tables, registry), solid = solidTiles(map), known = new Map<string, boolean>();
  const plain = (x: number, y: number): boolean => { const at = key(x, y); let answer = known.get(at); if (answer === undefined) known.set(at, answer = ground.ground(x, y) === 'grass' && !full.has(at) && !solid(x, y) && !leftOut(x, y) && map.cells[at]?.parts?.some(({ slot }) => slot === 'forest') !== true); return answer; };
  const fits = (x: number, y: number): boolean => {
    const level = ground.level(x, y);
    for (let dy = ROOM.up; dy <= ROOM.down; dy += 1) for (let dx = ROOM.left; dx <= ROOM.right; dx += 1) if (!inMainIsland(x + dx, y + dy) || ground.level(x + dx, y + dy) !== level || !plain(x + dx, y + dy)) return false;
    return true;
  };
  /** Another ground, or the end of a wood, a few steps away: that is where animals drink and people pass. */
  const edge = (x: number, y: number): boolean => {
    const here = ground.ground(x, y), wood = ground.biome(x, y) === 'forest';
    return [4, 7].some(far => [[far, 0], [-far, 0], [0, far], [0, -far]].some(([dx, dy]) => ground.ground(x + dx!, y + dy!) !== here || (ground.biome(x + dx!, y + dy!) === 'forest') !== wood));
  };
  const plantAt = (x: number, y: number): Hide => ({ plant: chance(x, y, 2) < (ground.biome(x, y) === 'forest' ? 0.25 : 0.6) ? 'grass_green' : chance(x, y, 3) < 0.5 ? 'bush_berries' : 'bush_green', tileX: x, tileY: y });
  const spots: { readonly x: number; readonly y: number; readonly order: number }[] = [];
  for (let y = MAIN_ISLAND.minY; y <= MAIN_ISLAND.maxY; y += 1) for (let x = MAIN_ISLAND.minX; x <= MAIN_ISLAND.maxX; x += 1) { const order = chance(x, y, 1); if (order < 0.2 && plain(x, y) && edge(x, y) && fits(x, y)) spots.push({ x, y, order }); }
  spots.sort((a, b) => a.order - b.order || a.y - b.y || a.x - b.x);
  const first: Hide[] = [], all: Hide[] = [];
  for (const { x, y } of spots) {
    if (first.length === GROUPS) break;
    if (first.some(({ tileX, tileY }) => Math.hypot(tileX - x, tileY - y) < APART)) continue;
    const one = plantAt(x, y); first.push(one); all.push(one);
    const more = STEPS.filter(([dx, dy]) => fits(x + dx, y + dy) && ground.level(x + dx, y + dy) === ground.level(x, y)).sort((a, b) => chance(x + a[0], y + a[1], 4) - chance(x + b[0], y + b[1], 4));
    // The second and the third stand clear of each other too.
    const second = more[0], third = second && more.find(([dx, dy]) => Math.abs(dx - second[0]) > 4 || Math.abs(dy - second[1]) > 4);
    for (const step of [second, third]) if (step !== undefined) all.push(plantAt(x + step[0], y + step[1]));
  }
  return all.sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX);
}

/** Two halves: the one behind stands a tile further north, so that it is drawn before whoever stands inside. */
function prefabOf(plant: HidePlant, art: readonly ArtEntry[], assetRegistryRevision: string): MapPrefabDocumentV2 {
  const half = (side: 'back' | 'front', tileY: number) => {
    const name = `prop_hide_${plant}_${side}`, entry = art.find(one => one.name === name); if (entry === undefined) throw new Error(`the art of this checkout does not know ${name}`);
    return { id: side, assetId: entry.assetId, assetName: name, visual: { kind: 'state' as const, name: 'base', frameIndex: 0 }, tileX: 0, tileY, elevation: 0, layer: 'object' as const, quarterTurns: 0 as const, flipX: false };
  };
  if (standIn(`prop_hide_${plant}_front`) === null) throw new Error(`object-bounds.json does not say where somebody stands in ${plant}`);
  return { schemaVersion: 2, kind: 'map_prefab', id: `isle-hide-${plant.replaceAll('_', '-')}`, title: `prop_hide_${plant}`, width: 1, height: 2, tileSize: 16, pivot: { tileX: 0, tileY: 1 }, revision: 1, assetRegistryRevision, tags: ['authored.scenery'],
    collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, behaviors: [{ kind: 'static' }], placements: [half('back', 0), half('front', 1)], cells: [] };
}
export function withHides(map: MapDocumentV3, hides: readonly Hide[], art: readonly ArtEntry[], assetRegistryRevision: string): MapDocumentV3 {
  if (map.objects.some(({ id }) => id.startsWith(MARK))) throw new Error('the map has plants to stand in already; take them off first (--undo)');
  const known = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), prefabs = new Map([...new Set(hides.map(({ plant }) => plant))].map(plant => [plant, prefabOf(plant, art, assetRegistryRevision)])), ground = new GroundPlan(map);
  const objects = hides.map(({ plant, tileX, tileY }): MapObjectInstance => { const { id } = prefabs.get(plant)!; return { id: `${MARK}${plant.replaceAll('_', '-')}-${tileX}-${tileY}`, prefabId: id, prefabRevision: known.get(id)?.revision ?? 1, tileX, tileY, elevation: ground.level(tileX, tileY), layer: 'objects', quarterTurns: 0, flipX: false, enabled: true }; });
  return normalizeMapDocumentV3({ ...map, prefabs: [...map.prefabs, ...[...prefabs.values()].filter(({ id }) => !known.has(id))], objects: [...map.objects, ...objects] });
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), at = words.indexOf('--rows'); if (at < 0 || words[at + 1] === undefined) throw new Error('--rows is missing');
  const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] | null };
  const { tables } = JSON.parse(readFileSync(resolve(words[at + 1]!), 'utf8')) as { tables: RowTables };
  const { registry, report } = buildContentRegistry([...state.contentRows ?? bootstrapContentRows()]); if (!report.valid) throw new Error('the live content is not valid');
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks), hides = chooseHides(base, tables, registry);
  if (hides.length === 0) throw new Error('no room for a single plant');
  const target = parseMapDocumentV3(JSON.stringify(withHides(base, hides, art.assets, art.revision)), landmarks), delta = createMapDocumentDelta(base, target);
  for (const [from, to, what] of [[base, target, 'map'], [target, base, 'undo']] as const) { const refusal = terrainPlacementRefusal(from, to); if (refusal !== null) throw new Error(`the ground rules refuse the ${what}: ${JSON.stringify(refusal).slice(0, 300)}`); }
  if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
  for (const [file, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['way-back-map.json', base], ['hides.json', hides]] as const) writeFileSync(join(directory, file), JSON.stringify(value));
  const count = (plant: HidePlant) => hides.filter(one => one.plant === plant).length;
  console.log(`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) + plants to stand in -> ${mapDocumentSemanticHash(target)}\n${hides.length} plants: ${count('bush_berries')} bushes with berries, ${count('bush_green')} green bushes, ${count('grass_green')} times tall grass`);
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
