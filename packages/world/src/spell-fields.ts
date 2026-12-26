import { FIXED_UNITS_PER_PIXEL as U, isUndead, TILE_SIZE_FIXED as T } from '@orchard/sim';
import { distance, readStrikes, wallPlaces, writeStrikes, type Point, type Strike } from '@orchard/sim/pixel-magic';
import type { SpellBehaviour, SpellMoment } from './spell-kinds.js';
import { elementsMeet, fireFalls } from './spell-elements.js';
import { lightFires } from './spell-fires.js';
import { npcSubject, playerSubject, setSpellState, spellState, type HOLDS } from './spell-state.js';
import { enemiesNear, enemyAllowed, friendOf, hitCenti, isWet, resistedTicks, strikeEnemy } from './spell-targets.js';

/** Spells that work on a place and not on one enemy: a ring, a line, a storm. And the ward. */
const aimOf = ({ cast }: SpellMoment): Point => ({ x: cast.aimX, y: cast.aimY });
type Enemy = ReturnType<typeof enemiesNear>[number];

export { isUndead };

/** The enemies of a ring that the caster may harm, the nearest first. */
export const inRing = (moment: SpellMoment, at: Point, reach: number): Enemy[] => enemiesNear(moment, at, reach)
  .filter(npc => (!moment.numbers.undeadOnly || isUndead(npc.kind)) && enemyAllowed(moment, npc, moment.cast));

/** Keeps an enemy where it is; the strongest cannot be held. */
export function hold(moment: SpellMoment, npc: Enemy, ticks: number, kind: typeof HOLDS[number] = 'held'): boolean {
  const { ctx, s, tick, cast } = moment, lasts = resistedTicks(moment, npc.id, kind, ticks);
  if (lasts <= 0 || !s.haltEnemy(ctx, npc.id, tick)) return false;
  setSpellState(ctx.db, { subject: npcSubject(npc.id), kind, spaceId: cast.spaceId, owner: cast.owner, amount: 0, since: tick, until: tick + BigInt(lasts) });
  return true;
}

export const burst: SpellBehaviour = {
  release: moment => ({ stayTicks: 2, power: hitCenti(moment), ...(moment.row.target.kind === 'self' ? { flightTicks: 1 } : {}) }),
  tick(moment) {
    const { ctx, s, tick, cast, player, numbers, practise } = moment, aim = aimOf(moment);
    if (tick !== cast.impact) return;
    const struck: string[] = [];
    for (const npc of inRing(moment, aim, numbers.reachPixels * U).slice(0, numbers.targets)) {
      if (strikeEnemy(moment, npc, cast.power, cast) <= 0) continue;
      struck.push(String(npc.id));
      if (ctx.db.world_npc.id.find(npc.id)?.health === 0) continue;
      // Roots hold against the push.
      if (numbers.pushTiles && !spellState(ctx.db, npcSubject(npc.id), 'held', tick)) s.pushEnemy(ctx, npc.id, aim, numbers.pushTiles, tick);
      if (numbers.fallTicks && (numbers.fells || isWet(moment, npc.id))) hold(moment, npc, numbers.fallTicks, 'felled');
      else elementsMeet(moment, npc);
    }
    if (moment.row.road === 'fire') fireFalls(moment, aim);
    if (numbers.lightsFires) lightFires(moment, aim, Math.floor(numbers.reachPixels / 16));
    if (numbers.shakesFruit) for (const tree of s.resourcesNear(ctx, cast.spaceId, Math.floor(aim.x / T), Math.floor(aim.y / T), Math.floor(numbers.reachPixels / 16))) {
      if (s.shakeFruit(ctx, player, tree, tick)) struck.push(`tree:${tree.id}`);
    }
    practise(struck);
    // The painter shows a hit on each of them; a ring has no first target.
    ctx.db.magic_cast.id.update({ ...cast, subject: ['', ...struck.filter(id => !id.includes(':'))].join(',') });
  },
};

// A snare waits where it was set. Only a hostile NPC can spring it.
export const trap: SpellBehaviour = {
  single: true,
  refuse({ ctx, s, cast, numbers, tick }) {
    const stats = ctx.db.player_stats.identity.find(cast.owner);
    if (!stats) return 'Cannot set a trap';
    const { dex, con } = s.resolvedStatsForRow(ctx, stats, cast.owner, tick).attributes;
    return dex >= numbers.dexterity && con >= numbers.constitution ? null
      : `You need ${numbers.dexterity} Dexterity and ${numbers.constitution} Constitution`;
  },
  release: ({ numbers }) => ({ stayTicks: numbers.durationTicks, flightTicks: 0 }),
  tick(moment) {
    const { ctx, cast, numbers } = moment;
    for (const npc of inRing(moment, aimOf(moment), numbers.reachPixels * U)) {
      if (!hold(moment, npc, numbers.holdTicks)) continue;
      ctx.db.magic_cast.id.delete(cast.id);
      break;
    }
  },
};

export const snare: SpellBehaviour = {
  refuse: moment => inRing(moment, aimOf(moment), moment.numbers.reachPixels * U).length ? null : 'No enemy stands there',
  release: () => ({ stayTicks: 2, flightTicks: 6 }),
  tick(moment) {
    const { tick, cast, numbers, practise } = moment;
    if (tick !== cast.impact) return;
    const caught = inRing(moment, aimOf(moment), numbers.reachPixels * U).slice(0, numbers.targets).filter(npc => hold(moment, npc, numbers.holdTicks));
    practise(caught.map(npc => String(npc.id)));
  },
};

/** A second Ward on the same person takes the place of the first. */
export const ward: SpellBehaviour = {
  refuse: moment => friendOf(moment) ? null : 'Nobody there to help',
  release(moment) {
    const { ctx, tick, cast, numbers, practise } = moment, friend = friendOf(moment)!;
    setSpellState(ctx.db, { subject: playerSubject(friend.identity), kind: 'warded', spaceId: cast.spaceId, owner: cast.owner,
      amount: numbers.healCenti, since: tick, until: tick + BigInt(numbers.durationTicks) });
    practise(friend.identity.isEqual(cast.owner) ? ['self'] : [friend.identity.toHexString()]);
    return { flightTicks: 0, stayTicks: 2, power: numbers.healCenti };
  },
};

/** How often each enemy was struck, in the `subject` of the cast: `12:2,15:1`. */
const readCounts = (subject: string) => new Map(subject === '' ? [] : subject.split(',').map(part => [part.split(':')[0]!, Number(part.split(':')[1])] as const));
export const wall: SpellBehaviour = {
  refuse: ({ ctx, s, cast }) => s.rainFallsIn(ctx, cast.spaceId) ? 'It rains. The flames would go out at once' : null,
  release: moment => ({ stayTicks: moment.numbers.durationTicks, power: hitCenti(moment) }),
  tick(moment) {
    const { ctx, tick, cast, numbers, practise } = moment, since = Number(tick - cast.impact);
    if (since < 0 || since % numbers.strikeEveryTicks !== 0) return;
    if (moment.s.rainFallsIn(ctx, cast.spaceId)) { ctx.db.magic_cast.id.update({ ...cast, expires: tick + 1n }); return; }
    const counts = readCounts(cast.subject), places = wallPlaces(cast, aimOf(moment), T), struck: string[] = [];
    for (const npc of enemiesNear(moment, aimOf(moment), 3.5 * T)) {
      const id = String(npc.id), before = counts.get(id) ?? 0;
      if (before >= numbers.strikesPerTarget || before === 0 && counts.size >= numbers.targets) continue;
      if (!places.some(place => Math.abs(npc.x - place.x) <= T * .8 && Math.abs(npc.y - place.y) <= T * .8)) continue;
      if (strikeEnemy(moment, npc, cast.power, cast) <= 0) continue;
      counts.set(id, before + 1); struck.push(id);
    }
    if (struck.length === 0) return;
    practise(struck);
    ctx.db.magic_cast.id.update({ ...cast, subject: [...counts].map(([id, count]) => `${id}:${count}`).join(',') });
  },
};
/** Rain on a wall of flames puts it out. */
export function douseWalls({ ctx, cast, tick }: SpellMoment, aim: Point, reach: number): void {
  for (const other of [...ctx.db.magic_cast.iter()]) {
    if (other.spell !== 'flame_wall' || !other.release || other.spaceId !== cast.spaceId || other.expires <= tick) continue;
    if (wallPlaces(other, { x: other.aimX, y: other.aimY }, T).some(place => Math.abs(place.x - aim.x) <= reach && Math.abs(place.y - aim.y) <= reach)) {
      ctx.db.magic_cast.id.update({ ...other, expires: tick + 1n });
    }
  }
}

/** How near a strike must fall to hit. */
const STRUCK = 22 * U;
/** The same for every run of the authority. */
const chance = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
/** Each strike picks its place `warnTicks` before it falls, on an enemy if one is there, and hits the nearest one that
 * still stands near then. So a strike can be seen coming, and nobody is struck more often than the row allows. */
export const storm: SpellBehaviour = {
  release: moment => ({ stayTicks: moment.numbers.warnTicks + (moment.numbers.targets - 1) * moment.numbers.strikeEveryTicks + 2, power: hitCenti(moment) }),
  tick(moment) {
    const { ctx, tick, cast, numbers, practise } = moment, since = Number(tick - cast.impact), now = Number(tick), aim = aimOf(moment);
    if (since < 0) return;
    if (since === 0 && numbers.jars > 0) moment.s.chargeJars(ctx, moment.player, aim, numbers.reachPixels / 16, numbers, true);
    let strikes = readStrikes(cast.subject);
    const before = cast.subject, count = (npc: Enemy) => strikes.filter(strike => strike.npc === String(npc.id)).length, open = (npc: Enemy) => count(npc) < numbers.strikesPerTarget;
    strikes = strikes.map((strike): Strike => {
      if (strike.tick !== now) return strike;
      const at = { x: strike.x * U, y: strike.y * U }, hit = enemiesNear(moment, at, STRUCK).find(npc => open(npc) && enemyAllowed(moment, npc, cast));
      if (moment.row.road === 'fire') fireFalls(moment, at);
      if (!hit || strikeEnemy(moment, hit, cast.power, cast) <= 0) return strike;
      practise([String(hit.id)]);
      elementsMeet(moment, hit);
      return { ...strike, npc: String(hit.id) };
    });
    const k = since / numbers.strikeEveryTicks;
    if (Number.isInteger(k) && k < numbers.targets) {
      const waiting = strikes.filter(strike => strike.tick > now), reach = numbers.reachPixels * U;
      // One strike after the other on different enemies, as far as there are more than one.
      const [first] = inRing(moment, aim, reach).filter(open).map(npc => ({ npc, load: count(npc) + waiting.filter(strike => distance({ x: strike.x * U, y: strike.y * U }, npc) < STRUCK).length }))
        .filter(({ load }) => load < numbers.strikesPerTarget).sort((a, b) => a.load - b.load);
      const turn = chance(Number(cast.id % 997n), k) * Math.PI * 2, far = Math.sqrt(chance(k, Number(cast.id % 991n))) * reach * .85;
      const at = first ? first.npc : { x: aim.x + Math.cos(turn) * far, y: aim.y + Math.sin(turn) * far };
      strikes = [...strikes, { tick: now + numbers.warnTicks, x: Math.round(at.x / U), y: Math.round(at.y / U), npc: '' }];
    }
    const subject = writeStrikes(strikes);
    if (subject !== before) ctx.db.magic_cast.id.update({ ...cast, subject });
  },
};
