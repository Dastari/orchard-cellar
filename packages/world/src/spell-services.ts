import { plantAt, TILE_SIZE_FIXED as T, type HidingPlaceSource } from '@orchard/sim';
import type { Point } from '@orchard/sim/pixel-magic';
import type { WorldReducerContext as Context } from './index.js';
import { chunkAt } from './world-rules.js';

/** What spells do to things that lie or grow about. Loose goods change their place, never their owner or their number. */
type Player = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
/** Moves loose goods near a point to the feet of a player, the nearest first, and says how many there are. What was
 * found for somebody else a moment ago stays, and so does
 * what `mayTake` keeps back: where the caster has nothing to say, behind a wall or a cliff. Goods fly over water. */
export function drawGoods(ctx: Context, player: Player, at: Point, reach: number, most: number, apply: boolean, tick: bigint, mayTake: (goods: Point) => boolean): number {
  const found: NonNullable<ReturnType<Context['db']['world_item']['id']['find']>>[] = [];
  for (let x = chunkAt(at.x - reach); x <= chunkAt(at.x + reach); x += 1) for (let y = chunkAt(at.y - reach); y <= chunkAt(at.y + reach); y += 1) {
    for (const row of ctx.db.world_item.by_chunk.filter([player.spaceId, x, y])) {
      const others = row.reservedFor !== undefined && row.reservedUntilTick > tick && !row.reservedFor.isEqual(player.identity);
      // What lies at their feet already needs no spell.
      const here = Math.hypot(row.x - player.x, row.y - player.y) < T * .75;
      if (!others && !here && Math.hypot(row.x - at.x, row.y - at.y) <= reach && mayTake(row)) found.push(row);
    }
  }
  const near = found.sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y) || (a.id < b.id ? -1 : 1)).slice(0, most);
  if (apply) for (const row of near) ctx.db.world_item.id.update({ ...row, x: player.x, y: player.y, deck: player.deck, chunkX: chunkAt(player.x), chunkY: chunkAt(player.y) });
  return near.length;
}
/** Whether tall grass stands on a tile of the island. */
export const tallGrassOn = (map: HidingPlaceSource, tileX: number, tileY: number): boolean =>
  [.5, .95].some(part => plantAt(map, { x: (tileX + .5) * T, y: Math.floor((tileY + part) * T) }) === 'tall_grass');
