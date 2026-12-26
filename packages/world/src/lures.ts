import { SenderError, table, t } from 'spacetimedb/server';
import { AUTHORITY_HZ, directionFromAim, LURE_REMEMBERED_TICKS, lureFlightTicks, lureLanding, lureTurn, runtimeSpaceDefinition, TILE_SIZE_FIXED, type CollisionMap, type ContentRegistry, type Vec2Fixed } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import { makeLureNoise, makeNoise } from './noises.js';
import { chunkAt } from './world-rules.js';

/**
 * Pebbles in the air, and those that lie where they fell. Design: wiki `Roadmap/Stealth and Thievery/Noise and Force`, section 2. Everybody near by
 * sees them fly, through `near_lures`; the table itself is for the world alone. A row stays for a minute after it landed, because whoever hears a second one at the same spot is no longer so easily drawn.
 */
export const thrown_lure = table({
  name: 'thrown_lure',
  indexes: [{ accessor: 'by_owner', algorithm: 'btree', columns: ['owner'] }, { accessor: 'by_landing', algorithm: 'btree', columns: ['landsTick'] }, { accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }],
}, {
  id: t.u64().primaryKey().autoInc(), owner: t.identity(), item: t.string(), spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(),
  fromX: t.i32(), fromY: t.i32(), x: t.i32(), y: t.i32(), deck: t.bool(), thrownTick: t.u64(), landsTick: t.u64(),
});
/** A pebble as somebody near by sees it. `own`: they threw it themselves. */
export const nearLureRow = t.object('NearLure', { id: t.u64(), own: t.bool(), item: t.string(), spaceId: t.u16(), fromX: t.i32(), fromY: t.i32(), x: t.i32(), y: t.i32(), deck: t.bool(), thrownTick: t.u64(), landsTick: t.u64() });
/** As far as one sees on the open land, from where one stands to where it lands. */
export const LURE_SEEN_TILES = 24;
export function nearLureRows({ db, sender }: Pick<Context, 'db' | 'sender'>) {
  const from = db.player_position.identity.find(sender);
  if (from === null) return [];
  return [...db.thrown_lure.by_space.filter(from.spaceId)].filter(({ x, y }) => (x - from.x) ** 2 + (y - from.y) ** 2 <= (LURE_SEEN_TILES * TILE_SIZE_FIXED) ** 2)
    .map(({ id, owner, item, spaceId, fromX, fromY, x, y, deck, thrownTick, landsTick }) => ({ id, own: owner.toHexString() === sender.toHexString(), item, spaceId, fromX, fromY, x, y, deck, thrownTick, landsTick }));
}
type Position = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
/** What the world lends to this file. */
export interface LureServices {
  readonly registry: (ctx: Context) => ContentRegistry;
  /** Refuses whoever may not act now. */ readonly requireReady: (ctx: Context, position: Position) => void;
  /** Public rooms have no land owner. Only the ordinary readiness and mount checks apply. */
  readonly requireRoomReady: (ctx: Context, position: Position) => void;
  readonly busyHands: (ctx: Context) => boolean;
  readonly collision: (ctx: Context, spaceId: number) => CollisionMap;
  /** The kind of thing in the hand. */ readonly held: (ctx: Context) => string;
  /** Takes one out of the bag, or refuses. */ readonly take: (ctx: Context, itemKind: string) => void;
}

/** Throws what is in the hand towards a place. The world decides where it lands. */
export function throwLure(ctx: Context, services: LureServices, aim: Vec2Fixed): void {
  const position = ctx.db.player_position.identity.find(ctx.sender);
  if (position === null) throw new SenderError('player_not_ready');
  const registry = services.registry(ctx);
  if (runtimeSpaceDefinition(registry, position.spaceId)?.generator === 'room_plan') services.requireRoomReady(ctx, position);
  else services.requireReady(ctx, position);
  if (services.busyHands(ctx)) throw new SenderError('hands_occupied');
  const item = services.held(ctx), lure = registry.items.get(`item:${item}`)?.lure, tick = ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;
  if (lure === undefined) throw new SenderError('lure_not_in_hand');
  for (const last of ctx.db.thrown_lure.by_owner.filter(ctx.sender)) if (tick < last.thrownTick + BigInt(lure.waitTicks)) throw new SenderError('lure_too_soon');
  const to = lureLanding(position, aim, lure, services.collision(ctx, position.spaceId));
  if (to === null) throw new SenderError('lure_no_room');
  services.take(ctx, item);
  const { spaceId, x: fromX, y: fromY, deck } = position;
  ctx.db.thrown_lure.insert({ id: 0n, owner: ctx.sender, item, spaceId, chunkX: chunkAt(to.x), chunkY: chunkAt(to.y), fromX, fromY, x: to.x, y: to.y, deck, thrownTick: tick, landsTick: tick + BigInt(lureFlightTicks(position, to)) });
  // Everybody sees the arm, and it makes next to no noise.
  ctx.db.player_position.identity.update({ ...position, facing: directionFromAim(to.x - fromX, to.y - fromY) ?? position.facing, actionKind: 'drop', actionStartedTick: tick });
  makeNoise(ctx.db, ctx.sender, position, 'take', tick);
}

type Db = Pick<Context['db'], 'thrown_lure' | 'world_noise'>;
/** What lands in this tick clacks. Once a second those are forgotten that landed more than a minute ago. */
export function landLures(db: Db, registry: ContentRegistry, tick: bigint): void {
  for (const one of [...db.thrown_lure.by_landing.filter(tick)]) {
    const noiseTiles = registry.items.get(`item:${one.item}`)?.lure?.noiseTiles ?? 0, { owner: maker, spaceId, x, y, fromX, fromY } = one;
    makeLureNoise(db, { maker, spaceId, x, y, reach: noiseTiles * TILE_SIZE_FIXED, fromX, fromY }, lureTurn(one, tick, db.thrown_lure.by_space.filter(spaceId)), tick);
  }
  if (tick % BigInt(AUTHORITY_HZ) === 0n) for (const one of [...db.thrown_lure.iter()]) if (tick > one.landsTick + BigInt(LURE_REMEMBERED_TICKS)) db.thrown_lure.id.delete(one.id);
}
