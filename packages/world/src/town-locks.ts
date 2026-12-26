import { chanceNumber } from './chance.js';
import { SenderError, table, t } from 'spacetimedb/server';
import { CELL_DOOR, COVERED_SHELF, shelfLock, TOWER_SHELF, easingTicks, heldKey, heldLongEnough, lockedGoods, lockPin, lockTool, lockWear, PICK_WORN_OUT, pickFor, pickNoise, pinSets, realDay, slipWear, TENSION_IRON, townLawOf, townLock, wildChest, type TownLawDefinition, type TownPick } from '@orchard/sim';
import { makeNoiseOf } from './noises.js';
import { knowCrime } from './known-crimes.js';
import { carriedBy, forgetOldDays, handsBefore, keepHand, nowOf, putUnderCoat, second, sentenceOver, takenId, tickOf, type TownServices } from './town-law.js';
import type { WorldReducerContext as Context } from './index.js';

/**
 * Locks of the town. Whoever works at one is seen like somebody who takes a thing. What lies behind a lock is a copy for each player, once a day.
 * Only what the content names has such a lock, in a house or in the wild: a chest or a house of a player is not in this list and can never be.
 */
export const town_lock = table({ name: 'town_lock' }, {
  identity: t.identity().primaryKey(), /** Empty while nobody works at one. The wear of the pick stays. */ lock: t.string(),
  pin: t.u8(), /** How worn the pick is, up to `PICK_WORN_OUT`. */ slips: t.u8(), /** Counts all slips at this lock, so that the band moves each time. */ tries: t.u8(), seed: t.u32(), sinceTick: t.u64(),
  /** The lock this player has oiled, and until when. */ oiled: t.string().default(''), oiledTick: t.u64().default(0n),
});
export const ownTownLockRow = t.row('TownLockView', { lock: t.string(), completed: t.u8(), slips: t.u8(), tries: t.u8(), riseMs: t.u16(), bandFrom: t.u16(), bandTo: t.u16(), oiled: t.string(), oiledTick: t.u64() });
type Identity = Context['sender'];
type Work = NonNullable<ReturnType<Context['db']['town_lock']['identity']['find']>>;
const PATIENCE_SECONDS = 90;

function keep(ctx: Context, row: Work): void { if (ctx.db.town_lock.identity.find(row.identity) === null) ctx.db.town_lock.insert(row); else ctx.db.town_lock.identity.update(row); }
/** Uses the pick once more. False when that was the end of it. */
function wearPick(ctx: Context, services: TownServices, work: Work, pick: TownPick, wear: number): { readonly slips: number; readonly whole: boolean } {
  const slips = work.slips + wear, whole = slips < PICK_WORN_OUT;
  if (!whole) services.spend(ctx, lockTool(pick.item));
  return { slips: whole ? slips : 0, whole };
}
const oiledNow = (work: Pick<Work, 'oiled' | 'oiledTick'> | null, id: string, tick: bigint): boolean => work?.oiled === id && work.oiledTick > tick;
/** Begins to work at a lock, or opens it at once with its key. Whoever holds a flask of oil oils it first. */
export function beginLock(ctx: Context, services: TownServices, id: string): void {
  if (id === COVERED_SHELF) throw new SenderError('town_no_lock');
  const { law, good, position } = handsBefore(ctx, services, one => townLock(one, id)), tick = tickOf(ctx), mine = carriedBy(ctx, ctx.sender), opened = ctx.db.town_taken.id.find(takenId(ctx.sender, id));
  if (id === TOWER_SHELF.id) {
    const hand = ctx.db.town_hand.identity.find(ctx.sender);
    if (hand?.good === id && hand.stage === 'covered' && !position.moving && hand.x === position.x && hand.y === position.y) id = COVERED_SHELF;
  }
  const lock = id === COVERED_SHELF ? { ...good, id } : good;
  if (opened !== null && opened.day === realDay(nowOf(ctx))) throw new SenderError('town_lock_open_today');
  const key = heldKey(law, id, mine.map(({ good }) => good));
  // The key itself leaves the coat, so it makes room for one thing.
  if (!wildChest(lock) && !shelfLock(id) && mine.length - (key === null ? 0 : 1) >= law.taking.mostCarried) throw new SenderError('town_coat_full');
  if (key !== null) { ctx.db.town_taken.id.update({ ...mine.find(({ good }) => good === key.id)!, carried: false }); openLock(ctx, services, law, ctx.sender, id); return; }
  if (lock.key !== undefined && services.has(ctx, lockTool(lock.key))) { openLock(ctx, services, law, ctx.sender, id); return; }
  const before = ctx.db.town_lock.identity.find(ctx.sender), { oil } = law.picking;
  if (oil !== undefined && position.equippedKind === lockTool(oil.item) && !oiledNow(before, id, tick)) {
    services.spend(ctx, lockTool(oil.item));
    keep(ctx, { ...(before ?? { identity: ctx.sender, pin: 0, slips: 0, tries: 0, seed: 0, sinceTick: tick }), lock: '', oiled: id, oiledTick: tick + second(oil.minutes * 60) });
    return;
  }
  if (!services.has(ctx, TENSION_IRON) || pickFor(law, lock.lock, position.equippedKind, kind => services.has(ctx, kind)) === null) throw new SenderError('town_no_picks');
  if (position.moving) throw new SenderError('town_stand_still');
  keep(ctx, { identity: ctx.sender, lock: lock.id, pin: 0, slips: before?.slips ?? 0, tries: 0, seed: chanceNumber(ctx.db, ['lock', ctx.sender.toHexString(), lock.id, tick]), sinceTick: tick, oiled: before?.oiled ?? '', oiledTick: before?.oiledTick ?? 0n });
  keepHand(ctx, { identity: ctx.sender, good: lock.id, stage: 'picking', sinceTick: tick, dueTick: tick + second(PATIENCE_SECONDS), x: position.x, y: position.y, seenBy: 0n });
}
function atLock(ctx: Context, services: TownServices) {
  const work = ctx.db.town_lock.identity.find(ctx.sender), hand = ctx.db.town_hand.identity.find(ctx.sender);
  if (work === null || work.lock === '' || hand === null || hand.stage !== 'picking' || hand.good !== work.lock) throw new SenderError('town_no_lock');
  const { registry, law, good: lock, position } = handsBefore(ctx, services, one => townLock(one, work.lock));
  const pick = pickFor(law, lock.lock, position.equippedKind, kind => services.has(ctx, kind));
  if (pick === null) throw new SenderError('town_no_picks');
  return { registry, law, lock, position, work, hand, pick, tick: tickOf(ctx) };
}
/** Lets go of a pin after so long. In the band it stays; otherwise it slips, which can be heard and wears the pick. */
export function setPin(ctx: Context, services: TownServices, heldMs: number): void {
  const { law, lock, position, work, hand, pick, tick } = atLock(ctx, services);
  if (!heldLongEnough(heldMs, work.sinceTick, tick)) throw new SenderError('town_too_quick');
  if (pinSets(lockPin(law, lock.lock, work.seed, work.pin, work.tries), heldMs)) {
    if (work.pin + 1 >= law.picking.kinds[lock.lock].pins) {
      keep(ctx, { ...work, slips: wearPick(ctx, services, work, pick, lockWear(pick)).slips });
      openLock(ctx, services, law, ctx.sender, lock.id, { how: 'picked', seenBy: hand.seenBy });
      return;
    }
    keep(ctx, { ...work, pin: work.pin + 1, sinceTick: tick });
    return;
  }
  const reach = pickNoise(law, pick, 'slip', oiledNow(work, lock.id, tick));
  if (reach > 0) makeNoiseOf(ctx.db, ctx.sender, position, reach, tick, wildChest(lock));
  const { slips, whole } = wearPick(ctx, services, work, pick, slipWear(pick));
  const goesOn = whole || pickFor(law, lock.lock, position.equippedKind === lockTool(pick.item) ? '' : position.equippedKind, kind => services.has(ctx, kind)) !== null;
  keep(ctx, { ...work, slips, tries: (work.tries + 1) % 256, sinceTick: tick, lock: goesOn ? work.lock : '' });
  if (!goesOn) ctx.db.town_hand.identity.delete(ctx.sender);
}
/** Without the game: slowly, and nothing slips. A rough pick is heard all the same. */
export function easeLock(ctx: Context, services: TownServices): void {
  const { law, lock, position, work, hand, pick, tick } = atLock(ctx, services), reach = pickNoise(law, pick, 'slow', oiledNow(work, lock.id, tick));
  if (reach > 0) makeNoiseOf(ctx.db, ctx.sender, position, reach, tick, wildChest(lock));
  keep(ctx, { ...work, slips: wearPick(ctx, services, work, pick, lockWear(pick)).slips, sinceTick: tick });
  keepHand(ctx, { ...hand, stage: 'easing', sinceTick: tick, dueTick: tick + BigInt(easingTicks(law, lock.lock, pick)), x: position.x, y: position.y });
}
/** It springs open, and what lies in it goes under the coat, as much as fits. Whoever was seen doing it without the key is known for it; a chest in the wild is nobody's. */
export function openLock(ctx: Context, services: TownServices, law: TownLawDefinition, identity: Identity, id: string, done?: { readonly how: 'picked' | 'broke'; /** 0 for nobody. */ readonly seenBy: bigint }): void {
  const lock = townLock(law, id), work = ctx.db.town_lock.identity.find(identity);
  if (work !== null) keep(ctx, { ...work, lock: '', pin: 0 });
  ctx.db.town_hand.identity.delete(identity);
  if (shelfLock(id)) {
    // The mark lights for its opener. The tower answers after they have seen it.
    const one = ctx.db.player_position.identity.find(identity), tick = tickOf(ctx);
    if (one === null || services.registry(ctx).spaces.get(TOWER_SHELF.space)?.spaceId !== one.spaceId) return;
    const guest = services.areas.guest(ctx, identity);
    const read = id === COVERED_SHELF || guest.everywhere || guest.newcomer;
    ctx.db.active_dialogue.identity.delete(identity);
    keepHand(ctx, { identity, good: id, stage: read ? 'reading' : 'marked', sinceTick: tick, dueTick: tick + second(read ? 90 : 2), x: one.x, y: one.y, seenBy: 0n });
    return;
  }
  if (id === CELL_DOOR) {
    const sentence = ctx.db.town_sought.identity.find(identity);
    if (sentence?.stage !== 'sitting' || done?.how !== 'picked' || sentenceOver(ctx, sentence)) return;
    // Give the gate time to open. The town checks for witnesses on the step that takes them out.
    ctx.db.town_sought.identity.update({ ...sentence, leaveTick: tickOf(ctx) + second(2) });
    return;
  }
  forgetOldDays(ctx, identity);
  putUnderCoat(ctx, identity, id, '', false);
  if (done !== undefined && lock !== null && !wildChest(lock)) knowCrime(ctx, services, identity, `${done.how}_${lock.lock}`, done.seenBy, id);
  const loot = lock?.loot;
  if (loot !== undefined) { services.find(ctx, identity, loot); return; }
  let room = law.taking.mostCarried - carriedBy(ctx, identity).length;
  // Somebody who still has yesterday's thing from here under the coat does not get a second one.
  for (const good of lockedGoods(law, id)) if (room > 0 && ctx.db.town_taken.id.find(takenId(identity, good.id)) === null) { putUnderCoat(ctx, identity, good.id, good.item); room -= 1; }
}

// The display follows the same content as setPin. Only read it while a lock is in hand.
export function ownTownLockRows(ctx: Context, services: Pick<TownServices, 'registry'>) {
  const work = ctx.db.town_lock.identity.find(ctx.sender);
  if (work === null) return [];
  const { lock, slips, tries, oiled, oiledTick } = work;
  const hand = lock === '' ? null : ctx.db.town_hand.identity.find(ctx.sender);
  const active = hand !== null && hand.good === lock && (hand.stage === 'picking' || hand.stage === 'easing');
  const law = active ? townLawOf(services.registry(ctx)) : null;
  const target = law && townLock(law, lock);
  if (!law || !target) return [{ lock: '', completed: 0, slips, tries, riseMs: 0, bandFrom: 0, bandTo: 0, oiled, oiledTick }];
  const band = lockPin(law, target.lock, work.seed, work.pin, tries);
  return [{ lock, completed: work.pin, slips, tries, riseMs: band.riseMs, bandFrom: band.from, bandTo: band.to, oiled, oiledTick }];
}
