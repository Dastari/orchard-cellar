/**
 * The hill of the mage tower (wiki: Roadmap/Mage Tower): two terraces of dark slate with the tower, its paved yard and wide steps, tall dark pines behind
 * it and down both sides, and a trodden way from the road in the west. `tower-hill.json` is the approved drawing, tile by tile.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/tower-hill.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it. The ground below the pines is closed as
 * the painter paints the trunks; what the painter said is kept in <directory>/forest-edges.json, so a second run is quick.
 * `scripts/willowharbour-village/publish.ts --change tower` runs this against a world. The map needs its pictures at once (`scripts/ground-pictures/paint.ts
 * --cliffs`), and the world the content with the door of the tower: it stands on the terrace of this hill.
 * Refuses when somebody built here meanwhile, and for every reason of scripts/map-change-make.ts.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, bootstrapContentRows, buildContentRegistry, generateSurvivalProceduralDecorations, legacySurfaceOreSlot, normalizeMapDocumentV3, parseMapDocumentV3, SURVIVAL_WORLD_SEED, TOPSIDE_SPACE_ID, wildKindOf, type CellPart, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3, type MapDocumentV3CellOverride, type MapObjectInstance, type MapPrefabDocumentV2, type MapResourcePlacement } from '../../packages/sim/src/index.js';
import { WOOD_REASON } from '../../packages/studio/src/world-chunks/wood-ground.js';
import { woodPainter, woodSquares } from '@orchard/engine/map-painting/wood-pictures';
import { groundToClose, readEdges, withCells, woodKinds, woodSets, writeEdges } from '../ground-pictures/forest.js';
import { terrainOf } from '../ground-pictures/paint.js';
import { rowPlaces } from '../map-change-room.js';
import type { Row, RowTables } from '../map-change-rows.js';
import { makeMapChange } from '../map-change-make.js';
import { isWildTree, type ArtEntry } from './change.js';
import { GroundPlan, key, MAIN_PLACE } from './ground.js';
import { prefabOf } from './places.js';
import { trailTiles } from './ramps.js';

type Tile = readonly [x: number, y: number];
interface HillFacts {
  /** First and last tile, x before y. */ readonly frame: readonly [number, number, number, number];
  /** Rows of the frame, one letter a tile. Heights; `#` closed wood, `u` the way below its crowns; l lawn, f and s dark ground, g grass; y, t and r paving. */
  readonly levels: readonly string[]; readonly wood: readonly string[]; readonly ground: readonly string[]; readonly paving: readonly string[];
  readonly stairs: readonly (readonly [level: number, x: number, lowerY: number])[];
  readonly things: readonly { readonly art: string; readonly at: Tile; readonly open?: boolean }[];
  /** Trees with a place of their own in the picture. A map moves trees and makes none. */
  readonly trees: readonly (readonly [kind: string, at: Tile])[];
}
const facts = JSON.parse(readFileSync(new URL('./tower-hill.json', import.meta.url), 'utf8')) as HillFacts;
const [X0, Y0, X1, Y1] = facts.frame, letter = (rows: readonly string[], x: number, y: number): string => rows[y - Y0]?.[x - X0] ?? '.';
export const FRAME = { minX: X0, minY: Y0, maxX: X1, maxY: Y1 } as const;
export const hillLevel = (x: number, y: number): number => Number(letter(facts.levels, x, y).replace('.', '0'));
export const hillWood = (x: number, y: number): boolean => letter(facts.wood, x, y) === '#';
/** Below the crowns people walk, but no tree of the world stands there. */
const inWood = (x: number, y: number): boolean => letter(facts.wood, x, y) !== '.';
export const STAIRS = facts.stairs;
/** The tile the tower stands on with its foot line, and the one before its door. The middle of the tower is the east edge of this tile. */
export const TOWER: Tile = [474, 399], DOORSTEP: Tile = [474, 401];
/** Paving, lawn and steps are flat pictures. The tile west of the middle of each, as with the tower. */
const FLAT: readonly (readonly [art: string, at: Tile])[] = [
  ['prop_star_tower_terrace', [474, 402]], ['prop_star_tower_yard', [474, 414]], ['prop_star_tower_road', [474, 419]], ['prop_star_tower_steps', [474, 404]], ['prop_star_tower_steps_lower', [474, 416]],
];
/** The low wall before the yard and down its sides, first and last tile of each run. */
export const LOW_WALL: readonly (readonly [Tile, Tile])[] = [[[459, 414], [470, 414]], [[479, 414], [489, 414]], [[459, 406], [459, 413]], [[489, 406], [489, 413]]];
/** Feet have worn a way from the road of the tower to the road in the west. */
export const TRAIL: readonly Tile[] = [[474, 420], [474, 421], [466, 421], [466, 420], [454, 420], [454, 418], [447, 418], [447, 415], [440, 415]];
/** Places everybody gets to: the doorstep, behind the tower, the ring, the corners of the yard, behind the hill, the shelf round the lawn, and the door of the delve in the foot of the hill. */
export const GOALS: readonly Tile[] = [DOORSTEP, [474, 396], [463, 398], [485, 398], [467, 409], [482, 405], [487, 410], [461, 413], [474, 408], [456, 404], [492, 404], [474, 392], [474, 388], [455, 402], [474, 418], [481, 416], [481, 418]];
const MARK = 'tower-hill-', SLATE = 'stone_4', TRODDEN: CellPart = { slot: 'path:trodden', family: 'any' };
/** The slate of the hill keeps its lawn: only grass of one height, no meadow, highland or bare rock. */
const LAND = 'forest';
const GROUND: Readonly<Record<string, string>> = { l: 'forest', f: 'forest', s: 'shade', g: 'grass' };

/** Every piece the hill stands on: the content has to know them before the map does. */
export const HILL_PIECES: readonly string[] = [...new Set(['building_star_tower', 'prop_garden_low_wall', ...FLAT.map(([name]) => name), ...facts.things.map(({ art }) => art)])];

/** A piece of the low wall. It takes its picture from its neighbours, and its foot from the table of joins. */
const wallPrefab = (art: ArtEntry, assetRegistryRevision: string): MapPrefabDocumentV2 => ({
  schemaVersion: 2, kind: 'map_prefab', id: `isle-${art.name.replaceAll('_', '-')}`, title: art.name, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision, tags: ['authored.scenery'],
  collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, behaviors: [{ kind: 'static' }], cells: [{ id: 'solid-0-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 65535 }],
  placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
});
const MOVING: ReadonlySet<string> = new Set(['prop_star_tower_banner', 'prop_tower_orrery']);

export interface HillChange { readonly document: MapDocumentV3; readonly plan: GroundPlan; readonly felled: readonly Row[]; readonly moved: readonly MapResourcePlacement[]; readonly ore: readonly Row[]; readonly rocks: number }
export function buildHill(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, art: readonly ArtEntry[], assetRegistryRevision: string): HillChange {
  if (map.objects.some(({ id }) => id.startsWith(MARK))) throw new Error('the hill of the tower is already there');
  const plan = new GroundPlan(map), inFrame = (x: number, y: number) => x >= X0 && x <= X1 && y >= Y0 && y <= Y1;
  const owned = rowPlaces(tables).filter(({ table, tileX, tileY }) => table !== 'world_resource' && table !== 'world_npc' && table !== 'player_position' && table !== 'player_spawn' && inFrame(tileX, tileY)
    // The door of the delve is in the foot of this hill, before the map and after it.
    && !(table === 'space_portal' && hillLevel(tileX, tileY) === 0 && !hillWood(tileX, tileY)));
  if (owned.length > 0) throw new Error(`somebody has settled on the hill of the tower: ${owned.slice(0, 6).map(({ table, tileX, tileY }) => `${table} at ${tileX},${tileY}`).join('; ')}`);

  // The hill of before goes with its stairs, also the part of it that reaches out of the frame.
  const queue: Tile[] = [];
  for (let y = Y0; y <= Y1; y += 1) for (let x = X0; x <= X1; x += 1) {
    const to = hillLevel(x, y), was = plan.level(x, y); if (!['grass', 'dirt'].includes(plan.ground(x, y))) throw new Error(`${x},${y} is ${plan.biome(x, y)}, not the green hill of the drawing`);
    if (was > 0) queue.push([x, y]); if (to !== was || plan.ground(x, y) !== 'grass' || plan.biome(x, y) === 'highland' || plan.biome(x, y) === 'ridge') plan.set(x, y, LAND, to);
  }
  for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) if (!inFrame(x + a, y + b) && plan.level(x + a, y + b) > 0) { plan.set(x + a, y + b, LAND, 0); queue.push([x + a, y + b]); }
  const changed = new Set(plan.changed().map(tile => key(...tile)));
  plan.transitions = [...map.transitions.filter(({ lowerTileX, lowerTileY }) => !changed.has(key(lowerTileX, lowerTileY)) && !inFrame(lowerTileX, lowerTileY)),
    ...STAIRS.map(([contourLevel, x, y]) => ({ contourLevel, kind: 'slope' as const, direction: 'up' as const, lowerTileX: x, lowerTileY: y, upperTileX: x, upperTileY: y - 1 }))];

  const ground = plan.document(), cells: Record<string, MapDocumentV3CellOverride> = { ...ground.cells }, add = (at: string, more: MapDocumentV3CellOverride) => { const { parts = [], ...was } = cells[at] ?? {}; cells[at] = { ...was, ...more, parts: [...parts, ...more.parts ?? []] }; };
  for (let y = Y0; y <= Y1; y += 1) for (let x = X0; x <= X1; x += 1) {
    const kind = GROUND[letter(facts.ground, x, y)], wood = hillWood(x, y), way = letter(facts.wood, x, y) === 'u', high = hillLevel(x, y) > 0; if (kind === undefined && !wood && !way && !high) continue;
    add(key(x, y), { ...(high ? { cliffFamily: SLATE } : {}), ...(wood ? { collision: 'force_block', collisionReason: WOOD_REASON } : {}), parts: [...(kind === undefined ? [] : [{ slot: 'ground', family: kind }]), ...(wood || way ? [{ slot: 'forest', family: way ? 'under' : 'pine' }] : [])] });
  }
  for (const [x, y] of trailTiles(TRAIL)) if (plan.ground(x, y) === 'grass' && cells[key(x, y)]?.parts?.some(({ slot }) => slot === TRODDEN.slot) !== true) add(key(x, y), { parts: [TRODDEN] });

  const known = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), prefabs = new Map<string, MapPrefabDocumentV2>(), entry = (name: string): ArtEntry => { const found = art.find(one => one.name === name); if (found === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return found; };
  const prefab = (name: string, make: () => MapPrefabDocumentV2): MapPrefabDocumentV2 => { let made = prefabs.get(name); if (made === undefined) prefabs.set(name, made = make()); return known.get(made.id) ?? made; };
  const thing = (name: string, { id, revision }: MapPrefabDocumentV2, [tileX, tileY]: Tile, layer: 'ground' | 'objects'): MapObjectInstance => ({ id: `${MARK}${name.replace(/^(prop|building)_(star_tower_|tower_|cf_)?/u, '').replaceAll('_', '-')}-${tileX}-${tileY}`, prefabId: id, prefabRevision: revision, tileX, tileY, elevation: plan.level(tileX, tileY), layer, quarterTurns: 0, flipX: false, enabled: true });
  const stand = (name: string, flat: boolean, open: boolean): MapPrefabDocumentV2 => prefab(name, () => { const made = prefabOf(entry(name), flat, open, 'base', assetRegistryRevision); return MOVING.has(name) ? { ...made, placements: made.placements.map(one => ({ ...one, visual: { kind: 'animation', name: 'base', frameIndex: 0 } })) } : made; });
  const wall = LOW_WALL.flatMap(([[ax, ay], [bx, by]]) => Array.from({ length: bx - ax + by - ay + 1 }, (_, i): Tile => ax === bx ? [ax, ay + i] : [ax + i, ay])), WALL = 'prop_garden_low_wall';
  const things = [thing('building_star_tower', stand('building_star_tower', false, false), TOWER, 'objects'), ...FLAT.map(([name, at]) => thing(name, stand(name, true, false), at, 'ground')),
    ...facts.things.map(({ art: name, at, open = false }) => thing(name, stand(name, false, open), at, 'objects')), ...wall.map(at => thing(WALL, prefab(WALL, () => wallPrefab(entry(WALL), assetRegistryRevision)), at, 'objects'))];

  // What grows and lies here today. The wood takes its place, and so do the terraces, the paving and the steps.
  const flat = (x: number, y: number) => [-1, 0, 1].every(b => [-1, 0, 1].every(a => plan.level(x + a, y + b) === 0 && plan.levelBefore(x + a, y + b) === 0));
  const onWay = (x: number, y: number) => Math.abs(x - 474.5) < 7 && y >= 414 && y <= 426 || trailTiles(TRAIL).some(([a, b]) => Math.abs(a - x) <= 1 && y - b >= 0 && y - b <= 1);
  const stays = (x: number, y: number) => !changed.has(key(x, y)) && flat(x, y) && !inWood(x, y) && !onWay(x, y), here = (x: number, y: number) => inFrame(x, y) || changed.has(key(x, y)) || onWay(x, y);
  const hidden = new Set(map.generatedSuppressions), rows = (tables.world_resource ?? []).filter(row => Number(row.spaceId ?? 0) === TOPSIDE_SPACE_ID && here(Number(row.tileX), Number(row.tileY)) && !stays(Number(row.tileX), Number(row.tileY)) && !hidden.has(`resource-${String(row.id)}`));
  const ore = rows.filter(row => legacySurfaceOreSlot({ id: BigInt(String(row.id)), kind: String(row.kind), spaceId: TOPSIDE_SPACE_ID }, registry) !== null), going = rows.filter(row => !ore.includes(row)), moved: MapResourcePlacement[] = [];
  const placements = new Map((map.resourcePlacements ?? []).map(placement => [placement.id, placement]));
  for (const [kind, [tileX, tileY]] of facts.trees) {
    const far = (row: Row) => Math.hypot(Number(row.tileX) - tileX, Number(row.tileY) - tileY), tree = going.filter(row => isWildTree(row) && row.kind === kind).sort((a, b) => Number(b.growthStage ?? 0) - Number(a.growthStage ?? 0) || far(a) - far(b) || Number(a.id) - Number(b.id))[0]; if (tree === undefined) continue;
    const id = String(tree.id), first = placements.get(id), placement: MapResourcePlacement = { ...first, id, originTileX: first?.originTileX ?? Number(tree.tileX), originTileY: first?.originTileY ?? Number(tree.tileY), tileX, tileY };
    going.splice(going.indexOf(tree), 1); placements.set(id, placement); moved.push(placement);
  }
  // Nobody loses a fruit tree over this.
  const fruit = going.filter(({ kind }) => isWildTree({ kind } as Row) && !/^tree_(oak|birch|spruce|pine)$/u.test(String(kind))); if (fruit.length > 0) throw new Error(`fruit trees need another place first: ${fruit.map(({ kind, tileX, tileY }) => `${String(kind)} at ${String(tileX)},${String(tileY)}`).join('; ')}`);
  for (const { id } of going) { hidden.add(`resource-${String(id)}`); placements.delete(String(id)); }
  for (const { id, tileX, tileY } of generateSurvivalProceduralDecorations(map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, registry)) if (here(tileX, tileY) && (hillLevel(tileX, tileY) === 2 || hillWood(tileX, tileY) || letter(facts.paving, tileX, tileY) !== '.' || !stays(tileX, tileY))) hidden.add(`decoration-${id}`);
  const names = new Map(map.prefabs.map(({ id, title, placements: shown }) => [id, shown[0]?.assetName ?? title])), rocks = new Set(map.objects.filter(({ id, prefabId, tileX, tileY }) => here(tileX, tileY) && !stays(tileX, tileY) && (id.startsWith('main-island-rock-') || wildKindOf(names.get(prefabId) ?? '') !== null)).map(({ id }) => id));
  const built = map.objects.filter(({ id, tileX, tileY, enabled }) => enabled && here(tileX, tileY) && !stays(tileX, tileY) && !rocks.has(id)); if (built.length > 0) throw new Error(`something stands on the hill of the tower: ${built.slice(0, 6).map(({ id }) => id).join(', ')}`);
  const document = normalizeMapDocumentV3({ ...ground, cells, prefabs: [...map.prefabs, ...[...prefabs.values()].filter(({ id }) => !known.has(id))], objects: [...map.objects.filter(({ id }) => !rocks.has(id)), ...things], generatedSuppressions: [...hidden].sort(), resourcePlacements: [...placements.values()].sort((a, b) => a.id < b.id ? -1 : 1) });
  return { document, plan, felled: going, moved, ore, rocks: rocks.size };
}

/** The ground below the pines of the hill closed as the painter paints the trunks. `directory` keeps what the painter said. */
export async function closeHill(map: MapDocumentV3, contentRows: readonly ContentDefinitionRow[] | null, directory: string): Promise<MapDocumentV3> {
  const here = ({ squareX, squareY }: { readonly squareX: number; readonly squareY: number }) => squareX * 16 + 16 > X0 && squareX * 16 <= X1 && squareY * 16 + 16 > Y0 - 16 && squareY * 16 <= Y1;
  const terrain = terrainOf(map, contentRows === null ? null : [...contentRows]), squares = woodSquares(terrain), edges = { ...readEdges(directory) }, missing = squares.filter(square => here(square) && edges[square.key] === undefined);
  if (missing.length > 0) { const { square: paint } = woodPainter(await woodSets(woodKinds(terrain))); for (const square of missing) edges[square.key] = paint(square)?.edges ?? []; writeEdges(directory, edges); }
  return withCells(map, groundToClose(map.cells, terrain, squares, edges, here));
}

export async function main(words: readonly string[]): Promise<void> {
  const directory = resolve(words[0] ?? ''), at = words.indexOf('--rows'); if (at < 0 || words[at + 1] === undefined) throw new Error('--rows is missing');
  const { contentRows, mapRow } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null; mapRow: { documentJson: string } }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  if (registry.objects.get('object:star_tower') === undefined) throw new Error('publish the content of this release first: the live world does not know the tower');
  const { tables } = JSON.parse(readFileSync(resolve(words[at + 1]!), 'utf8')) as { tables: RowTables }, landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const { document, plan, felled, moved, ore, rocks } = buildHill(parseMapDocumentV3(mapRow.documentJson, landmarks), tables, registry, art.assets, art.revision), target = await closeHill(parseMapDocumentV3(JSON.stringify(document), landmarks), contentRows, directory);
  const edge = (x: number, y: number) => ([[0, 1], [1, 0], [-1, 0], [0, -1]] as const).some(([a, b]) => plan.level(x + a, y + b) !== plan.level(x, y)), closes: Tile[] = [];
  for (let y = Y0 - 1; y <= Y1 + 1; y += 1) for (let x = X0 - 1; x <= X1 + 1; x += 1) if (hillWood(x, y) || edge(x, y)) closes.push([x, y]);
  makeMapChange(words, { island: MAIN_PLACE, survey: { minX: X0 - 12, minY: Y0 - 12, maxX: X1 + 12, maxY: Y1 + 12 }, change: () => target, reaches: GOALS, closes: () => closes,
    says: () => `the hill of the mage tower: ${plan.changed().length} tiles change their height or land, ${facts.wood.join('').replaceAll(/[^#]/gu, '').length} are closed wood; ${felled.filter(isWildTree).length} wild trees, ${felled.length - felled.filter(isWildTree).length} stones and branches and ${rocks} drawn rocks go, ${moved.length} trees find a place on the hill; ore that the world moves by itself: ${ore.map(({ kind, tileX, tileY }) => `${String(kind)} at ${String(tileX)},${String(tileY)}`).join('; ') || 'none'}` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
