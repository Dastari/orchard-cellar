import { FIXED_UNITS_PER_PIXEL, mapRegionRows, privateAreasAt, roomAreaEdges, terrainBrush, type ContentRegistry, type MapPoint, type PrivateAreaDefinition, type QuestConditionContent, type SpaceContentDefinition, type Welcome } from '@orchard/sim';
import { roomHolds } from '@orchard/sim/room-plan';
import { ui, uiFixed, type UiElement, type UiRect } from '@orchard/ui/studio';
import { drawPaintTiles, drawPrivateStretch, drawPrivateTiles, type PaintView } from '../map/paint-overlays.js';
import type { RoomCamera } from './room-picture.js';
import type { PrivateEntry, PrivateRule } from './private-panel.js';
import { paintBox, paintLine } from './session.js';

export const PRIVATE_SHAPES = [{ id: 'brush', name: 'Brush' }, { id: 'box', name: 'Box' }, { id: 'rub', name: 'Rub out' }] as const;
export type PrivateShape = typeof PRIVATE_SHAPES[number]['id'];

/** One entry of a list as the condition that the game asks, and back. */
const asked = (entry: PrivateEntry): QuestConditionContent => entry.kind === 'guild' ? { guild: { id: entry.id as `guild:${string}`, membership: 'member', ...(entry.rank === undefined ? {} : { rankAtLeast: entry.rank }) } } : entry.kind === 'quest' ? { questState: { quest: entry.id as `quest:${string}`, state: entry.state } } : { memory: { key: entry.kind === 'debt' ? 'town.owes' : entry.id } };
const told = (condition: QuestConditionContent): PrivateEntry | null => 'guild' in condition ? { kind: 'guild', id: condition.guild.id, ...(condition.guild.rankAtLeast === undefined ? {} : { rank: condition.guild.rankAtLeast }) } : 'questState' in condition ? { kind: 'quest', id: condition.questState.quest, state: condition.questState.state === 'active' ? 'active' : 'complete' } : 'memory' in condition ? { kind: 'invitation', id: condition.memory.key } : null;
export function privateRuleOf(row: PrivateAreaDefinition): PrivateRule {
  const [open] = row.open; return { name: row.name, line: 'yellow', ...(open ? { open } : {}), guests: row.leave.flatMap(entry => told(entry) ?? []), never: [], owners: row.belongs, answer: 'guard', ...(row.out ? { out: row.out } : {}) };
}
export function privateRowOf(id: string, places: PrivateAreaDefinition['places'], rule: PrivateRule): PrivateAreaDefinition {
  return { id: id as PrivateAreaDefinition['id'], kind: 'private_area', schemaVersion: 1, name: rule.name, places, open: rule.open ? [rule.open] : [], belongs: rule.owners as PrivateAreaDefinition['belongs'], minds: 'own', ...(rule.out ? { out: rule.out } : {}), leave: rule.guests.map(asked) };
}

const covered = new WeakMap<ContentRegistry, Map<string, readonly MapPoint[]>>();
/** The floor of a space that a row covers, by the game's own answer, in squares of so many pixels: rooms do not end where tiles do. */
export function privateFloorOf(registry: ContentRegistry, space: SpaceContentDefinition, id: string, cell = 16): readonly MapPoint[] {
  let known = covered.get(registry); if (!known) covered.set(registry, known = new Map()); const key = `${space.id} ${id} ${cell}`, before = known.get(key); if (before) return before;
  const points: MapPoint[] = [], across = space.sizeTiles * 16 / cell, middle = (at: number) => (at + .5) * cell;
  for (let tileY = 0; tileY < across; tileY += 1) for (let tileX = 0; tileX < across; tileX += 1) if (space.roomPlan!.rooms.some(room => roomHolds(room, middle(tileX), middle(tileY))) && privateAreasAt(registry, [], { spaceId: space.spaceId, x: middle(tileX) * FIXED_UNITS_PER_PIXEL, y: middle(tileY) * FIXED_UNITS_PER_PIXEL }, 0).some(area => area.id === id)) points.push({ tileX, tileY });
  known.set(key, points); return points;
}
const CELL = 4;
const viewOf = (viewport: UiRect, camera: RoomCamera): PaintView => ({ viewport, camera, terrain: null });
/** The areas of a room while they are painted, or the line as a player sees it. */
export function drawPrivateRoom(context: CanvasRenderingContext2D, viewport: UiRect, camera: RoomCamera, registry: ContentRegistry, space: SpaceContentDefinition, areas: readonly { readonly id: string; readonly rule: PrivateRule }[], chosen: string | null, look: { readonly hour: number; readonly welcome: Welcome } | null, hand: { readonly at: MapPoint; readonly size: number; readonly bad: boolean } | null): void {
  const view = viewOf(viewport, camera);
  if (look === null) for (const { id, rule } of areas) if (chosen === null || id === chosen) drawPrivateTiles(context, { ...view, camera: { x: camera.x * 16 / CELL, y: camera.y * 16 / CELL, zoom: camera.zoom * CELL / 16 } }, rule.line, privateFloorOf(registry, space, id, CELL), id === chosen);
  if (look !== null) for (const { area, left, top, right, bottom } of roomAreaEdges(registry, space.spaceId, space.roomPlan!, space.sizeTiles, look.hour, look.welcome)) { const at = (x: number, y: number) => ({ x: viewport.x + (x - camera.x) * camera.zoom, y: viewport.y + (y - camera.y) * camera.zoom }); drawPrivateStretch(context, areas.find(({ id }) => id === area.id)?.rule.line ?? 'yellow', at(left, top), at(right, bottom), camera.zoom); }
  if (hand !== null && look === null) drawPaintTiles(context, view, terrainBrush(hand.at, hand.size, 'square'), hand.bad ? 'bad' : 'hand');
}
/** Tiles after a stroke, as rows. */
export function strokePrivateTiles(space: SpaceContentDefinition, before: readonly MapPoint[], from: MapPoint, to: MapPoint, shape: PrivateShape, size: number): readonly (readonly number[])[] {
  const key = ({ tileX, tileY }: MapPoint) => tileY * space.sizeTiles + tileX, held = new Set(before.map(key)), stroke = shape === 'box' ? paintBox(from, to) : paintLine(from, to).flatMap(point => terrainBrush(point, size, 'square'));
  for (const point of stroke) if (shape === 'rub') held.delete(key(point)); else if (space.roomPlan!.rooms.some(room => roomHolds(room, point.tileX * 16 + 8, point.tileY * 16 + 8))) held.add(key(point));
  return mapRegionRows(space.sizeTiles, space.sizeTiles, (x, y) => held.has(y * space.sizeTiles + x));
}

/** The list that both screens show before one area is chosen. */
export function privateList(options: { readonly rows: readonly { readonly id: string; readonly rule: PrivateRule; readonly after: string }[]; readonly tall: number; readonly writable: boolean; readonly onChoose: (id: string) => void; readonly onNew: () => void; readonly empty: string }): UiElement[] {
  const { studio } = ui; return [options.rows.length === 0 ? ui.text(options.empty, { wrap: true, layout: { width: 'grow' } }) : ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(options.tall, options.rows.length * 26)) }, options.rows.map(({ id, rule, after }) => studio.row({ id: `private.area.${id}`, label: rule.name, words: rule.open ? `Everybody, ${rule.open.from} to ${rule.open.to}` : rule.guests.length > 0 ? 'Only for some' : 'Nobody else', after, onPress: () => options.onChoose(id) }))),
    ui.button({ id: 'private.new', label: 'New', icon: 'plus', tone: 'success', size: 'md', disabled: !options.writable, layout: { width: 'grow' }, onPress: options.onNew })];
}
