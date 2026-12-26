import { t, table } from 'spacetimedb/server';

/** The key of the world's dice (`chance.ts`), one row. Private: no view may show it. */
export const chance_key = table({ name: 'chance_key' }, {
  id: t.u8().primaryKey(), a: t.u32(), b: t.u32(), c: t.u32(), d: t.u32(),
});
