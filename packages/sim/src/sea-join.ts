import type { ContentRegistry } from './content/registry.js';
import { TILE_SIZE_FIXED } from './state.js';

/**
 * Where the open sea of a land runs on in another space (wiki: Architecture/Large Lands): [the other space, the edge of the land it lies at, the line in
 * tiles of the land, and what is added to a tile of the land to find the same tile over there]. Both sides show the same open water round the line, and
 * whoever sails over it goes on in the other space. Only the land writes it down; the way back is read from the same row.
 */
export type SpaceSeaJoinDefinition = readonly [to: number, edge: SeaEdge, line: number, shiftX: number, shiftY: number];
export const SEA_EDGES = ['north', 'east', 'south', 'west'] as const;
export type SeaEdge = (typeof SEA_EDGES)[number];
/** One sails this far over the line before one is in the other space, in tiles, so that nobody who tacks along it goes to and fro. */
export const SEA_JOIN_SLACK_TILES = 2;
/** Round the line both sides must be open sea as far as anybody sees there, in tiles: the sight of 24 and the slack, and a little. */
export const SEA_JOIN_WATER_TILES = 28;

export interface SeaPlace { readonly spaceId: number; readonly x: number; readonly y: number }
interface Join { readonly from: number; readonly join: SpaceSeaJoinDefinition }
const joinsOf = new WeakMap<ContentRegistry['spaces'], readonly Join[]>();
export function seaJoins(registry: Pick<ContentRegistry, 'spaces'>): readonly Join[] {
  let joins = joinsOf.get(registry.spaces);
  if (joins === undefined) {
    joins = [...registry.spaces.values()].flatMap((space) => space.retired === true || space.seaJoin === undefined ? [] : [{ from: space.spaceId, join: space.seaJoin }]);
    joinsOf.set(registry.spaces, joins);
  }
  return joins;
}
/** How far beyond the line of its land a place is, in tiles: more than nothing is the other side's sea. */
const beyond = ([, edge, line]: SpaceSeaJoinDefinition, tileX: number, tileY: number): number =>
  edge === 'south' ? tileY - line : edge === 'north' ? line - tileY : edge === 'east' ? tileX - line : line - tileX;

/** The same water in the space it belongs to, for somebody who has sailed over a line; null everywhere else. */
export function seaCrossing(registry: Pick<ContentRegistry, 'spaces'>, at: SeaPlace): SeaPlace | null {
  for (const { from, join } of seaJoins(registry)) {
    const [to, , , shiftX, shiftY] = join, out = at.spaceId === from;
    if (!out && at.spaceId !== to) continue;
    const landX = at.x - (out ? 0 : shiftX * TILE_SIZE_FIXED), landY = at.y - (out ? 0 : shiftY * TILE_SIZE_FIXED);
    const over = beyond(join, landX / TILE_SIZE_FIXED, landY / TILE_SIZE_FIXED);
    if (out ? over < SEA_JOIN_SLACK_TILES : over > -SEA_JOIN_SLACK_TILES) continue;
    const next = out ? { spaceId: to, x: at.x + shiftX * TILE_SIZE_FIXED, y: at.y + shiftY * TILE_SIZE_FIXED } : { spaceId: from, x: landX, y: landY };
    const size = [...registry.spaces.values()].find((space) => space.spaceId === next.spaceId && space.retired !== true)?.sizeTiles ?? 0;
    // Beside the shorter of the two there is no water to go on in.
    if (next.x < 0 || next.y < 0 || next.x >= size * TILE_SIZE_FIXED || next.y >= size * TILE_SIZE_FIXED) continue;
    return next;
  }
  return null;
}

/** Whether going from the one space to the other is sailing over a line of the sea, so that nothing should blink. */
export const sailsBetween = (registry: Pick<ContentRegistry, 'spaces'>, from: number, to: number): boolean =>
  seaJoins(registry).some((entry) => (entry.from === from && entry.join[0] === to) || (entry.from === to && entry.join[0] === from));
