import type { ContentRegistry } from '@orchard/sim';
import { FARM_PLOT, type FarmPlotPlace } from '@orchard/sim/farm-land-plots';
import { farmShift } from '@orchard/sim/farm-site';
import { decodeFarmSnapshot } from '@orchard/sim/farm-snapshot';
import { FARM_BLOCK } from '@orchard/sim/farm-land';
import { isFarmStairClimb, isFarmStairKind, type FarmStair } from '@orchard/sim/farm-stairs';
import { FARM_SPACE_FIRST_TILE as FIRST, FARM_SPACE_SIZE_TILES as SPACE } from '@orchard/sim/spaces';
import { loadGeneratedAsset, type LoadedAsset } from '@orchard/ui';
import { seenResource, type FarmNextStairs } from './farm-land-space.js';
import type { FarmLayoutRow } from './farm-miniature.js';
import { FARM_TENT_ASSET, farmMiniaturePlan, type FarmPiece } from './farm-miniature-plan.js';
import { farmPlotTargets, type FarmPlotHome } from './farm-plot.js';
import type { RenderWorldResource } from './gameplay-painter-inputs.js';

/**
 * The farms next door as one sees them from a farm on the land of the island (wiki: Roadmap/Farms From the Land): what stands there, at full size and at its
 * place, from the public layout that the small pictures use too. Nobody is seen there, nothing moves, and nothing can be touched.
 */
export interface FarmNeighbours {
  readonly key: string;
  /** Buildings, crops, fences and machines on tiles of the space the player is in. */
  readonly pieces: readonly FarmPiece[];
  readonly soil: readonly { readonly tileX: number; readonly tileY: number; readonly watered: false }[];
  readonly resources: readonly RenderWorldResource[];
  /** Stairs their owners built, in tiles of their own space. */
  readonly stairs: readonly FarmNextStairs[];
  readonly lamps: readonly { readonly tileX: number; readonly tileY: number }[];
  /** Whether a tile lies on a farm whose layout is known. What the map has there is on that farm now, or gone. */
  readonly holds: (tileX: number, tileY: number) => boolean;
}
export const NO_FARM_NEIGHBOURS: FarmNeighbours = { key: '', pieces: [], soil: [], resources: [], lamps: [], stairs: [], holds: () => false };
const SIDE = FARM_PLOT * FARM_BLOCK;

export function farmNeighbours(spaceId: number, plot: FarmPlotPlace, homes: Iterable<FarmPlotHome>, layoutOf: (spaceId: number) => FarmLayoutRow | undefined, registry: ContentRegistry, known: FarmNeighbours = NO_FARM_NEIGHBOURS): FarmNeighbours {
  const shift = farmShift(plot), next = farmPlotTargets(homes).filter(home => home.spaceId !== spaceId).map(home => ({ ...home, x: home.plot.tileX * FARM_BLOCK - shift.x, y: home.plot.tileY * FARM_BLOCK - shift.y, row: layoutOf(home.spaceId) }))
    .filter(({ x, y }) => x < SPACE && y < SPACE && x + SIDE > 0 && y + SIDE > 0).sort((a, b) => a.spaceId - b.spaceId);
  if (next.length === 0) return NO_FARM_NEIGHBOURS;
  const key = `${spaceId}:${registry.contentHash}:${next.map(({ spaceId: id, x, y, house, row }) => `${id},${x},${y},${house.x},${house.y},${row?.revision ?? 'none'}`).join(';')}`;
  if (key === known.key) return known;
  const pieces: FarmPiece[] = [], soil: { tileX: number; tileY: number; watered: false }[] = [], resources: RenderWorldResource[] = [], lamps: { tileX: number; tileY: number }[] = [], stairs: FarmNextStairs[] = [];
  const seen = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < SPACE && y < SPACE;
  for (const { x, y, house, plot: place, row } of next) {
    // The trees and stones are drawn as all others beyond the line, with their shadows and in the colours of the season.
    const entries = (row?.layout ?? '').split(';'), wild = entries.filter(entry => entry.startsWith('resource:')), plan = farmMiniaturePlan(entries.filter(entry => !entry.startsWith('resource:')).join(';'), registry, house)!;
    const built = decodeFarmSnapshot(entries.filter(entry => entry.startsWith('stair:')).join(';')).flatMap(({ look, x: tileX, y: tileY }): FarmStair[] => {
      const [kind = '', climb = ''] = look.slice('stair:'.length).split('/');
      return isFarmStairKind(kind) && isFarmStairClimb(climb) ? [{ kind, climb, tileX: tileX + FIRST, tileY: tileY + FIRST }] : [];
    });
    if (built.length > 0) stairs.push({ plot: place, stairs: built });
    for (const piece of plan.pieces) {
      // In the small picture the house stands one tile further up.
      const at = { x: piece.x + x, y: piece.y + y + (piece.asset === FARM_TENT_ASSET ? 1 : 0) };
      if (seen(at.x, at.y)) pieces.push({ ...piece, ...at });
    }
    for (const at of plan.soil) { const tileX = at % SIDE + x, tileY = Math.floor(at / SIDE) + y; if (seen(tileX, tileY)) soil.push({ tileX, tileY, watered: false }); }
    for (const lamp of plan.lights) if (seen(lamp.x + x, lamp.y + y)) lamps.push({ tileX: lamp.x + x, tileY: lamp.y + y });
    for (const thing of decodeFarmSnapshot(wild.join(';'))) {
      const [kind = '', state = ''] = thing.look.slice('resource:'.length).split('/'), tileX = thing.x + x, tileY = thing.y + y;
      const resource = seen(tileX, tileY) ? seenResource(spaceId, kind, tileX, tileY, state.endsWith('small') ? 1 : state.endsWith('medium') ? 2 : 3, registry, state.startsWith('depleted')) : null;
      if (resource !== null) resources.push(resource);
    }
  }
  const told = next.filter(({ row }) => row !== undefined);
  return { key, pieces, soil, resources, lamps, stairs, holds: (tileX, tileY) => told.some(({ x, y }) => tileX >= x && tileY >= y && tileX < x + SIDE && tileY < y + SIDE) };
}

/** The drawings of the farms next door. A drawing is asked for when it is first seen; until it is there nothing stands in its place. */
export class FarmNeighbourArt {
  readonly #assets = new Map<string, LoadedAsset | null>();
  constructor(private readonly load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset) {}
  of(name: string): LoadedAsset | null {
    const known = this.#assets.get(name);
    if (known !== undefined) return known;
    this.#assets.set(name, null);
    this.load(name).then(asset => { if (asset.assetId !== 0) this.#assets.set(name, asset); }, () => undefined);
    return null;
  }
}
/** Where a drawing goes so that its own point stands in the middle of the tile's foot line, as it does on the farm itself. */
export function farmPiecePlace({ x, y, anchor }: FarmPiece, asset: Pick<LoadedAsset, 'anchor'>): { readonly x: number; readonly y: number } {
  const footX = x * 16 + 8, footY = (y + 1) * 16;
  return anchor === undefined ? { x: footX, y: footY } : { x: footX + asset.anchor[0] - anchor[0], y: footY + asset.anchor[1] - anchor[1] };
}
