import { runtimeObjectDefinition } from './content/object-capabilities.js';
import type { ContentRegistry } from './content/registry.js';
import { parseHearthArchitectureState } from './hearth-architecture-state.js';
import type { HearthFurnitureRowReference } from './hearth-furniture-state.js';
import { runtimeHearthInteriorForSpace } from './hearth-interiors.js';
import { residencePlayableTile, type SpaceDefinition } from './spaces.js';

/** The tag of a thing that tells the time: on a ring for its wearer, on furniture for everyone in the room. */
export const TIME_TAG = 'utility.time';

interface Tile { readonly tileX: number; readonly tileY: number }
/** A room ends at its walls and at its openings: doorways and the short halls between two rooms. */
type RoomTile = 'floor' | 'opening' | null;
type RoomTiles = (tileX: number, tileY: number) => RoomTile;

const tileKey = (tileX: number, tileY: number) => `${tileX},${tileY}`;

/** A home: three square rooms joined by halls three tiles wide, and the walls and doorways its owner built in them. */
function residenceTiles(expansionRank: number | undefined, architectureJson: string | undefined): RoomTiles {
  const cells = architectureJson === undefined ? [] : parseHearthArchitectureState(architectureJson)?.cells ?? [];
  const partitions = new Map(cells.map(cell => [tileKey(cell.tileX, cell.tileY), cell.partition]));
  return (tileX, tileY) => {
    if (!residencePlayableTile(tileX, tileY, expansionRank)) return null;
    const partition = partitions.get(tileKey(tileX, tileY));
    if (partition === 'wall') return null;
    const hall = (tileX >= 13 && tileX <= 15) || (tileY >= 13 && tileY <= 15);
    return partition === 'doorway' || hall ? 'opening' : 'floor';
  };
}

/** A village house: its rooms are rectangles, and one that is at most two tiles wide or deep joins two others. */
function villageTiles(rooms: readonly (readonly [number, number, number, number])[]): RoomTiles {
  const opening = ([left, top, right, bottom]: readonly [number, number, number, number]) => Math.min(right - left, bottom - top) < 2;
  return (tileX, tileY) => {
    const here = rooms.filter(([left, top, right, bottom]) => tileX >= left && tileX <= right && tileY >= top && tileY <= bottom);
    return here.length === 0 ? null : here.every(opening) ? 'opening' : 'floor';
  };
}

/** Every tile one sees from `start` without leaving the room. In an opening one sees the rooms on both sides. */
function tilesOfRoom(tiles: RoomTiles, start: Tile): ReadonlySet<string> {
  const seen = new Set<string>(), queue: Tile[] = [];
  const visit = (tileX: number, tileY: number, from: RoomTile) => {
    const key = tileKey(tileX, tileY), here = tiles(tileX, tileY);
    if (here === null || seen.has(key)) return;
    seen.add(key);
    // Floor looks into an opening but not through it.
    if (from !== 'floor' || here === 'floor') queue.push({ tileX, tileY });
  };
  visit(start.tileX, start.tileY, null);
  for (let index = 0; index < queue.length; index += 1) {
    const { tileX, tileY } = queue[index]!, from = tiles(tileX, tileY);
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) visit(tileX + dx, tileY + dy, from);
  }
  return seen;
}

const tellsTime = (registry: ContentRegistry, row: HearthFurnitureRowReference): boolean =>
  runtimeObjectDefinition(registry, row)?.components.identity?.tags.includes(TIME_TAG) === true;

/** The clocks and rooms of a village house come from content alone, so they are worked out once per content. */
const villageClocks = new WeakMap<ContentRegistry, Map<number, { readonly tiles: RoomTiles; readonly clocks: readonly Tile[] }>>();
function villageClocksOf(registry: ContentRegistry, spaceId: number) {
  let known = villageClocks.get(registry);
  if (known === undefined) villageClocks.set(registry, known = new Map());
  let house = known.get(spaceId);
  if (house === undefined) {
    const interior = runtimeHearthInteriorForSpace(registry, spaceId);
    known.set(spaceId, house = {
      tiles: villageTiles(interior?.rooms ?? []),
      clocks: interior?.furniture.filter(item => tellsTime(registry, item)) ?? [],
    });
  }
  return house;
}

export type RoomClockSpace = Pick<SpaceDefinition, 'spaceId' | 'generator' | 'residenceExpansionRank' | 'residenceArchitectureJson'>;
export type RoomClockRow = HearthFurnitureRowReference & Tile & { readonly spaceId: number; readonly carriedBy?: unknown };

/** Whether somebody who stands at `at` has a clock in the same room. It then tells them time, date and season, as a
 * worn Watch does, whoever owns the house. */
export function roomHasClock(registry: ContentRegistry, space: RoomClockSpace, at: Tile, placeables: Iterable<RoomClockRow>): boolean {
  let tiles: RoomTiles, clocks: readonly Tile[];
  if (space.generator === 'village_interior') ({ tiles, clocks } = villageClocksOf(registry, space.spaceId));
  else if (space.generator === 'residence') {
    clocks = [...placeables].filter(row => row.spaceId === space.spaceId && row.carriedBy === undefined && tellsTime(registry, row));
    if (clocks.length === 0) return false;
    tiles = residenceTiles(space.residenceExpansionRank, space.residenceArchitectureJson);
  } else return false;
  if (clocks.length === 0) return false;
  const room = tilesOfRoom(tiles, at);
  // A clock hangs on the wall above the floor it belongs to.
  return clocks.some(({ tileX, tileY }) => room.has(tileKey(tileX, tiles(tileX, tileY) === null ? tileY + 1 : tileY)));
}
