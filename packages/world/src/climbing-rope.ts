import { SenderError, table, t } from 'spacetimedb/server';
import {
  checkSpaceLandAction, climbTile, CLIMBING_ROPE_ITEM, deckRope, deckRopeRefusal, findRopePlace, reachesRope, ropeAhead, ropeFoot, ropesAtOnce,
  TILE_SIZE_FIXED, type ClimbDirection, type CollisionMap, type ContentRegistry, type Standing, type Vec2Fixed,
} from '@orchard/sim';
import { chunkAt } from './world-rules.js';
import type { WorldReducerContext as Context } from './index.js';

/**
 * Climbing ropes that hang on a wall. Design: wiki `Roadmap/Fewer Stairs on the Main Island`; the rules of the place are in the simulation.
 * A rope belongs to whoever hung it and stays until they take it back. Everybody sees it and may climb it. It is no part of the map: if the wall
 * under it changes, nobody can climb there any more, and the next one its owner hangs brings it back.
 */
export const climbing_rope = table(
  {
    name: 'climbing_rope', public: true,
    indexes: [
      { accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] },
      { accessor: 'by_owner', algorithm: 'btree', columns: ['owner'] },
      { accessor: 'by_place', algorithm: 'btree', columns: ['spaceId', 'tileX', 'tileY'] },
    ],
  },
  {
    id: t.u64().primaryKey().autoInc(), owner: t.identity(), spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(),
    /** The last tile on top of the wall, where the hook is. */ tileX: t.i16(), tileY: t.i16(),
    /** The way one climbs up it: up, down, left or right on the map. */ direction: t.string(), steps: t.u8(),
    hungTick: t.u64(),
  },
);

/** What the world lends to this file. */
export interface RopeServices {
  /** Optional content registry for the land rules table; defaults to today's rules when omitted. */
  readonly registry?: (ctx: Context) => ContentRegistry;
  /** Refuses whoever may not change anything now. */ readonly requireReady: (ctx: Context, position: Position) => void;
  readonly busyHands: (ctx: Context) => boolean;
  readonly collision: (ctx: Context, spaceId: number) => CollisionMap;
  readonly climberRank: (ctx: Context) => number;
  /** How many steps up they throw. */ readonly throwSteps: (ctx: Context) => number;
  /** Takes one out of the bag, or refuses. */ readonly take: (ctx: Context, itemKind: string) => void;
  /** Puts one in, or says that there is no room. */ readonly give: (ctx: Context, itemKind: string) => boolean;
  /** Puts one in, or keeps it until there is room. */ readonly keep: (ctx: Context, itemKind: string) => void;
}
type Position = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
type Db = Pick<Context['db'], 'climbing_rope'>;

function ready(ctx: Context, services: RopeServices): Position {
  const position = ctx.db.player_position.identity.find(ctx.sender);
  if (position === null) throw new SenderError('player_not_ready');
  const decision = checkSpaceLandAction(services.registry?.(ctx), {
    spaceId: position.spaceId,
    role: 'visitor',
    action: 'hang_rope',
  });
  if (!decision.allowed) throw new SenderError(decision.code);
  services.requireReady(ctx, position);
  if (services.busyHands(ctx)) throw new SenderError('hands_occupied');
  return position;
}

/** Hangs a rope where the player stands and looks. The world finds the wall itself. `thrown` says that the hook flew up from the foot of it. */
export function hangRope(ctx: Context, services: RopeServices): { readonly position: Position; readonly thrown: boolean } {
  const position = ready(ctx, services), map = services.collision(ctx, position.spaceId), place = findRopePlace(position, position.facing, map, services.throwSteps(ctx));
  if (place === null) throw new SenderError(deckRopeRefusal(position, position.facing, map) === 'ground' ? 'rope_no_landing' : 'rope_no_wall');
  const { tileX, tileY, direction, steps } = place;
  for (const rope of ctx.db.climbing_rope.by_place.filter([position.spaceId, tileX, tileY])) if (rope.direction === direction) throw new SenderError('rope_hangs_here');
  services.take(ctx, CLIMBING_ROPE_ITEM);
  const own = [...ctx.db.climbing_rope.by_owner.filter(ctx.sender)].sort((a, b) => a.id < b.id ? -1 : 1);
  // The new one needs a place among them.
  for (const oldest of own.slice(0, Math.max(0, own.length + 1 - ropesAtOnce(services.climberRank(ctx))))) {
    ctx.db.climbing_rope.id.delete(oldest.id);
    services.keep(ctx, CLIMBING_ROPE_ITEM);
  }
  ctx.db.climbing_rope.insert({ id: 0n, owner: ctx.sender, spaceId: position.spaceId, chunkX: chunkAt(tileX * TILE_SIZE_FIXED), chunkY: chunkAt(tileY * TILE_SIZE_FIXED),
    tileX, tileY, direction, steps, hungTick: ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n });
  const foot = ropeFoot(place), [standsX, standsY] = climbTile(position);
  return { position, thrown: standsX === foot.tileX && standsY === foot.tileY };
}

/** Takes a rope of one's own back, from the top or from the foot. */
export function takeRope(ctx: Context, services: RopeServices, id: bigint): void {
  const position = ready(ctx, services), rope = ctx.db.climbing_rope.id.find(id);
  if (rope === null) throw new SenderError('rope_gone');
  if (!rope.owner.isEqual(ctx.sender)) throw new SenderError('rope_of_somebody_else');
  if (rope.spaceId !== position.spaceId || !reachesRope(position, { ...rope, direction: rope.direction as ClimbDirection })) throw new SenderError('out_of_range');
  if (!services.give(ctx, CLIMBING_ROPE_ITEM)) throw new SenderError('inventory_full');
  ctx.db.climbing_rope.id.delete(id);
}

/** How high the rope reaches that hangs before somebody who pushes against a wall; 0 without one. Anybody's rope will do. */
export function ropeSteps(db: Db, spaceId: number, from: Vec2Fixed, direction: ClimbDirection): number {
  const { tileX, tileY } = ropeAhead(from, direction);
  let steps = 0;
  for (const rope of db.climbing_rope.by_place.filter([spaceId, tileX, tileY])) if (rope.direction === direction) steps = Math.max(steps, rope.steps);
  return steps;
}

/** Where the rope over the edge of a deck ahead leads to, up or down, or null when none hangs there. It has to reach all the way. */
export function deckRopeWay(db: Db, spaceId: number, from: Standing, direction: string, map: CollisionMap): Standing | null {
  const edge = deckRope(from, direction, map);
  if (edge === null || typeof edge === 'string') return null;
  const { tileX, tileY, direction: climbs, steps } = edge.place;
  for (const rope of db.climbing_rope.by_place.filter([spaceId, tileX, tileY])) if (rope.direction === climbs && rope.steps >= steps) return edge.to;
  return null;
}

/** The climb up the rope somebody stands at the foot of. Below a deck the way ahead is open, so a push alone does not say that they want up. */
export function deckRopeUp(ctx: Context, services: RopeServices, id: bigint): { readonly position: Position; readonly to: Standing; readonly direction: ClimbDirection } {
  const position = ready(ctx, services), rope = ctx.db.climbing_rope.id.find(id);
  if (rope === null) throw new SenderError('rope_gone');
  const direction = rope.direction as ClimbDirection, edge = deckRope(position, direction, services.collision(ctx, position.spaceId));
  if (edge === null || typeof edge === 'string' || rope.spaceId !== position.spaceId || edge.to.deck !== true || edge.place.tileX !== rope.tileX || edge.place.tileY !== rope.tileY || edge.place.steps > rope.steps) throw new SenderError('out_of_range');
  return { position, to: edge.to, direction };
}
