/** A table of the world in memory: a primary key, unique columns, btree indexes and automatic ids. */
export type Row = Record<string, unknown>;
export const textOf = (value: unknown): string => Array.isArray(value) ? value.map(textOf).join('|')
  : typeof value === 'object' && value !== null && 'toHexString' in value ? (value as { toHexString(): string }).toHexString() : String(value);

interface Index { find(value: unknown): Row | null; update(row: Row): Row; delete(value: unknown): boolean }
export interface MemoryTable {
  readonly id: Index;
  insert(row: Row): Row;
  iter(): IterableIterator<Row>;
  all(): Row[];
  save(): Map<string, Row>;
  restore(saved: Map<string, Row>): void;
}

/** Counts the writes of a call, and stops it at one of them when a test asks for that. */
export interface WriteLog { done: number; stopAt: number | null }

export function memoryTable(
  primary: string, indexes: Record<string, (row: Row) => unknown> = {}, unique: readonly string[] = [], log: WriteLog = { done: 0, stopAt: null },
): MemoryTable {
  let rows = new Map<string, Row>();
  let next = 1n;
  const wrote = () => { log.done += 1; if (log.done === log.stopAt) throw new Error('cut_off'); };
  const by = (column: string): Index => ({
    find: value => column === primary ? rows.get(textOf(value)) ?? null : [...rows.values()].find(row => textOf(row[column]) === textOf(value)) ?? null,
    update: (row) => {
      if (!rows.has(textOf(row[primary]))) throw new Error(`row_missing ${primary} ${textOf(row[primary])}`);
      wrote(); rows.set(textOf(row[primary]), { ...row }); return row;
    },
    delete: (value) => {
      const row = [...rows.values()].find(found => textOf(found[column]) === textOf(value));
      if (row !== undefined) { wrote(); rows.delete(textOf(row[primary])); }
      return row !== undefined;
    },
  });
  const insert = (given: Row) => {
    const row = given[primary] === 0n ? { ...given, [primary]: next++ } : { ...given };
    if (rows.has(textOf(row[primary]))) throw new Error(`row_duplicate ${primary} ${textOf(row[primary])}`);
    for (const column of unique) if (by(column).find(row[column]) !== null) throw new Error(`row_duplicate ${column}`);
    wrote(); rows.set(textOf(row[primary]), row); return { ...row };
  };
  const all = () => [...rows.values()];
  return {
    id: by(primary), [primary]: by(primary), ...Object.fromEntries(unique.map(column => [column, by(column)])),
    insert, all, iter: () => all()[Symbol.iterator](), save: () => new Map(rows), restore: (saved: Map<string, Row>) => { rows = new Map(saved); },
    ...Object.fromEntries(Object.entries(indexes).map(([name, of]) => [name, { filter: (value: unknown) => all().filter(row => textOf(of(row)) === textOf(value)) }])),
  } as never;
}

/** The tables a ship's hold needs. */
export function holdTables() {
  return {
    ship_hold: memoryTable('id', {}, ['boatId']), container: memoryTable('id', {}, ['number']),
    placeable_container_cell: memoryTable('id', { by_placeable: row => row['placeableId'] }),
  };
}
