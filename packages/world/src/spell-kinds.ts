import {
  rankOf, runtimeHearthEnemyDefinition, cropGrowthAt, ripeSince, winterCover, CROP_STAGE_COUNT, CROP_WATERING_TICKS, firstProjectileBlock, FIXED_UNITS_PER_PIXEL as U, groundContact, TILE_SIZE_FIXED as T, TOPSIDE_SPACE_ID,
  TREE_GROWTH_STAGE_BIG, TREE_GROWTH_STAGE_SMALL, TREE_REGROWTH_MEDIUM_PROGRESS, TREE_REGROWTH_PROGRESS_MAX,
  type SpellContentDefinition, type SpellKind, type SpellNumbers,
} from '@orchard/sim';
import { DAY_MINUTES, dayMinutesOf } from '@orchard/sim/calendar-pace';
import { distance, WIDE_RAIN, type Point } from '@orchard/sim/pixel-magic';
import { readIce, writeIce } from '@orchard/sim/spell-ice';
import { alarmEnemy } from './enemy-watch.js';
import { sameAccount } from './account-characters.js';
import type { MagicServices, WorldReducerContext as Context } from './index.js';
import { douseFires, FED_TICKS, feedsFire, kindleFire } from './spell-fires.js';
import { burst, douseWalls, trap, snare, storm, wall, ward } from './spell-fields.js';
import { elementsMeet, fireFalls } from './spell-elements.js';
import { boon, calm, dome, guard, lantern, lift, mirror, relay, veil } from './spell-help.js';
import { servant } from './spell-servant.js';
import { npcSubject, objectSubject, playerSubject, setSpellState, spellState } from './spell-state.js';
import { enemiesNear, enemyAllowed, friendOf, hitCenti, isWet, resistedTicks, strikeEnemy, WET, type Refusal, type SpellAim } from './spell-targets.js';
import { mark, recall } from './memory-stones.js';
import { blink, home, portal } from './travel-spells.js';

export type SpellCast = NonNullable<ReturnType<Context['db']['magic_cast']['id']['find']>>;
type Player = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;

/** One cast at one tick, with all that a kind of spell may need. */
export interface SpellMoment {
  readonly ctx: Context;
  readonly s: MagicServices;
  readonly tick: bigint;
  readonly cast: SpellCast;
  /** The caster now. */
  readonly player: Player;
  readonly row: SpellContentDefinition;
  /** The row's numbers with the caster's training; a scroll has none. A release keeps what must not change later in
   * `power` or `cells`. */
  readonly numbers: SpellNumbers;
  /** Magic experience for these targets, each once a day. */
  readonly practise: (targets?: readonly string[]) => void;
  /** Whether this may still happen today, whoever casts; `mark` says that it happens now. */
  readonly onceToday: (name: string, mark: boolean) => boolean;
  /** The same for a season, and for this caster. */
  readonly onceASeason: (name: string, mark: boolean) => boolean;
}
export interface SpellRelease {
  /** How long the spell stays after its impact. */
  readonly stayTicks: number;
  /** From the release to the impact; from distance and speed when it is not said. */
  readonly flightTicks?: number;
  readonly power?: number;
  readonly cells?: number;
}
/** What a kind of spell does. The common path (`overworld-magic.ts`) has checked the caster, the price and the aim. */
export interface SpellBehaviour {
  /** Where it comes to stand, for a kind that finds its own place: this is then its aim. Asked before `refuse`. A
   * `subject` in the answer takes the place of the one asked for, when the cast begins. */
  readonly place?: (moment: SpellMoment) => SpellAim | Refusal;
  /** Why it cannot be cast now. Asked when the cast begins and again before the price is paid. */
  readonly refuse?: (moment: SpellMoment) => Refusal | null;
  /** Lets it go: the price is paid. */
  readonly release: (moment: SpellMoment) => SpellRelease;
  /** Every tick from the release until it is over. */
  readonly tick?: (moment: SpellMoment) => void;
  /** A caster has one of these at a time: a new one ends the old. */
  readonly single?: boolean;
}

const aimOf = (cast: SpellCast): Point => ({ x: cast.aimX, y: cast.aimY });

const bolt: SpellBehaviour = {
  release: moment => ({ stayTicks: moment.numbers.burns * moment.numbers.burnEveryTicks + 2, power: hitCenti(moment) }),
  /** `cells` is 1 once it has struck: only then does it burn. */
  tick(moment) {
    const { ctx, tick, cast, numbers, practise } = moment, since = Number(tick - cast.impact);
    if (since < 0) return;
    const hit = since === 0;
    if (!hit && (!cast.cells || !numbers.burnEveryTicks || since % numbers.burnEveryTicks || since > numbers.burns * numbers.burnEveryTicks)) return;
    if (hit && cast.subject && cast.target === 0n) {
      moment.s.practiceHit(ctx, cast.owner, cast.subject, tick);
      practise([cast.subject]);
      return;
    }
    const npc = ctx.db.world_npc.id.find(cast.target);
    if (!npc || hit && distance(npc, aimOf(cast)) > 12 * U) return;
    if (!hit && isWet(moment, npc.id)) return;
    if (strikeEnemy(moment, npc, hit ? cast.power : numbers.burnCenti, cast) <= 0 || !hit) return;
    practise([String(npc.id)]);
    ctx.db.magic_cast.id.update({ ...cast, cells: 1 });
    elementsMeet(moment, npc);
    if (moment.row.road === 'fire') fireFalls(moment, npc);
    if (numbers.slowTicks) setSpellState(ctx.db, {
      subject: npcSubject(npc.id), kind: 'slowed', spaceId: cast.spaceId, owner: cast.owner,
      amount: numbers.slowPercent + (isWet(moment, npc.id) ? WET.slowPercent : 0), since: tick, until: tick + BigInt(resistedTicks(moment, npc.id, 'slowed', numbers.slowTicks)),
    });
  },
};

/** Its `subject` becomes the ids of the enemies it struck, in order, for the painter. */
const arc: SpellBehaviour = {
  release: moment => ({ stayTicks: 2, flightTicks: 1, power: hitCenti(moment) }),
  tick(moment) {
    const { ctx, tick, cast, numbers, practise } = moment;
    if (tick !== cast.impact) return;
    const first = ctx.db.world_npc.id.find(cast.target);
    if (!first || distance(first, aimOf(cast)) > 24 * U) return;
    const struck: bigint[] = [];
    for (let at = first, from: Point = cast; struck.length < numbers.targets;) {
      if (strikeEnemy(moment, at, struck.length === 0 ? cast.power : numbers.jumpCenti, from) <= 0) break;
      struck.push(at.id); elementsMeet(moment, at); from = { x: at.x, y: at.y };
      const jump = numbers.radiusTiles * T, next = enemiesNear(moment, from, jump * WET.reach)
        .find(npc => !struck.includes(npc.id) && distance(npc, from) <= jump * (isWet(moment, npc.id) ? WET.reach : 1) && enemyAllowed(moment, npc, from));
      if (!next) break;
      at = next;
    }
    if (struck.length === 0) return;
    practise(struck.map(String));
    ctx.db.magic_cast.id.update({ ...cast, cells: struck.length, subject: struck.join(',') });
  },
};

/** The bit order is shared with the painter. Eligibility is worked out again at the impact, so that a harvest, water or
 * a change of rights during the flight is not overwritten. */
function water({ ctx, s, cast, player, tick, practise }: SpellMoment, radius: number, apply: boolean): number {
  const aim = aimOf(cast), collision = s.collisionForSpace(ctx, player.spaceId), watered: string[] = [];
  // The aim and the tiles lie on the ground; the caster is given by the anchor below their shoes.
  const hidden = (at: Point) => firstProjectileBlock(groundContact(cast), at, collision) !== null;
  if (hidden(aim)) return 0;
  let mask = 0;
  const width = radius * 2 + 1;
  for (let i = 0; i < width * width; i++) {
    const tileX = Math.floor(aim.x / T) + (i % width) - radius, tileY = Math.floor(aim.y / T) + Math.floor(i / width) - radius;
    // The flower beds east of the tower steps are scenery. Show rain on them
    // without creating farm soil, changing a crop or awarding farming practice.
    if (player.spaceId === TOPSIDE_SPACE_ID && ((tileY === 404 && (tileX === 481 || tileX === 486))
      || (tileY === 400 && (tileX === 482 || tileX === 484))) && !hidden({ x: (tileX + .5) * T, y: (tileY + .5) * T })) {
      mask |= 1 << i;
      if (!apply) return mask;
    }
    const id = s.worldSoilId(player.spaceId, tileX, tileY), crop = ctx.db.world_crop.id.find(id), soil = ctx.db.world_soil.id.find(id);
    if (!crop || !soil || !s.mutableFarmTileAuthorized(ctx, player, tileX, tileY)
      || (player.spaceId === TOPSIDE_SPACE_ID && !sameAccount(crop.owner, player.identity))
      || s.cropAutomaticallyWatered(ctx, player.spaceId, tileX, tileY)
      || hidden({ x: tileX * T + T / 2, y: tileY * T + T / 2 })) continue;
    const definition = s.cropDefinitionForHomestead(ctx, player.spaceId, crop.cropKind);
    if (!definition || (soil.watered && soil.wateredAtTick + (definition.wateringTicks ?? CROP_WATERING_TICKS) > tick)) continue;
    mask |= 1 << i;
    if (!apply) return mask;
    const grown = cropGrowthAt(definition, crop.growthTicks, crop.growthUpdatedAtTick, soil.wateredAtTick, tick, soil.watered,
      false, s.cropCalendarOffset(ctx), winterCover(s.cropGreenhouseProtected(ctx, player.spaceId), crop));
    ctx.db.world_crop.id.update({ ...crop, growthTicks: grown.growthTicks,
      growthUpdatedAtTick: ripeSince(crop, definition.growthTicks, tick) });
    ctx.db.world_soil.id.update({ ...soil, watered: true, wateredAtTick: tick });
    watered.push(id);
  }
  practise(watered);
  return mask;
}
/** 5 x 5 tiles at most: the mask of the wide kind fills `power`. */
const rainRadius = (numbers: SpellNumbers) => Math.min(2, Math.max(1, numbers.radiusTiles));
/** The enemies on whom it rains. */
const rainedOn = (moment: SpellMoment, radius: number) => {
  const aim = aimOf(moment.cast), reach = radius * T + T / 2;
  return enemiesNear(moment, aim, reach * 1.5).filter(npc => Math.abs(npc.x - aim.x) <= reach && Math.abs(npc.y - aim.y) <= reach);
};
const rain: SpellBehaviour = {
  refuse(moment) {
    const radius = rainRadius(moment.numbers);
    return water(moment, radius, false) || douseFires(moment, aimOf(moment.cast), radius, false) || rainedOn(moment, radius).length
      ? null : 'Rain needs dry crops of yours, a fire or an enemy there';
  },
  release: ({ numbers }) => ({ stayTicks: 32, cells: rainRadius(numbers) === 2 ? WIDE_RAIN : 0 }),
  tick(moment) {
    const { ctx, tick, cast } = moment;
    if (tick !== cast.impact) return;
    const wide = cast.cells === WIDE_RAIN, radius = wide ? 2 : 1, mask = water(moment, radius, true);
    douseFires(moment, aimOf(cast), radius, true);
    douseWalls(moment, aimOf(cast), radius * T + T / 2);
    for (const npc of rainedOn(moment, radius)) setSpellState(ctx.db, {
      subject: npcSubject(npc.id), kind: 'wet', spaceId: cast.spaceId, owner: cast.owner, amount: 0, since: tick, until: tick + WET.ticks,
    });
    ctx.db.magic_cast.id.update(wide ? { ...cast, power: mask } : { ...cast, cells: mask });
  },
};

const light: SpellBehaviour = {
  single: true,
  release({ numbers, practise }) {
    practise();
    return { flightTicks: 0, stayTicks: numbers.durationTicks };
  },
  /** It goes with its caster, so viewers find it where they are. */
  tick({ ctx, cast, player }) {
    if (cast.chunkX !== player.chunkX || cast.chunkY !== player.chunkY) {
      ctx.db.magic_cast.id.update({ ...cast, chunkX: player.chunkX, chunkY: player.chunkY });
    }
  },
};

const kindle: SpellBehaviour = {
  refuse(moment) {
    const { ctx, s, tick, cast, player } = moment, fire = ctx.db.world_placeable.id.find(cast.target);
    if (!fire) return 'Nothing there';
    if (!s.fireAuthorized(ctx, player, fire.tileX, fire.tileY)) return 'That fire is not yours to light';
    if (!feedsFire(moment, fire)) return fire.lit ? 'It burns already' : null;
    return fire.lit && spellState(ctx.db, objectSubject(fire.id), 'fed', tick) ? 'This fire was fed a short while ago' : null;
  },
  release: () => ({ stayTicks: 2, flightTicks: 6 }),
  tick(moment) {
    const { ctx, tick, cast, numbers, practise } = moment, fire = tick === cast.impact ? ctx.db.world_placeable.id.find(cast.target) : null;
    if (!fire || fire.carriedBy) return;
    // One that was fed a short while ago is lit again, without more fuel.
    const subject = objectSubject(fire.id), fed = feedsFire(moment, fire) && !spellState(ctx.db, subject, 'fed', tick);
    kindleFire(moment, fire, fed ? numbers.fuelTicks : 0);
    if (fed) setSpellState(ctx.db, { subject, kind: 'fed', spaceId: cast.spaceId, owner: cast.owner, amount: numbers.fuelTicks, since: tick, until: tick + FED_TICKS });
    practise([String(fire.id)]);
  },
};

/** The Health comes in equal parts, one each second. A second Mend on the same person takes the place of the first. */
const mend: SpellBehaviour = {
  refuse(moment) {
    const { ctx, s, tick } = moment, friend = friendOf(moment);
    if (!friend) return 'Nobody there to help';
    const stats = s.advancePlayerStats(ctx, friend.identity, tick);
    if (stats.healthCenti <= 0) return 'Too late for that';
    return stats.healthCenti < s.resolvedStatsForRow(ctx, stats, friend.identity, tick).maxHealthCenti ? null : 'Nothing to mend there';
  },
  release(moment) {
    const { ctx, tick, cast, numbers } = moment, friend = friendOf(moment)!;
    setSpellState(ctx.db, { subject: playerSubject(friend.identity), kind: 'mending', spaceId: cast.spaceId, owner: cast.owner,
      amount: numbers.healCenti, since: tick, until: tick + BigInt(numbers.durationTicks) + 1n });
    return { flightTicks: 0, stayTicks: numbers.durationTicks + 1, power: numbers.healCenti };
  },
  tick(moment) {
    const { ctx, s, tick, cast, numbers, practise } = moment, since = Number(tick - cast.release), parts = Math.max(1, Math.floor(numbers.durationTicks / 20));
    if (since === 0 || since % 20 !== 0 || since > parts * 20) return;
    const friend = friendOf(moment), state = friend && spellState(ctx.db, playerSubject(friend.identity), 'mending', tick);
    if (!friend || !state || state.since !== cast.release || !state.owner.isEqual(cast.owner)) return;
    const stats = s.advancePlayerStats(ctx, friend.identity, tick), whole = s.resolvedStatsForRow(ctx, stats, friend.identity, tick).maxHealthCenti;
    if (stats.healthCenti <= 0) return;
    const healthCenti = Math.min(whole, stats.healthCenti + Math.round(cast.power / parts));
    if (healthCenti === stats.healthCenti) return;
    ctx.db.player_stats.identity.update({ ...stats, healthCenti });
    // Helping others teaches more.
    practise(friend.identity.isEqual(cast.owner) ? ['self'] : [friend.identity.toHexString(), `${friend.identity.toHexString()}:friend`]);
  },
};

/** The crops round the aim that can still grow today, the nearest first. */
function growing(moment: SpellMoment, apply: boolean): Refusal | readonly string[] {
  const { ctx, s, cast, player, tick, numbers, onceToday } = moment, aim = aimOf(cast), radius = numbers.radiusTiles, places: { x: number; y: number }[] = [];
  const middleX = Math.floor(aim.x / T), middleY = Math.floor(aim.y / T), grown: string[] = [];
  for (let y = -radius; y <= radius; y += 1) for (let x = -radius; x <= radius; x += 1) places.push({ x, y });
  let why: Refusal = 'Aim at a crop that still grows';
  for (const { x, y } of places.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))) {
    if (grown.length >= numbers.targets) break;
    const tileX = middleX + x, tileY = middleY + y, id = s.worldSoilId(cast.spaceId, tileX, tileY), crop = ctx.db.world_crop.id.find(id), soil = ctx.db.world_soil.id.find(id);
    if (!crop || !soil || !s.mutableFarmTileAuthorized(ctx, player, tileX, tileY) || cast.spaceId === TOPSIDE_SPACE_ID && !sameAccount(crop.owner, player.identity)) continue;
    const definition = s.cropDefinitionForHomestead(ctx, cast.spaceId, crop.cropKind);
    if (!definition) continue;
    const now = cropGrowthAt(definition, crop.growthTicks, crop.growthUpdatedAtTick, soil.wateredAtTick, tick, soil.watered,
      s.cropAutomaticallyWatered(ctx, cast.spaceId, tileX, tileY), s.cropCalendarOffset(ctx), winterCover(s.cropGreenhouseProtected(ctx, cast.spaceId), crop));
    if (now.mature) continue;
    if (!now.watered) { why = 'The soil is dry. Water it first'; continue; }
    if (!onceToday(`grow:${id}`, apply)) { why = 'Not yet — it grew by magic recently'; continue; }
    grown.push(id);
    if (!apply) return grown;
    const stage = definition.growthTicks / BigInt(CROP_STAGE_COUNT), growthTicks = now.growthTicks + (stage > 0n ? stage : 1n);
    ctx.db.world_crop.id.update({ ...crop, growthTicks: growthTicks < definition.growthTicks ? growthTicks : definition.growthTicks, growthUpdatedAtTick: tick });
  }
  if (numbers.fruitTrees && grown.length < numbers.targets) for (const tree of fruitTreesNear(moment, middleX, middleY)) {
    if (grown.length >= numbers.targets) break;
    if (!onceToday(`grow:tree:${tree.id}`, apply)) { why = 'Not yet — it grew by magic recently'; continue; }
    grown.push(`tree:${tree.id}`);
    if (!apply) return grown;
    const young = tree.growthStage < TREE_GROWTH_STAGE_BIG, cooldown = s.fruitCooldownTicks(ctx, tree);
    ctx.db.world_resource.id.update(young ? { ...tree, growthStage: tree.growthStage + 1,
      regrowthProgress: Math.max(tree.regrowthProgress, tree.growthStage === TREE_GROWTH_STAGE_SMALL ? TREE_REGROWTH_MEDIUM_PROGRESS : TREE_REGROWTH_PROGRESS_MAX) }
      : { ...tree, fruitReadyAtTick: tree.fruitReadyAtTick > cooldown / 4n ? tree.fruitReadyAtTick - cooldown / 4n : 0n });
  }
  return grown.length > 0 ? grown : why;
}
/** Fruit trees that are young or whose fruit is not ripe yet. */
function fruitTreesNear(moment: SpellMoment, tileX: number, tileY: number) {
  const { ctx, s, cast, player, tick } = moment;
  return s.resourcesNear(ctx, cast.spaceId, tileX, tileY, 1).filter(tree => !tree.depleted && s.fruitCooldownTicks(ctx, tree) > 0n
    && (tree.growthStage < TREE_GROWTH_STAGE_BIG || tree.fruitReadyAtTick > tick) && s.mutableFarmTileAuthorized(ctx, player, tree.tileX, tree.tileY));
}
const growth: SpellBehaviour = {
  refuse: moment => { const found = growing(moment, false); return typeof found === 'string' ? found : null; },
  release: () => ({ stayTicks: 24, flightTicks: 8 }),
  tick(moment) {
    const { ctx, tick, cast, practise } = moment, grown = tick === cast.impact ? growing(moment, true) : '';
    if (typeof grown === 'string') return;
    practise(grown);
    // The painter's mask: 3 x 3 tiles round the aim.
    let cells = 0;
    for (const id of grown) for (let i = 0; i < 9; i += 1) {
      if (id === moment.s.worldSoilId(cast.spaceId, Math.floor(cast.aimX / T) + i % 3 - 1, Math.floor(cast.aimY / T) + Math.floor(i / 3) - 1)) cells |= 1 << i;
    }
    ctx.db.magic_cast.id.update({ ...cast, cells: cells || 1 << 4 });
  },
};

const charge: SpellBehaviour = {
  refuse(moment) {
    const { standing, filled } = moment.s.chargeJars(moment.ctx, moment.player, aimOf(moment.cast), 0, moment.numbers, false);
    return standing === 0 ? 'Aim at a storm jar' : filled.length === 0 ? 'This jar is full' : null;
  },
  release: () => ({ stayTicks: 2, flightTicks: 1 }),
  tick(moment) {
    const { ctx, s, tick, cast, player, numbers, practise } = moment;
    if (tick === cast.impact) practise(s.chargeJars(ctx, player, aimOf(cast), 0, numbers, true).filled.map(id => `jar:${cast.spaceId}:${id}`));
  },
};

/** The caster's own crops round them, or those of a farm they may work on. */
function field({ ctx, s, player, cast, numbers }: SpellMoment): string[] {
  const middleX = Math.floor(player.x / T), middleY = Math.floor(player.y / T), found: string[] = [];
  for (let y = -numbers.radiusTiles; y <= numbers.radiusTiles; y += 1) for (let x = -numbers.radiusTiles; x <= numbers.radiusTiles; x += 1) {
    const id = s.worldSoilId(cast.spaceId, middleX + x, middleY + y), crop = ctx.db.world_crop.id.find(id);
    if (crop && s.mutableFarmTileAuthorized(ctx, player, middleX + x, middleY + y) && (cast.spaceId !== TOPSIDE_SPACE_ID || sameAccount(crop.owner, player.identity))) found.push(id);
  }
  return found;
}
const moon: SpellBehaviour = {
  refuse(moment) {
    if (!moment.s.moonIsUp(moment.ctx)) return 'The moon is not up. Cast it by night';
    if (field(moment).length === 0) return 'No crops of yours grow here';
    return moment.onceASeason('harvest_moon', false) ? null : `Your Harvest Moon shines once a ${dayMinutesOf(moment.s.cropCalendarOffset(moment.ctx)) > DAY_MINUTES ? 'night' : 'season'}`;
  },
  release: moment => ({ flightTicks: 1, stayTicks: 160, cells: Math.min(65535, field(moment).length) }),
  tick(moment) {
    const { ctx, tick, cast, player, numbers, practise } = moment;
    if (tick !== cast.impact || !moment.onceASeason('harvest_moon', true)) return;
    setSpellState(ctx.db, { subject: `field:${cast.spaceId}:${Math.floor(player.x / T)}:${Math.floor(player.y / T)}`, kind: 'moonlit', spaceId: cast.spaceId, owner: cast.owner,
      amount: numbers.radiusTiles, since: tick, until: tick + BigInt(numbers.durationTicks) });
    practise();
  },
};

const ice: SpellBehaviour = {
  refuse: moment => moment.s.iceTiles(moment.ctx, moment.cast, aimOf(moment.cast), moment.numbers.targets).length ? null : 'No river or lake lies there',
  release: ({ numbers }) => ({ flightTicks: 2, stayTicks: numbers.durationTicks }),
  tick(moment) {
    const { ctx, s, tick, cast, numbers, practise } = moment;
    if (tick !== cast.impact) return;
    const subject = writeIce(s.iceTiles(ctx, cast, aimOf(cast), numbers.targets));
    if (subject === '') { ctx.db.magic_cast.id.update({ ...cast, expires: tick + 1n }); return; }
    // The state carries people, also after its caster has gone; the cast is what is seen.
    setSpellState(ctx.db, { subject: `ice:${subject}`, kind: 'ice', spaceId: cast.spaceId, owner: cast.owner, amount: 0, since: tick, until: cast.expires });
    ctx.db.magic_cast.id.update({ ...cast, subject });
    practise(['path']);
  },
};
/** Ice that is over goes, and whoever still stood on it swims to the nearest bank. */
export function meltIce(ctx: Context, s: MagicServices, tick: bigint): void {
  for (const row of [...ctx.db.spell_state.iter()]) if (row.kind === 'ice' && row.until <= tick) {
    ctx.db.spell_state.id.delete(row.id);
    s.swimAshore(ctx, row.spaceId, readIce(row.subject.slice('ice:'.length)));
  }
}

function tauntable({ ctx, s, cast }: SpellMoment): boolean {
  const outdoor = ctx.db.outdoor_enemy_profile.npcId.find(cast.target);
  if (outdoor) {
    const enemy = runtimeHearthEnemyDefinition(s.contentRegistry(ctx), outdoor.enemyKind);
    return enemy !== null && rankOf(enemy) !== 'boss';
  }
  const rogue = ctx.db.rogue_enemy_profile.npcId.find(cast.target);
  const run = rogue && s.rogueRunForIdentity(ctx, cast.owner);
  return !!run && run.id === rogue.runId && (run.roomKind !== 'boss' || cast.target !== s.rogueNpcId(run, rogue.wave, 0));
}

const taunt: SpellBehaviour = {
  refuse: moment => tauntable(moment) ? null : 'That foe ignores your challenge.',
  release(moment) {
    const { ctx, s, tick, cast, player, numbers } = moment;
    if (tauntable(moment) && s.haltEnemy(ctx, cast.target, tick)) {
      if (ctx.db.outdoor_enemy_profile.npcId.find(cast.target)) alarmEnemy(ctx, cast.target, player, tick);
      setSpellState(ctx.db, { subject: npcSubject(cast.target), kind: 'taunted', spaceId: cast.spaceId, owner: cast.owner,
        amount: 0, since: tick, until: tick + BigInt(numbers.durationTicks) });
    }
    return { stayTicks: 2 };
  },
  tick() {},
};

/** One behaviour for each kind in `SPELL_KINDS`. */
export const SPELL_BEHAVIOURS: Readonly<Record<SpellKind, SpellBehaviour>> = {
  bolt, rain, light, kindle, mend, arc, growth, burst, trap, snare, ward, wall, storm, charge, moon, ice, blink, home, portal, mark, recall,
  lantern, lift, boon, calm, taunt, veil, guard, mirror, relay, dome, servant,
};
