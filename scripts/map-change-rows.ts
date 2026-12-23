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
import { HEARTH_ISLANDS, parseMapDocumentV3, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { camelCase, MAP_CHANGE_TABLES, rowsUnderMapChange, type MapChangeRow, type MapChangeRowTables, type MapChangeTable } from '../packages/engine/src/map-change-rows.js';
import { readTokenFile } from './chunk-authority-live-rows.js';

export { rowsUnderMapChange } from '../packages/engine/src/map-change-rows.js';
export type { MapChangeBox as TileBox, MapChangeReport, MapChangeRow as Row, MapChangeRowFate as RowFate, MapChangeRowReport as RowReport, MapChangeRowTables as RowTables } from '../packages/engine/src/map-change-rows.js';
type Row = MapChangeRow;
type RowTables = MapChangeRowTables;
type TableName = MapChangeTable;

/** The selects of `--read`: one table each, never anything but a read. */
export function rowQueries(): readonly { readonly table: TableName; readonly sql: string }[] {
  return (Object.keys(MAP_CHANGE_TABLES) as TableName[]).map(table => ({ table, sql: `SELECT * FROM ${table}` }));
}

interface SqlResult { readonly schema: { readonly elements: readonly { readonly name: { readonly some?: string } | string | null }[] }; readonly rows: readonly (readonly unknown[])[] }
export async function readRows(host: string, database: string, token: string | null): Promise<{ tables: Record<string, Row[]>; refused: string[] }> {
  const tables: Record<string, Row[]> = {}, refused: string[] = [];
  for (const { table, sql } of rowQueries()) {
    const response = await fetch(new URL(`/v1/database/${encodeURIComponent(database)}/sql`, host),
      { method: 'POST', body: sql, headers: token === null ? {} : { authorization: `Bearer ${token}` } });
    if (!response.ok) { refused.push(table); continue; }
    const [result] = await response.json() as SqlResult[];
    const names = result!.schema.elements.map(({ name }) => camelCase(typeof name === 'string' ? name : name?.some ?? ''));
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
