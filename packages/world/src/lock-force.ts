import { SenderError, table, t } from 'spacetimedb/server';
import { breaksLocks, cracksNow, directionFromAim, forceMove, forceWear, goodPoint, lockForce, PRY_ACTION, realDay, TILE_SIZE_FIXED, townLock, wildChest } from '@orchard/sim';
import { blowAction } from '@orchard/sim/weapon-kinds';
import type { WorldReducerContext as Context } from './index.js';
import { makeNoiseOf } from './noises.js';
import { handsBefore, nowOf, takenId, tickOf, type TownServices } from './town-law.js';
import { openLock } from './town-locks.js';

/**
 * Locks that are broken open by strength. Design: wiki `Roadmap/Stealth and Thievery/Noise and Force`, section 4. The cracks belong to the one who
 * strikes, like what lies inside: for everybody else the chest is whole. So far only chests in the wild, which belong to nobody.
 */
export const lock_crack = table({ name: 'lock_crack' }, { identity: t.identity().primaryKey(), lock: t.string(), cracks: t.u8(), struckTick: t.u64() });
export const ownLockCrackRow = t.row('LockCrackView', { lock: t.string(), cracks: t.u8(), struckTick: t.u64() });
/** What the world lends to this file, besides what it lends to the town. */
export interface ForceServices {
  /** The kind of thing in the hand. */ readonly held: (ctx: Context) => string;
  /** Strength with all that one wears. */ readonly strength: (ctx: Context) => number;
  /** Takes the breath for one blow, or refuses. */ readonly spendVigour: (ctx: Context, itemKind: string, costCenti: number, tick: bigint) => void;
  readonly wear: (ctx: Context, amount: number) => void;
}

/** One blow at a lock. The last one opens it, with the same inside as for a pick. */
export function strikeLock(ctx: Context, town: TownServices, services: ForceServices, id: string): void {
  const { registry, law, good: lock, position } = handsBefore(ctx, town, one => { const found = townLock(one, id); return wildChest(found) ? found : null; });
  const tick = tickOf(ctx), opened = ctx.db.town_taken.id.find(takenId(ctx.sender, id));
  if (opened !== null && opened.day === realDay(nowOf(ctx))) throw new SenderError('town_lock_open_today');
  const tool = services.held(ctx), force = lockForce(registry, tool, lock.lock);
  if (force === null) throw new SenderError(breaksLocks(registry, tool) ? 'force_never' : 'force_no_tool');
  if (services.strength(ctx) < force.strength) throw new SenderError('force_too_weak');
  const move = forceMove(registry, tool), before = ctx.db.lock_crack.identity.find(ctx.sender);
  if (before !== null && tick < before.struckTick + BigInt(move.ticks)) throw new SenderError('force_too_soon');
  services.spendVigour(ctx, tool, move.vigourCenti, tick);
  const cracks = cracksNow(before, id, tick) + 1, at = goodPoint(lock);
  services.wear(ctx, forceWear(Math.min(cracks, force.blows), force.blows));
  makeNoiseOf(ctx.db, ctx.sender, { spaceId: position.spaceId, ...at }, force.noiseTiles * TILE_SIZE_FIXED, tick, true);
  ctx.db.player_position.identity.update({ ...position, facing: directionFromAim(at.x - position.x, at.y - position.y) ?? position.facing, actionKind: move.lever ? PRY_ACTION : blowAction('light', true), actionStartedTick: tick });
  // What is open has no cracks any more, or the first blow of the next day would open it.
  const open = cracks >= force.blows, row = { identity: ctx.sender, lock: id, cracks: open ? 0 : cracks, struckTick: tick };
  if (before === null) ctx.db.lock_crack.insert(row); else ctx.db.lock_crack.identity.update(row);
  if (open) openLock(ctx, town, law, ctx.sender, id);
}
export function ownLockCrackRows(ctx: Context) {
  const row = ctx.db.lock_crack.identity.find(ctx.sender);
  return row === null ? [] : [{ lock: row.lock, cracks: row.cracks, struckTick: row.struckTick }];
}
