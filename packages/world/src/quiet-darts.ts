import { table, t } from 'spacetimedb/server';
import { TILE_SIZE_FIXED, type Standing } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** Flight is visual only. The shooter and target stay in quiet_work. */
const flightFields = () => ({
  spaceId: t.u16(), deck: t.bool(), item: t.string(), fromX: t.i32(), fromY: t.i32(), x: t.i32(), y: t.i32(),
  thrownTick: t.u64(), landsTick: t.u64(),
});
export const quiet_dart = table({
  name: 'quiet_dart',
  indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }],
}, { id: t.u64().primaryKey().autoInc(), ...flightFields() });
export const nearDartRow = t.object('NearDart', { id: t.u64(), ...flightFields() });
const SEEN_TILES = 24;
export function nearDartRows({ db, sender }: Pick<Context, 'db' | 'sender'>) {
  const viewer = db.player_position.identity.find(sender);
  if (viewer === null) return [];
  return [...db.quiet_dart.by_space.filter(viewer.spaceId)]
    .filter(({ x, y }) => (x - viewer.x) ** 2 + (y - viewer.y) ** 2 <= (SEEN_TILES * TILE_SIZE_FIXED) ** 2);
}

export function launchDart({ db }: Context, from: Standing & { spaceId: number; deck: boolean }, to: Standing, item: string, tick: bigint, flightTicks: number): void {
  db.quiet_dart.insert({ id: 0n, spaceId: from.spaceId, deck: from.deck, item, fromX: from.x, fromY: from.y,
    x: to.x, y: to.y, thrownTick: tick, landsTick: tick + BigInt(flightTicks) });
}

/** Damage over time still belongs to the character. Never put that identity on a public effect. */
export const quiet_source = table({ name: 'quiet_source' }, { id: t.string().primaryKey(), owner: t.identity(), until: t.u64() });
export function creditDart(ctx: Context, id: string, owner: Context['sender']): void {
  const effect = ctx.db.spell_state.id.find(id);
  if (effect === null) return;
  const row = { id, owner, until: effect.until };
  if (ctx.db.quiet_source.id.find(id) === null) ctx.db.quiet_source.insert(row);
  else ctx.db.quiet_source.id.update(row);
}

export function clearDarts({ db }: Context, tick: bigint): void {
  // Keep the endpoints briefly for clients rendering a few ticks behind the world.
  for (const row of [...db.quiet_dart.iter()]) if (row.landsTick + 8n <= tick) db.quiet_dart.id.delete(row.id);
  for (const row of [...db.quiet_source.iter()]) if (row.until < tick || db.spell_state.id.find(row.id) === null) db.quiet_source.id.delete(row.id);
}
