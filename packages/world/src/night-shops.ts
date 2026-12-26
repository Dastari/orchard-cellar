import { SenderError, table, t } from 'spacetimedb/server';
import {
  AUTHORITY_HZ, callKeeper, nightKeeperOf, nightServes, nightShopIsOpen, stepNightGuest, TILE_SIZE_FIXED,
  type ContentRegistry, type NightGuest, type NightKeeper, type NightStage,
} from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** Who has called a shopkeeper out of bed, and how long they are served. The rule is `night-shops.ts` of the simulation. */
export const night_guest = table({ name: 'night_guest', indexes: [{ accessor: 'by_keeper', algorithm: 'btree', columns: ['npcId'] }] }, {
  identity: t.identity().primaryKey(), npcId: t.u64(), /** called, inside or past */ stage: t.string(), sinceTick: t.u64(), dueTick: t.u64(), /** They have heard what it costs. */ greeted: t.bool(),
});
/** What a player learns about their own knock. */
export const ownNightShopRow = t.row('NightShopView', { npcId: t.u64(), stage: t.string(), dueTick: t.u64() });

type Identity = Context['sender'];
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
type Place = { readonly spaceId: number; readonly x: number; readonly y: number };
type Row = NonNullable<ReturnType<Context['db']['night_guest']['identity']['find']>>;
/** So far from a door or a counter one still reaches the knocker or the bell, and so far a sleepy voice carries. */
const REACH_TILES = 2.5, VOICE_TILES = 6, SPEECH_SECONDS = 6;

const stageOf = (row: Row): NightGuest => ({ stage: row.stage as NightStage, sinceTick: row.sinceTick, dueTick: row.dueTick });
const near = (place: Place, at: { readonly tileX: number; readonly tileY: number }, tiles: number): boolean =>
  Math.hypot(place.x - (at.tileX + .5) * TILE_SIZE_FIXED, place.y - (at.tileY + 1) * TILE_SIZE_FIXED) <= tiles * TILE_SIZE_FIXED;
const atWork = (npc: Npc): boolean => npc.wanderDirection === 'working' && !npc.moving;

/** What the world lends to this file. */
export interface NightShopServices {
  /** Whether they may be in this shop while it is closed: a quest sends them, or they are new. */ readonly welcome: (ctx: Context, identity: Identity, keeper: NightKeeper) => boolean;
  readonly hour: (ctx: Context) => number;
}

/** A knock at the door, the bell on the counter, or a word at the counter of a house in which one may be. */
export function callShopkeeper(ctx: Context, registry: ContentRegistry, services: NightShopServices, npcId: bigint): void {
  const keeper = nightKeeperOf(registry, npcId), npc = ctx.db.world_npc.id.find(npcId), position = ctx.db.player_position.identity.find(ctx.sender);
  if (position === null || (ctx.db.player_stats.identity.find(ctx.sender)?.healthCenti ?? 0) <= 0) throw new SenderError('player_not_ready');
  if (keeper === null || npc === null) throw new SenderError('shop_nobody_home');
  const inHouse = position.spaceId === keeper.spaceId, atDoor = keeper.call === 'knock' && keeper.door !== undefined && position.spaceId === keeper.door.spaceId && near(position, keeper.door, REACH_TILES);
  if (!atDoor && !(inHouse && near(position, keeper.counter, REACH_TILES + 1))) throw new SenderError('shop_out_of_reach');
  const open = nightShopIsOpen(registry, keeper, services.hour(ctx));
  if (open && !(inHouse && npc.wanderDirection === 'sleep')) throw new SenderError('shop_is_open');
  // Whoever slipped in does not get to ring for the owner of the house.
  if (!open && inHouse && keeper.call === 'knock' && !services.welcome(ctx, ctx.sender, keeper)) throw new SenderError('npc_asleep');
  if (npc.health <= 0 || npc.spaceId !== keeper.spaceId) throw new SenderError('shop_nobody_home');
  const before = ctx.db.night_guest.identity.find(ctx.sender), same = before?.npcId === npcId ? before : null, tick = ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;
  const next = callKeeper(same === null ? null : stageOf(same), { tick, rate: AUTHORITY_HZ, inHouse });
  if (next === null) throw new SenderError('shop_keeper_tired');
  const row = { identity: ctx.sender, npcId, ...next, greeted: same?.greeted === true && nightServes(stageOf(same)) };
  if (before === null) ctx.db.night_guest.insert(row); else ctx.db.night_guest.identity.update(row);
}

/** One tick: who has come in, who has gone, whose time is over, and what a keeper says at the counter. */
export function tickNightShops(ctx: Context, registry: ContentRegistry, { tick, hour, players }: { readonly tick: bigint; readonly hour: number; readonly players: readonly (Place & { readonly identity: Identity })[] }): void {
  for (const row of [...ctx.db.night_guest.iter()]) {
    const keeper = nightKeeperOf(registry, row.npcId), one = players.find(({ identity }) => identity.isEqual(row.identity));
    const next = keeper === null || one === undefined ? null : stepNightGuest(stageOf(row), { tick, rate: AUTHORITY_HZ, inHouse: one.spaceId === keeper.spaceId, open: nightShopIsOpen(registry, keeper, hour) });
    if (next === null) { ctx.db.night_guest.identity.delete(row.identity); continue; }
    let greeted = row.greeted; const npc = next.stage === 'inside' && !greeted ? ctx.db.world_npc.id.find(row.npcId) : null;
    if (npc !== null && !nightShopIsOpen(registry, keeper!, hour) && atWork(npc) && Math.hypot(npc.x - one!.x, npc.y - one!.y) <= VOICE_TILES * TILE_SIZE_FIXED) { greet(ctx, keeper!, npc, tick); greeted = true; }
    if (next.stage !== row.stage || next.dueTick !== row.dueTick || greeted !== row.greeted) ctx.db.night_guest.identity.update({ ...row, ...next, greeted });
  }
}
function greet(ctx: Context, keeper: NightKeeper, npc: Npc, tick: bigint): void {
  if (keeper.words.length === 0) return;
  for (const speech of [...ctx.db.world_speech.by_space.filter(npc.spaceId)]) if (speech.speakerNpcId === npc.id) ctx.db.world_speech.id.delete(speech.id);
  ctx.db.world_speech.insert({ id: 0n, speaker: ctx.sender, speakerNpcId: npc.id, speakerDisplayName: npc.displayName, kind: 'say', body: keeper.words[Number((tick / 20n + npc.id) % BigInt(keeper.words.length))]!,
    x: npc.x, y: npc.y, createdTick: tick, expiresTick: tick + BigInt(SPEECH_SECONDS * AUTHORITY_HZ), spaceId: npc.spaceId });
}

/** Whether somebody needs this keeper out of bed now. */
export const isCalledUp = (ctx: Context, npcId: bigint): boolean => [...ctx.db.night_guest.by_keeper.filter(npcId)].some(row => nightServes(stageOf(row)));
/** The areas a keeper has opened for this player. */
export function letInBy(ctx: Context, registry: ContentRegistry, identity: Identity): ReadonlySet<string> {
  const row = ctx.db.night_guest.identity.find(identity);
  return new Set(row !== null && nightServes(stageOf(row)) ? nightKeeperOf(registry, row.npcId)?.areas ?? [] : []);
}
/** Their time here has just run out, so nobody calls them a trespasser yet. */
export const wasJustServed = (ctx: Context, registry: ContentRegistry, identity: Identity, area: string): boolean => {
  const row = ctx.db.night_guest.identity.find(identity);
  return row !== null && !nightServes(stageOf(row)) && nightKeeperOf(registry, row.npcId)?.areas.includes(area) === true;
};
export function ownNightShopRows(ctx: Context) {
  const row = ctx.db.night_guest.identity.find(ctx.sender); return row === null ? [] : [{ npcId: row.npcId, stage: row.stage, dueTick: row.dueTick }];
}
