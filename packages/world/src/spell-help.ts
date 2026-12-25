import { FIXED_UNITS_PER_PIXEL as U, TILE_SIZE_FIXED as T } from '@orchard/sim';
import { distance, type Point } from '@orchard/sim/pixel-magic';
import type { WorldReducerContext as Context } from './index.js';
import { placeSubject } from './spell-guards.js';
import type { SpellBehaviour, SpellMoment } from './spell-kinds.js';
import { lightFires } from './spell-fires.js';
import { hold, inRing, isUndead } from './spell-fields.js';
import { npcSubject, playerSubject, setSpellState, spellState } from './spell-state.js';
import { friendOf } from './spell-targets.js';
import { chunkAt } from './world-rules.js';

/** Spells that help in a day's work as much as in a fight. What they leave is a `spell_state`, so everybody sees it. */
type Player = SpellMoment['player'];
const aimOf = ({ cast }: SpellMoment): Point => ({ x: cast.aimX, y: cast.aimY });

/** The players of a place within a reach of a point who are here now, the nearest first. */
export function playersNear({ ctx, cast }: SpellMoment, at: Point, reach: number): Player[] {
  const found: Player[] = [];
  for (const row of ctx.db.player_position.by_chunk.filter(cast.spaceId)) {
    if (distance(row, at) <= reach && ctx.db.player_public.identity.find(row.identity)?.online) found.push(row);
  }
  return found.sort((a, b) => distance(a, at) - distance(b, at));
}

export const lantern: SpellBehaviour = {
  single: true,
  release({ numbers, practise }) { practise(); return { stayTicks: numbers.durationTicks }; },
};

export const lift: SpellBehaviour = {
  refuse(moment) {
    const { ctx, s, player, numbers } = moment, aim = aimOf(moment), reach = numbers.radiusTiles * T + T / 2;
    return inRing(moment, aim, reach).length || s.drawGoods(ctx, player, aim, reach, numbers.goods, false) ? null : 'Nothing there that could be lifted';
  },
  release: () => ({ flightTicks: 4, stayTicks: 24 }),
  tick(moment) {
    const { ctx, s, tick, cast, player, numbers, practise } = moment, aim = aimOf(moment), reach = numbers.radiusTiles * T + T / 2;
    if (tick === cast.impact) {
      const lifted = inRing(moment, aim, reach).slice(0, numbers.targets).filter(npc => hold(moment, npc, numbers.holdTicks, 'lifted'));
      practise(lifted.map(npc => String(npc.id)));
    }
    // The goods are in the air for a second, then they lie at the feet of the caster.
    if (tick === cast.impact + 14n && s.drawGoods(ctx, player, aim, reach, numbers.goods, true) > 0) practise(['goods']);
  },
};

export const boon: SpellBehaviour = {
  release: moment => ({ flightTicks: 1, stayTicks: 2, cells: Math.min(255, playersNear(moment, moment.player, moment.numbers.radiusTiles * T).length) }),
  tick(moment) {
    const { ctx, s, tick, cast, player, numbers, practise } = moment;
    if (tick !== cast.impact) return;
    const near = playersNear(moment, player, numbers.radiusTiles * T).slice(0, numbers.targets);
    for (const friend of near) s.giveEffect(ctx, friend.identity, cast.spell, tick);
    if (numbers.dries) for (const row of [...ctx.db.spell_state.by_space.filter(cast.spaceId)]) {
      const wet = row.kind === 'wet' && row.subject.startsWith('npc:') ? ctx.db.world_npc.id.find(BigInt(row.subject.slice('npc:'.length))) : null;
      if (wet && distance(wet, player) <= numbers.radiusTiles * T) ctx.db.spell_state.id.delete(row.id);
    }
    practise(near.map(friend => friend.identity.isEqual(cast.owner) ? 'self' : friend.identity.toHexString()));
  },
};

/** Creatures that a kind word reaches: not the undead, and none whose strength no spell holds. */
export const calm: SpellBehaviour = {
  refuse: moment => calmable(moment).length ? null : 'No creature there would listen',
  release: () => ({ flightTicks: 4, stayTicks: 2 }),
  tick(moment) {
    const { ctx, tick, cast, numbers, practise } = moment;
    if (tick !== cast.impact) return;
    const calmed: string[] = [];
    for (const npc of calmable(moment)) {
      if (calmed.length >= numbers.targets) break;
      if (ctx.db.world_wildlife_profile.npcId.find(npc.id) === null) { if (!hold(moment, npc, numbers.holdTicks, 'calmed')) continue; }
      else {
        setSpellState(ctx.db, { subject: npcSubject(npc.id), kind: 'calmed', spaceId: cast.spaceId, owner: cast.owner, amount: 0, since: tick, until: tick + BigInt(numbers.holdTicks) });
        ctx.db.world_npc.id.update({ ...npc, moving: false, panicUntilTick: undefined, panicSource: undefined, authorityTick: tick });
      }
      calmed.push(String(npc.id));
    }
    practise(calmed);
  },
};
function calmable(moment: SpellMoment) {
  const { ctx, cast, numbers } = moment, aim = aimOf(moment), reach = numbers.reachPixels * U, found = inRing(moment, aim, reach).filter(npc => !isUndead(npc.kind));
  for (let x = chunkAt(aim.x - reach); x <= chunkAt(aim.x + reach); x += 1) for (let y = chunkAt(aim.y - reach); y <= chunkAt(aim.y + reach); y += 1) {
    for (const npc of ctx.db.world_npc.by_chunk.filter([cast.spaceId, x, y])) {
      if (npc.health > 0 && distance(npc, aim) <= reach && ctx.db.world_wildlife_profile.npcId.find(npc.id) !== null && !found.some(({ id }) => id === npc.id)) found.push(npc);
    }
  }
  return found.sort((a, b) => distance(a, aim) - distance(b, aim));
}

/** Mist and dome: a place with a border, for everybody who is in it. */
const place = (kind: 'dome' | 'mist', state: 'shelled' | 'veiled'): SpellBehaviour => ({
  single: true,
  release: ({ numbers }) => ({ stayTicks: numbers.durationTicks }),
  tick({ ctx, tick, cast, numbers, practise }) {
    if (tick !== cast.impact) return;
    // A new one of the same caster takes the place of the old, as its cast does.
    for (const row of [...ctx.db.spell_state.by_space.filter(cast.spaceId)]) if (row.kind === state && row.owner.isEqual(cast.owner)) ctx.db.spell_state.id.delete(row.id);
    setSpellState(ctx.db, { subject: placeSubject(kind, cast.spaceId, { x: cast.aimX, y: cast.aimY }), kind: state, spaceId: cast.spaceId, owner: cast.owner,
      amount: numbers.reachPixels * U, since: tick, until: tick + BigInt(numbers.durationTicks) });
    practise();
  },
});
export const dome = place('dome', 'shelled'), veil = place('mist', 'veiled');

/** Something that a player carries round them for a while; the same again takes the place of the first. */
const worn = (kind: 'stoneskin' | 'mirrored', amount: 'guardPercent' | 'targets'): SpellBehaviour => ({
  refuse: moment => friendOf(moment) ? null : 'Nobody there to help',
  release(moment) {
    const { ctx, tick, cast, numbers, practise } = moment, friend = friendOf(moment)!;
    setSpellState(ctx.db, { subject: playerSubject(friend.identity), kind, spaceId: cast.spaceId, owner: cast.owner, amount: numbers[amount], since: tick, until: tick + BigInt(numbers.durationTicks) });
    practise(friend.identity.isEqual(cast.owner) ? ['self'] : [friend.identity.toHexString()]);
    return { flightTicks: 0, stayTicks: 2 };
  },
});
export const guard = worn('stoneskin', 'guardPercent'), mirror = worn('mirrored', 'targets');

/** Whoever of these can still be healed, with what they have. */
function hurt({ ctx, s, tick }: SpellMoment, friend: Player): { readonly stats: NonNullable<ReturnType<Context['db']['player_stats']['identity']['find']>>; readonly whole: number } | null {
  const stats = s.advancePlayerStats(ctx, friend.identity, tick), whole = s.resolvedStatsForRow(ctx, stats, friend.identity, tick).maxHealthCenti;
  return stats.healthCenti > 0 && stats.healthCenti < whole ? { stats, whole } : null;
}
/** Its `power` counts the friends it reached, its `subject` names them in turn: `<identity>,<identity>`. */
export const relay: SpellBehaviour = {
  refuse(moment) {
    const friend = friendOf(moment);
    if (!friend) return 'Nobody there to help';
    return hurt(moment, friend) || next(moment, friend, []) ? null : 'Nothing to mend there';
  },
  release: () => ({ flightTicks: 2, stayTicks: 20 }),
  tick(moment) {
    const { ctx, tick, cast, numbers, practise } = moment, first = tick === cast.impact ? friendOf(moment) : null;
    if (!first) return;
    const reached: Player[] = [];
    for (let at: Player | undefined = first; at && reached.length < numbers.targets; at = next(moment, at, reached)) {
      const need = hurt(moment, at);
      if (need) ctx.db.player_stats.identity.update({ ...need.stats, healthCenti: Math.min(need.whole, need.stats.healthCenti + (reached.length === 0 ? numbers.healCenti : numbers.jumpCenti)) });
      reached.push(at);
      if (numbers.lightsFires) lightFires(moment, at, 2);
    }
    practise(reached.map(friend => friend.identity.isEqual(cast.owner) ? 'self' : friend.identity.toHexString()));
    ctx.db.magic_cast.id.update({ ...cast, power: reached.length, subject: reached.map(friend => friend.identity.toHexString()).join(',') });
  },
};
function next(moment: SpellMoment, from: Player, reached: readonly Player[]): Player | undefined {
  return playersNear(moment, from, moment.numbers.radiusTiles * T).find(friend => !friend.identity.isEqual(from.identity)
    && !reached.some(({ identity }) => identity.isEqual(friend.identity)) && hurt(moment, friend) !== null);
}

/** Whether an animal or enemy forgot its quarrel. */
export const isCalm = (ctx: Context, npcId: bigint, tick: bigint): boolean => spellState(ctx.db, npcSubject(npcId), 'calmed', tick) !== null;
