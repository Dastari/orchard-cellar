import { guildRowId } from './guilds.js';
import { table, t } from 'spacetimedb/server';
import { PLAYER_HITBOX_FOOT_OFFSET, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { forestBit, forestSquare, marked } from '@orchard/sim/forest-path';
import type { WorldReducerContext as Context } from './index.js';
import type { LiveIslandStaticView } from './content/chunk-authority-runtime.js';

const square = { square: t.u32(), bits: t.array(t.u8()) };
export const player_forest_known = table(
  { name: 'player_forest_known', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] },
  { id: t.string().primaryKey(), identity: t.identity(), ...square },
);
export const player_in_forest = table({ name: 'player_in_forest' }, { identity: t.identity().primaryKey() });

export const ownForestRow = t.object('OwnForestRecord', {
  steps: t.u8(), squares: t.array(t.object('ForestSquare', square)),
});
export function ownForest(ctx: Pick<Context, 'db' | 'sender'>) {
  const squares = [...ctx.db.player_forest_known.by_identity.filter(ctx.sender)].map(({ square, bits }) => ({ square, bits }));
  const ranger = ctx.db.player_guild?.id.find(guildRowId(ctx.sender, 'guild:rangers'));
  return [{ steps: ranger?.state === 'member' ? 9 : 3, squares }];
}

type Place = { spaceId: number; x: number; y: number };
const col = (at: Place) => Math.floor(at.x / TILE_SIZE_FIXED);
const row = (at: Place) => Math.floor((at.y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED);

export function rememberForest(ctx: Context, map: LiveIslandStaticView | undefined, identity: Context['sender'], from: Place, to: Place): void {
  if (from.spaceId === to.spaceId && col(from) === col(to) && row(from) === row(to)) return;
  const x = col(to), y = row(to);
  if (to.spaceId !== TOPSIDE_SPACE_ID || !map?.covered?.(x, y)) {
    if (from.spaceId === TOPSIDE_SPACE_ID && map?.covered?.(col(from), row(from))) ctx.db.player_in_forest.identity.delete(identity);
    return;
  }
  if (!ctx.db.player_in_forest.identity.find(identity)) ctx.db.player_in_forest.insert({ identity });
  const square = forestSquare(x, y), id = identity.toHexString() + '/' + square, bit = forestBit(x, y);
  const before = ctx.db.player_forest_known.id.find(id);
  if (marked(before?.bits, bit)) return;
  const bits = before?.bits.slice() ?? Array<number>(32).fill(0);
  bits[bit >> 3] = bits[bit >> 3]! | (1 << (bit & 7));
  const next = { id, identity, square, bits };
  if (before) ctx.db.player_forest_known.id.update(next);
  else ctx.db.player_forest_known.insert(next);
}
