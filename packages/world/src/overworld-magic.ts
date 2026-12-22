import { SenderError, table, t } from 'spacetimedb/server';
import {
  AUTHORITY_TICKS_PER_DAY,
  magicFocusKind,
  magicSkillEffects,
  combatSegmentObstructed,
  cropGrowthAt,
  CROP_WATERING_TICKS,
  FIXED_UNITS_PER_PIXEL as U,
  TILE_SIZE_FIXED as T,
  TOPSIDE_SPACE_ID,
} from '@orchard/sim';
import { distance, spells, WIDE_RAIN, type Spell, type Point } from '@orchard/sim/pixel-magic';
import { sameAccount } from './account-characters.js';
import type { WorldReducerContext as Context, MagicServices } from './index.js';

// One high-water mark per caster and target, independent of cast lifetime or reconnects.
export const magic_practice = table(
  { name: 'magic_practice' },
  { id: t.string().primaryKey(), day: t.u64() },
);

function firstPracticeToday(ctx: Context, p: Player, tick: bigint, target: string): boolean {
  const id = p.identity.toHexString() + ':' + target;
  const day = tick / BigInt(AUTHORITY_TICKS_PER_DAY);
  const previous = ctx.db.magic_practice.id.find(id);
  if (previous && previous.day >= day) return false;
  if (previous) ctx.db.magic_practice.id.update({ id, day });
  else ctx.db.magic_practice.insert({ id, day });
  return true;
}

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
  },
);
type Cast = NonNullable<ReturnType<Context['db']['magic_cast']['id']['find']>>;
type Player = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
const center = (v: number) => Math.floor(v / T) * T + T / 2;
const isSpell = (s: string): s is Spell => s === 'fire' || s === 'rain' || s === 'wisp';
const aimOf = (c: Cast) => ({ x: c.aimX, y: c.aimY });
function held(ctx: Context, s: MagicServices, p: Player) {
  const survival = ctx.db.player_survival.identity.find(p.identity);
  return survival && s.selectedInventorySlot(ctx, p.identity, survival.selectedSlot);
}
function consume(ctx: Context, s: MagicServices, row: NonNullable<ReturnType<typeof held>>) {
  s.writeInventorySlot(ctx, {
    ...row,
    quantity: row.quantity - 1,
    itemKind: row.quantity === 1 ? 'empty' : row.itemKind,
  });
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
    (state?.readyTick ?? 0n) <= tick &&
    (p.spaceId === TOPSIDE_SPACE_ID || s.homesteadForSpace(ctx, p.spaceId)?.spaceId === p.spaceId)
  );
}
// The bit order is shared with the painter. Recompute eligibility at impact so
// harvest, watering or permission changes during flight cannot be overwritten.
function rain(
  ctx: Context,
  s: MagicServices,
  p: Player,
  origin: Point,
  aim: Point,
  tick: bigint,
  wide: boolean,
  apply = false,
) {
  const collision = s.collisionForSpace(ctx, p.spaceId);
  if (combatSegmentObstructed(origin, aim, collision)) return 0;
  let mask = 0;
  let newTiles = 0;
  const radius = wide ? 2 : 1, width = radius * 2 + 1;
  for (let i = 0; i < width * width; i++) {
    const tileX = Math.floor(aim.x / T) + (i % width) - radius,
      tileY = Math.floor(aim.y / T) + Math.floor(i / width) - radius;
    const id = s.worldSoilId(p.spaceId, tileX, tileY),
      crop = ctx.db.world_crop.id.find(id),
      soil = ctx.db.world_soil.id.find(id);
    if (
      !crop ||
      !soil ||
      !s.mutableFarmTileAuthorized(ctx, p, tileX, tileY) ||
      (p.spaceId === TOPSIDE_SPACE_ID && !sameAccount(crop.owner, p.identity)) ||
      s.cropAutomaticallyWatered(ctx, p.spaceId, tileX, tileY) ||
      combatSegmentObstructed(origin, { x: tileX * T + T / 2, y: tileY * T + T / 2 }, collision)
    )
      continue;
    const def = s.cropDefinitionForHomestead(ctx, p.spaceId, crop.cropKind);
    if (!def || (soil.watered && soil.wateredAtTick + (def.wateringTicks ?? CROP_WATERING_TICKS) > tick))
      continue;
    mask |= 1 << i;
    if (!apply) return mask;
    const settled = cropGrowthAt(
      def,
      crop.growthTicks,
      crop.growthUpdatedAtTick,
      soil.wateredAtTick,
      tick,
      soil.watered,
      false,
      s.cropCalendarOffset(ctx),
      s.cropGreenhouseProtected(ctx, p.spaceId),
    );
    ctx.db.world_crop.id.update({
      ...crop,
      growthTicks: settled.growthTicks,
      growthUpdatedAtTick: tick,
    });
    ctx.db.world_soil.id.update({
      ...soil,
      watered: true,
      wateredAtTick: tick,
    });
    if (firstPracticeToday(ctx, p, tick, `rain:${id}`)) newTiles++;
  }
  if (newTiles) s.grantSkillExperience(ctx, p.identity, 'magic', BigInt(newTiles) * 5n);
  return mask;
}
function targetAllowed(ctx: Context, s: MagicServices, c: Cast, p: Player, tick: bigint, wide: boolean) {
  const aim = aimOf(c);
  if (!isSpell(c.spell) || distance(c, aim) > spells[c.spell].range * U) return false;
  if (c.spell === 'wisp') return true;
  if (c.spell === 'rain') return rain(ctx, s, p, c, aim, tick, wide) !== 0;
  const npc = ctx.db.world_npc.id.find(c.target);
  return npc && distance(npc, aim) <= 12 * U && s.outdoorEnemyDamageAllowed(ctx, npc, c.owner, c);
}
// A disconnect only interrupts the windup. Released effects, mana and the
// replay watermark belong to the character and survive reconnection.
export function interruptMagic(ctx: Context) {
  for (const cast of [...ctx.db.magic_cast.by_owner.filter(ctx.sender)]) {
    if (!cast.release) ctx.db.magic_cast.id.delete(cast.id);
  }
}

export function requestMagic(
  ctx: Context,
  s: MagicServices,
  {
    spell,
    x,
    y,
    observed,
    target,
  }: { spell: string; x: number; y: number; observed: bigint; target: bigint },
) {
  const owner = ctx.sender,
    p = ctx.db.player_position.identity.find(owner),
    tick = ctx.db.world_clock.id.find(0)?.authorityTick;
  if (!p || tick === undefined) throw new SenderError('player_not_ready');
  const active = [...ctx.db.magic_cast.by_owner.filter(owner)].find((c) => !c.release);
  const previous = ctx.db.spell_book.identity.find(owner);
  if (spell === 'cancel') {
    if (active && previous && observed >= previous.lastRequest && observed <= tick) interruptMagic(ctx);
    return;
  }
  if (observed > tick || tick - observed > 20n || observed <= (previous?.lastRequest ?? -1n))
    throw new SenderError('stale_cast');
  if (active || !available(ctx, s, p, tick)) throw new SenderError('Stand still with hands free');
  const slot = held(ctx, s, p);
  if (!slot || !slot.quantity) throw new SenderError('Select a focus, primer or scroll');
  const book = {
    ...(previous ?? {
      identity: owner,
      learned: false,
      chargeHealth: 0,
      fire: 0n,
      rain: 0n,
      wisp: 0n,
    }),
    lastRequest: observed,
  };
  if (spell === 'learn') {
    if (slot.itemKind !== 'aether_primer' || book.learned)
      throw new SenderError('Primer required or already learned');
    consume(ctx, s, slot);
    book.learned = true;
  } else {
    if (!isSpell(spell)) throw new SenderError('invalid_spell');
    const focus = slot.itemKind;
    if (!(spell === 'wisp' && focus === 'wisp_scroll')) {
      if (!book.learned) throw new SenderError('Read a Spark of Aether primer first');
      if (
        !slot.durability ||
        slot.container !== 'equipment' ||
        slot.index !== 3 ||
        magicFocusKind(s.contentRegistry(ctx), focus) === null
      )
        throw new SenderError('Equip and select a wand or staff');
      if (magicFocusKind(s.contentRegistry(ctx), focus) === 'staff' && s.equipmentInventorySlot(ctx, owner, 5).quantity)
        throw new SenderError('Staff needs both hands');
    }
    if (tick < book[spell]) throw new SenderError('Spell cooling down');
    const stats = s.advancePlayerStats(ctx, owner, tick);
    if (!stats.healthCenti || stats.manaCenti < spells[spell].cost) throw new SenderError('Low mana');
    const npc = spell === 'fire' ? ctx.db.world_npc.id.find(target) : null;
    if (spell === 'fire' && (!npc || distance(npc, { x, y }) > 24 * U))
      throw new SenderError('Aim at an enemy');
    const aim = spell === 'wisp' ? p : (npc ?? { x: center(x), y: center(y) });
    book.chargeHealth = stats.healthCenti;
    const cast = {
      id: 0n,
      owner,
      spaceId: p.spaceId,
      chunkX: p.chunkX,
      chunkY: p.chunkY,
      spell,
      focus,
      x: p.x,
      y: p.y,
      aimX: aim.x,
      aimY: aim.y,
      start: tick,
      release: 0n,
      impact: 0n,
      expires: 0n,
      target: npc?.id ?? 0n,
      power: 0,
      cells: 0,
    };
    const wide = spell === 'rain' &&
      magicSkillEffects(s.contentRegistry(ctx), s.playerSkillRanks(ctx, owner), spell).wideRain;
    if (!targetAllowed(ctx, s, cast, p, tick, wide))
      throw new SenderError('Blocked, too far or no eligible target');
    ctx.db.magic_cast.insert(cast);
  }
  if (previous) ctx.db.spell_book.identity.update(book);
  else ctx.db.spell_book.insert(book);
}
export function stepMagic(ctx: Context, s: MagicServices, tick: bigint) {
  const casts = ctx.db.magic_cast;
  for (const c of [...casts.iter()]) {
    const p = ctx.db.player_position.identity.find(c.owner);
    // Replacement wisps can remove an earlier row in this tick's snapshot.
    if (c.spell === 'wisp' && !casts.id.find(c.id)) continue;
    if (!p || p.spaceId !== c.spaceId || !isSpell(c.spell) || (c.expires && tick >= c.expires)) {
      casts.id.delete(c.id);
      continue;
    }
    const spell = c.spell;
    if (!c.release) {
      const slot = held(ctx, s, p),
        stats = ctx.db.player_stats.identity.find(c.owner),
        book = ctx.db.spell_book.identity.find(c.owner);
      if (
        !book ||
        !slot ||
        slot.itemKind !== c.focus ||
        !slot.quantity ||
        !stats ||
        stats.healthCenti < book.chargeHealth ||
        (c.focus !== 'wisp_scroll' &&
          (!slot.durability || slot.container !== 'equipment' || slot.index !== 3)) ||
        (magicFocusKind(s.contentRegistry(ctx), c.focus) === 'staff' && s.equipmentInventorySlot(ctx, c.owner, 5).quantity) ||
        p.x !== c.x ||
        p.y !== c.y ||
        p.actionStartedTick > c.start ||
        !available(ctx, s, p, tick)
      ) {
        casts.id.delete(c.id);
        continue;
      }
      if (tick < c.start + 6n) continue;
      const rule = spells[spell],
        vitals = s.advancePlayerStats(ctx, c.owner, tick);
      const effects = magicSkillEffects(s.contentRegistry(ctx),
        c.focus === 'wisp_scroll' ? {} : s.playerSkillRanks(ctx, c.owner), spell);
      if (vitals.manaCenti < rule.cost || !targetAllowed(ctx, s, c, p, tick, effects.wideRain)) {
        casts.id.delete(c.id);
        continue;
      }
      ctx.db.player_stats.identity.update({
        ...vitals,
        manaCenti: vitals.manaCenti - rule.cost + effects.refundCenti,
      });
      if (c.focus === 'wisp_scroll') consume(ctx, s, slot);
      else s.wearInventoryTool(ctx, slot);
      ctx.db.spell_book.identity.update({
        ...book,
        [spell]: tick + BigInt(effects.cooldown),
      });
      s.combatRecovery(ctx, c.owner, tick, tick + BigInt(effects.recoveryTicks));
      const impact =
        tick +
        (spell === 'wisp' ? 0n : BigInt(Math.max(1, Math.ceil(distance(c, aimOf(c)) / (effects.speed * U)))));
      if (spell === 'wisp') {
        if (c.focus !== 'wisp_scroll' && firstPracticeToday(ctx, p, tick, 'wisp'))
          s.grantSkillExperience(ctx, c.owner, 'magic', 20n);
        for (const old of [...casts.by_owner.filter(c.owner)])
          if (old.spell === spell && old.id !== c.id) casts.id.delete(old.id);
      }
      const power = spell === 'fire'
        ? 900 + s.resolvedStatsForRow(ctx, vitals, c.owner, tick).attributes.int * 50 + effects.damageCenti
        : 0;
      casts.id.update({
        ...c,
        release: tick,
        impact,
        expires: impact + (spell === 'wisp' ? BigInt(effects.lightTicks) : 32n),
        power,
        cells: effects.wideRain ? WIDE_RAIN : 0,
      });
    } else if (spell === 'wisp') {
      if (c.chunkX !== p.chunkX || c.chunkY !== p.chunkY)
        casts.id.update({ ...c, chunkX: p.chunkX, chunkY: p.chunkY });
    } else if (tick === c.impact && spell === 'rain') {
      const wide = c.cells === WIDE_RAIN;
      const mask = rain(ctx, s, p, c, aimOf(c), tick, wide, true);
      casts.id.update(wide ? { ...c, power: mask } : { ...c, cells: mask });
    } else if (spell === 'fire' && tick >= c.impact && (tick - c.impact) % 10n === 0n) {
      const npc = ctx.db.world_npc.id.find(c.target);
      if (!npc || (!c.cells && tick !== c.impact)) continue;
      if (tick === c.impact && distance(npc, aimOf(c)) > 12 * U) continue;
      const damage = s.damageOutdoorEnemy(
        ctx,
        npc,
        c.owner,
        tick === c.impact ? c.power : 100,
        false,
        tick,
        c,
        'magic',
      );
      if (tick === c.impact && damage > 0) {
        if (firstPracticeToday(ctx, p, tick, `fire:${npc.id}`))
          s.grantSkillExperience(ctx, c.owner, 'magic', 10n);
        casts.id.update({ ...c, cells: 1 });
      }
    }
  }
}
