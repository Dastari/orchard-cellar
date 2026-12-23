/**
 * What players own on ground that a new map changes. Rows of the world (chests, dropped goods, crops, soil, animals, players)
 * keep their tile when a map is published: nothing moves them, and nothing tells their owner. This lists them and moves nothing.
 *
 *   npx tsx scripts/map-change-rows.ts --before live-map.json --after new-map.json --rows rows.json [--box 64,320,223,479] [--out report.json]
 *   npx tsx scripts/map-change-rows.ts --read http://127.0.0.1:PORT --database NAME --out rows.json [--box ...] [--token-file FILE]
 *
 * `--read` only selects. Without a token it gets the public tables; the report names every table the snapshot lacks.
 * `rows.json` is `{ "tables": { "world_placeable": [...] } }`, with table and column names in either spelling.
 * Exit code: 0 nobody loses anything, 2 rows need a decision, 1 the check could not run.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  collisionMapForCompiledMapDocument, compileMapDocument, FIXED_UNITS_PER_PIXEL, HEARTH_ISLANDS, mapStreetlampPlans, parseMapDocumentV3, resolvedMapCellAt,
  STREETLAMP_DEFINITION, terrainDocumentForMapV3, TILE_SIZE_FIXED, type MapDocumentV3,
} from '../packages/sim/src/index.js';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { readTokenFile } from './chunk-authority-live-rows.js';
import { createIslandWalker } from './native-island-validation.js';

export interface TileBox { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
export type Row = Readonly<Record<string, unknown>>;
export type RowTables = Readonly<Record<string, readonly Row[]>>;

/** Where a table keeps a row's place, and what a player calls it. `field` rows need the ground they are on, not just room. */
const TABLES = {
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
  homestead_deed_claim: { x: 'tileX', y: 'tileY', label: 'claimed deed' },
} as const satisfies Record<string, { x: string; y: string; label: string; fixed?: true; field?: true; space?: null }>;
type TableName = keyof typeof TABLES;

/** `stays`: as before. `ground`: the field under it is gone. `blocked`: something solid stands there now. `cut-off`: nobody can walk up to it any more. `number`: a new
 * street lamp needs the number this row has, so the world would refuse the map. */
export type RowFate = 'stays' | 'ground' | 'blocked' | 'cut-off' | 'number';
export interface RowReport {
  readonly table: TableName; readonly label: string; readonly key: string; readonly what: string; readonly owner: string;
  readonly tileX: number; readonly tileY: number; readonly fate: RowFate; readonly because: string;
}
export interface MapChangeReport { readonly box: TileBox; readonly rows: readonly RowReport[]; readonly missingTables: readonly string[] }

const camel = (name: string) => name.replace(/_([a-z0-9])/gu, (_, letter: string) => letter.toUpperCase());
const plain = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);
  return Object.values(value).map(plain).filter(Boolean).join(' ');
};
const first = (row: Row, ...names: string[]) => names.map(name => plain(row[name])).find(text => text !== '') ?? '';

/** Tables of a snapshot under one spelling; columns too. */
function normalise(tables: RowTables): ReadonlyMap<string, readonly Row[]> {
  return new Map(Object.entries(tables).map(([name, rows]) => [camel(name),
    rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [camel(key), value])))]));
}

function ground(map: MapDocumentV3, box: TileBox) {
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

/** Every row inside the box, with what the new map does to it. `start` is a tile everyone can reach on both maps. */
export function rowsUnderMapChange(before: MapDocumentV3, after: MapDocumentV3, tables: RowTables, box: TileBox, start: readonly [number, number]): MapChangeReport {
  const old = ground(before, box), next = ground(after, box), oldReach = old.reach([start]), nextReach = next.reach([start]);
  const lamps = new Map(mapStreetlampPlans(after).map(plan => [String(plan.id), plan]));
  // A map may move wild trees; they are judged where they come to stand. A tree the new map no longer names goes back to its first place.
  const placed = new Map([...(before.resourcePlacements ?? []).map(({ id, originTileX, originTileY }) => [id, [originTileX, originTileY] as const] as const), ...(after.resourcePlacements ?? []).map(({ id, tileX, tileY }) => [id, [tileX, tileY] as const] as const)]);
  const given = normalise(tables), rows: RowReport[] = [], missingTables: string[] = [];
  for (const [table, place] of Object.entries(TABLES) as [TableName, { x: string; y: string; label: string; fixed?: true; field?: true; space?: null }][]) {
    const list = given.get(camel(table));
    if (list === undefined) { missingTables.push(table); continue; }
    for (const row of list) {
      if (place.space !== null && Number(row.spaceId ?? 0) !== 0) continue;
      const at = (value: unknown) => place.fixed ? Math.floor(Number(value) / TILE_SIZE_FIXED) : Number(value), tileX = at(row[place.x]), tileY = at(row[place.y]);
      if (!Number.isInteger(tileX) || !Number.isInteger(tileY)) throw new Error(`${table}: a row without a place (${place.x}, ${place.y})`);
      const lamp = table === 'world_placeable' && row.definitionId !== STREETLAMP_DEFINITION ? lamps.get(String(row.id)) : undefined;
      if (lamp === undefined && (tileX < box.minX || tileX > box.maxX || tileY < box.minY || tileY > box.maxY)) continue;
      const [toX, toY] = (table === 'world_resource' ? placed.get(String(row.id)) : undefined) ?? [tileX, tileY];
      const was = old.blocked(tileX, tileY), is = next.blocked(toX, toY), oldKind = old.kind(tileX, tileY), nextKind = next.kind(tileX, tileY);
      const [fate, because]: [RowFate, string] = lamp !== undefined ? ['number', `the new street lamp at ${lamp.tileX},${lamp.tileY} has the same number`]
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

/** The selects of `--read`: one table each, never anything but a read. */
export function rowQueries(): readonly { readonly table: TableName; readonly sql: string }[] {
  return (Object.keys(TABLES) as TableName[]).map(table => ({ table, sql: `SELECT * FROM ${table}` }));
}

interface SqlResult { readonly schema: { readonly elements: readonly { readonly name: { readonly some?: string } | string | null }[] }; readonly rows: readonly (readonly unknown[])[] }
export async function readRows(host: string, database: string, token: string | null): Promise<{ tables: Record<string, Row[]>; refused: string[] }> {
  const tables: Record<string, Row[]> = {}, refused: string[] = [];
  for (const { table, sql } of rowQueries()) {
    const response = await fetch(new URL(`/v1/database/${encodeURIComponent(database)}/sql`, host),
      { method: 'POST', body: sql, headers: token === null ? {} : { authorization: `Bearer ${token}` } });
    if (!response.ok) { refused.push(table); continue; }
    const [result] = await response.json() as SqlResult[];
    const names = result!.schema.elements.map(({ name }) => camel(typeof name === 'string' ? name : name?.some ?? ''));
    tables[table] = result!.rows.map(row => Object.fromEntries(names.map((name, index) => [name, row[index]])));
  }
  return { tables, refused };
}

const readMap = (path: string): MapDocumentV3 => {
  const file = JSON.parse(readFileSync(path, 'utf8')) as { document?: unknown; documentJson?: string; mapRow?: { documentJson: string } };
  return parseMapDocumentV3(file.mapRow?.documentJson ?? file.documentJson ?? (typeof file.document === 'string' ? file.document : JSON.stringify(file.document ?? file)));
};

async function main(): Promise<void> {
  const option = (name: string) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };
  const need = (name: string) => { const value = option(name); if (value === undefined) throw new Error(`--${name} is missing`); return value; };
  if (option('read') !== undefined) {
    const tokenFile = option('token-file'), { tables, refused } = await readRows(need('read'), need('database'), tokenFile === undefined ? null : await readTokenFile(tokenFile));
    writeFileSync(need('out'), JSON.stringify({ capturedAt: new Date().toISOString(), tables }, (_, value) => typeof value === 'bigint' ? value.toString() : value as unknown), { mode: 0o600 });
    for (const [table, rows] of Object.entries(tables)) console.log(`${table}: ${rows.length} rows`);
    if (refused.length > 0) console.log(`not readable with this token: ${refused.join(', ')}`);
    return;
  }
  const [minX, minY, maxX, maxY] = option('box')?.split(',').map(Number) ?? Object.values(((b) => [b.minX, b.minY, b.maxX, b.maxY])(HEARTH_ISLANDS.willowharbour));
  const start = (option('start') ?? '204,400').split(',').map(Number) as [number, number];
  const snapshot = JSON.parse(readFileSync(need('rows'), 'utf8')) as { tables?: RowTables };
  if (snapshot.tables === undefined) throw new Error('the snapshot has no "tables"');
  const report = rowsUnderMapChange(readMap(need('before')), readMap(need('after')), snapshot.tables, { minX: minX!, minY: minY!, maxX: maxX!, maxY: maxY! }, start);
  const out = option('out'); if (out !== undefined) writeFileSync(out, JSON.stringify(report, null, 1) + '\n', { mode: 0o600 });
  const lost = report.rows.filter(({ fate }) => fate !== 'stays');
  for (const label of new Set(report.rows.map(row => row.label))) {
    const list = report.rows.filter(row => row.label === label);
    console.log(`${label}: ${list.length} in the area, ${list.filter(({ fate }) => fate !== 'stays').length} need a decision`);
  }
  for (const row of lost) console.log(`${row.fate.toUpperCase()} ${row.label} ${row.what} (${row.table} ${row.key}) at ${row.tileX},${row.tileY}, owner ${row.owner.slice(0, 12) || 'nobody'}: ${row.because}`);
  if (report.missingTables.length > 0) console.log(`NOT CHECKED, not in the snapshot: ${report.missingTables.join(', ')}`);
  console.log(lost.length === 0 ? 'Nothing was moved. Every row keeps its place and can be reached.' : `Nothing was moved. ${lost.length} rows need a decision before the map is published.`);
  process.exitCode = lost.length === 0 ? 0 : 2;
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
