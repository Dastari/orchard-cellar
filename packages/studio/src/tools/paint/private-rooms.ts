import { answerTo, areaLine, FIXED_UNITS_PER_PIXEL, mapRegionRows, PLAYER_HITBOX_FOOT_OFFSET, positionCollides, privateAreasAt, roomAreaEdges, terrainBrush, tilesWithoutWayOut, type ContentRegistry, type MapPoint, type PrivateAreaDefinition, type SpaceContentDefinition, type Welcome } from '@orchard/sim';
import { roomHolds } from '@orchard/sim/room-plan';
import { roomPlanCollisionForSpace } from '@orchard/sim/room-plan-space';
import type { UiRect } from '@orchard/ui/studio';
import { drawPaintTiles, drawPrivateLine, drawPrivateTiles, type PaintView } from '../map/paint-overlays.js';
import type { RoomCamera } from './room-picture.js';
import { paintBox, paintLine } from './session.js';

export const PRIVATE_SHAPES = [{ id: 'brush', name: 'Brush' }, { id: 'box', name: 'Box' }, { id: 'rub', name: 'Rub out' }] as const;
export type PrivateShape = typeof PRIVATE_SHAPES[number]['id'];
const covered = new WeakMap<ContentRegistry, Map<string, readonly MapPoint[]>>();
/** The floor of a space that a row covers, by the game's own answer, in squares of so many pixels: rooms do not end where tiles do. */
export function privateFloorOf(registry: ContentRegistry, space: SpaceContentDefinition, id: string, cell = 16): readonly MapPoint[] {
  let known = covered.get(registry); if (!known) covered.set(registry, known = new Map()); const key = `${space.id} ${id} ${cell}`, before = known.get(key); if (before) return before;
  const points: MapPoint[] = [], across = space.sizeTiles * 16 / cell, middle = (at: number) => (at + .5) * cell;
  for (let tileY = 0; tileY < across; tileY += 1) for (let tileX = 0; tileX < across; tileX += 1) if (space.roomPlan!.rooms.some(room => roomHolds(room, middle(tileX), middle(tileY))) && privateAreasAt(registry, [], { spaceId: space.spaceId, x: middle(tileX) * FIXED_UNITS_PER_PIXEL, y: middle(tileY) * FIXED_UNITS_PER_PIXEL }, 0).some(area => area.id === id)) points.push({ tileX, tileY });
  known.set(key, points); return points;
}
const CELL = 4;
/** The areas of a room while they are painted, or the line as a player sees it. */
export function drawPrivateRoom(context: CanvasRenderingContext2D, viewport: UiRect, camera: RoomCamera, registry: ContentRegistry, space: SpaceContentDefinition, areas: readonly PrivateAreaDefinition[], chosen: string | null, look: { readonly hour: number; readonly welcome: Welcome } | null, hand: { readonly at: MapPoint; readonly size: number; readonly bad: boolean } | null, caught: readonly MapPoint[] = []): void {
  const view: PaintView = { viewport, camera, terrain: null }; if (look !== null) { const at = (x: number, y: number) => ({ x: viewport.x + (x - camera.x) * camera.zoom, y: viewport.y + (y - camera.y) * camera.zoom });
    for (const { area, left, top, right, bottom } of roomAreaEdges(registry, space.spaceId, space.roomPlan!, space.sizeTiles, look.hour, look.welcome)) drawPrivateLine(context, areaLine(answerTo(area, look.welcome)), at(left, top), at(right, bottom), camera.zoom, true); return; }
  for (const area of areas) if (chosen === null || area.id === chosen) drawPrivateTiles(context, { ...view, camera: { x: camera.x * 16 / CELL, y: camera.y * 16 / CELL, zoom: camera.zoom * CELL / 16 } }, areaLine(area.answer), privateFloorOf(registry, space, area.id, CELL), area.id === chosen);
  if (caught.length > 0) drawPaintTiles(context, { ...view, camera: { x: camera.x * 16 / CELL, y: camera.y * 16 / CELL, zoom: camera.zoom * CELL / 16 } }, caught, 'bad');
  if (hand !== null) drawPaintTiles(context, view, terrainBrush(hand.at, hand.size, 'square'), hand.bad ? 'bad' : 'hand');
}
/** The tiles of an area after a stroke, as rows. Only floor is painted. */
export function strokePrivateTiles(space: SpaceContentDefinition, before: readonly MapPoint[], from: MapPoint, to: MapPoint, shape: PrivateShape, size: number): readonly (readonly number[])[] {
  const key = ({ tileX, tileY }: MapPoint) => tileY * space.sizeTiles + tileX, held = new Set(before.map(key)), stroke = shape === 'box' ? paintBox(from, to) : paintLine(from, to).flatMap(point => terrainBrush(point, size, 'square'));
  for (const point of stroke) if (shape === 'rub') held.delete(key(point)); else if (space.roomPlan!.rooms.some(room => roomHolds(room, point.tileX * 16 + 8, point.tileY * 16 + 8))) held.add(key(point));
  return mapRegionRows(space.sizeTiles, space.sizeTiles, (x, y) => held.has(y * space.sizeTiles + x));
}
/** What a room is called on the sign until somebody writes better: "the guest room", "the kitchen". */
export const privateRoomName = (id: string): string => { const words = id.replaceAll('_', ' '); return `the ${words}${/(?:room|kitchen|hall|shop|house|store|loft|cellar|pantry|study|parlour|forge|dairy|barn|workshop|archive|library|attic)$/u.test(words) ? '' : ' room'}`; };
/** The doors that lead out of a space, as the world looks for them: whichever space of the content names them. */
export const doorsOut = (registry: ContentRegistry, space: SpaceContentDefinition) => [...registry.spaces.values()].flatMap(other => other.retired === true ? [] : (other.portals ?? []).filter(({ fromSpace, toSpace }) => fromSpace === space.id && toSpace !== space.id));
/** The whole spaces an area is made of, as their own places, when nothing else belongs to it and a door leads into each: only there may people know of somebody
 * they have not seen, because nobody comes in without knowing it. Null for everything else. */
export function wholeSpaces(registry: ContentRegistry, { places }: Pick<PrivateAreaDefinition, 'places'>): PrivateAreaDefinition['places'] | null {
  const spaces = [...registry.spaces.values()].filter(({ retired }) => retired !== true), named = new Set(places.map(place => 'space' in place ? place.space : null)); if (named.size === 0) return null;
  const whole = [...named].every(id => { const own = places.filter(place => 'space' in place && place.space === id), rooms = spaces.find(space => space.id === id)?.roomPlan?.rooms ?? [];
    return id !== null && own.every(place => 'space' in place && place.area === undefined) && (own.some(place => 'space' in place && place.room === undefined) || rooms.length > 0 && rooms.every(room => own.some(place => 'space' in place && place.room === room.id)))
      && spaces.some(({ portals = [] }) => portals.some(({ fromSpace, toSpace }) => toSpace === id && fromSpace !== id)); });
  return whole ? [...named].map(id => ({ space: id! })) : null;
}
/** Squares of an area from which nobody comes to a door, however they walk; null when the plan of the room cannot be read. Whoever stands before a door is out. */
export function roomWithoutWayOut(registry: ContentRegistry, space: SpaceContentDefinition, id: string): readonly MapPoint[] | null {
  const collision = roomPlanCollisionForSpace(registry, space.spaceId); if (collision === null) return null; const across = space.sizeTiles * 16 / CELL, inside = new Set(privateFloorOf(registry, space, id, CELL).map(({ tileX, tileY }) => tileY * across + tileX)), stood = new Map<number, boolean>();
  const middle = (at: number) => (at + .5) * CELL, stands = (cell: number): boolean => { let free = stood.get(cell); if (free === undefined) stood.set(cell, free = !positionCollides({ x: middle(cell % across) * FIXED_UNITS_PER_PIXEL, y: middle(Math.floor(cell / across)) * FIXED_UNITS_PER_PIXEL + PLAYER_HITBOX_FOOT_OFFSET + 1 }, collision)); return free; };
  const doors = doorsOut(registry, space).map(({ fromTileX, fromTileY }) => ({ left: fromTileX * 16 - DOORSTEP, top: fromTileY * 16 - DOORSTEP, right: fromTileX * 16 + 16 + DOORSTEP, bottom: fromTileY * 16 + 16 + DOORSTEP }));
  return tilesWithoutWayOut({ width: across, height: across }, () => true, cell => inside.has(cell), stands, cell => { const x = middle(cell % across), y = middle(Math.floor(cell / across)); return doors.some(({ left, top, right, bottom }) => x >= left && x <= right && y >= top && y <= bottom); }).map(cell => ({ tileX: cell % across, tileY: Math.floor(cell / across) }));
}
/** So many pixels before a door one can already use it. */
const DOORSTEP = 12;
