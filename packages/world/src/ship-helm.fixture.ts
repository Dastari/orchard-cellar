import type { ShipHelmRow } from './ship-helm.js';
import type { WorldReducerContext } from './index.js';

/** The table `ship_helm` in memory, for tests of the helm. */
export function helmTable() {
  const rows = new Map<bigint, ShipHelmRow>();
  let writes = 0;
  const put = (row: ShipHelmRow) => { writes += 1; rows.set(row.boatId, { ...row }); return row; };
  const ship_helm = {
    boatId: { find: (id: bigint) => rows.get(id) ?? null, update: put, delete: (id: bigint) => rows.delete(id) },
    insert: (row: ShipHelmRow) => { if (rows.has(row.boatId)) throw new Error('duplicate'); return put(row); },
  };
  return { db: { ship_helm } as unknown as Pick<WorldReducerContext['db'], 'ship_helm'>, rows, get writes() { return writes; } };
}
