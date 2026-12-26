import assert from 'node:assert/strict';

/** One table as the host answers it over SQL. */
export interface UpgradeTable { readonly schema: { readonly elements: readonly unknown[] }; readonly rows: readonly (readonly unknown[])[] }

/**
 * The rows of a table just before and just after an update. Every column of before has to be there, in its place and with
 * its value. A new version may put columns behind them; in a row of before such a column holds what the version gives to
 * all of them. Returns how many columns are new.
 */
export function sameRowsAfterUpdate(table: string, was: UpgradeTable, now: UpgradeTable): number {
  const columns = was.schema.elements.length, words = (rows: UpgradeTable['rows']): string[] => rows.map(row => JSON.stringify(row.slice(0, columns))).sort();
  assert.deepEqual(now.schema.elements.slice(0, columns), was.schema.elements, `${table} has another shape`);
  assert.deepEqual(words(now.rows), words(was.rows), `${table} changed`);
  const given = new Set(now.rows.map(row => JSON.stringify(row.slice(columns))));
  assert(given.size <= 1, `${table}: rows of before hold different things in the new columns`);
  return now.schema.elements.length - columns;
}
