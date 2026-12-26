/**
 * Builds the castle in the north of Willowharbour (wiki: Roadmap/Guilds/The Castle): the hill gets its two steps, the northern shore moves out, the lake
 * takes a new shape, and walls, houses, gate, yards and garden go up as pieces of the fortress set. What stands where is in castle-plan.ts.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/castle.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change castle` runs this against a world.
 * Refuses when somebody has settled there, when something else than wild growth stands there, or for any reason of map-change-make.ts.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  bootstrapContentRows, buildContentRegistry, HEARTH_ISLANDS, normalizeMapDocumentV3, objectPropertyValues,
  type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2, type TerrainTransition,
} from '../../packages/sim/src/index.js';
import { deckFaults, deckOfTiles } from '../../packages/sim/src/deck-brush.js';
import type { MapDeck } from '../../packages/sim/src/map-decks.js';
import type { MapRegion } from '../../packages/sim/src/map-regions.js';
import { housePartPrefab, houseTilePrefab } from '../../packages/sim/src/house-prefabs.js';
import { mapHouses } from '../../packages/sim/src/map-houses.js';
import { TerrainStroke, type TerrainPaint } from '../../packages/sim/src/terrain-paint.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { buildSmallPlace, thingPrefab, type ArtEntry, type BuiltPlace, type SmallPlace, type Tile } from '../small-place.js';
import {
  CASTLE_DECKS, CASTLE_FRAME, CASTLE_GOALS, CASTLE_HOUSES, CASTLE_IVY, CASTLE_PARTS, CASTLE_STAIRS, CASTLE_THINGS, CASTLE_TREES, CASTLE_WALKS, CASTLE_WALLS, castleLevel, castleRims, castleWay, GATE_LANDING, GATE_RAMP, GATE_STAIR, isLake, isNewLand, NECK, OLD_TRAIL,
} from './castle-plan.js';

/** Things of one row are drawn in the order of their names, and what hangs on a house comes after "painted-house". */
const MARK = 'willow-castle-', LOOK = 'fortress', key = (x: number, y: number): string => `${x},${y}`;
/** What grew or lay there. It goes; anything else on the ground of the castle is a mistake of the plan. */
const WILD = /^(?:tree_cf_|nature_|scenery_village_(?:pine|rock)|tile_village_shingle|prop_cf_camp|prop_village_woodpile)/u;
/** Things one walks through or between. */
const THROUGH = /_(?:arcade|walk_gate|gate_water|wall_shutters|wall_shutters_high|scaffold|riding_jump_red|riding_jump_blue|rope_frame|weave_posts|climbing_wall|balance_beam)$/u;
const COLLECTION = { id: 'willowharbour-castle', label: 'Willowharbour castle', color: '#8d8478' } as const;

/** What lies on the decks: floor with teeth on its free sides, floor at the head of a stair, and the stair. */
const DECK_FLOOR = 'prop_fortress_walk_floor', DECK_HEAD = 'prop_fortress_walk_open', DECK_STAIR = 'prop_fortress_stair_long', IVY = 'prop_fortress_wall_ivy';
/** The pieces the content must know. The well and the trees are older than the content's list of scenery and are on the map already. */
export const CASTLE_PIECES: readonly string[] = [...new Set([...[...CASTLE_THINGS, ...CASTLE_WALLS].map(({ art }) => art), DECK_FLOOR, DECK_HEAD, DECK_STAIR, IVY])].filter(name => !name.startsWith('prop_cf_'));

const tiles = function* (): Generator<Tile> { const { minX, minY, maxX, maxY } = CASTLE_FRAME; for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) yield [x, y]; };
const paint = (map: MapDocumentV3, how: TerrainPaint, where: (x: number, y: number) => boolean): MapDocumentV3 => {
  const stroke = new TerrainStroke(map, how); stroke.add([...tiles()].filter(([x, y]) => where(x, y)).map(([tileX, tileY]) => ({ tileX, tileY }))); return stroke.finish();
};

/** The ground: land, height, water, ways, stairs. */
export function castleGround(base: MapDocumentV3): MapDocumentV3 {
  const at = (map: MapDocumentV3, x: number, y: number) => map.cells[key(x, y)], sea = (map: MapDocumentV3, x: number, y: number) => { const cell = at(map, x, y); return cell === undefined || cell.biome === 'water'; };
  const trail = ({ look, lowerTileX, lowerTileY }: TerrainTransition) => look === 'trail' && lowerTileX === OLD_TRAIL[0] && (lowerTileY === OLD_TRAIL[1] || lowerTileY === OLD_TRAIL[1] + 1);
  if (base.transitions.filter(trail).length !== 2) throw new Error('the trail up the end of the hill is not where it was drawn');
  const stair = ({ look, lowerTileX, lowerTileY }: TerrainTransition) => look === undefined && lowerTileY === GATE_STAIR.lower && lowerTileX >= GATE_STAIR.from && lowerTileX <= GATE_STAIR.to;
  if (base.transitions.filter(stair).length !== GATE_STAIR.to - GATE_STAIR.from + 1) throw new Error('the stair before the gate is not where it was drawn');
  let map: MapDocumentV3 = { ...base, transitions: base.transitions.filter(one => !trail(one) && !stair(one)) };
  const inside = (x: number, y: number): boolean => (castleLevel(x, y) ?? 0) > 0, neck = (x: number, y: number) => x >= NECK[0] && x <= NECK[2] && y >= NECK[1] && y <= NECK[3];
  const meadow: TerrainPaint = { kind: 'ground', biome: 'meadow', surface: 'grass' };
  map = paint(map, meadow, (x, y) => !neck(x, y) && (sea(map, x, y) ? isNewLand(x, y) || inside(x, y) : inside(x, y)));
  for (const level of [0, 1, 2]) map = paint(map, { kind: 'level', elevation: level, cliffFamily: 'stone_1' }, (x, y) => castleLevel(x, y) === level && !neck(x, y) && !sea(map, x, y) && (at(map, x, y)?.elevation ?? 0) !== level);
  // A level landing before the gate, from tower to tower: a gate on the slope itself would stand crooked.
  map = paint(map, { kind: 'level', elevation: 1, cliffFamily: 'stone_1' }, (x, y) => x >= GATE_LANDING[0] && x <= GATE_LANDING[2] && y === GATE_LANDING[1] && (at(map, x, y)?.elevation ?? 0) !== 1);
  // On the hill the grass goes to the edge of the rock; the sand lies at its foot.
  const far = (x: number, y: number) => [-2, -1, 0, 1, 2].every(dx => [-2, -1, 0, 1, 2].every(dy => !sea(map, x + dx, y + dy)));
  map = paint(map, meadow, (x, y) => at(map, x, y)?.biome === 'beach' && (inside(x, y) || y < 346 && far(x, y)));
  map = paint(map, { kind: 'water', biome: 'freshwater' }, (x, y) => isLake(x, y) && !neck(x, y));
  // The setts take the place of the trail; what is left of it beside them grows over.
  map = paint(map, meadow, (x, y) => x >= 145 && x <= 151 && y >= 345 && y <= 378 && at(map, x, y)?.parts?.some(one => 'family' in one && one.family === 'village_trail') === true);
  for (const family of ['village_mown', 'village_yard', 'village_worn', 'village_setts'] as const) map = paint(map, { kind: 'path', family }, (x, y) => castleWay(x, y) === family);
  const stairs = CASTLE_STAIRS.flatMap(({ from, to, lower, level }) => Array.from({ length: to - from + 1 }, (_, i): TerrainTransition => ({ contourLevel: level, kind: 'slope', direction: 'up', lowerTileX: from + i, lowerTileY: lower, upperTileX: from + i, upperTileY: lower - 1 })));
  stairs.push(...[GATE_RAMP.from, GATE_RAMP.to].map((x): TerrainTransition => ({ contourLevel: 1, kind: 'slope', direction: 'up', look: 'ramp', lowerTileX: x, lowerTileY: GATE_RAMP.lower, upperTileX: x, upperTileY: GATE_RAMP.lower - 1 })));
  // The fall below the lake stays the one of today: it stands on the map as a thing, so its water is not painted as a fall again.
  const cells = { ...map.cells }; for (const [x, y] of tiles()) { const before = at(base, x, y); if (before !== undefined && before.biome !== 'waterfall' && at(map, x, y)?.biome === 'waterfall') cells[key(x, y)] = before; }
  // Under the arch and at the head of the ramp the painter shows the bare ground: trodden earth, as on the ramp itself.
  for (let x = GATE_RAMP.from; x <= GATE_RAMP.to; x += 1) for (const y of [GATE_LANDING[1] - 1, GATE_LANDING[1]]) { const cell = cells[key(x, y)]!; cells[key(x, y)] = { ...cell, parts: [{ slot: 'ground', family: 'path' }, ...(cell.parts ?? []).filter(({ slot }) => slot !== 'ground')] } as typeof cell; }
  // An undo leaves the stair at the side door, whose room is open already (`wayBackFrom`): the step can be made again on it.
  const place = ({ contourLevel, direction, lowerTileX, lowerTileY }: TerrainTransition) => [contourLevel, direction, lowerTileX, lowerTileY].join(), mine = new Set(stairs.map(place));
  return { ...map, cells, transitions: [...map.transitions.filter(one => !mine.has(place(one))), ...stairs] };
}

const tilesOf = ([left, top, right, bottom]: readonly [number, number, number, number]): Tile[] => Array.from({ length: (right - left + 1) * (bottom - top + 1) }, (_, i): Tile => [left + i % (right - left + 1), top + Math.floor(i / (right - left + 1))]);
/** The walls people walk on. Below the floor is the inside of the wall, but for the way through the gate. */
function castleDecks(map: MapDocumentV3): MapDocumentV3 {
  const cells = { ...map.cells };
  const decks = CASTLE_DECKS.map(({ id, height, floor, open, teeth, over, stairs, hollow }): MapDeck => {
    const steps = stairs.flatMap(tilesOf);
    const chars = new Map<string, '.' | '#' | '/'>([...[...floor, ...open].map(([x, y]) => [key(x, y), '.'] as const), ...[...teeth, ...over].map(([x, y]) => [key(x, y), '#'] as const), ...steps.map(([x, y]) => [key(x, y), '/'] as const)]);
    for (const [x, y] of [...floor, ...open, ...steps]) {
      const cell = cells[key(x, y)]; if (cell === undefined || cell.surface === 'water' || hollow !== undefined && x >= hollow[0] && x <= hollow[2] && y >= hollow[1] && y <= hollow[3]) continue;
      cells[key(x, y)] = { ...cell, collision: 'force_block', collisionReason: 'inside a wall' };
    }
    const deck = deckOfTiles(map, chars, height, id); if (deck === null || deck.ends.length > 0) throw new Error(`${id} is not one deck, or has a way onto it that nobody planned`);
    return { ...deck, ends: stairs.flatMap(([left, , right, bottom]) => Array.from({ length: right - left + 1 }, (_, i) => ({ tileX: left + i, tileY: bottom, side: 's' as const, way: 'stairs' as const }))) };
  });
  const walks = CASTLE_WALKS.map(({ id, name }): MapRegion => {
    const { floor, open, stairs } = CASTLE_DECKS.find(deck => deck.id === id)!, rows = new Map<number, Set<number>>();
    for (const [x, y] of [...floor, ...open, ...stairs.flatMap(tilesOf)]) rows.set(y, (rows.get(y) ?? new Set()).add(x));
    return { id, name, kind: 'private', deck: true, rows: [...rows].sort(([a], [b]) => a - b).map(([y, xs]) => [y, ...[...xs].sort((a, b) => a - b).flatMap((x, i, all) => [...all[i - 1] === x - 1 ? [] : [x], ...all[i + 1] === x + 1 ? [] : [x]])]) };
  });
  const laid = { ...map, cells, decks: [...map.decks ?? [], ...decks], regions: [...map.regions ?? [], ...walks].sort((a, b) => a.id < b.id ? -1 : 1) }, wrong = deckFaults(laid).filter(({ id }) => decks.some(deck => deck.id === id));
  if (wrong.length > 0) throw new Error(wrong.map(({ id, words }) => `${id}: ${words}`).join(' '));
  return laid;
}

/** One tile of a wall or a deck; its neighbours choose the picture. */
const joinedPrefab = ({ assetId, name }: ArtEntry, assetRegistryRevision: string, solid: boolean, layer: 'object' | 'ground' = 'object'): MapPrefabDocumentV2 => ({
  schemaVersion: 2, kind: 'map_prefab', id: `${MARK}${name.replace(/^prop_/u, '').replaceAll('_', '-')}`, title: name, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision,
  tags: ['authored.scenery'], collection: COLLECTION, behaviors: [{ kind: 'static' }], cells: solid ? [{ id: 'solid-0-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 65535 }] : [],
  placements: [{ id: 'visual', assetId, assetName: name, visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer, quarterTurns: 0, flipX: false }],
});

export interface BuiltCastle extends BuiltPlace { readonly walls: number; readonly houses: number; readonly parts: number; readonly ground: number }
export function buildCastle(base: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string): BuiltCastle {
  const ground = castleDecks(castleGround(base)), changed = new Set([...tiles()].map(([x, y]) => key(x, y)).filter(at => JSON.stringify(ground.cells[at]) !== JSON.stringify(base.cells[at])));
  const site = (x: number, y: number): boolean => (castleLevel(x, y) ?? 0) > 0 && y <= 364, clear = (x: number, y: number): boolean => site(x, y) || changed.has(key(x, y)) || changed.has(key(x, y - 1));

  const shown = new Map(ground.prefabs.map(({ id, title, placements }) => [id, placements[0]?.assetName ?? title])), grown: string[] = [];
  const objects = ground.objects.filter(({ id, prefabId, tileX, tileY, enabled }) => {
    if (!enabled || !clear(tileX, tileY)) return true; const art = shown.get(prefabId) ?? '';
    if (art === 'prop_cf_willow_waterfall') return true;
    if (WILD.test(art)) { grown.push(id); return false; }
    if (site(tileX, tileY)) throw new Error(`${id} stands on the ground of the castle`);
    return true;
  });
  const place: SmallPlace = { mark: MARK, name: 'the castle', collection: COLLECTION, things: CASTLE_THINGS.map(thing => THROUGH.test(thing.art) ? { ...thing, through: true } : thing), site: (x, y) => site(x, y) && !(x === 140 && y === 359), clear };
  const built = buildSmallPlace({ ...ground, objects }, ground.cells, tables, registry, artOf, assetRegistryRevision, place), prefabs = new Map(built.document.prefabs.map(prefab => [prefab.id, prefab])), more: MapObjectInstance[] = [];
  const add = (id: string, prefab: MapPrefabDocumentV2, tileX: number, tileY: number, state?: MapObjectInstance['state'], deck?: number) => {
    const known = prefabs.get(prefab.id) ?? prefab; prefabs.set(known.id, known);
    more.push({ id: `${MARK}${id}`, prefabId: known.id, prefabRevision: known.revision, tileX, tileY, elevation: deck ?? ground.cells[key(tileX, tileY)]?.elevation ?? 0, layer: deck === undefined ? 'objects' : 'ground', quarterTurns: 0, flipX: false, enabled: true, ...(state === undefined ? {} : { state }) });
  };
  for (const { art, tiles: list, open = false } of CASTLE_WALLS) { const prefab = joinedPrefab(artOf(art), assetRegistryRevision, !open); for (const [x, y] of list) add(`${art.replace(/^prop_fortress_/u, '').replaceAll('_', '-')}-${x}-${y}`, prefab, x, y); }
  for (const { floor, open, stairs, hollow, height } of CASTLE_DECKS) {
    // Under the front of the gate lies floor too, so that the wall goes on beside it.
    const arch: Tile[] = hollow === undefined ? [] : Array.from({ length: hollow[2] - hollow[0] + 1 }, (_, i) => [hollow[0] + i, hollow[1] + 1]);
    for (const [art, list] of [[DECK_FLOOR, floor], [DECK_HEAD, [...open, ...arch]]] as const) { const prefab = joinedPrefab(artOf(art), assetRegistryRevision, false, 'ground'); for (const [x, y] of list) add(`${art.replace(/^prop_fortress_/u, '').replaceAll('_', '-')}-${x}-${y}`, prefab, x, y, undefined, height); }
    const stair = thingPrefab({ art: DECK_STAIR, flat: true, through: true }, artOf(DECK_STAIR).assetId, { mark: MARK, collection: COLLECTION }, assetRegistryRevision);
    for (const [, , right, bottom] of stairs) add(`stair-long-${right}-${bottom}`, stair, right, bottom, undefined, height);
  }
  // By its name it comes after the wall it hangs on.
  const ivy = thingPrefab({ art: IVY, through: true }, artOf(IVY).assetId, { mark: MARK, collection: COLLECTION }, assetRegistryRevision); for (const [x, y] of CASTLE_IVY) add(`wall-ivy-${x}-${y}`, ivy, x, y);
  const walls = more.length, picture = (name: string) => ({ assetId: artOf(name).assetId, revision: assetRegistryRevision }), tile = houseTilePrefab(LOOK, picture), standing = new Map<string, { readonly storeys: number; readonly pitch: string; readonly edge: string }>();
  // A later house takes over the tiles of an earlier one.
  for (const { box: [left, top, right, bottom], storeys, pitch, edge } of CASTLE_HOUSES) for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) standing.set(key(x, y), { storeys, pitch, edge });
  for (const [where, state] of standing) { const [x, y] = where.split(',').map(Number) as [number, number]; add(`house-${x}-${y}`, tile, x, y, objectPropertyValues(tile.presentation!, state)); }
  const houses = more.length - walls;
  CASTLE_PARTS.forEach(({ name, x, y, state = {} }, i) => {
    const prefab = housePartPrefab(name, picture), tileX = Math.round(x), shift = Math.round((x - tileX) * 16); if (!standing.has(key(tileX, y))) throw new Error(`the ${name} at ${x},${y} hangs on no house`);
    add(`${name}-${tileX}-${y}-${i}`, prefab, tileX, y, objectPropertyValues(prefab.presentation!, { ...state, ...(shift === 0 ? {} : { shift }) }));
  });
  for (const { art, at: [x, y] } of CASTLE_TREES) { const prefab = [...prefabs.values()].find(({ placements }) => placements.length === 1 && placements[0]!.assetName === art); if (prefab === undefined) throw new Error(`the map has no ${art} yet`); add(`tree-${x}-${y}`, prefab, x, y); }

  const document = normalizeMapDocumentV3({ ...built.document, prefabs: [...prefabs.values()], objects: [...built.document.objects, ...more] }), { left } = mapHouses(document), mine = left.filter(id => id.startsWith(MARK));
  if (mine.length > 0) throw new Error(`the houses have no room for ${mine.join(', ')}`);
  return { ...built, document, grown: [...grown, ...built.grown], walls, houses, parts: CASTLE_PARTS.length, ground: changed.size };
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), { contentRows } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return entry; };
  let built: BuiltCastle | undefined;
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { ...CASTLE_FRAME, minX: CASTLE_FRAME.minX - 4, maxY: 392 }, reaches: CASTLE_GOALS.map(({ at }) => at), closes: castleRims, mayBe: 'ground_border_missing (grass_and_sea)',
    change: (map, tables) => (built = buildCastle(map, tables, registry, artOf, art.revision)).document,
    says: () => `the castle: ${built!.ground} tiles of ground, ${built!.walls} tiles of walls, ${built!.houses} tiles of houses with ${built!.parts} doors, windows and chimneys, ${CASTLE_THINGS.length} other things; ${built!.grown.length} drawn trees, plants and rocks and ${built!.gone.length} wild ones went` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
