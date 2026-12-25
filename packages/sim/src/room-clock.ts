import { runtimeObjectDefinition } from './content/object-capabilities.js';
import type { ContentRegistry } from './content/registry.js';
import { parseHearthArchitectureState } from './hearth-architecture-state.js';
import type { HearthFurnitureRowReference } from './hearth-furniture-state.js';
import { hearthInteriorForSpace } from './hearth-interiors.js';
import { roomPlanForSpace } from './room-plan-space.js';
import { roomShapeDistance, type RoomPlan } from './room-plan.js';
import { residencePlayableTile, type SpaceDefinition } from './spaces.js';

/** The tag of a thing that tells the time: on a ring for its wearer, on furniture for everyone in the room. */
export const TIME_TAG = 'utility.time';
/** The tag of a thing on the wall that shows tomorrow's weather to everyone in the room. */
export const FORECAST_TAG = 'utility.forecast';
type RoomInstrument = typeof TIME_TAG | typeof FORECAST_TAG;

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

/** Rooms drawn from a floor plan: a tile belongs to the room its middle lies in, and the ways between two rooms join them. */
function planTiles(plan: RoomPlan): RoomTiles {
  return (tileX, tileY) => {
    const x = tileX * 16 + 8, y = tileY * 16 + 8;
    if (plan.rooms.some(({ shapes }) => shapes.some(shape => roomShapeDistance(shape, x, y) <= 0))) return 'floor';
    return plan.doors.some(({ bounds }) => roomShapeDistance(bounds, x, y) <= 0) ? 'opening' : null;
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

const isInstrument = (registry: ContentRegistry, row: HearthFurnitureRowReference, tag: RoomInstrument): boolean =>
  runtimeObjectDefinition(registry, row)?.components.identity?.tags.includes(tag) === true;

/** The instruments and rooms of a village house or a floor plan come from content alone, so they are worked out once per content. */
const villageHouses = new WeakMap<ContentRegistry, Map<string, { readonly tiles: RoomTiles; readonly instruments: readonly Tile[] }>>();
function villageHouse(registry: ContentRegistry, spaceId: number, tag: RoomInstrument) {
  let known = villageHouses.get(registry);
  if (known === undefined) villageHouses.set(registry, known = new Map());
  const key = `${tag}:${spaceId}`;
  let house = known.get(key);
  if (house === undefined) {
    const plan = roomPlanForSpace(registry, spaceId)?.plan, interior = plan === undefined ? hearthInteriorForSpace(registry, spaceId) : null;
    known.set(key, house = plan === undefined ? {
      tiles: villageTiles(interior?.rooms ?? []),
      instruments: interior?.furniture.filter(item => isInstrument(registry, item, tag)) ?? [],
    } : {
      tiles: planTiles(plan),
      // The tile a thing stands on, or hangs above: a foot on the edge of a tile belongs to the one behind it.
      instruments: (plan.things ?? []).filter(({ object }) => registry.objects.get(object)?.components.identity?.tags.includes(tag) === true)
        .map(({ at: [x, y] }) => ({ tileX: Math.floor(x / 16), tileY: Math.floor((y - 1) / 16) })),
    });
  }
  return house;
}

export type RoomClockSpace = Pick<SpaceDefinition, 'spaceId' | 'generator' | 'residenceExpansionRank' | 'residenceArchitectureJson'>;
export type RoomClockRow = HearthFurnitureRowReference & Tile & { readonly spaceId: number; readonly carriedBy?: unknown };

/** Whether a clock (or another instrument) is in the room of somebody who stands at `at`. A clock then tells them time,
 * date and season, as a worn Watch does, whoever owns the house. */
export function roomHasInstrument(registry: ContentRegistry, space: RoomClockSpace, at: Tile, placeables: Iterable<RoomClockRow>,
  tag: RoomInstrument): boolean {
  let tiles: RoomTiles, instruments: readonly Tile[];
  if (space.generator === 'village_interior' || space.generator === 'room_plan') ({ tiles, instruments } = villageHouse(registry, space.spaceId, tag));
  else if (space.generator === 'residence') {
    instruments = [...placeables].filter(row => row.spaceId === space.spaceId && row.carriedBy === undefined && isInstrument(registry, row, tag));
    if (instruments.length === 0) return false;
    tiles = residenceTiles(space.residenceExpansionRank, space.residenceArchitectureJson);
  } else return false;
  if (instruments.length === 0) return false;
  const room = tilesOfRoom(tiles, at);
  // What hangs on the wall is stored above the floor it belongs to.
  return instruments.some(({ tileX, tileY }) => room.has(tileKey(tileX, tiles(tileX, tileY) === null ? tileY + 1 : tileY)));
}

export const roomHasClock = (registry: ContentRegistry, space: RoomClockSpace, at: Tile, placeables: Iterable<RoomClockRow>): boolean =>
  roomHasInstrument(registry, space, at, placeables, TIME_TAG);
