import { SenderError, table, t } from 'spacetimedb/server';
import { isSpyglass, isSpyglassWay, refuseSpyglass, runtimeItemDefinition, runtimeNpcMount, SPYGLASS, spyglassFacing, terrainPlaneAtPosition, TOPSIDE_SPACE_ID } from '@orchard/sim';
import type { TravelServices, WorldReducerContext as Context } from './index.js';
import { inScene } from './quest-scene.js';

/**
 * Looking through a spyglass (wiki Decisions/UI-D6, Roadmap/Instruments). The world checks the item and the place and
 * keeps one row for as long as somebody looks. The row is what lets the client ask for the far piece of the world, and
 * what others see of it. Looking away is never refused.
 */
export const spyglass_look = table(
  { name: 'spyglass_look', public: true, indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }, { accessor: 'by_chunk', algorithm: 'btree', columns: ['spaceId', 'chunkX', 'chunkY'] }] },
  {
    identity: t.identity().primaryKey(), spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(),
    /** Where one of the sixteen ways leads, 0 is north, then clockwise. */ way: t.u8(),
    /** A ship carries the looker along; on land any step lowers the glass. */ aboard: t.bool(), x: t.i32(), y: t.i32(),
    start: t.u64(), turned: t.u64(),
  },
);

type Identity = Context['sender'];
type Look = NonNullable<ReturnType<Context['db']['spyglass_look']['identity']['find']>>;
type Position = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
/** How often the bag is searched for the glass, in ticks. */
const BAG_TICKS = 20n;

const aboardShip = (ctx: Context, s: TravelServices, identity: Identity): boolean => {
  const mount = s.mountedNpcFor(ctx, identity); return mount !== null && runtimeNpcMount(s.contentRegistry(ctx), mount)?.adapter === 'boat';
};
const carriesGlass = (ctx: Context, s: TravelServices, identity: Identity): boolean =>
  s.hotbarAndBackpackCells(ctx, identity).some(({ itemKind, quantity }) => quantity > 0 && isSpyglass(runtimeItemDefinition(s.contentRegistry(ctx), itemKind)));

/** Why both hands and both eyes are not free, or null. */
function refuseHands(ctx: Context, s: TravelServices, p: Position, aboard: boolean, tick: bigint): string | null {
  const id = p.identity;
  if (ctx.db.player_public.identity.find(id)?.online !== true) return 'You are away';
  if (s.advancePlayerStats(ctx, id, tick).healthCenti <= 0) return 'You are knocked out';
  if (!aboard && s.mountedNpcFor(ctx, id) !== null) return 'Dismount first';
  if (inScene(ctx, id)) return 'Not now';
  if (s.handsOccupiedFor(ctx, id)) return 'Put down what you carry';
  if (!aboard && (p.moving || (p.jumpUntilTick ?? 0n) > tick)) return 'Stand still';
  if (ctx.db.player_seat.identity.find(id) !== null || ctx.db.rail_rider.identity.find(id) !== null) return 'Stand up first';
  if (s.tradeForPlayer(ctx, id) !== null) return 'Finish the trade first';
  if (ctx.db.bow_charge.identity.find(id) !== null || ctx.db.fishing_cast.identity.find(id) !== null) return 'Your hands are not free';
  return null;
}

/** The body turns with the glass; aboard, the ship says how one stands. */
function face(ctx: Context, p: Position, way: number): void {
  const facing = spyglassFacing(way);
  if (p.facing !== facing) ctx.db.player_position.identity.update({ ...p, facing });
}
/** Raises the glass, or turns it when it is up already. A turn that comes too soon is left out; the client asks again. */
export function lookThroughGlass(ctx: Context, s: TravelServices, way: number): void {
  if (!isSpyglassWay(way)) throw new SenderError('invalid_spyglass_way');
  const p = ctx.db.player_position.identity.find(ctx.sender), tick = ctx.db.world_clock.id.find(0)?.authorityTick;
  if (p === null || tick === undefined) throw new SenderError('player_not_ready');
  const look = ctx.db.spyglass_look.identity.find(ctx.sender);
  if (look !== null) {
    if (look.way === way || tick < look.turned + BigInt(SPYGLASS.turnTicks)) return;
    ctx.db.spyglass_look.identity.update({ ...look, way, turned: tick });
    if (!look.aboard) face(ctx, p, way);
    return;
  }
  if (!carriesGlass(ctx, s, ctx.sender)) throw new SenderError('You carry no spyglass');
  const aboard = aboardShip(ctx, s, ctx.sender), outside = p.spaceId === TOPSIDE_SPACE_ID;
  const refused = refuseSpyglass({ outside, aboard, height: outside && !aboard ? terrainPlaneAtPosition(p, s.collisionForSpace(ctx, p.spaceId)) : 0 })
    ?? refuseHands(ctx, s, p, aboard, tick);
  if (refused !== null) throw new SenderError(refused);
  ctx.db.spyglass_look.insert({ identity: ctx.sender, spaceId: p.spaceId, chunkX: p.chunkX, chunkY: p.chunkY, way, aboard, x: p.x, y: p.y, start: tick, turned: tick });
  if (!aboard) face(ctx, p, way);
}
export function lowerGlass(ctx: Pick<Context, 'db'>, identity: Identity): void { ctx.db.spyglass_look.identity.delete(identity); }
/** Whoever looks far away from a ship has no eye and no hand for the helm. */
export const steersBlind = (db: Pick<Context['db'], 'spyglass_look'>, identity: Identity): boolean => db.spyglass_look.identity.find(identity)?.aboard === true;

function lowered(ctx: Context, s: TravelServices, look: Look, p: Position, tick: bigint): boolean {
  if (p.spaceId !== look.spaceId || !look.aboard && (p.x !== look.x || p.y !== look.y)) return true;
  if ((ctx.db.player_travel.identity.find(look.identity)?.fightTick ?? 0n) > look.start) return true;
  if (look.aboard !== aboardShip(ctx, s, look.identity) || refuseHands(ctx, s, p, look.aboard, tick) !== null) return true;
  return (tick - look.start) % BAG_TICKS === 0n && !carriesGlass(ctx, s, look.identity);
}
/** Lowers the glass of whoever walks, is hit, goes ashore or has their hands full. */
export function stepSpyglasses(ctx: Context, s: TravelServices, tick: bigint): void {
  for (const look of [...ctx.db.spyglass_look.iter()]) {
    const p = ctx.db.player_position.identity.find(look.identity);
    if (p === null || lowered(ctx, s, look, p, tick)) { ctx.db.spyglass_look.identity.delete(look.identity); continue; }
    if (p.chunkX !== look.chunkX || p.chunkY !== look.chunkY) ctx.db.spyglass_look.identity.update({ ...look, chunkX: p.chunkX, chunkY: p.chunkY });
  }
}
