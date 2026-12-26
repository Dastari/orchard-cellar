/**
 * The rows of a world while a map is made for it. Making takes many minutes and reads them several times, and the key that reads them runs out in between.
 * On 25 December a second reading was refused for every table, the short answer of the world stood in for them, and the map of 0.108 was made as if no wild
 * tree stood anywhere. So the key is read again each time, and a table that cannot be read any more stops the publication.
 */
import type { MapChangeRowTables as RowTables, MapChangeTable } from '../packages/engine/src/map-change-rows.js';

export interface DayRows { readonly tables: RowTables; /** Nobody but the owner can read these, and the world does not name them either. */ readonly refused: readonly string[] }
export interface DayRowSource {
  /** The selects, with the key of this moment. */ readonly read: () => Promise<{ readonly tables: RowTables; readonly refused: readonly string[] }>;
  /** What the world tells an Admin about private tables: places and names, no owner and no wild tree. */ readonly things: () => Promise<RowTables | null>;
  readonly say: (text: string) => void; readonly pause: () => Promise<void>;
  /** So often is the key read again while a table is refused. */ readonly tries?: number;
}
/** The world's own answer lacks what a map has to know about them: wild trees, stones, herbs and ore. */
const ONLY_READ: ReadonlySet<string> = new Set<MapChangeTable>(['world_resource']);
/** So many rows do not go between two looks. Fewer may: somebody picks up the last thing that lay about. */
const MANY = 20;

export function createDayRows({ read, things, say, pause, tries = 24 }: DayRowSource): () => Promise<DayRows> {
  /** How many rows each table had when it was read last. */
  const known = new Map<string, number>(); let named = '';
  return async () => {
    for (let turn = 1; ; turn += 1) {
      const { tables, refused } = await read();
      const shut = refused.filter(table => known.has(table) || ONLY_READ.has(table)), empty = [...known].filter(([table, count]) => count > 0 && !refused.includes(table) && (tables[table as MapChangeTable] ?? []).length === 0);
      const wrong = [...shut.map(table => `${table} is refused`), ...empty.filter(([, count]) => count >= MANY).map(([table, count]) => `${table} is empty and had ${count} rows`)];
      if (wrong.length > 0 && turn >= tries) throw new Error(`the rows of the world cannot be read as before, nothing was published: ${wrong.join(', ')}. Has the key run out?`);
      if (wrong.length > 0 || empty.length > 0 && turn === 1) { if (turn === 1) say(`${[...wrong, ...empty.map(([table]) => `${table} is empty`)].slice(0, 4).join(', ')}; reading again`); await pause(); continue; }
      for (const [table, list] of Object.entries(tables)) known.set(table, list.length);
      if (refused.length === 0) return { tables, refused };
      const told = await things() ?? {}, from = refused.filter(table => told[table as MapChangeTable] !== undefined);
      if (from.length > 0 && named !== from.join()) { named = from.join(); say(`the world names the places in these tables itself: ${from.join(', ')}`); }
      return { tables: { ...tables, ...Object.fromEntries(from.map(table => [table, [...told[table as MapChangeTable]!]])) }, refused: refused.filter(table => !from.includes(table)) };
    }
  };
}
