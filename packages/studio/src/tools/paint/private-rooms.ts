import { answerTo, areaLine, FIXED_UNITS_PER_PIXEL, mapRegionRows, privateAreasAt, roomAreaEdges, terrainBrush, type ContentRegistry, type MapPoint, type PrivateAreaDefinition, type SpaceContentDefinition, type Welcome } from '@orchard/sim';
import { roomHolds } from '@orchard/sim/room-plan';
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
export function drawPrivateRoom(context: CanvasRenderingContext2D, viewport: UiRect, camera: RoomCamera, registry: ContentRegistry, space: SpaceContentDefinition, areas: readonly PrivateAreaDefinition[], chosen: string | null, look: { readonly hour: number; readonly welcome: Welcome } | null, hand: { readonly at: MapPoint; readonly size: number; readonly bad: boolean } | null): void {
  const view: PaintView = { viewport, camera, terrain: null }; if (look !== null) { const at = (x: number, y: number) => ({ x: viewport.x + (x - camera.x) * camera.zoom, y: viewport.y + (y - camera.y) * camera.zoom });
    for (const { area, left, top, right, bottom } of roomAreaEdges(registry, space.spaceId, space.roomPlan!, space.sizeTiles, look.hour, look.welcome)) drawPrivateLine(context, areaLine(answerTo(area, look.welcome)), at(left, top), at(right, bottom), camera.zoom, true); return; }
  for (const area of areas) if (chosen === null || area.id === chosen) drawPrivateTiles(context, { ...view, camera: { x: camera.x * 16 / CELL, y: camera.y * 16 / CELL, zoom: camera.zoom * CELL / 16 } }, areaLine(area.answer), privateFloorOf(registry, space, area.id, CELL), area.id === chosen);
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
