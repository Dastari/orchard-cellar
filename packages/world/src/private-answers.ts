import { table, t } from 'spacetimedb/server';
import { alarmedSenses, COVER, looksAtTick, TOPSIDE_SPACE_ID, type AreaAnswer, type ContentRegistry, type PrivateAreaDefinition, type TownLawDefinition } from '@orchard/sim';
import { deckParts } from './decks.js';
import type { WorldReducerContext as Context } from './index.js';
import { belongs } from './private-areas.js';
import { present, type Site } from './resident-route.js';
import { apart, awakeNear, BESIDE_TILES, escort, facingOf, levelled, say, second, standingOn, stepTo, wayOut, type TownServices, type TownTick } from './town-law.js';
import { chunkAt } from './world-rules.js';

/**
 * What the people of a private place do themselves, without the watch: `throw_out` walks up to somebody and leads them out, `strike` attacks
 * (wiki: Decisions/Stealth-D1). They never leave their own room or go far over the land for it, and walk back to where they stood when it is over.
 */
export const area_pursuit = table({ name: 'area_pursuit', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] }, {
  npcId: t.u64().primaryKey(), identity: t.identity(), /** throw_out, strike or back */ stage: t.string(), sinceTick: t.u64(), /** When and where they saw them last. */ seenTick: t.u64(), spaceId: t.u16(), x: t.i32(), y: t.i32(),
  /** Since when they stand beside them; 0 for not. */ besideTick: t.u64(), /** Before that no blow lands. */ blowTick: t.u64(), /** Where they came from. */ homeX: t.i32(), homeY: t.i32(), homeDeck: t.bool(),
  goal: t.string(), path: t.array(t.i32()), retryTick: t.u64(), misses: t.u8(),
});
type Identity = Context['sender'];
type Position = TownTick['players'][number];
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
type Pursuit = NonNullable<ReturnType<Context['db']['area_pursuit']['npcId']['find']>>;

/** So near are those who help when somebody is attacked, and so far over the land anybody goes from where they stood. */
const HELP_TILES = 12, LEASH_TILES = 24;
/** From standing beside somebody to the blow. Whoever runs on is not hit. */
const RAISE_SECONDS = .3;
/** Nobody stands somewhere else for ever because their way back is blocked. */
const BACK_SECONDS = 60;

export const isPursuing = (ctx: Context, npcId: bigint): boolean => ctx.db.area_pursuit.npcId.find(npcId) !== null;
export const isPursued = (ctx: Context, identity: Identity): boolean => [...ctx.db.area_pursuit.by_identity.filter(identity)].some(({ stage }) => stage !== 'back');

/** Somebody of the place goes after them: whoever spoke, or the nearest who lives or works there, and against an intruder behind a red line all who are near and see them. */
export function goAfter(ctx: Context, registry: ContentRegistry, law: TownLawDefinition, env: TownTick, area: PrivateAreaDefinition, answer: Exclude<AreaAnswer, 'guard'>, one: Position, spoke: Npc): void {
  const { tick } = env, sees = (npc: Npc): boolean => npc.id === spoke.id || area.withoutWitness === true || env.watch.notices(npc, law.senses.people, [one], undefined, COVER.behindLow).seen !== undefined;
  const people = awakeNear(ctx, registry, one).filter(npc => belongs(registry, area, npc.id) && !isPursuing(ctx, npc.id) && apart(npc, one) <= HELP_TILES).sort((a, b) => apart(a, one) - apart(b, one));
  const who = answer === 'strike' ? people.filter(sees) : belongs(registry, area, spoke.id) ? [spoke] : people.slice(0, 1);
  for (const npc of who.length > 0 ? who : [spoke]) ctx.db.area_pursuit.insert({ npcId: npc.id, identity: one.identity, stage: answer, sinceTick: tick, seenTick: tick, spaceId: one.spaceId, x: one.x, y: one.y, besideTick: 0n, blowTick: 0n,
    homeX: npc.x, homeY: npc.y, homeDeck: npc.deck === true, goal: '', path: [], retryTick: 0n, misses: 0 });
}

/** One tick of all who are after somebody. It returns them, for nobody else may move them now. */
export function stepPursuits(ctx: Context, services: TownServices, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, player: ReadonlyMap<string, Position>): ReadonlySet<bigint> {
  const busy = new Set<bigint>();
  for (const row of [...ctx.db.area_pursuit.iter()]) {
    const npc = ctx.db.world_npc.id.find(row.npcId);
    if (npc === null || npc.health <= 0) { ctx.db.area_pursuit.npcId.delete(row.npcId); continue; }
    busy.add(npc.id);
    const state = { ...row, path: [...row.path], via: -1 }, next = row.stage === 'back' ? goesBack(ctx, env, registry, law, npc, state) : goesAfter(ctx, services, law, env, registry, npc, state, player.get(row.identity.toHexString()));
    if (next === null) ctx.db.area_pursuit.npcId.delete(npc.id);
    else {
      const kept = Object.fromEntries(Object.entries(state).filter(([name]) => name !== 'via')) as Pursuit;
      if (JSON.stringify(kept, plain) !== JSON.stringify(row, plain)) ctx.db.area_pursuit.npcId.update(kept);
    }
    const to = next ?? { ...npc, moving: false, wanderDirection: 'idle' };
    if (to.x !== npc.x || to.y !== npc.y || to.deck !== npc.deck || to.facing !== npc.facing || to.moving !== npc.moving || to.wanderDirection !== npc.wanderDirection) env.write({ ...to, chunkX: chunkAt(to.x), chunkY: chunkAt(to.y), authorityTick: env.tick });
  }
  return busy;
}
const plain = (_key: string, value: unknown): unknown => typeof value === 'bigint' ? String(value) : value;
type Walking = Pursuit & { via: number };
const standing = (npc: Npc, facing = npc.facing, activity = 'watching'): Npc => ({ ...npc, moving: false, facing, wanderDirection: activity });
const turnBack = (state: Walking, tick: bigint): void => { Object.assign(state, { stage: 'back', sinceTick: tick, besideTick: 0n, goal: '', path: [], retryTick: 0n, misses: 0 }); };

function goesAfter(ctx: Context, services: TownServices, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, npc: Npc, state: Walking, one: Position | undefined): Npc {
  const { tick, watch } = env, { chase } = law, strikes = state.stage === 'strike', stage = one === undefined ? undefined : ctx.db.trespass.identity.find(one.identity)?.stage;
  // They have gone, or may be here now. Nobody runs through a door after them.
  if (one === undefined || one.spaceId !== npc.spaceId || stage !== (strikes ? 'struck' : 'thrown')) { turnBack(state, tick); return standing(npc); }
  const parted = deckParts(npc, one, env.ground(npc.spaceId, '')), beside = !parted && apart(npc, one) <= BESIDE_TILES;
  // Some places know of everybody who is inside. Everywhere else whoever gets out of sight is lost.
  const known = registry.privateAreas.get(ctx.db.trespass.identity.find(one.identity)?.area as `private_area:${string}`)?.withoutWitness === true;
  // A close visitor can still be on the far side of a wall. Only finish
  // the escort while the owner can actually see them.
  const seen = known || (!parted && (beside || looksAtTick(npc.id, tick))
    && watch.notices(npc, alarmedSenses(law.senses.people), [one], undefined, COVER.behindLow).seen !== undefined);
  if (seen) Object.assign(state, { seenTick: tick, x: one.x, y: one.y });
  const lost = tick - state.seenTick, home: Site = { spaceId: npc.spaceId, x: state.homeX, y: state.homeY };
  if (lost >= second(chase.searchSeconds) || tick - state.sinceTick >= second(chase.giveUpSeconds) || (npc.spaceId === TOPSIDE_SPACE_ID && apart(npc, home) > LEASH_TILES)) {
    if (!strikes) say(ctx, law, npc, 'giveUp', tick);
    turnBack(state, tick); return standing(npc);
  }
  if (beside && seen) {
    if (state.besideTick === 0n) state.besideTick = tick;
    if (strikes) {
      if (tick < state.blowTick || tick - state.besideTick < second(RAISE_SECONDS)) return standing(npc, facingOf(npc, one));
      state.blowTick = tick + second(law.trespass.strike.everyTenths / 10);
      services.strike(ctx, one, npc, law.trespass.strike.damagePermille, wayOut(ctx, registry, one));
      return standing(npc, facingOf(npc, one));
    }
    if (tick - state.besideTick < second(chase.holdTenths / 10)) return standing(npc, facingOf(npc, one));
    if (!services.mayBeLed(ctx, one.identity)) return standing(npc, facingOf(npc, one));
    // They are seen to the door, and that is all.
    say(ctx, law, npc, 'leadOut', tick);
    const door = wayOut(ctx, registry, one), facing = facingOf(npc, one);
    if (door !== null) escort(ctx, services, one, door, npc.id);
    // Nothing is remembered of it.
    ctx.db.trespass.identity.delete(one.identity);
    turnBack(state, tick); return standing(npc, facing);
  }
  state.besideTick = 0n;
  const last: Site = { spaceId: state.spaceId, x: state.x, y: state.y, ...(lost <= second(1) && one.deck ? { deck: true } : {}) };
  // Whoever leads somebody out walks up to them, and runs only after somebody who runs away.
  return stepTo(env, registry, '', npc, state, standingOn(last), strikes || apart(npc, last) > 5 ? chase.runPermille : chase.walkPermille, last) ?? standing(npc, facingOf(npc, last));
}

function goesBack(ctx: Context, env: TownTick, registry: ContentRegistry, law: TownLawDefinition, npc: Npc, state: Walking): Npc | null {
  const home = levelled({ spaceId: npc.spaceId, x: state.homeX, y: state.homeY }, { spaceId: npc.spaceId, x: state.homeX, y: state.homeY, deck: state.homeDeck });
  if (present(npc, home)) return null;
  // Whoever left by a door of their own in the meantime has a day of their own.
  if (npc.spaceId !== state.spaceId) return null;
  const moved = stepTo(env, registry, '', npc, state, home, law.chase.walkPermille);
  if (moved === null && (state.misses >= 5 || env.tick - state.sinceTick >= second(BACK_SECONDS))) return { ...standing(npc, npc.facing, 'idle'), x: home.x, y: home.y, deck: state.homeDeck };
  return moved ?? standing(npc);
}
