import { rollSheet } from './recipe-finds.js';
import { chance, chanceNumber } from './chance.js';
import { SenderError, table, t } from 'spacetimedb/server';
import {
  AUTHORITY_HZ, DELVE_GOAL_FLOORS, DELVE_MEMBERS_MAXIMUM, DELVE_ROOMS, DELVE_TRAP_MERCY_TICKS, ROGUE_DOOR_REACH_FIXED, ROGUE_ROOM_SIZE_TILES, TILE_SIZE_FIXED,
  delveBlocked, delveEmberReward, delveFloor, delveLootId, delveFindRolls, delveIsDeep, DELVE_DEEP_LOOT_ID, delveNumber, delveRoomIsBoss, delveRoomNow, delveSealsLit, delveThemeFor, delveThemeKnown, delveTrapDamagePermille, delveTrick, delveTrapStrikes, delveVaultEmbers, delveWaveCount,
  generateDelveExits, generateDelveRoom, generateDelveWave, isDelveRoomKind, isDelveTrap, playerHitboxBounds, rollLoot, tileTargetWithinFixedReach,
  useDelveFixture as turnFixture, writeDelveMarks, type DelveRoomKind, type DelveRoomNow, type RogueTilePoint,
} from '@orchard/sim';
import type { DelveServices, WorldReducerContext as Context } from './index.js';

/**
 * A run through the Delve for one to six people (wiki: Systems/Delves). The run itself is still one `rogue_run` row; what is
 * new stands beside it, so a run that began before a release ends as it began: without a row here it is one of the old kind.
 *
 * Whatever somebody finds belongs to them alone. At every stair it is brought to safety. Who falls, or stays away too long,
 * goes home with what was safe; everything they had before the descent was never at stake.
 */
export const delve_run_state = table({ name: 'delve_run_state' }, {
  runId: t.u64().primaryKey(), /** The ground a chart showed, or ''. */ charted: t.string(), /** What was moved, opened and dug (sim: delve-marks.ts). */ marks: t.string(),
  keys: t.u8(), /** The guardian of the third floor is beaten. */ won: t.bool(), /** Who chooses the next boon. */ chooser: t.option(t.identity()), roomTick: t.u64(),
  /** Runs already under way keep their original layout across floors. */
  planSeed: t.option(t.u32()).default(undefined),
});
export const delve_member = table({ name: 'delve_member', indexes: [{ accessor: 'by_run', algorithm: 'btree', columns: ['runId'] }] }, {
  identity: t.identity().primaryKey(), runId: t.u64(), /** The last trap that hit. */ hurtTick: t.u64(), /** Since when the connection is gone, or 0. */ awaySince: t.u64(),
  /** This win taught the planter's recipe. */ taught: t.bool(),
});
export const delve_find = table({ name: 'delve_find', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] }, {
  id: t.string().primaryKey(), identity: t.identity(), itemKind: t.string(), /** Brought to safety at a stair. */ secured: t.u32(), /** Still at stake. */ loose: t.u32(),
});
export const ownDelveStateRow = t.object('DelveStateRecord', {
  runId: t.u64(), charted: t.string(), marks: t.string(), keys: t.u8(), won: t.bool(), chooser: t.option(t.identity()), roomTick: t.u64(),
  members: t.array(t.object('DelveMemberRecord', { identity: t.identity(), away: t.bool() })),
  finds: t.array(t.object('DelveFindRecord', { itemKind: t.string(), secured: t.u32(), loose: t.u32() })),
});

type Identity = Context['sender'];
type Run = NonNullable<ReturnType<Context['db']['rogue_run']['id']['find']>>;
type State = NonNullable<ReturnType<Context['db']['delve_run_state']['runId']['find']>>;
type Member = NonNullable<ReturnType<Context['db']['delve_member']['identity']['find']>>;
type Db = Pick<Context, 'db'>;

const TILE = TILE_SIZE_FIXED;
const middleOf = (tile: RogueTilePoint): { readonly x: number; readonly y: number } => ({ x: tile.tileX * TILE + TILE / 2, y: tile.tileY * TILE + TILE / 2 });
export const delveState = (ctx: Db, runId: bigint): State | null => ctx.db.delve_run_state.runId.find(runId) ?? null;
/** What the space of a run needs besides the row of the run. */
export function delveSpaceMarks(ctx: Db, runId: bigint): { readonly marks?: string } {
  const state = delveState(ctx, runId);
  return state === null ? {} : { marks: state.marks };
}
/** Somebody whose connection is gone stands still: nothing looks for them and nothing hits them. */
export const delveAway = (ctx: Db, identity: Identity): boolean => (ctx.db.delve_member.identity.find(identity)?.awaySince ?? 0n) !== 0n;
const membersOf = (ctx: Db, runId: bigint): Member[] => [...ctx.db.delve_member.by_run.filter(runId)];
const presentOf = (ctx: Db, runId: bigint): Member[] => membersOf(ctx, runId).filter((member) => member.awaySince === 0n);
const roomOf = (run: Run, state: State): DelveRoomNow => {
  const room = delveRoomNow({ ...run, marks: state.marks });
  if (room === null) throw new SenderError('descent_not_active');
  return room;
};
function requireRun(ctx: Context, s: DelveServices): { readonly run: Run; readonly state: State; readonly tick: bigint } {
  const run = s.rogueRunForIdentity(ctx, ctx.sender), state = run === null ? null : delveState(ctx, run.id), tick = ctx.db.world_clock.id.find(0)?.authorityTick;
  if (run === null || state === null || tick === undefined) throw new SenderError('descent_not_active');
  return { run, state, tick };
}

export function delveOwnState(ctx: { readonly sender: Identity; readonly db: Pick<Context['db'], never> & Record<string, unknown> }) {
  const db = ctx.db as unknown as Context['db'], member = db.delve_member.identity.find(ctx.sender);
  const state = member === null ? null : db.delve_run_state.runId.find(member.runId);
  return state === null ? undefined : {
    runId: state.runId, charted: state.charted, marks: state.marks, keys: state.keys,
    won: state.won, chooser: state.chooser, roomTick: state.roomTick,
    members: [...db.delve_member.by_run.filter(state.runId)].map(({ identity, awaySince }) => ({ identity, away: awaySince !== 0n })),
    finds: [...db.delve_find.by_identity.filter(ctx.sender)].map(({ itemKind, secured, loose }) => ({ itemKind, secured, loose })),
  };
}

/** Goes down. Whoever plays with somebody who still stands at the fire of the first room comes to them. */
export function startDelve(ctx: Context, s: DelveServices, chart: string): void {
  const party = s.playerPartyId(ctx, ctx.sender);
  const waiting = party === undefined ? undefined : [...ctx.db.delve_run_state.iter()].map(({ runId }) => ctx.db.rogue_run.id.find(runId))
    .find((run) => run !== null && run.partyId === party && run.roomNumber === 0 && membersOf(ctx, run.id).length < DELVE_MEMBERS_MAXIMUM);
  if (chart !== '' && !delveThemeKnown(chart)) throw new SenderError('delve_chart_unknown');
  const { run, position, tick, ground } = s.beginDescent(ctx, waiting ?? null, 'landing');
  if (waiting == null) {
    // One who joins needs no chart: the way is chosen already. So it is at a door that leads to a ground of its own.
    const chosen = delveThemeKnown(ground) ? ground : chart;
    if (chart !== '' && ground === '') s.removePlayerCarriedItem(ctx, `delve_chart_${chart}`, 1);
    ctx.db.delve_run_state.insert({ runId: run.id, charted: chosen, marks: '', keys: 0, won: false, chooser: ctx.sender, roomTick: tick, planSeed: run.seed });
  }
  ctx.db.delve_member.insert({ identity: ctx.sender, runId: run.id, hurtTick: 0n, awaySince: 0n, taught: false });
  if (waiting == null) { enterRoom(ctx, s, run, 'landing', tick, run.seed); return; }
  const spawn = middleOf(roomOf(run, delveState(ctx, run.id)!).layout.playerSpawn);
  s.teleportPlayer(ctx, position, run.spaceId, spawn.x, spawn.y);
}

/** With a floor plan, draw the layout once on entry for everyone. Without one,
 * keep the supplied layout for saved runs and explicitly staged rooms. */
export function enterRoom(ctx: Context, s: DelveServices, from: Run, wanted: DelveRoomKind, tick: bigint, planSeed?: number): void {
  const state = delveState(ctx, from.id)!, kind: DelveRoomKind = delveRoomIsBoss(from.roomNumber) ? 'boss' : wanted === 'boss' ? 'combat' : wanted;
  s.clearRogueRoomRows(ctx, from);
  const seed = planSeed === undefined ? from.seed : chanceNumber(ctx.db, ['delve.room', from.id, from.roomNumber, planSeed]);
  const theme = delveThemeFor(planSeed ?? from.seed, from.roomNumber, delveThemeKnown(state.charted) ? state.charted : undefined), waves = delveWaveCount(from.roomNumber, kind);
  const phase = waves > 0 ? 'combat' : kind === 'landing' || kind === 'shop' ? 'reward' : 'doors';
  const run: Run = { ...from, seed, roomKind: kind, theme, phase, wave: 0, maximumWaves: waves, updatedTick: tick };
  ctx.db.rogue_run.id.update(run);
  ctx.db.delve_run_state.runId.update({ ...state, marks: '', roomTick: tick, chooser: nextChooser(ctx, run, state.chooser) });
  const spawn = middleOf(generateDelveRoom(run.seed, run.roomNumber, kind, theme).playerSpawn);
  for (const member of membersOf(ctx, run.id)) {
    const position = ctx.db.player_position.identity.find(member.identity);
    if (position !== null) s.teleportPlayer(ctx, position, run.spaceId, spawn.x, spawn.y);
    if (kind === 'recovery') heal(ctx, s, member.identity, delveNumber(s.contentRegistry(ctx), 'delve_rest_permille', 350), tick);
  }
  if (phase === 'combat') spawnDelveWave(ctx, s, run, 0, tick);
  else if (phase === 'reward') s.insertRogueOffers(ctx, run);
  else s.insertRogueExits(ctx, run);
}
/** Everybody of the group has a turn, in the order they came. Nobody waits for one who is away. */
function nextChooser(ctx: Context, run: Run, last: Identity | undefined): Identity | undefined {
  const order = [...ctx.db.rogue_run_member.by_run.filter(run.id)].filter(({ identity }) => !delveAway(ctx, identity))
    .sort((a, b) => a.joinedTick < b.joinedTick ? -1 : a.joinedTick > b.joinedTick ? 1 : a.identity.toHexString().localeCompare(b.identity.toHexString()));
  if (order.length === 0) return last;
  const at = last === undefined ? -1 : order.findIndex(({ identity }) => identity.isEqual(last));
  return order[(at + 1) % order.length]!.identity;
}
/** Whoever has the turn chooses; after a while anybody may, so that nobody holds up the others. */
export function requireDelveTurn(ctx: Context, s: Pick<DelveServices, 'contentRegistry'>, run: Run, tick: bigint): void {
  const state = delveState(ctx, run.id);
  if (state?.chooser === undefined || state.chooser.isEqual(ctx.sender) || run.roomKind === 'shop' || delveAway(ctx, state.chooser)) return;
  if (tick < run.updatedTick + BigInt(delveNumber(s.contentRegistry(ctx), 'delve_turn_seconds', 20) * AUTHORITY_HZ)) throw new SenderError('delve_not_your_turn');
}

function heal(ctx: Context, s: DelveServices, identity: Identity, permille: number, tick: bigint): void {
  const stats = ctx.db.player_stats.identity.find(identity);
  if (stats === null) return;
  const { maxHealthCenti } = s.resolvedStatsForRow(ctx, stats, identity, tick);
  ctx.db.player_stats.identity.update({ ...stats, healthCenti: Math.min(maxHealthCenti, stats.healthCenti + Math.ceil(maxHealthCenti * permille / 1_000)), regenTick: tick });
}
/** A boon that heals heals everybody. */
export function shareDelveHealing(ctx: Context, s: DelveServices, run: Run, permille: number, tick: bigint): void {
  for (const { identity } of presentOf(ctx, run.id)) if (!identity.isEqual(ctx.sender)) heal(ctx, s, identity, permille, tick);
}

export function spawnDelveWave(ctx: Context, s: DelveServices, run: Run, wave: number, tick: bigint): void {
  if (!isDelveRoomKind(run.roomKind) || !delveThemeKnown(run.theme)) return;
  const { enemySpawns } = generateDelveRoom(run.seed, run.roomNumber, run.roomKind, run.theme);
  // The guardian gets up, and its hall with it.
  if (run.roomKind === 'boss') lightSeals(ctx, run, wave, tick);
  const waveSeed = chanceNumber(ctx.db, ['delve.wave', run.id, run.roomNumber, wave]);
  const enemies = generateDelveWave(waveSeed, run.roomNumber, run.roomKind, run.theme, wave, presentOf(ctx, run.id).length, s.contentRegistry(ctx));
  // An elite says before its name what it can do.
  const title = run.roomKind === 'elite' ? delveTrick(s.contentRegistry(ctx), run, wave)?.elite?.title : undefined;
  // A guardian gets up where it fell.
  const fell = run.roomKind === 'boss' && wave > 0 ? ctx.db.world_npc.id.find(s.rogueNpcId(run, wave - 1, 0)) : null;
  const spawns = fell === null || fell === undefined ? enemySpawns : [{ tileX: Math.floor(fell.x / TILE), tileY: Math.floor(fell.y / TILE) }, ...enemySpawns.slice(1)];
  s.placeRogueEnemies(ctx, run, title === undefined ? enemies : enemies.map((enemy, index) => index === 0 ? { ...enemy, displayName: `${title} ${enemy.displayName}` } : enemy), spawns, wave, run.roomKind === 'boss' ? 12 : run.roomKind === 'elite' || run.roomKind === 'treasure' ? 6 : 2, tick);
}

function lightSeals(ctx: Context, run: Run, times: number, tick: bigint): void {
  const state = delveState(ctx, run.id)!, { layout, marks } = roomOf(run, state);
  ctx.db.delve_run_state.runId.update({ ...state, marks: writeDelveMarks(layout, delveSealsLit(layout, marks, times, tick)) });
}

/** The last enemy of a room has fallen. */
export function delveRoomWon(ctx: Context, s: DelveServices, run: Run, tick: bigint): void {
  if (run.roomKind === 'boss') lightSeals(ctx, run, 0, tick);
  const state = delveState(ctx, run.id)!;
  if (run.roomKind === 'elite' || run.roomKind === 'treasure') ctx.db.delve_run_state.runId.update({ ...state, keys: Math.min(9, state.keys + 1) });
  if (run.roomKind === 'boss') {
    findForAll(ctx, s, run, 'guardian', tick);
    secureFinds(ctx, run);
    if (!state.won && delveFloor(run.roomNumber) + 1 >= DELVE_GOAL_FLOORS) {
      // Through the Delve: that counts at once, however far they still go and however that ends.
      ctx.db.delve_run_state.runId.update({ ...state, won: true });
      for (const member of membersOf(ctx, run.id)) ctx.db.delve_member.identity.update({ ...member, taught: s.recordFirstDelveWin(ctx, member.identity, tick) });
    }
  }
  if (run.roomKind === 'treasure' || run.roomNumber >= DELVE_ROOMS - 1) openDoors(ctx, s, run, tick);
  else s.beginRogueReward(ctx, run, tick);
}
function openDoors(ctx: Context, s: DelveServices, run: Run, tick: bigint): void {
  const next = { ...run, phase: 'doors', updatedTick: tick };
  ctx.db.rogue_run.id.update(next);
  s.insertRogueExits(ctx, next);
}
/** The doors of a room of this run, or null for the older kind. */
export function delveExitRows(ctx: Db, run: Run) {
  if (delveState(ctx, run.id) === null || !isDelveRoomKind(run.roomKind) || !delveThemeKnown(run.theme)) return null;
  return generateDelveExits(run.seed, run.roomNumber, run.roomKind, run.theme);
}

/** Everybody who is there finds something of their own. */
function findForAll(ctx: Context, s: DelveServices, run: Run, what: 'vein' | 'chest' | 'guardian', tick: bigint): void {
  const registry = s.contentRegistry(ctx), { loots } = registry, theme = delveThemeKnown(run.theme) ? run.theme : 'cave', kind = isDelveRoomKind(run.roomKind) ? run.roomKind : 'combat';
  const tables = Array.from({ length: delveFindRolls(registry, what, kind, run.roomNumber) }, (): `loot:${string}` => delveLootId(theme, what));
  if (what === 'chest' && kind === 'vault' && delveIsDeep(registry, run.roomNumber)) tables.push(DELVE_DEEP_LOOT_ID);
  for (const { identity } of presentOf(ctx, run.id)) {
    // The private key keeps different sheets of the same quality apart until they are safe.
    const keep = ({ itemKind, quantity, label }: { itemKind: string; quantity: number; label?: string }) => {
      const id = `${identity.toHexString()}:${itemKind}${label ? '|' + label : ''}`, found = ctx.db.delve_find.id.find(id);
      if (found === null) ctx.db.delve_find.insert({ id, identity, itemKind, secured: 0, loose: quantity });
      else ctx.db.delve_find.id.update({ ...found, loose: found.loose + quantity });
    };
    for (const [roll, lootId] of tables.entries()) {
      if (!loots.has(lootId) || loots.get(lootId)!.retired) continue;
      for (const drop of rollLoot(loots, { lootId, seedParts: chance(ctx.db, [lootId, run.seed, run.roomNumber, roll, identity.toHexString(), tick]) }).drops) keep(drop);
    }
    if (what !== 'vein') {
      const sheet = rollSheet(ctx, registry, identity, 'delve_' + theme, [run.seed, run.roomNumber, what, tick]);
      if (sheet) keep(sheet);
    }
  }
}
function secureFinds(ctx: Context, run: Run): void {
  for (const { identity } of membersOf(ctx, run.id)) for (const find of [...ctx.db.delve_find.by_identity.filter(identity)]) {
    if (find.loose > 0) ctx.db.delve_find.id.update({ ...find, secured: find.secured + find.loose, loose: 0 });
  }
}
/** What somebody takes home, once: the rows are gone afterwards, with whatever was still at stake. */
export function takeDelveFinds(ctx: Db, identity: Identity): readonly { readonly itemKind: string; readonly quantity: number; readonly label?: string }[] {
  const finds = [...ctx.db.delve_find.by_identity.filter(identity)];
  for (const { id } of finds) ctx.db.delve_find.id.delete(id);
  ctx.db.delve_member.identity.delete(identity);
  return finds.flatMap(({ id, itemKind, secured }) => {
    const label = id.split('|')[1];
    return secured > 0 ? [{ itemKind, quantity: secured, ...(label ? { label } : {}) }] : [];
  });
}

/** One of several goes home and the others go on. False: they were the last one, or the run is of the older kind. */
function goHomeAlone(ctx: Context, s: DelveServices, run: Run, identity: Identity, ending: { readonly left?: boolean; readonly by?: string }): boolean {
  const state = delveState(ctx, run.id);
  if (state === null || membersOf(ctx, run.id).every((member) => member.identity.isEqual(identity))) return false;
  const member = ctx.db.rogue_run_member.identity.find(identity);
  if (member === null || member.runId !== run.id) return false;
  s.bringRogueMemberHome(ctx, run, member, ending, ending.left === true && state.won ? 'won' : ending.left === true ? 'left' : 'fell');
  if (state.chooser?.isEqual(identity)) ctx.db.delve_run_state.runId.update({ ...delveState(ctx, run.id)!, chooser: nextChooser(ctx, run, undefined) });
  return true;
}
/** Somebody has no health left. True when the others go on without them. */
export function delveFall(ctx: Context, s: DelveServices, run: Run, identity: Identity, by: string): boolean { return goHomeAlone(ctx, s, run, identity, { by }); }
/** Somebody gives up. */
export function leaveDelve(ctx: Context, s: DelveServices, run: Run, identity: Identity): void {
  if (!goHomeAlone(ctx, s, run, identity, { left: true })) s.finishRogueRun(ctx, run, { left: true });
}
export function forgetDelveRun(ctx: Db, runId: bigint): void { ctx.db.delve_run_state.runId.delete(runId); }

/** Through a door. Returns false for a run of the older kind. */
export function throughDelveDoor(ctx: Context, s: DelveServices, slot: number): boolean {
  const caller = s.rogueRunForIdentity(ctx, ctx.sender);
  if (caller === null || delveState(ctx, caller.id) === null) return false;
  const { run, state, tick } = requireRun(ctx, s), position = ctx.db.player_position.identity.find(ctx.sender);
  const exit = ctx.db.rogue_room_exit.id.find(`${run.id}:${run.roomNumber}:${slot}`);
  if (run.phase !== 'doors' || exit === null || position === null || position.spaceId !== run.spaceId) throw new SenderError('descent_door_not_ready');
  if (!tileTargetWithinFixedReach(position.x, position.y, exit, ROGUE_DOOR_REACH_FIXED)) throw new SenderError('descent_door_out_of_range');
  // The way home is for whoever goes through it. The others decide for themselves.
  if (exit.destinationKind === 'home') { leaveDelve(ctx, s, run, ctx.sender); return true; }
  const far = presentOf(ctx, run.id).some(({ identity }) => {
    const other = ctx.db.player_position.identity.find(identity);
    return other !== null && other.spaceId === run.spaceId && Math.max(Math.abs(other.x - position.x), Math.abs(other.y - position.y)) > 7 * TILE;
  });
  if (far && tick < run.updatedTick + BigInt(delveNumber(s.contentRegistry(ctx), 'delve_wait_seconds', 45) * AUTHORITY_HZ)) throw new SenderError('delve_wait_for_others');
  let currency = run.currency;
  if (exit.destinationKind === 'vault') {
    if (state.keys > 0) ctx.db.delve_run_state.runId.update({ ...state, keys: state.keys - 1 });
    else {
      const price = delveVaultEmbers(s.contentRegistry(ctx), run.roomNumber + 1);
      if (currency < price) throw new SenderError('delve_vault_locked');
      currency -= price;
    }
  }
  if (run.roomKind === 'trap') currency += delveEmberReward(s.contentRegistry(ctx), 'trap', run.roomNumber);
  enterRoom(ctx, s, { ...run, currency: Math.min(65_535, currency), roomNumber: run.roomNumber + 1 }, isDelveRoomKind(exit.destinationKind) ? exit.destinationKind : 'combat', tick, state.planSeed);
  return true;
}

const standsOn = (at: { readonly x: number; readonly y: number }): RogueTilePoint => {
  const { left, right, top, bottom } = playerHitboxBounds(at);
  return { tileX: Math.floor((left + right) / 2 / TILE), tileY: Math.floor((top + bottom) / 2 / TILE) };
};
/** Pulls, pushes, turns, digs or opens what stands beside the player. */
export function workDelveFixture(ctx: Context, s: DelveServices, fixture: number): void {
  const { run, state, tick } = requireRun(ctx, s), position = ctx.db.player_position.identity.find(ctx.sender), room = roomOf(run, state);
  if (position === null || position.spaceId !== run.spaceId) throw new SenderError('descent_not_active');
  if (run.phase === 'combat') throw new SenderError('delve_enemies_near');
  const what = room.layout.fixtures[fixture], registry = s.contentRegistry(ctx);
  if (what?.kind === 'vein' && !s.carriedCellsInSlotOrder(ctx, ctx.sender).some(({ itemKind }) => /(?:^|_)pickaxe$/u.test(itemKind))) throw new SenderError('delve_needs_pickaxe');
  // Somebody whose connection is gone is in nobody's way.
  const people = presentOf(ctx, run.id).flatMap(({ identity }) => {
    const other = ctx.db.player_position.identity.find(identity);
    return other === null || other.spaceId !== run.spaceId ? [] : [standsOn(other)];
  });
  const used = turnFixture(room.layout, room.marks, fixture, standsOn(position), people);
  if (used.refusal !== null) throw new SenderError(used.refusal);
  ctx.db.delve_run_state.runId.update({ ...state, marks: writeDelveMarks(room.layout, used.marks) });
  const shut = delveBlocked(room.layout, used.marks);
  for (const { identity, awaySince } of membersOf(ctx, run.id)) {
    const other = awaySince === 0n ? null : ctx.db.player_position.identity.find(identity);
    if (other === null || other.spaceId !== run.spaceId) continue;
    const { tileX, tileY } = standsOn(other), spawn = middleOf(room.layout.playerSpawn);
    // Nor do they wake up in the water or inside a stone.
    if (shut[tileY * ROGUE_ROOM_SIZE_TILES + tileX] === 1) s.teleportPlayer(ctx, other, run.spaceId, spawn.x, spawn.y);
  }
  if (used.event === 'chest') findForAll(ctx, s, run, 'chest', tick);
  if (used.event === 'ore') findForAll(ctx, s, run, 'vein', tick);
  if (used.event === 'opened') ctx.db.rogue_run.id.update({ ...run, currency: Math.min(65_535, run.currency + delveEmberReward(registry, 'riddle', run.roomNumber)) });
  if (used.event === 'forced') {
    // It costs health, but never the last of it.
    const stats = s.advancePlayerStats(ctx, ctx.sender, tick), { maxHealthCenti } = s.resolvedStatsForRow(ctx, stats, ctx.sender, tick);
    ctx.db.player_stats.identity.update({ ...stats, healthCenti: Math.max(Math.min(100, stats.healthCenti), stats.healthCenti - Math.ceil(maxHealthCenti * delveNumber(registry, 'delve_force_permille', 200) / 1_000)), healthRemainder: 0, regenTick: tick });
  }
}

const TRAP_NAMES: Readonly<Record<string, string>> = { spikes: 'Floor spikes', darts: 'A dart', stones: 'Falling stone' };
/** Once in every tick: traps, and who is still there. */
export function stepDelves(ctx: Context, s: DelveServices, tick: bigint): void {
  for (const state of [...ctx.db.delve_run_state.iter()]) {
    const run = ctx.db.rogue_run.id.find(state.runId);
    if (run === null) { ctx.db.delve_run_state.runId.delete(state.runId); continue; }
    const registry = s.contentRegistry(ctx), patience = BigInt(delveNumber(registry, 'delve_away_minutes', 10) * 60 * AUTHORITY_HZ);
    for (const member of membersOf(ctx, run.id)) {
      const here = ctx.db.player_public.identity.find(member.identity)?.online === true;
      if (here && member.awaySince !== 0n) ctx.db.delve_member.identity.update({ ...member, awaySince: 0n });
      else if (!here && member.awaySince === 0n) ctx.db.delve_member.identity.update({ ...member, awaySince: tick });
      else if (!here && tick >= member.awaySince + patience) leaveDelve(ctx, s, run, member.identity);
    }
    if (ctx.db.rogue_run.id.find(run.id) === null || !isDelveRoomKind(run.roomKind) || !delveThemeKnown(run.theme)) continue;
    const { layout, marks } = roomOf(run, state);
    if (!layout.fixtures.some(isDelveTrap)) continue;
    const inHall = run.roomKind === 'boss' ? delveNumber(registry, 'delve_hall_trap_permille', 600) : 1_000;
    for (const member of presentOf(ctx, run.id)) {
      if (tick < member.hurtTick + BigInt(DELVE_TRAP_MERCY_TICKS)) continue;
      const position = ctx.db.player_position.identity.find(member.identity);
      if (position === null || position.spaceId !== run.spaceId || s.protectedInScene(ctx, member.identity, tick)) continue;
      const feet = standsOn(position), hit = delveTrapStrikes(layout, feet.tileX, feet.tileY, Number(tick), marks);
      if (hit === null) continue;
      ctx.db.delve_member.identity.update({ ...member, hurtTick: tick });
      const stats = s.advancePlayerStats(ctx, member.identity, tick), { maxHealthCenti } = s.resolvedStatsForRow(ctx, stats, member.identity, tick);
      const health = Math.max(0, stats.healthCenti - Math.ceil(maxHealthCenti * delveTrapDamagePermille(registry, hit) * inHall / 1_000_000));
      s.noteFight(ctx, member.identity, tick);
      ctx.db.player_stats.identity.update({ ...stats, healthCenti: health, healthRemainder: 0, regenTick: tick });
      const by = TRAP_NAMES[hit] ?? hit;
      if (health === 0 && !delveFall(ctx, s, run, member.identity, by)) { s.finishRogueRun(ctx, run, { by }); break; }
    }
  }
}
