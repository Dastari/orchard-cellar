/**
 * The places of the main island that tell its story (wiki: Roadmap/The First Three Places), each as a change of its own.
 * A place is a list of facts in `places/<name>.json`; this makes the map from it and from the rows of the day. Pure: reads and writes nothing.
 */
import { activeSurvivalLandmarks, normalizeMapDocumentV3, objectBounds, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2, type MapResourcePlacement } from '../../packages/sim/src/index.js';
import { rowPlaces, solidTiles, takenTiles } from '../map-change-room.js';
import type { Row, RowTables } from '../map-change-rows.js';
import { isWildTree, type ArtEntry, type MovedTree } from './change.js';
import { GroundPlan, key } from './ground.js';

export type Landmarks = ReturnType<typeof activeSurvivalLandmarks>;
/** A row of tiles: y, first x, last x. */
type Run = readonly [y: number, from: number, to: number];
export interface PlaceFacts {
  readonly id: string; readonly label: string;
  /** First and last tile, x before y. Trees and loose stones only change in here. */
  readonly window: readonly [number, number, number, number];
  readonly heights: readonly (readonly [y: number, from: number, to: number, level: number])[];
  readonly stairs: readonly { readonly level: number; readonly left: number; readonly width: number; readonly upper: number }[];
  readonly water: readonly Run[];
  /** A fall: its crest, the last row of water above the drop, and the two rows of rock below it for every level it drops. */
  readonly falls: readonly Run[];
  /** The row of a brook that planks lie across, from bank to bank: one walks there, and the water is drawn running through under them. */
  readonly planks: readonly Run[];
  /** Walkable timber pier over water: paved with `village_deck` and trimmed with quay caps and pilings along every water edge. */
  readonly deck?: readonly Run[];
  /** Bare earth that turns green. */
  readonly grass: readonly Run[];
  readonly paths: readonly Run[];
  /** Where carts have worn the paths: corner after corner of the way, each the upper left tile of the two by two that a cart takes up. The wheels leave their marks on bare earth only. */
  readonly tracks?: readonly (readonly (readonly [x: number, y: number])[])[];
  /** Where the closed wood will come. Until then the trees that leave the clearing stand there. */
  readonly wood: readonly Run[];
  /** `ground` lies flat; `open` stands, and people walk through it; `water` stands in or on water. `look` is the picture of a thing that has several. */
  readonly things: readonly { readonly art: string; readonly at: readonly [number, number]; readonly ground?: boolean; readonly open?: boolean; readonly water?: boolean; readonly look?: string }[];
  /** Earlier authored map objects that lie in the way of a new path or yard. */
  readonly objectsGone?: readonly string[];
  readonly landmarksGone: readonly number[];
  readonly landmarksMoved: readonly (readonly [id: number, x: number, y: number])[];
  /** Trees with a place of their own in the picture. A map moves trees and makes none, so one that does not grow near names the tile it is fetched `from`. */
  readonly trees: readonly (readonly [kind: string, size: string, x: number, y: number, from?: readonly [number, number]])[];
}
export interface PlaceChange { readonly document: MapDocumentV3; readonly cells: number; readonly moved: readonly MovedTree[]; readonly hidden: readonly string[]; readonly things: number; readonly landmarks: number }

const tilesOf = (runs: readonly (readonly [number, number, number, ...number[]])[]): (readonly [number, number])[] => runs.flatMap(([y, from, to]) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as const));
/** Shelves without a stair of their own: seen from below, closed by the wood. Nobody walks there, so nothing of the wild is left there either. */
export function closedTiles({ heights, stairs }: Pick<PlaceFacts, 'heights' | 'stairs'>): ReadonlySet<string> {
  return new Set(tilesOf(heights.filter(([, , , level]) => !stairs.some(stair => stair.level === level))).map(tile => key(...tile)));
}
/** Loose things of the wild that lie in the way. A map cannot move them, so it leaves them out; the row stays, and an undo shows it again as it was. */
const LOOSE = /^(loose_stone|rock_|fallen_branch)/u;
/** Bushes and tall grass that people can stand in (scripts/main-island/hides.ts). */
const HIDE = /^prop_hide_/u;
export const placeMark = (id: string): string => `isle-${id}-`;

/** The marks of the two wheels of a cart along these corners, tile by tile: which sides a mark runs to (1 north, 2 east, 4 south, 8 west). Each wheel keeps its side through every bend. */
export function wheelMarks(tracks: NonNullable<PlaceFacts['tracks']>): ReadonlyMap<string, number> {
  const marks = new Map<string, number>(), mark = (x: number, y: number, side: number) => { marks.set(key(x, y), (marks.get(key(x, y)) ?? 0) | side); };
  for (const corners of tracks) for (const wheel of [0, 1]) {
    const way = corners.slice(1).map(([x, y], i) => [Math.sign(x - corners[i]![0]), Math.sign(y - corners[i]![1])] as const);
    const line = corners.map(([x, y], i) => {
      let right = 0, down = 0;
      for (const [dx, dy] of way.slice(Math.max(0, i - 1), i + 1)) if (dx !== 0) down = (dx > 0) === (wheel === 1) ? 1 : 0; else right = (dy > 0) === (wheel === 0) ? 1 : 0;
      return [x + right, y + down] as const;
    });
    for (const [i, [toX, toY]] of line.slice(1).entries()) {
      let [x, y] = line[i]!; const dx = Math.sign(toX - x), dy = Math.sign(toY - y);
      while (x !== toX || y !== toY) { mark(x, y, dx > 0 ? 2 : dx < 0 ? 8 : dy > 0 ? 4 : 1); x += dx; y += dy; mark(x, y, dx > 0 ? 8 : dx < 0 ? 2 : dy > 0 ? 1 : 4); }
    }
  }
  return marks;
}

/** The picture and what it blocks: every tile that its feet touch. The foot table then says how much of the tile. */
export function prefabOf(art: ArtEntry, ground: boolean, open: boolean, look: string, assetRegistryRevision: string): MapPrefabDocumentV2 {
  const feet = ground || open ? [] : objectBounds(art.name)?.feet ?? [];
  if (!ground && !open && feet.length === 0) throw new Error(`${art.name} has no feet in object-bounds.json`);
  const left = Math.min(0, ...feet.map(([l]) => Math.floor((l + 8) / 16))), right = Math.max(0, ...feet.map(([, , r]) => Math.floor((r + 7) / 16))), up = Math.max(0, ...feet.map(([, t]) => Math.ceil(-t / 16) - 1)), pivot = { tileX: -left, tileY: up };
  const touched = new Set(feet.flatMap(([l, t, r, b]) => { const list: string[] = []; for (let y = Math.floor((t + 16) / 16); y <= Math.min(0, Math.floor((b + 15) / 16)); y += 1) for (let x = Math.floor((l + 8) / 16); x <= Math.floor((r + 7) / 16); x += 1) list.push(key(x + pivot.tileX, y + pivot.tileY)); return list; }));
  return {
    schemaVersion: 2, kind: 'map_prefab', id: `isle-${art.name.replaceAll('_', '-')}`, title: art.name, width: right - left + 1, height: up + 1, tileSize: 16, pivot, revision: 1, assetRegistryRevision, tags: ['authored.scenery'],
    collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: art.animations?.[look] !== undefined ? 'animation' : 'state', name: look, frameIndex: 0 }, ...pivot, elevation: 0, layer: ground ? 'ground' : 'object', quarterTurns: 0, flipX: false }],
    cells: [...touched].map(tile => { const [tileX, tileY] = tile.split(',').map(Number) as [number, number]; return { id: `solid-${tileX}-${tileY}`, tileX, tileY, elevation: 0, collisionMask: 65535 }; }),
  };
}

/** Pictures of `tile_cf_freshwater` for water that runs on to the north and south. */
const RUNNING = { west: 3, middle: 4, east: 5 } as const;

const openWood = (facts: PlaceFacts): ReadonlySet<string> => { const closed = closedTiles(facts); return new Set(tilesOf(facts.wood).map(tile => key(...tile)).filter(tile => !closed.has(tile))); };

/** The trees of the clearing: first the ones with a place in the picture, biggest first, then the rest into the wood around it, never two side by side. */
function plantTrees(facts: PlaceFacts, plan: GroundPlan, after: MapDocumentV3, tables: RowTables): MovedTree[] {
  const [minX, minY, maxX, maxY] = facts.window, inside = (row: Row) => Number(row.spaceId ?? 0) === 0 && Number(row.tileX) >= minX && Number(row.tileX) <= maxX && Number(row.tileY) >= minY && Number(row.tileY) <= maxY;
  const wood = openWood(facts), solid = solidTiles(after), at = (row: Row) => key(Number(row.tileX), Number(row.tileY));
  // A tree that an earlier map hid is not there: nobody would see it at its new place, and a later wood may stand on that place.
  const hidden = new Set(after.generatedSuppressions), shown = (tables.world_resource ?? []).filter(({ id }) => !hidden.has(`resource-${String(id)}`));
  const wild = shown.filter(row => isWildTree(row) && inside(row)).sort((a, b) => Number(b.growthStage) - Number(a.growthStage) || Number(a.id) - Number(b.id));
  const closed = (tile: string) => { const [x, y] = tile.split(',').map(Number) as [number, number]; return solid(x, y); };
  const goal = new Map(facts.trees.map(([kind, , x, y]) => [key(x, y), kind])), stay = (row: Row) => goal.get(at(row)) === String(row.kind) || wood.has(at(row)) && !closed(at(row)), leaving = wild.filter(row => !stay(row));
  const gone = new Set(leaving.map(({ id }) => String(id))), taken = new Set([...takenTiles(tables, gone), ...rowPlaces(tables).filter(({ table, row }) => table !== 'world_resource' || !gone.has(String(row.id))).map(({ tileX, tileY }) => key(tileX, tileY))]), moved: MovedTree[] = [];
  const send = (row: Row, x: number, y: number) => { taken.add(key(x, y)); moved.push({ id: String(row.id), kind: String(row.kind), from: [Number(row.tileX), Number(row.tileY)], to: [x, y] }); const index = leaving.indexOf(row); if (index >= 0) leaving.splice(index, 1); };
  const order = ['big', 'medium', 'small'], fetched = (kind: string, [x, y]: readonly [number, number]) => shown.find(row => row.kind === kind && Number(row.spaceId ?? 0) === 0 && Number(row.tileX) === x && Number(row.tileY) === y);
  for (const [kind, , x, y, from] of [...facts.trees].sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1]))) {
    const tree = from === undefined ? leaving.find(row => row.kind === kind) : fetched(kind, from);
    if (tree !== undefined && !taken.has(key(x, y)) && !solid(x, y)) send(tree, x, y);
  }
  // Level ground only: a tree on a rim hangs over it.
  const flat = (x: number, y: number) => [-1, 0, 1].every(dy => [-1, 0, 1].every(dx => plan.level(x + dx, y + dy) === plan.level(x, y)));
  const room = tilesOf(facts.wood).filter(([x, y]) => wood.has(key(x, y)) && !solid(x, y) && flat(x, y));
  for (const row of [...leaving]) {
    const far = ([x, y]: readonly [number, number]) => (x - Number(row.tileX)) ** 2 + (y - Number(row.tileY)) ** 2, clear = (x: number, y: number, reach: readonly (readonly [number, number])[]) => !reach.some(([dx, dy]) => taken.has(key(x + dx, y + dy)));
    const near = [...room].sort((a, b) => far(a) - far(b) || a[1] - b[1] || a[0] - b[0]), cross = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    const spot = near.find(([x, y]) => clear(x, y, [...cross, [1, 1], [-1, 1], [1, -1], [-1, -1]])) ?? near.find(([x, y]) => clear(x, y, cross));
    if (spot === undefined) throw new Error(`the wood around ${facts.label} has no room for ${String(row.kind)} from ${at(row)}`);
    send(row, ...spot);
  }
  return moved;
}

/** `tables` are the rows of the world. Nothing of a player is touched; the caller refuses the map when something would be buried. */
export function buildPlace(map: MapDocumentV3, facts: PlaceFacts, tables: RowTables, art: readonly ArtEntry[], assetRegistryRevision: string): PlaceChange {
  const mark = placeMark(facts.id), plan = new GroundPlan(map);
  if (map.objects.some(({ id }) => id.startsWith(mark))) throw new Error(`${facts.label} is already built`);
  for (const [x, y] of tilesOf(facts.grass)) if (plan.ground(x, y) === 'dirt') plan.become(x, y, 'grass');
  for (const [y, from, to, level] of facts.heights) for (let x = from; x <= to; x += 1) plan.set(x, y, plan.ground(x, y) === 'grass' ? plan.biome(x, y) : 'plains', level);
  for (const [x, y] of tilesOf(facts.water)) plan.set(x, y, 'freshwater');
  for (const [x, y] of tilesOf(facts.falls)) plan.set(x, y, 'waterfall');
  for (const [x, y] of tilesOf(facts.planks)) plan.set(x, y, 'paving');
  const deckTiles = tilesOf(facts.deck ?? []), deckSet = new Set(deckTiles.map(tile => key(...tile)));
  for (const [x, y] of deckTiles) plan.set(x, y, 'paving', 0);
  plan.transitions = [...map.transitions, ...facts.stairs.flatMap(({ level, left, width, upper }) => Array.from({ length: width }, (_, i) => ({ contourLevel: level, kind: 'slope' as const, direction: 'up' as const, lowerTileX: left + i, lowerTileY: upper + 1, upperTileX: left + i, upperTileY: upper })))];
  for (const [x, y] of tilesOf(facts.paths)) if (plan.ground(x, y) === 'grass') plan.become(x, y, 'dirt');
  const ground = plan.document(), cells = { ...ground.cells };
  for (const [x, y] of tilesOf(facts.planks)) cells[key(x, y)] = { ...cells[key(x, y)], surface: 'stone' };
  for (const [x, y] of deckTiles) cells[key(x, y)] = { ...cells[key(x, y)], surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_deck' }] };
  // Planks are land to the ground rules, which would draw a bank of grass above and below them. The brook has its banks left and right only.
  for (const [y, from, to] of facts.planks) for (const row of [y - 1, y, y + 1]) for (let x = from; x <= to; x += 1) if (row === y || plan.biome(x, row) === 'freshwater') cells[key(x, row)] = { ...cells[key(x, row)], parts: [{ slot: 'water', exact: { frame: x === from ? RUNNING.west : x === to ? RUNNING.east : RUNNING.middle } }] };

  const prefabs = new Map(facts.things.map(({ art: name, ground: flat = false, open = false, look = 'base' }) => {
    const entry = art.find(({ name: known }) => known === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`);
    return [name, prefabOf(entry, flat, open, look, assetRegistryRevision)] as const;
  }));
  const known = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), objects = facts.things.map(({ art: name, at: [tileX, tileY], ground: flat }): MapObjectInstance => {
    const prefab = prefabs.get(name)!; return { id: `${mark}${name.replace(/^prop_(isle|cf)_/u, '').replaceAll('_', '-')}-${tileX}-${tileY}`, prefabId: prefab.id, prefabRevision: known.get(prefab.id)?.revision ?? prefab.revision, tileX, tileY, elevation: plan.level(tileX, tileY), layer: flat === true ? 'ground' : 'objects', quarterTurns: 0, flipX: false, enabled: true };
  });
  const tilePrefab = (id: string, entry: ArtEntry, visual: MapPrefabDocumentV2['placements'][number]['visual']): MapPrefabDocumentV2 => ({
    schemaVersion: 2, kind: 'map_prefab', id, title: entry.name, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision, tags: ['authored.scenery'],
    collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, behaviors: [{ kind: 'static' }], cells: [],
    placements: [{ id: 'visual', assetId: entry.assetId, assetName: entry.name, visual, tileX: 0, tileY: 0, elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false }],
  });
  // Timber quay caps and pilings along every water-facing edge of a deck, matching Willowharbour's walkable piers.
  const tilePrefabs = new Map<string, MapPrefabDocumentV2>(), isWater = (x: number, y: number) => plan.ground(x, y) === 'fresh_water' || plan.ground(x, y) === 'sea';
  if (deckTiles.length > 0) {
    const capArt = art.find(({ name }) => name === 'tile_village_quay_cap'), frontArt = art.find(({ name }) => name === 'tile_village_quay_front');
    for (const [x, y] of deckTiles) {
      const mask = (isWater(x, y - 1) ? 1 : 0) + (isWater(x + 1, y) ? 2 : 0) + (isWater(x, y + 1) ? 4 : 0) + (isWater(x - 1, y) ? 8 : 0);
      if (mask > 0 && capArt !== undefined) {
        const id = `village-tile-quay-cap-timber-${mask}`;
        if (!known.has(id) && !tilePrefabs.has(id)) tilePrefabs.set(id, tilePrefab(id, capArt, { kind: 'variant', name: 'timber', frameIndex: mask }));
        objects.push({ id: `${mark}quay-cap-${x}-${y}`, prefabId: id, prefabRevision: known.get(id)?.revision ?? 1, tileX: x, tileY: y, elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false, enabled: true });
      }
      if ((mask & 4) !== 0 && frontArt !== undefined) {
        const edge = (d: number) => deckSet.has(key(x + d, y)) && isWater(x + d, y + 1);
        const side = `${edge(-1) ? '' : 'l'}${edge(1) ? '' : 'r'}`, look = side === '' ? 'timber' : `timber_${side}`, id = `village-tile-quay-front-${look.replaceAll('_', '-')}`;
        if (!known.has(id) && !tilePrefabs.has(id)) tilePrefabs.set(id, tilePrefab(id, frontArt, { kind: 'animation', name: look, frameIndex: 0 }));
        objects.push({ id: `${mark}quay-front-${x}-${y + 1}`, prefabId: id, prefabRevision: known.get(id)?.revision ?? 1, tileX: x, tileY: y + 1, elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false, enabled: true });
      }
    }
  }
  const rutArt = art.find(({ name }) => name === 'tile_village_ruts');
  for (const [at, mask] of wheelMarks(facts.tracks ?? [])) {
    const [x, y] = at.split(',').map(Number) as [number, number], id = `village-tile-ruts-mask-${mask}`;
    if (plan.ground(x, y) !== 'dirt') throw new Error(`${facts.label}: no bare earth under the wheel marks at ${at}`);
    if (rutArt === undefined) throw new Error('run `npm run assets:build` first: tile_village_ruts is missing');
    if (!known.has(id)) tilePrefabs.set(id, tilePrefab(id, rutArt, { kind: 'variant', name: 'mask', frameIndex: mask }));
    objects.push({ id: `${mark}ruts-${x}-${y}`, prefabId: id, prefabRevision: known.get(id)?.revision ?? 1, tileX: x, tileY: y, elevation: plan.level(x, y), layer: 'ground', quarterTurns: 0, flipX: false, enabled: true });
  }
  // Plants to stand in that an earlier map set where a path, a step, the pier or a thing of this place comes now.
  const built = new Set([...facts.paths, ...facts.heights, ...facts.water, ...facts.deck ?? []].flatMap(run => tilesOf([[run[0], run[1], run[2]]])).map(tile => key(...tile))), names = new Map(map.prefabs.map(({ id, title, placements }) => [id, placements[0]?.assetName ?? title]));
  for (const { at: [x, y] } of facts.things) for (let b = -1; b <= 1; b += 1) for (let a = -2; a <= 2; a += 1) built.add(key(x + a, y + b));
  const swallowed = map.objects.filter(({ prefabId, tileX, tileY }) => HIDE.test(names.get(prefabId) ?? '') && [-1, 0, 1].some(b => [-1, 0, 1].some(a => built.has(key(tileX + a, tileY + b))))).map(({ id }) => id);
  const goneObjects = new Set([...facts.objectsGone ?? [], ...swallowed]);
  const gone = new Set(facts.landmarksGone.map(id => `landmark-${id}`)), away = new Map(facts.landmarksMoved.map(([id, tileX, tileY]) => [`landmark-${id}`, { tileX, tileY }])), missing = [...gone, ...away.keys()].filter(id => !map.landmarks.some(landmark => landmark.id === id));
  if (missing.length > 0) throw new Error(`${facts.label} is not as it was drawn: ${missing.join(', ')} is missing`);
  const landmarks = map.landmarks.map(landmark => gone.has(landmark.id) ? { ...landmark, enabled: false } : { ...landmark, ...away.get(landmark.id) });
  const bare: MapDocumentV3 = { ...ground, cells, prefabs: [...map.prefabs, ...[...prefabs.values(), ...tilePrefabs.values()].filter(({ id }) => !known.has(id))], objects: [...map.objects.filter(object => !goneObjects.has(object.id)), ...objects], landmarks };

  const moved = plantTrees(facts, plan, bare, tables), earlier = new Map((map.resourcePlacements ?? []).map(placement => [placement.id, placement])), placements = new Map<string, MapResourcePlacement>(earlier);
  for (const { id, from, to } of moved) { const first = earlier.get(id); placements.set(id, { id, originTileX: first?.originTileX ?? from[0], originTileY: first?.originTileY ?? from[1], tileX: to[0], tileY: to[1] }); }
  const [minX, minY, maxX, maxY] = facts.window, wood = openWood(facts), covered = solidTiles(bare);
  const hidden = (tables.world_resource ?? []).filter(row => LOOSE.test(String(row.kind)) && Number(row.spaceId ?? 0) === 0 && Number(row.tileX) >= minX && Number(row.tileX) <= maxX && Number(row.tileY) >= minY && Number(row.tileY) <= maxY && (!wood.has(key(Number(row.tileX), Number(row.tileY))) || covered(Number(row.tileX), Number(row.tileY)))).map(row => `resource-${String(row.id)}`);
  const document = normalizeMapDocumentV3({ ...bare, generatedSuppressions: [...map.generatedSuppressions, ...hidden], ...(placements.size > 0 ? { resourcePlacements: [...placements.values()] } : {}) });
  return { document, cells: plan.changed().length, moved, hidden, things: objects.length, landmarks: gone.size + away.size };
}
