import { table, t } from 'spacetimedb/server';
import { keepsStanding, sideStandingAfter } from '@orchard/sim/quest-engine';
import type { WorldReducerContext as Context } from './index.js';

/**
 * How well a character stands with one side of two that do not get on (`side:a`, `side:b`), or with one person. A guild keeps its own
 * standing with its membership (`guilds.ts`). No row means that the side does not know them. Nobody else sees it.
 */
export const player_standing = table(
  { name: 'player_standing', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] },
  { id: t.string().primaryKey(), identity: t.identity(), holder: t.string(), standing: t.i32() },
);

type Identity = Context['sender'];
type Db = Pick<Context, 'db'>;
const rowId = (identity: Identity, holder: string): string => JSON.stringify([identity.toHexString(), holder]);

export const sideStanding = (ctx: Db, identity: Identity, holder: string): number => ctx.db.player_standing?.id.find(rowId(identity, holder))?.standing ?? 0;
/** False when nobody keeps it. What one side thinks says nothing about the other: a quest that costs one of them says so. */
export function changeSideStanding(ctx: Db, identity: Identity, holder: string, amount: number): boolean {
  if (!keepsStanding(holder)) return false;
  const id = rowId(identity, holder), known = ctx.db.player_standing.id.find(id), row = { id, identity, holder, standing: sideStandingAfter(known?.standing ?? 0, amount) };
  if (known === null) ctx.db.player_standing.insert(row); else ctx.db.player_standing.id.update(row);
  return true;
}
