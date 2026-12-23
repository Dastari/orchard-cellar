/**
 * What a new map does to the rows of the world. Rows (chests, dropped goods, crops, soil, animals, players) keep their tile when a
 * map is published: nothing moves them, and nothing tells their owner. This names every row a new map harms, and moves nothing.
 * `scripts/map-change-rows.ts` asks it for a release, and Studio before a map may go live.
 */
import {
  collisionMapForCompiledMapDocument, compileMapDocument, FIXED_UNITS_PER_PIXEL, mapStreetlampPlans, resolvedMapCellAt, STREETLAMP_DEFINITION,
  terrainDocumentForMapV3, TILE_SIZE_FIXED, type MapDocumentV3,
} from '@orchard/sim';
import { createIslandWalker } from './island-walker.js';
import { liveMapObjectCollisionObstacles } from './live-map-runtime.js';

export interface MapChangeBox { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
export type MapChangeRow = Readonly<Record<string, unknown>>;
export type MapChangeRowTables = Readonly<Record<string, readonly MapChangeRow[]>>;

/** Where a table keeps a row's place, and what a player calls it. `field` rows need the ground they are on, not just room. */
export const MAP_CHANGE_TABLES = {
  world_placeable: { x: 'tileX', y: 'tileY', label: 'placed object' },
  world_chest: { x: 'tileX', y: 'tileY', label: 'chest' },
  world_item: { x: 'x', y: 'y', fixed: true, label: 'dropped goods' },
  world_crop: { x: 'tileX', y: 'tileY', field: true, label: 'crop' },
  world_soil: { x: 'tileX', y: 'tileY', field: true, label: 'tilled soil' },
  crop_patch: { x: 'tileX', y: 'tileY', field: true, label: 'crop patch' },
  world_hive: { x: 'tileX', y: 'tileY', label: 'hive' },
  world_campfire_state: { x: 'tileX', y: 'tileY', label: 'campfire' },
  world_resource: { x: 'tileX', y: 'tileY', label: 'tree, rock or bush' },
  world_npc: { x: 'x', y: 'y', fixed: true, label: 'person, animal or boat' },
  player_position: { x: 'x', y: 'y', fixed: true, label: 'player' },
  player_spawn: { x: 'tileX', y: 'tileY', label: 'place a player wakes up' },
  homestead: { x: 'overworldTileX', y: 'overworldTileY', space: null, label: 'homestead entrance' },
} as const satisfies Record<string, { x: string; y: string; label: string; fixed?: true; field?: true; space?: null }>;
export type MapChangeTable = keyof typeof MAP_CHANGE_TABLES;

/** `stays`: as before. `ground`: the field under it is gone. `blocked`: something solid stands there now. `cut-off`: nobody can walk up to it any more. `number`: a new
 * street lamp needs the number this row has, so the world would refuse the map. */
export type MapChangeRowFate = 'stays' | 'ground' | 'blocked' | 'cut-off' | 'number';
export interface MapChangeRowReport {
  readonly table: MapChangeTable; readonly label: string; readonly key: string; readonly what: string; readonly owner: string;
  readonly tileX: number; readonly tileY: number; readonly fate: MapChangeRowFate; readonly because: string;
}
export interface MapChangeReport { readonly box: MapChangeBox; readonly rows: readonly MapChangeRowReport[]; readonly missingTables: readonly string[] }

export const camelCase = (name: string) => name.replace(/_([a-z0-9])/gu, (_, letter: string) => letter.toUpperCase());
const plain = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);
  return Object.values(value).map(plain).filter(Boolean).join(' ');
};
const first = (row: MapChangeRow, ...names: string[]) => names.map(name => plain(row[name])).find(text => text !== '') ?? '';

/** Tables of a snapshot under one spelling; columns too. */
function normalise(tables: MapChangeRowTables): ReadonlyMap<string, readonly MapChangeRow[]> {
  return new Map(Object.entries(tables).map(([name, rows]) => [camelCase(name),
    rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [camelCase(key), value])))]));
}

function ground(map: MapDocumentV3, box: MapChangeBox) {
  const terrain = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map)));
  const { walk } = createIslandWalker(map), inside = (x: number, y: number) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
  const solid = liveMapObjectCollisionObstacles(map).filter(o => inside(Math.floor(o.left / TILE_SIZE_FIXED), Math.floor(o.bottom / TILE_SIZE_FIXED))
    || inside(Math.floor(o.right / TILE_SIZE_FIXED), Math.floor(o.top / TILE_SIZE_FIXED)));
  // A tile counts as taken when its middle ten pixels are no longer free; a wall that only brushes its edge leaves room.
  const inset = 3 * FIXED_UNITS_PER_PIXEL;
  const blocked = (x: number, y: number) => terrain.blocked[y * terrain.width + x] ? 'water, a cliff or a wall' : solid.some(o =>
    o.left < (x + 1) * TILE_SIZE_FIXED - inset && o.right > x * TILE_SIZE_FIXED + inset && o.top < (y + 1) * TILE_SIZE_FIXED - inset && o.bottom > y * TILE_SIZE_FIXED + inset)
    ? 'something solid' : '';
  const reach = (starts: readonly (readonly [number, number])[]) => {
    const seen = new Set(starts.map(([x, y]) => `${x},${y}`)), queue = [...starts];
    for (const [x, y] of queue) for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const key = `${x + dx},${y + dy}`;
      if (seen.has(key) || !inside(x + dx, y + dy) || !walk(x, y, dx, dy)) continue;
      seen.add(key); queue.push([x + dx, y + dy]);
    }
    return seen;
  };
  const kind = (x: number, y: number) => {
    const cell = resolvedMapCellAt(terrainDocumentForMapV3(map), x, y), own = map.cells[`${x},${y}`];
    return `${cell.surface}/${cell.feature}/${own?.biome ?? ''}/${own?.parts?.find(part => part.slot === 'surface')?.family ?? ''}`;
  };
  return { blocked, reach, kind };
}

const near = (reached: ReadonlySet<string>, x: number, y: number) =>
  [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0]].some(([dx, dy]) => reached.has(`${x + dx!},${y + dy!}`));

/** Every row inside the box, with what the new map does to it. `start` is a tile, or several, that everyone can reach on both maps. */
export function rowsUnderMapChange(before: MapDocumentV3, after: MapDocumentV3, tables: MapChangeRowTables, box: MapChangeBox, start: readonly [number, number] | readonly (readonly [number, number])[]): MapChangeReport {
  const starts = (typeof start[0] === 'number' ? [start] : start) as readonly (readonly [number, number])[];
  const old = ground(before, box), next = ground(after, box), oldReach = old.reach(starts), nextReach = next.reach(starts);
  const lamps = new Map(mapStreetlampPlans(after).map(plan => [String(plan.id), plan]));
  // A map may move wild trees; they are judged where they come to stand. A tree the new map no longer names goes back to its first place.
  const placed = new Map([...(before.resourcePlacements ?? []).map(({ id, originTileX, originTileY }) => [id, [originTileX, originTileY] as const] as const), ...(after.resourcePlacements ?? []).map(({ id, tileX, tileY }) => [id, [tileX, tileY] as const] as const)]);
  const given = normalise(tables), rows: MapChangeRowReport[] = [], missingTables: string[] = [];
  for (const [table, place] of Object.entries(MAP_CHANGE_TABLES) as [MapChangeTable, { x: string; y: string; label: string; fixed?: true; field?: true; space?: null }][]) {
    const list = given.get(camelCase(table));
    if (list === undefined) { missingTables.push(table); continue; }
    for (const row of list) {
      if (place.space !== null && Number(row.spaceId ?? 0) !== 0) continue;
      const at = (value: unknown) => place.fixed ? Math.floor(Number(value) / TILE_SIZE_FIXED) : Number(value), tileX = at(row[place.x]), tileY = at(row[place.y]);
      if (!Number.isInteger(tileX) || !Number.isInteger(tileY)) throw new Error(`${table}: a row without a place (${place.x}, ${place.y})`);
      const lamp = table === 'world_placeable' && row.definitionId !== STREETLAMP_DEFINITION ? lamps.get(String(row.id)) : undefined;
      if (lamp === undefined && (tileX < box.minX || tileX > box.maxX || tileY < box.minY || tileY > box.maxY)) continue;
      const [toX, toY] = (table === 'world_resource' ? placed.get(String(row.id)) : undefined) ?? [tileX, tileY];
      const was = old.blocked(tileX, tileY), is = next.blocked(toX, toY), oldKind = old.kind(tileX, tileY), nextKind = next.kind(tileX, tileY);
      const [fate, because]: [MapChangeRowFate, string] = lamp !== undefined ? ['number', `the new street lamp at ${lamp.tileX},${lamp.tileY} has the same number`]
        : is && !was ? ['blocked', is]
        : place.field && oldKind !== nextKind ? ['ground', `${oldKind} is now ${nextKind}`]
          : near(oldReach, tileX, tileY) && !near(nextReach, toX, toY) ? ['cut-off', 'no way there on foot'] : ['stays', ''];
      rows.push({ table, label: place.label, key: first(row, 'id', 'identity', 'npcId', 'spaceId', 'claimKey') || `${tileX},${tileY}`,
        what: first(row, 'definitionId', 'kind', 'itemKind', 'cropKind', 'resourceKind', 'name', 'npcKind'), owner: first(row, 'owner', 'placedBy', 'identity', 'ownerName'),
        tileX, tileY, fate, because });
    }
  }
  return { box, rows, missingTables };
}
