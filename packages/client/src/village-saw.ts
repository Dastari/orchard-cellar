import { TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';
import { isSawPart, isUnattendedMachine, VILLAGE_SAW } from '@orchard/engine/village-saw';

interface Worker { readonly spaceId: number; readonly x: number; readonly y: number; readonly moving: boolean; readonly wanderDirection: string }
interface SawView { readonly content: { readonly registry: ContentRegistry }; readonly npcs: { get(id: bigint): Worker | undefined } }

const known = new WeakMap<ContentRegistry, readonly bigint[]>();
/** Everybody whose place of work is at the saw. */
export function sawyers(registry: ContentRegistry): readonly bigint[] {
  let ids = known.get(registry);
  if (ids === undefined) {
    const { spaceId, tileX, tileY } = VILLAGE_SAW.workplace;
    ids = [...registry.npcs.values()].filter(({ home, retired }) => retired !== true && home.spaceId === spaceId && home.tileX === tileX && home.tileY === tileY).map(({ runtimeId }) => BigInt(runtimeId));
    known.set(registry, ids);
  }
  return ids;
}
const tile = (at: number): number => Math.floor(at / TILE_SIZE_FIXED);
/** The world says `working` only of somebody who stands at a place of work within its hours. It can be another one than their own: whoever lives
 * in a shop takes the counter while its keeper has a break. So they must also stand at the saw. */
export const sawRuns = ({ content, npcs }: SawView): boolean => sawyers(content.registry).some(id => {
  const worker = npcs.get(id), { spaceId, tileX, tileY } = VILLAGE_SAW.workplace;
  return worker !== undefined && !worker.moving && worker.wanderDirection === 'working' && worker.spaceId === spaceId && tile(worker.x) === tileX && tile(worker.y) === tileY;
});

/** For the pieces of the map in one frame. Only a piece of the sawmill that is in sight asks after the worker. */
export const standsStill = (view: SawView) => (assetName: string, tileX: number, tileY: number): boolean =>
  isUnattendedMachine(assetName, tileX, tileY) || (isSawPart(assetName, tileX, tileY) && !sawRuns(view));
