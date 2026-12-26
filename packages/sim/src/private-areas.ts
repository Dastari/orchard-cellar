import type { PrivateAreaDefinition } from './content/private-area-definition.js';
import type { ContentRegistry } from './content/registry.js';
import type { SpaceContentDefinition } from './content/world-definition.js';
import { deckEndBetween } from './deck.js';
import { deckTileKey } from './map-decks.js';
import { collisionCellIndex, collisionTileIsBlocked } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap } from './state.js';
import { questConditionMet, type QuestFacts } from './quest-engine/conditions.js';
import { questCondition } from './quest-engine/content.js';
import { mapPrivateRegionAt, type MapRegion } from './map-regions.js';
import { roomHolds, roomShapeDistance, type RoomPlan } from './room-plan.js';
import { onWatch } from './town-law.js';

/**
 * Trespassing: one rule for shops after hours, store rooms, bedrooms and walls for guards (wiki: Decisions/World-D8, Systems/Town Law). One can always
 * go in and always get out. Not seen, nothing happens. Seen: a word and time to leave, twice, and only then a guard.
 */
export interface AreaSpot { readonly spaceId: number; /** The middle of the feet, in the units of a position. */ readonly x: number; readonly y: number; /** Up on a deck. */ readonly deck?: boolean }

/** So many pixels over the line one may stand. Whoever only leans against it has done nothing. */
export const AREA_EDGE_PIXELS = 3;
const TILE = TILE_SIZE_FIXED / FIXED_UNITS_PER_PIXEL;
const rowsHold = (rows: readonly (readonly number[])[], tileX: number, tileY: number): boolean => rows.some(row => {
  if (row[0] !== tileY) return false;
  for (let at = 1; at < row.length; at += 2) if (tileX >= row[at]! && tileX <= row[at + 1]!) return true;
  return false;
});
/** One area as far as it lies in one space. `edge`: how far over its line a point has to be, in pixels. */
interface Part { readonly area: PrivateAreaDefinition; readonly holds: (x: number, y: number, deck: boolean, edge: number) => boolean }
interface Index { readonly spaces: ReadonlyMap<number, readonly Part[]>; readonly regions: ReadonlyMap<string, readonly PrivateAreaDefinition[]> }
const indexes = new WeakMap<ContentRegistry, Index>();
function partIn(area: PrivateAreaDefinition, space: SpaceContentDefinition, place: { readonly room?: string; readonly area?: string }): Part | null {
  const plan = space.roomPlan;
  if (place.room !== undefined) {
    const room = plan?.rooms.find(({ id }) => id === place.room);
    return room === undefined ? null : { area, holds: (x, y, deck, edge) => !deck && roomHolds(room, x, y) && room.shapes.some(shape => roomShapeDistance(shape, x, y) <= -edge) };
  }
  if (place.area !== undefined) {
    const painted = plan?.areas?.find(({ id }) => id === place.area);
    return painted === undefined ? null : { area, holds: (x, y, deck) => deck === (painted.deck === true) && rowsHold(painted.rows, Math.floor(x / TILE), Math.floor(y / TILE)) };
  }
  return { area, holds: () => true };
}
function indexOf(registry: ContentRegistry): Index {
  let index = indexes.get(registry);
  if (index === undefined) {
    const spaces = new Map<number, Part[]>(), regions = new Map<string, PrivateAreaDefinition[]>();
    for (const area of registry.privateAreas.values()) for (const place of area.places) {
      if ('region' in place) { regions.set(place.region, [...regions.get(place.region) ?? [], area]); continue; }
      const space = registry.spaces.get(place.space), part = space === undefined ? null : partIn(area, space, place);
      if (part !== null) spaces.set(space!.spaceId, [...spaces.get(space!.spaceId) ?? [], part]);
    }
    indexes.set(registry, index = { spaces, regions });
  }
  return index;
}
const NONE: readonly PrivateAreaDefinition[] = Object.freeze([]);
/** All private areas a point lies in. `regions` are the painted ones of the map, for whoever is on the land. */
export function privateAreasAt(registry: ContentRegistry, regions: readonly MapRegion[], spot: AreaSpot, edge = AREA_EDGE_PIXELS): readonly PrivateAreaDefinition[] {
  const { spaces, regions: named } = indexOf(registry), parts = spaces.get(spot.spaceId), deck = spot.deck === true;
  const inside = parts === undefined ? NONE : parts.filter(({ holds }) => holds(spot.x / FIXED_UNITS_PER_PIXEL, spot.y / FIXED_UNITS_PER_PIXEL, deck, edge)).map(({ area }) => area);
  if (spot.spaceId !== 0 || named.size === 0) return inside;
  const region = mapPrivateRegionAt(regions, spot.x / TILE_SIZE_FIXED, spot.y / TILE_SIZE_FIXED, deck), painted = region === null ? undefined : named.get(region.id);
  return painted === undefined ? inside : [...inside, ...painted];
}
/** Whether a space has any private area at all, so that nobody looks for one where there is none. */
export const hasPrivateAreas = (registry: ContentRegistry, spaceId: number): boolean => { const { spaces, regions } = indexOf(registry); return spaces.has(spaceId) || (spaceId === 0 && regions.size > 0); };

/** Whether everybody may be there at this hour of the game day. */
export const areaIsOpen = ({ open }: Pick<PrivateAreaDefinition, 'open'>, hour: number): boolean => open.some(({ from, to }) => onWatch(hour, { fromHour: from % 24, untilHour: to % 24 }));
/** The full hour at which it opens next, or null: never. */
export function areaOpensAt(area: Pick<PrivateAreaDefinition, 'open'>, hour: number): number | null {
  for (let ahead = 1; ahead <= 24; ahead += 1) if (areaIsOpen(area, (Math.floor(hour) + ahead) % 24)) return (Math.floor(hour) + ahead) % 24;
  return null;
}
/** What an area says before one steps in, the same words at every door, line and sign. */
export function areaNotice(area: Pick<PrivateAreaDefinition, 'open' | 'minds'>, hour: number): string {
  const opens = areaOpensAt(area, hour);
  return opens !== null ? `Closed, opens at ${opens}` : area.minds === 'guards' ? 'Guards only' : 'Private';
}
/** Whoever may be there without asking. */
export interface Welcome { /** Nothing at all is closed to them: somebody new, in a scene, asleep. */ readonly everywhere: boolean; /** Areas that a quest, a rank or an invitation opens. */ readonly areas: ReadonlySet<string> }
/** What there is to know about somebody who stands before a private door. */
export interface AreaGuest { /** New, in a scene, or held by the law itself. */ readonly everywhere: boolean; /** The people with whom a quest has something for them to do now. */ readonly business: ReadonlySet<bigint>; /** Areas that somebody has opened for them just now, as a shopkeeper does after a knock. */ readonly letIn?: ReadonlySet<string>; readonly facts: () => QuestFacts }
export function welcomeTo(registry: ContentRegistry, guest: AreaGuest): Welcome {
  if (guest.everywhere) return { everywhere: true, areas: new Set() };
  const areas = new Set<string>(guest.letIn), expected = (npc: string): boolean => { const id = registry.npcs.get(npc as `npc:${string}`)?.runtimeId; return id !== undefined && guest.business.has(BigInt(id)); };
  for (const area of registry.privateAreas.values()) if (area.belongs.some(expected) || area.leave.some(written => questConditionMet(questCondition(written), guest.facts()))) areas.add(area.id);
  return { everywhere: false, areas };
}
/** The areas in which this player should not be now, the first one of which gives the sign its name. */
export const closedAreasAt = (registry: ContentRegistry, regions: readonly MapRegion[], spot: AreaSpot, hour: number, welcome: Welcome, edge = AREA_EDGE_PIXELS): readonly PrivateAreaDefinition[] =>
  welcome.everywhere ? NONE : privateAreasAt(registry, regions, spot, edge).filter(area => !welcome.areas.has(area.id) && !areaIsOpen(area, hour));
/** The whole space behind a door, if it is closed at this hour: for the board on the door and its prompt. */
export function closedDoor(registry: ContentRegistry, spaceId: number, hour: number, welcome: Welcome): PrivateAreaDefinition | null {
  if (welcome.everywhere) return null;
  const space = [...registry.spaces.values()].find(one => one.spaceId === spaceId && one.retired !== true);
  return space === undefined ? null : [...registry.privateAreas.values()].find(area => !welcome.areas.has(area.id) && !areaIsOpen(area, hour)
    && area.places.some(place => 'space' in place && place.space === space.id && place.room === undefined && place.area === undefined)) ?? null;
}

// ---- What happens to somebody who is there ----

export interface TrespassRule {
  /** Seconds to leave, the first time, the second time and so on. After the last of them a guard is called. */ readonly askSeconds: readonly number[];
  /** Time to go for whoever is inside when it closes, or comes back into the game inside. */ readonly closingSeconds: number;
  /** After so many real minutes outside nobody counts any more. */ readonly forgetMinutes: number;
}
export const TRESPASS_STAGES = ['closing', 'unseen', 'asked', 'called', 'left', 'away'] as const;
/** `away`: out of the game, or in a scene. Whoever comes back gets time to go, for nobody chose to be inside just then. */
export type TrespassStage = (typeof TRESPASS_STAGES)[number];
export interface Trespass { readonly area: string; readonly stage: TrespassStage; readonly sinceTick: bigint; /** When the time to leave is over, or all is forgotten. */ readonly dueTick: bigint; /** So often they have been asked to leave. */ readonly asked: number }
export interface TrespassNow {
  readonly tick: bigint; /** Ticks in a second. */ readonly rate: number;
  /** The area in which they should not be now. */ readonly area: string | null;
  /** It closed a moment ago, or they have only just come back into the game. */ readonly spared: boolean;
  /** Somebody who cares is sure of them at this moment. */ readonly seen: boolean;
  /** A guard still looks for them. */ readonly sought: boolean;
}
export type TrespassWord = 'closing' | 'leave' | 'intruder';
/** So long somebody who has asked takes to be sure again whether the other one has gone. */
export const LOOK_AGAIN_SECONDS = 3;
/** One look at somebody. It returns what is remembered of them from now on, and what is said. */
export function stepTrespass(rule: TrespassRule, before: Trespass | null, now: TrespassNow): { readonly row: Trespass | null; readonly says?: TrespassWord } {
  const { tick, area } = now, after = (seconds: number): bigint => tick + BigInt(Math.round(seconds * now.rate));
  if (area === null) {
    if (before === null || (before.stage === 'left' && tick >= before.dueTick) || before.asked === 0) return { row: null };
    return { row: before.stage === 'left' ? before : { ...before, stage: 'left', sinceTick: tick, dueTick: after(rule.forgetMinutes * 60) } };
  }
  const asked = before === null || (before.stage === 'left' && tick >= before.dueTick) ? 0 : before.asked;
  const there = before === null || before.stage === 'left' || before.stage === 'away' ? null : before, stay = there === null ? null : there.area === area ? there : { ...there, area };
  // Time to go, for whoever did not walk in.
  if (stay === null && (now.spared || before?.stage === 'away')) return { row: { area, stage: 'closing', sinceTick: tick, dueTick: after(rule.closingSeconds), asked }, says: 'closing' };
  if (stay?.stage === 'closing' && tick < stay.dueTick) return { row: stay };
  if (stay?.stage === 'asked' && tick < stay.dueTick) return { row: stay };
  if (stay?.stage === 'called' && now.sought) return { row: stay };
  const unseen: Trespass = stay?.stage === 'unseen' ? stay : { area, stage: 'unseen', sinceTick: stay?.sinceTick ?? tick, dueTick: 0n, asked };
  // Whoever asked looks again, and that takes a moment. Until then nobody is told that nobody sees them.
  if (!now.seen) return { row: stay?.stage === 'asked' && tick < stay.dueTick + BigInt(LOOK_AGAIN_SECONDS * now.rate) ? stay : unseen };
  // Asked as often as the rule says, with time to go each time. Only then somebody calls.
  if (asked >= rule.askSeconds.length) return { row: { ...unseen, stage: 'called', dueTick: 0n }, says: 'intruder' };
  return { row: { ...unseen, stage: 'asked', dueTick: after(rule.askSeconds[asked]!), asked: asked + 1 }, says: 'leave' };
}

// ---- Where its line runs, and whether one gets out ----

/** A piece of the line between where one may be and where one may not, in pixels. */
export interface AreaEdge { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
/** All lines between two cells side by side, with what `between` says of the two. Pieces that go on in the same way are one. */
function linesBetween<M extends object>(columns: number, rows: number, cell: number, between: (ax: number, ay: number, bx: number, by: number) => M | undefined, same: (a: M, b: M) => boolean): readonly (AreaEdge & M)[] {
  const found: (AreaEdge & M)[] = [];
  const run = (along: number, across: number, crosses: (at: number, line: number) => M | undefined, edge: (from: number, to: number, line: number) => AreaEdge): void => {
    for (let line = 1; line < across; line += 1) for (let at = 0; at < along; at += 1) {
      const first = crosses(at, line); if (first === undefined) continue;
      const from = at; for (let next; at + 1 < along && (next = crosses(at + 1, line)) !== undefined && same(first, next);) at += 1;
      found.push({ ...edge(from * cell, (at + 1) * cell, line * cell), ...first });
    }
  };
  run(columns, rows, (x, y) => between(x, y - 1, x, y), (left, right, top) => ({ left, top, right, bottom: top }));
  run(rows, columns, (y, x) => between(x - 1, y, x, y), (top, bottom, left) => ({ left, top, right: left, bottom }));
  return found;
}
/** The line of an area over open floor: between two cells one can stand in, of which one is inside. `inside` says whose it is, or nothing. Any shape has one: with
 * bends, with a hole, in several pieces, one cell wide. */
export function areaEdges<T>(width: number, height: number, cell: number, floor: (x: number, y: number) => boolean, inside: (x: number, y: number) => T | undefined): readonly (AreaEdge & { readonly area: T })[] {
  const middle = (at: number): number => (at + .5) * cell;
  return linesBetween(Math.ceil(width / cell), Math.ceil(height / cell), cell, (ax, ay, bx, by) => {
    if (!floor(middle(ax), middle(ay)) || !floor(middle(bx), middle(by))) return undefined;
    const a = inside(middle(ax), middle(ay)), b = inside(middle(bx), middle(by)), area = a === undefined ? b : b === undefined ? a : undefined;
    return area === undefined ? undefined : { area };
  }, (a, b) => a.area === b.area);
}
/** A line on the land: up on a deck or down on the ground, and on which side of it the floor is on which it lies, 1 for right and below. */
export type LandAreaEdge<T> = AreaEdge & { readonly area: T; readonly up: boolean; readonly side: 1 | -1 };
/**
 * The lines on the land around somebody, on the level they are on. Whoever is below a deck has no line of the deck over them, and whoever is up there none of the ground
 * below. Only at an end of a deck the two meet: there the line shows from both sides, before one steps up or down over it. Whoever stands under the deck, or lower
 * than the ground before its end, cannot step over it from there, and is told nothing.
 */
export function landAreaEdges<T>(map: CollisionMap, at: { readonly tileX: number; readonly tileY: number }, viewerUp: boolean, around: number, closed: (tileX: number, tileY: number, up: boolean) => T | undefined): readonly LandAreaEdge<T>[] {
  const { decks } = map, left = at.tileX - around, top = at.tileY - around, size = around * 2 + 1;
  const deckOn = (x: number, y: number) => decks?.tiles.get(deckTileKey(x, y)), shut = (x: number, y: number): boolean => collisionTileIsBlocked(map, x, y), heightOf = (x: number, y: number): number => map.elevations?.[collisionCellIndex(map, x, y)] ?? 0;
  const own = (viewerUp ? deckOn(at.tileX, at.tileY)?.deck.height : undefined) ?? heightOf(at.tileX, at.tileY);
  const under = !viewerUp && deckOn(at.tileX, at.tileY) !== undefined;
  /** The level of a tile as it goes on from where the player is; null where it does not, or where nobody stands. */
  const levelHere = (x: number, y: number): boolean | null => {
    const over = deckOn(x, y);
    if (over?.floor === true && (viewerUp || shut(x, y) || over.deck.height === own)) return true;
    return shut(x, y) || (viewerUp && (over !== undefined || heightOf(x, y) !== own)) ? null : false;
  };
  const atEnd = (x: number, y: number): boolean | null => deckOn(x, y)?.floor === true ? true : shut(x, y) ? null : false;
  return linesBetween(size, size, TILE, (cx, cy, dx, dy) => {
    const ax = left + cx, ay = top + cy, bx = left + dx, by = top + dy, end = decks !== undefined && deckEndBetween(decks, ax, ay, bx, by);
    const a = end ? atEnd(ax, ay) : levelHere(ax, ay), b = end ? atEnd(bx, by) : levelHere(bx, by);
    // Without an end there is a rail between a deck and the ground.
    if (a === null || b === null || (a !== b && !end)) return undefined;
    if (a !== b && !viewerUp && (under || (a ? heightOf(bx, by) : heightOf(ax, ay)) !== own)) return undefined;
    const one = closed(ax, ay, a), two = closed(bx, by, b), area = one === undefined ? two : two === undefined ? one : undefined;
    if (area === undefined || a === b) return area === undefined ? undefined : { area, up: a, side: 1 as const };
    // At an end as high as the ground before it the line lies on the deck, whose floor would cover half of it otherwise.
    const lies = viewerUp || (a ? deckOn(ax, ay) : deckOn(bx, by))?.deck.height === own; return { area, up: lies, side: a === lies ? -1 as const : 1 as const };
  }, (a, b) => a.area === b.area && a.up === b.up && a.side === b.side)
    .map(edge => ({ ...edge, left: edge.left + left * TILE, right: edge.right + left * TILE, top: edge.top + top * TILE, bottom: edge.bottom + top * TILE }));
}
/** The lines of all areas of a room in which this player should not be now, on the level they are on: whoever is below a deck learns nothing of what is private up there. */
export function roomAreaEdges(registry: ContentRegistry, spaceId: number, plan: RoomPlan, sizeTiles: number, hour: number, welcome: Welcome, up = false): readonly (AreaEdge & { readonly area: PrivateAreaDefinition })[] {
  const closed = (x: number, y: number): PrivateAreaDefinition | undefined => closedAreasAt(registry, [], { spaceId, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL, deck: up }, hour, welcome, 0)[0];
  const floor = (x: number, y: number): boolean => plan.rooms.some(room => roomHolds(room, x, y)) || plan.doors.some(({ bounds }) => roomShapeDistance(bounds, x, y) < 0);
  return areaEdges(sizeTiles * TILE, sizeTiles * TILE, 4, floor, closed);
}

/**
 * Tiles inside from which no way leads out on foot. Nobody may ever be caught: an area with such a tile is no good. Out is whoever comes to the edge of the
 * map without being inside, or to a door. A tile in the middle that is not inside is only on the way: the hole of a ring is no way out of the ring.
 * With `levels` 2 the tiles of the deck follow those of the ground, and one may come from one level to the other.
 */
export function tilesWithoutWayOut({ width, height, levels = 1 }: { readonly width: number; readonly height: number; readonly levels?: 1 | 2 }, canStep: (from: number, to: number) => boolean, inside: (tile: number) => boolean, stands: (tile: number) => boolean, isDoor: (tile: number) => boolean): readonly number[] {
  const size = width * height, free = new Set<number>(), next: number[] = [];
  for (let tile = 0; tile < size * levels; tile += 1) {
    const x = tile % width, y = Math.floor(tile % size / width), edge = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    if (stands(tile) && (isDoor(tile) || (edge && !inside(tile)))) { free.add(tile); next.push(tile); }
  }
  // Backwards from everything outside: whoever can step onto a good tile stands on a good tile.
  while (next.length > 0) {
    const tile = next.pop()!, x = tile % width, y = Math.floor(tile % size / width);
    for (const [u, v] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) for (let level = 0; level < levels; level += 1) {
      const from = level * size + v * width + u;
      if (u < 0 || v < 0 || u >= width || v >= height || free.has(from) || !stands(from) || !canStep(from, tile)) continue;
      free.add(from); next.push(from);
    }
  }
  const caught: number[] = [];
  for (let tile = 0; tile < size * levels; tile += 1) if (stands(tile) && inside(tile) && !free.has(tile)) caught.push(tile);
  return caught;
}
