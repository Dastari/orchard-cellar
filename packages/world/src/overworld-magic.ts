import { calendarAt, DAY_MINUTES, dayMinutesOf } from '@orchard/sim/calendar-pace';
import { SenderError, table, t } from 'spacetimedb/server';
import {
  AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON, REAL_QUARTER_TICKS, FIXED_UNITS_PER_PIXEL as U, isProtectedPlace, needsSpellFocus, primerLevel, spellBook, TILE_SIZE_FIXED as T, trainedSpellNumbers,
  type ItemQuantity, type Spell, type SpellContentDefinition,
} from '@orchard/sim';
import { bestFocus, distance, type Point } from '@orchard/sim/pixel-magic';
import { ensureLearnedSpells, FIRST_PRIMER, keepCasts, learnSpells, spellRow, startCooldown } from './character-spells.js';
import type { WorldReducerContext as Context, MagicServices } from './index.js';
import { meltIce, SPELL_BEHAVIOURS, type SpellCast, type SpellMoment } from './spell-kinds.js';
import { stepElements } from './spell-elements.js';
import { endSpellStates, type SpellState } from './spell-state.js';
import { checkTarget, chooseTarget, type Refusal, type SpellAim } from './spell-targets.js';

/**
 * The one path of every spell (wiki: Systems/Spells). A `spell` row says what it costs and whom it may be aimed at
 * (`spell-targets.ts` reads that); its kind says what it does (`spell-kinds.ts`).
 *
 * A cast begins with `requestMagic`, gathers for the row's `castTicks` and is let go by `stepMagic`. Everything is
 * checked at both ends. Until the release a step, a blow or an empty hand ends it and nothing is spent.
 *
 * Magic works in every place. Inside a delve the bag is locked, so there a spell costs Mana only: it wears no staff,
 * reads no scroll, opens no ingredient and teaches nothing, and what it took is given back with the caster's other vitals at the end.
 */

// One high-water mark per caster and target, and for what a spell does to one thing once a day. Independent of cast
// lifetime or reconnects.
export const magic_practice = table(
  { name: 'magic_practice' },
  { id: t.string().primaryKey(), day: t.u64() },
);

function firstToday(ctx: Context, id: string, tick: bigint, mark = true): boolean {
  const day = tick / BigInt(REAL_QUARTER_TICKS);
  const previous = ctx.db.magic_practice.id.find(id);
  if (previous && previous.day >= day) return false;
  if (!mark) return true;
  if (previous) ctx.db.magic_practice.id.update({ id, day });
  else ctx.db.magic_practice.insert({ id, day });
  return true;
}

/** `fire`, `rain` and `wisp` are no longer read: cooldowns are on `character_spell`, one row per spell. */
export const spell_book = table(
  { name: 'spell_book' },
  {
    identity: t.identity().primaryKey(),
    learned: t.bool(),
    chargeHealth: t.u32(),
    lastRequest: t.u64(),
    fire: t.u64(),
    rain: t.u64(),
    wisp: t.u64(),
  },
);
export const magic_cast = table(
  {
    name: 'magic_cast',
    public: true,
    indexes: [
      { accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] },
      { accessor: 'by_owner', algorithm: 'btree', columns: ['owner'] },
      {
        accessor: 'by_chunk',
        algorithm: 'btree',
        columns: ['spaceId', 'chunkX', 'chunkY'],
      },
    ],
  },
  {
    id: t.u64().primaryKey().autoInc(),
    owner: t.identity(),
    spaceId: t.u16(),
    chunkX: t.i16(),
    chunkY: t.i16(),
    spell: t.string(),
    focus: t.string(),
    x: t.i32(),
    y: t.i32(),
    aimX: t.i32(),
    aimY: t.i32(),
    start: t.u64(),
    release: t.u64(),
    impact: t.u64(),
    expires: t.u64(),
    target: t.u64(),
    power: t.u32(),
    cells: t.u16(),
    /** Whom or what the cast names besides `target`: the identity of a player, or something picked in a window. */
    subject: t.string().default(''),
  },
);
type Player = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
function held(ctx: Context, s: MagicServices, p: Player) {
  const survival = ctx.db.player_survival.identity.find(p.identity);
  return survival && s.selectedInventorySlot(ctx, p.identity, survival.selectedSlot);
}
/** The staff or wand the caster draws, wherever they carry it: `bestFocus` states the rule. `kind` keeps to the one a
 * charge started with. */
function carriedFocus(ctx: Context, s: MagicServices, p: Player, kind?: string) {
  const cells = [s.equipmentInventorySlot(ctx, p.identity, 3), ...s.hotbarAndBackpackCells(ctx, p.identity)];
  return bestFocus(
    kind === undefined ? cells : cells.filter(cell => cell.itemKind === kind),
    !s.equipmentInventorySlot(ctx, p.identity, 5).quantity,
  );
}
function consume(ctx: Context, s: MagicServices, row: NonNullable<ReturnType<typeof held>>, count = 1) {
  s.writeInventorySlot(ctx, { ...row, quantity: row.quantity - count, itemKind: row.quantity === count ? 'empty' : row.itemKind });
}
/** The hotbar and bag cells that pay the row's items; null when they do not suffice. */
function payment(ctx: Context, s: MagicServices, p: Player, items: readonly ItemQuantity[] = []) {
  const cells = items.length === 0 ? [] : s.hotbarAndBackpackCells(ctx, p.identity), paid = [];
  for (const { item, count } of items) {
    let left = count;
    for (const cell of cells) if (left > 0 && `item:${cell.itemKind}` === item && cell.quantity > 0) {
      const taken = Math.min(left, cell.quantity);
      paid.push({ cell, taken }); left -= taken;
    }
    if (left > 0) return null;
  }
  return paid;
}
/** What a cast takes of the ingredient its row names: nothing while the opened one still holds casts, else a new one,
 * from the pouch before the bag. A scroll and a delve ask for none. Null when there is none to open. */
function ingredient(moment: SpellMoment, asked: boolean): {
  readonly pouch?: string;
  readonly cell: ReturnType<MagicServices['hotbarAndBackpackCells']>[number] | null;
  readonly left: number;
} | null {
  const { ctx, s, cast, player, row: { price } } = moment, left = spellRow(ctx.db, cast.owner, cast.spell)?.castsLeft ?? 0;
  if (!asked || price.ingredient === undefined) return { cell: null, left };
  if (left > 0) return { cell: null, left: left - 1 };
  const kind = price.ingredient.item.slice('item:'.length);
  if (s.goodsInPouches(ctx, player.identity, kind).length > 0) {
    return { pouch: kind, cell: null, left: price.ingredient.casts - 1 };
  }
  const cell = s.hotbarAndBackpackCells(ctx, player.identity).find(({ itemKind, quantity }) => quantity > 0 && itemKind === kind);
  return cell === undefined ? null : { cell, left: price.ingredient.casts - 1 };
}
function available(ctx: Context, s: MagicServices, p: Player, tick: bigint) {
  const id = p.identity;
  const state = ctx.db.player_combat_state.identity.find(id);
  return (
    ctx.db.player_public.identity.find(id)?.online &&
    !p.moving &&
    (p.jumpUntilTick ?? 0n) <= tick &&
    !s.tradeForPlayer(ctx, id) &&
    !s.handsOccupiedFor(ctx, id) &&
    !s.mountedNpcFor(ctx, id) &&
    !ctx.db.player_seat.identity.find(id) &&
    !ctx.db.bow_charge.identity.find(id) &&
    !ctx.db.fishing_cast.identity.find(id) &&
    state?.kind !== 'block' &&
    (state?.readyTick ?? 0n) <= tick
  );
}
export const NO_FOCUS = 'You need a staff or wand. A staff also needs an empty off hand';

/** The spell a cast row stands for. A scroll is read without training. */
function momentOf(ctx: Context, s: MagicServices, player: Player, cast: SpellCast, tick: bigint): SpellMoment | null {
  const registry = s.contentRegistry(ctx), book = spellBook(registry), row = book.spells.get(cast.spell);
  if (!row) return null;
  const untrained = book.scrolls.has(cast.focus);
  let numbers: SpellMoment['numbers'] | undefined;
  return {
    ctx, s, tick, cast, player, row,
    get numbers() { return numbers ??= trainedSpellNumbers(registry, untrained ? {} : s.playerSkillRanks(ctx, cast.owner), row); },
    onceToday: (name, mark) => firstToday(ctx, name, tick, mark),
    onceASeason(name, mark) {
      // The row keeps the day of the calendar on which the turn began: of the season, or of this very night where a day is long.
      const lead = s.cropCalendarOffset(ctx), today = calendarAt(lead, tick) / BigInt(AUTHORITY_TICKS_PER_DAY), turn = dayMinutesOf(lead) > DAY_MINUTES ? today : today - today % BigInt(DAYS_PER_SEASON);
      return firstToday(ctx, `season:${name}:${cast.owner.toHexString()}`, turn * BigInt(REAL_QUARTER_TICKS), mark);
    },
    practise(targets = ['']) {
      if (untrained || s.rogueRunForIdentity(ctx, cast.owner)) return;
      const fresh = targets.filter(target => firstToday(ctx, `${cast.owner.toHexString()}:${target ? `${cast.spell}:${target}` : cast.spell}`, tick));
      if (fresh.length > 0 && row.practice > 0) s.grantSkillExperience(ctx, cast.owner, 'magic', BigInt(fresh.length * row.practice));
    },
  };
}
/** The place and the aim, for the start and for the release; the answer is where the spell is aimed now. */
function checkCast(moment: SpellMoment): SpellAim | Refusal {
  const { ctx, s, cast, row } = moment, registry = s.contentRegistry(ctx);
  const safe = ({ x, y }: Point) => isProtectedPlace(registry, cast.spaceId, Math.floor(x / T), Math.floor(y / T));
  if (row.openSky && s.activeSpaceDefinition(ctx, cast.spaceId, s.instanceForSpace(ctx, cast.spaceId))?.environment !== 'outdoor') {
    return `${row.name} needs open sky`;
  }
  if (row.harms && (safe(cast) || safe({ x: cast.aimX, y: cast.aimY }))) return 'No magic that harms works in Willowharbour';
  const behaviour = SPELL_BEHAVIOURS[row.spellKind], target = checkTarget(moment);
  if (typeof target === 'string') return target;
  const aim = behaviour.place?.(moment) ?? target;
  return typeof aim === 'string' ? aim : behaviour.refuse?.(moment) ?? aim;
}
// A disconnect only interrupts the windup. Released effects, mana and the
// replay watermark belong to the character and survive reconnection.
export function interruptMagic(ctx: Context) {
  for (const cast of [...ctx.db.magic_cast.by_owner.filter(ctx.sender)]) {
    if (!cast.release) ctx.db.magic_cast.id.delete(cast.id);
  }
}

export interface MagicRequest {
  /** A learned spell, or `learn`, `scroll` or `cancel`. */
  readonly spell: string;
  readonly x: number;
  readonly y: number;
  readonly observed: bigint;
  readonly target: bigint;
  readonly subject?: string;
}
export function requestMagic(ctx: Context, s: MagicServices, { spell: request, x, y, observed, target, subject = '' }: MagicRequest) {
  const owner = ctx.sender,
    p = ctx.db.player_position.identity.find(owner),
    tick = ctx.db.world_clock.id.find(0)?.authorityTick;
  if (!p || tick === undefined) throw new SenderError('player_not_ready');
  const active = [...ctx.db.magic_cast.by_owner.filter(owner)].find((c) => !c.release);
  const previous = ctx.db.spell_book.identity.find(owner);
  if (request === 'cancel') {
    if (active && previous && observed >= previous.lastRequest && observed <= tick) interruptMagic(ctx);
    return;
  }
  if (observed > tick || tick - observed > 20n || observed <= (previous?.lastRequest ?? -1n))
    throw new SenderError('stale_cast');
  if (active || !available(ctx, s, p, tick)) throw new SenderError('Stand still with hands free');
  const registry = s.contentRegistry(ctx), spells = spellBook(registry);
  const slot = held(ctx, s, p);
  const book = {
    ...(previous ?? { identity: owner, learned: false, chargeHealth: 0, fire: 0n, rain: 0n, wisp: 0n }),
    lastRequest: observed,
  };
  const scroll = request === 'scroll';
  // The bag stays as it is inside a delve.
  const delve = s.rogueRunForIdentity(ctx, owner) !== null;
  if (delve && (scroll || request === 'learn')) throw new SenderError('descent_inventory_locked');
  if (request === 'learn') {
    const taught = slot?.quantity ? spells.primers.get(slot.itemKind) : undefined;
    if (!slot || !taught) throw new SenderError('Hold a primer to read it');
    ensureLearnedSpells(ctx.db, owner, spells, s.playerSkillRanks(ctx, owner));
    if (taught.every(spell => spellRow(ctx.db, owner, spell)?.learned)) throw new SenderError('You already know these spells');
    if (slot.itemKind === FIRST_PRIMER) book.learned = true;
    const level = primerLevel(spells, slot.itemKind);
    if (s.skillLevel(ctx, owner, 'magic') < level) throw new SenderError(`You need Magic level ${level} to read ${s.itemName(ctx, slot.itemKind)}`);
    // The primer goes first, so the cell it held can take a spell.
    consume(ctx, s, slot);
    learnSpells(ctx.db, owner, taught);
  } else {
    // 'scroll' reads the selected scroll. A spell id casts a learned spell with a carried staff or wand.
    const spell: Spell | undefined = scroll ? spells.scrolls.get(slot?.quantity ? slot.itemKind : '') : request;
    if (scroll && !spell) throw new SenderError('Hold a scroll to read it');
    const row: SpellContentDefinition | undefined = spells.spells.get(spell ?? '');
    if (!spell || !row) throw new SenderError('invalid_spell');
    if (!scroll) ensureLearnedSpells(ctx.db, owner, spells, s.playerSkillRanks(ctx, owner));
    const known = spellRow(ctx.db, owner, spell);
    if (!scroll && !known?.learned) {
      const grimoire = s.grimoireCastCheck?.(ctx, owner, spell) ?? 'none';
      if (grimoire === 'none') throw new SenderError('You have not learned this spell');
      if (grimoire !== 'ok') throw new SenderError(grimoire);
    }
    const source = !needsSpellFocus(row) ? { itemKind: '' } : scroll ? slot : carriedFocus(ctx, s, p);
    if (!source) throw new SenderError(NO_FOCUS);
    if (tick < (known?.readyTick ?? 0n)) throw new SenderError('Spell cooling down');
    const cast: SpellCast = {
      id: 0n, owner, spaceId: p.spaceId, chunkX: p.chunkX, chunkY: p.chunkY, spell, focus: source.itemKind,
      x: p.x, y: p.y, aimX: p.x, aimY: p.y, start: tick, release: 0n, impact: 0n, expires: 0n, target: 0n, power: 0, cells: 0, subject: '',
    };
    const moment = momentOf(ctx, s, p, cast, tick)!;
    const stats = s.advancePlayerStats(ctx, owner, tick);
    if (!stats.healthCenti || stats.manaCenti < moment.numbers.manaCenti) throw new SenderError('Not enough Mana');
    if (row.price.items && (delve || !payment(ctx, s, p, row.price.items))) throw new SenderError(delve ? 'descent_inventory_locked' : `You lack what ${row.name} costs`);
    if (ingredient(moment, !scroll && !delve) === null) throw new SenderError(`${row.name} needs ${s.itemName(ctx, row.price.ingredient!.item.slice('item:'.length))}`);
    const aim = chooseTarget(moment, { x, y, target, subject });
    if (typeof aim === 'string') throw new SenderError(aim);
    Object.assign(cast, { aimX: aim.x, aimY: aim.y, target: aim.target ?? 0n, subject: aim.subject ?? '' });
    const checked = checkCast(moment);
    if (typeof checked === 'string') throw new SenderError(checked);
    Object.assign(cast, { aimX: checked.x, aimY: checked.y, subject: checked.subject ?? cast.subject });
    book.chargeHealth = stats.healthCenti;
    ctx.db.magic_cast.insert(cast);
  }
  if (previous) ctx.db.spell_book.identity.update(book);
  else ctx.db.spell_book.insert(book);
}

/** Lets a cast go once it has gathered, or ends it when its caster was disturbed. */
function stepCharge(moment: SpellMoment): void {
  const { ctx, s, tick, cast, player, row, numbers } = moment, casts = ctx.db.magic_cast;
  const scroll = spellBook(s.contentRegistry(ctx)).scrolls.has(cast.focus), selected = scroll ? held(ctx, s, player) : null;
  const slot = !needsSpellFocus(row) ? null : scroll ? (selected?.quantity && selected.itemKind === cast.focus ? selected : null) : carriedFocus(ctx, s, player, cast.focus);
  const stats = ctx.db.player_stats.identity.find(cast.owner), book = ctx.db.spell_book.identity.find(cast.owner);
  const stillAllowed = scroll || spellRow(ctx.db, cast.owner, cast.spell)?.learned === true
    || s.grimoireCastCheck?.(ctx, cast.owner, cast.spell) === 'ok';
  if (!book || (!slot && needsSpellFocus(row)) || !stats || !stillAllowed || stats.healthCenti < book.chargeHealth || player.x !== cast.x || player.y !== cast.y
    || player.actionStartedTick > cast.start || !available(ctx, s, player, tick)) {
    casts.id.delete(cast.id);
    return;
  }
  if (tick < cast.start + BigInt(numbers.castTicks)) return;
  const vitals = s.advancePlayerStats(ctx, cast.owner, tick), aim = checkCast(moment);
  const paid = payment(ctx, s, player, row.price.items), delve = s.rogueRunForIdentity(ctx, cast.owner) !== null;
  const opened = ingredient(moment, !scroll && !delve);
  if (vitals.manaCenti < numbers.manaCenti || typeof aim === 'string' || !paid || !opened) {
    casts.id.delete(cast.id);
    return;
  }
  ctx.db.player_stats.identity.update({ ...vitals, manaCenti: vitals.manaCenti - numbers.manaCenti + numbers.refundCenti });
  for (const { cell, taken } of paid) consume(ctx, s, cell, taken);
  if (opened.pouch !== undefined) s.takeFromPouches(ctx, cast.owner, opened.pouch, 1);
  else if (opened.cell) consume(ctx, s, opened.cell);
  if (slot && scroll) consume(ctx, s, slot);
  else if (slot && !delve) s.wearInventoryTool(ctx, slot);
  startCooldown(ctx.db, cast.owner, cast.spell, tick, numbers.cooldownTicks);
  keepCasts(ctx.db, cast.owner, cast.spell, opened.left);
  s.combatRecovery(ctx, cast.owner, tick, tick + BigInt(numbers.recoveryTicks));
  const behaviour = SPELL_BEHAVIOURS[row.spellKind], aimed = { ...cast, aimX: aim.x, aimY: aim.y };
  if (behaviour.single) for (const old of [...casts.by_owner.filter(cast.owner)]) if (old.spell === cast.spell && old.id !== cast.id) casts.id.delete(old.id);
  const { stayTicks, flightTicks, power = 0, cells = 0 } = behaviour.release({ ...moment, cast: aimed });
  const flight = flightTicks ?? (numbers.speed ? Math.max(1, Math.ceil(distance(aimed, aim) / (numbers.speed * U))) : 0);
  const impact = tick + BigInt(flight);
  casts.id.update({ ...aimed, release: tick, impact, expires: impact + BigInt(stayTicks), power, cells });
  s.spellWasCast(ctx, cast.owner, cast.spell, tick);
}
/** A state acts in the name of whoever cast it, by the rules of a spell of theirs. `row` and `numbers` are those of Firebolt
 * and are not read. Null when they have left the place. */
function stateMoment(ctx: Context, s: MagicServices, state: SpellState, tick: bigint): SpellMoment | null {
  const player = ctx.db.player_position.identity.find(state.owner);
  if (!player || player.spaceId !== state.spaceId) return null;
  return momentOf(ctx, s, player, { id: 0n, owner: state.owner, spaceId: state.spaceId, chunkX: player.chunkX, chunkY: player.chunkY, spell: 'fire', focus: '',
    x: player.x, y: player.y, aimX: player.x, aimY: player.y, start: tick, release: tick, impact: tick, expires: tick, target: 0n, power: 0, cells: 0, subject: '' }, tick);
}
export function stepMagic(ctx: Context, s: MagicServices, tick: bigint) {
  const casts = ctx.db.magic_cast;
  meltIce(ctx, s, tick);
  stepElements(ctx, s, tick, row => stateMoment(ctx, s, row, tick));
  if (tick % 20n === 0n) endSpellStates(ctx.db, tick);
  for (const { id } of [...casts.iter()]) {
    // An earlier cast of this tick may have ended this one.
    const cast = casts.id.find(id);
    if (!cast) continue;
    const player = ctx.db.player_position.identity.find(cast.owner);
    const moment = player && player.spaceId === cast.spaceId && !(cast.expires && tick >= cast.expires) ? momentOf(ctx, s, player, cast, tick) : null;
    if (!moment) casts.id.delete(id);
    else if (!cast.release) stepCharge(moment);
    else SPELL_BEHAVIOURS[moment.row.spellKind].tick?.(moment);
  }
}
