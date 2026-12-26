import { rooms } from './shore-rooms.js';
import type { WorldChunkManifest } from '@orchard/sim/world-chunk';
import { ChunkShadowLoader } from '../../packages/client/src/chunk-shadow-loader.js';
import { positionCollides, type CollisionMap } from '@orchard/sim';
import { route, same, site } from '../../packages/world/src/resident-route.js';
import { areas } from './crossing.js';
import { thresholds } from './shore-places.js';
import { shorePeople } from './shore-rounds.js';

/** After painting, trees and dynamic resources can still obstruct an otherwise
 * good road. Check every leg, including the walk home across midnight. */
export function checkShore(ground: CollisionMap): void {
  const spot = (x: number, y: number) => {
    const at = site(1, x, y);
    if (positionCollides(at, ground)) throw Error(`Blocked shore stop ${x},${y}`);
    return at;
  };
  for (const [x, y] of thresholds) spot(x, y);
  for (const { out } of areas) spot(out.tileX, out.tileY);
  // Neither the barn nor the mooring has a resident whose rounds test the approach.
  for (const [x, y, yardX, yardY] of [[744, 868, 751, 869], [425, 873, 433, 878], [426, 873, 433, 878]] as const) {
    if (!route(ground, spot(yardX, yardY), spot(x, y)).length) throw Error(`No walk to shore stop ${x},${y}`);
  }
  for (const person of shorePeople) {
    const stops = person.rounds.flatMap((round) => {
      if (round.spaceId === undefined) return round.stops.map((stop) => spot(stop.tileX, stop.tileY));
      const exit = rooms.find((room) => room.spaceId === round.spaceId)!.portals[1]!;
      return [spot(person.home.tileX, person.home.tileY), spot(exit.toTileX, exit.toTileY)];
    });
    for (const [index, start] of stops.entries()) {
      const target = stops[(index + 1) % stops.length]!;
      if (!same(start, target) && !route(ground, start, target).length) {
        throw Error(`No path after shift ${index + 1} for ${person.id}`);
      }
    }
  }
}

/** Every possible three-by-three view plus the loader's one-square margin.
 * A legal bundle can still be too dense to open a single yard. */
export function checkShoreWindows(manifest: WorldChunkManifest): void {
  const { store } = new ChunkShadowLoader(manifest, async () => {
    throw Error('Expected pin check only');
  });
  const side = manifest.chunkSize;
  for (const { cx, cy } of manifest.chunks) {
    store.pinView((cx - 1) * side, (cy - 1) * side, (cx + 2) * side - 1, (cy + 2) * side - 1);
  }
}
