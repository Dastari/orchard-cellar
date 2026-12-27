import type { RoomPlan, RoomBox } from './room-plan.js';
import { isCampPiece, publicToolFitting, publicToolSpace } from './island-camp.js';
/** Where drawn objects stand on the ground.
 *
 * `packages/assets/content/object-bounds.json` states, for each drawing, the
 * foot boxes that stop an actor and the foot line at which an actor changes
 * from behind the object to in front of it. The server, the client's
 * prediction, the published map chunks and Studio all build their obstacles
 * with the functions here, so they cannot disagree about where a barrel is.
 *
 * An object without an entry keeps its former collision: the prefab's
 * quarter-tile cells, or whole tiles for a placed object. `npm run
 * content:validate` fails when a solid object has no entry. */
import boundsJson from '../../assets/content/object-bounds.json' with { type: 'json' };
import type { ContentRegistry } from './content/registry.js';
import { resolveObjectDefinitionAppearance } from './content/object-archetype.js';
import { runtimeObjectFootprintTiles } from './content/object-capabilities.js';
import type { ObjectContentDefinition } from './content/object-definition.js';
import { runtimeSpaceSurfaceObstacle, type RuntimeSpaceSurfaceReference } from './content/runtime.js';
import { MARLOW_TENT_BOOKSHELF_TILE, RESIDENCE_BED_TILE, RESIDENCE_BOOKSHELF_TILE } from './spaces.js';
import { roomLowObstacles, roomSluiceBoxes, type RoomSluice } from './room-plan.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionObstacle } from './state.js';
import {
  connectedObjectCatalogue, connectedObjectDefinitionFamily, connectedObjectIndex, connectedObjectIsTall,
  JOIN_NORTH_EAST, JOIN_NORTH_WEST, JOIN_SOUTH_EAST, JOIN_SOUTH_WEST,
  mapObjectConnectionMasks, type ConnectedObjectCell, type MapObjectConnectionRecords,
} from './connected-objects.js';
import {
  FENCE_JOIN_EAST, FENCE_JOIN_NORTH, FENCE_JOIN_WEST, fenceJoinMask, placeableObjectDefinition, runtimePlaceableBlocksMovement,
} from './crafting.js';
import type { MapLandmarkInstance, MapObjectInstance } from './map-document-v3.js';
import { mapHouseFeet } from './map-houses.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';
import { mapObjectCollisionCells, mapObjectPrefab } from './map-object-records.js';

/** Pixels from the anchor: x from the tile's middle, y from its foot line; right and bottom are exclusive. */
export type FootBox = readonly [left: number, top: number, right: number, bottom: number];
/** What a player's own feet cover, from their foot line. */
export const FOOT_AREA: FootBox = [-4, -12, 4, -6];
export type UseSpan = readonly [side: 'north' | 'east' | 'south' | 'west', from: number, to: number];
export interface ObjectBounds {
  /** Foot line at which actors change from behind to in front, from the anchor's foot line. */
  readonly line: number;
  readonly feet: readonly FootBox[];
  /** Is drawn over whatever stands on the same row and overlaps it: the pier of a gate, over the end of the wall beside it. */
  readonly front?: boolean;
  /** Lies on the ground: it blocks, but actors are always drawn over it. */
  readonly flat?: boolean;
  /** Stops actors even where the map prefab carries no collision cells. */
  readonly solid?: boolean;
  /** Also stops boats on water (a moored ferry or a tower rising out of a lake). */
  readonly water?: boolean;
  /** Why the area differs from the lowest rows of the drawing, when it was reviewed and is meant to. */
  readonly differs?: string;
  /** Spans a player must be able to stand against. */
  readonly use?: readonly UseSpan[];
  /** How far the thing rises above the back edge of its feet; a list gives each box its own, and
   * boxes after its end are low things that stand in front. Only the feet block: the
   * picture above them covers whoever stands behind, right up to that edge. `npm run assets:bible` compares it with the drawing. */
  readonly height?: number | readonly number[];
  /** Parts of the picture that are always over people and open round them: an arch, a gate, a balcony. */
  readonly under?: readonly FootBox[];
  /** Where fruit hangs, for each drawing of the tree: the stalks, in the order in which fruit hangs there. */
  readonly hang?: Readonly<Record<string, readonly (readonly [x: number, y: number])[]>>;
}
/** Fruit on a full tree. */
export const HANG_POINTS = 6;
/** A fence or hedge: one box along the row, one post, and an arm towards the north neighbour. */
export interface JoinBounds {
  readonly rail: readonly [top: number, bottom: number];
  readonly post: readonly [left: number, right: number];
  /** The drawing fills the whole tile width as soon as it joins east or west. */
  readonly wholeRail?: boolean;
  readonly solid?: boolean;
  /** Taller than a person, for a wall: it covers whoever stands behind it, opens round them like a house, and stops shots. */
  readonly height?: number;
  /** What sticks out beyond the wall for one join: a buttress. By mask. */
  readonly more?: Readonly<Record<string, readonly FootBox[]>>;
}
const table = boundsJson as unknown as {
  readonly objects: Readonly<Record<string, ObjectBounds>>;
  readonly joins: Readonly<Record<string, JoinBounds>>;
  readonly kinds: Readonly<Record<string, string>>;
  readonly low: readonly string[];
};
export const OBJECT_BOUNDS = table.objects;
export const JOIN_BOUNDS = table.joins;
/** Older rows name a kind instead of a drawing. */
export const OBJECT_BOUNDS_KINDS = table.kinds;
/** Drawings no taller than an arrow flies: shots pass over them. A fence or hedge of any family is one, unless it states a height. */
export const LOW_OBJECTS: ReadonlySet<string> = new Set(table.low);
const own = <T>(record: Readonly<Record<string, T>>, key: string): T | null => (Object.hasOwn(record, key) ? record[key]! : null);
export const objectBounds = (assetName: string): ObjectBounds | null => own(OBJECT_BOUNDS, assetName);
export function objectBoundsForKind(kind: string): ObjectBounds | null {
  const asset = own(OBJECT_BOUNDS_KINDS, kind);
  return asset === null ? null : objectBounds(asset);
}

/** How high a wall is, in steps of the map: one step is one cliff step, a tile of the picture. Whoever climbs or throws a
 * line reads this. A pier or a buttress counts as the wall it stands in; what reaches to the waist is one step. */
export function wallSteps(family: string): number | null {
  const plain = /^.*?_wall(?=_|$)/.exec(family)?.[0], join = plain === undefined ? null : own(JOIN_BOUNDS, plain);
  return join === null ? null : Math.max(1, Math.round((join.height ?? 0) * FIXED_UNITS_PER_PIXEL / TILE_SIZE_FIXED));
}
/** The foot boxes of one fence or hedge piece. The rail and the post reach the
 * tile's south edge, so only a north neighbour needs an arm; joined pieces
 * touch without a slit. The rail is 11 deep, which leaves less than a player's
 * six pixels between it and anything solid in the tile to the north. */
export function joinFeet(family: string, mask: number): readonly FootBox[] | null {
  const join = own(JOIN_BOUNDS, family);
  if (join === null) return null;
  const [top, bottom] = join.rail, east = (mask & FENCE_JOIN_EAST) !== 0, west = (mask & FENCE_JOIN_WEST) !== 0;
  const whole = join.wholeRail === true && (east || west);
  const rail: FootBox = [west || whole ? -8 : join.post[0], top, east || whole ? 8 : join.post[1], bottom];
  const feet: FootBox[] = (mask & FENCE_JOIN_NORTH) === 0 ? [rail] : [rail, [join.post[0], -16, join.post[1], top]];
  // A slant goes from the middle of the tile to its corner in steps of two pixels, no higher than a walker slides over.
  for (const [bit, sideways, down] of SLANTS) if ((mask & bit) !== 0) for (let at = 0; at < 8; at += 2) {
    const left = sideways > 0 ? at : -at - 2, y = down * (at + 1);
    feet.push([left, top + y, left + 2, bottom + y]);
  }
  return [...feet, ...(join.more === undefined ? null : own(join.more, String(mask))) ?? []];
}
const SLANTS = [[JOIN_NORTH_EAST, 1, -1], [JOIN_SOUTH_EAST, 1, 1], [JOIN_SOUTH_WEST, -1, 1], [JOIN_NORTH_WEST, -1, -1]] as const;

/** Boxes of an object whose anchor is the bottom middle of a tile. They stay
 * whole: an actor caught inside one must be able to walk out of it, and a seam
 * between two boxes would hold them. A published chunk keeps a box with its
 * top-left tile, as it does for a landmark's. */
export function footObstacles(feet: readonly FootBox[], tileX: number, tileY: number, low = false): readonly CollisionObstacle[] {
  const originX = tileX * 16 + 8, originY = (tileY + 1) * 16;
  return feet.map(([left, top, right, bottom]) => ({
    left: (originX + left) * FIXED_UNITS_PER_PIXEL, top: (originY + top) * FIXED_UNITS_PER_PIXEL,
    right: (originX + right) * FIXED_UNITS_PER_PIXEL - 1, bottom: (originY + bottom) * FIXED_UNITS_PER_PIXEL - 1,
    ...(low ? { low } : {}),
  }));
}
export function tileObstacle(tileX: number, tileY: number): CollisionObstacle {
  return { left: tileX * TILE_SIZE_FIXED, top: tileY * TILE_SIZE_FIXED, right: (tileX + 1) * TILE_SIZE_FIXED - 1, bottom: (tileY + 1) * TILE_SIZE_FIXED - 1 };
}

const transformed = ([left, top, right, bottom]: FootBox, quarterTurns: number, flipX: boolean, scale: number): FootBox => {
  let box: FootBox = [left * scale, top * scale, right * scale, bottom * scale];
  if (flipX) box = [-box[2], box[1], -box[0], box[3]];
  for (let turn = 0; turn < quarterTurns; turn += 1) box = [-box[3], box[0], -box[1], box[2]];
  return box;
};

/** The parts of a map object's picture that lie over everybody, in world pixels. */
export function mapObjectUnderBoxes(document: MapObjectConnectionRecords, object: MapObjectInstance): readonly FootBox[] {
  const prefab = object.enabled ? mapObjectPrefab(document, object) : null, left = object.tileX * 16 + 8, foot = (object.tileY + 1) * 16;
  return (prefab?.placements ?? []).flatMap(placement => (objectBounds(placement.assetName)?.under ?? []).map(box => {
    const x = (placement.tileX - prefab!.pivot.tileX) * 16, y = (placement.tileY - prefab!.pivot.tileY) * 16, [l, t, r, b] = transformed(box, placement.quarterTurns, placement.flipX, 1);
    const [l2, t2, r2, b2] = transformed([l + x, t + y, r + x, b + y], object.quarterTurns, object.flipX, object.scale ?? 1); return [l2 + left, t2 + foot, r2 + left, b2 + foot] as const;
  }));
}
/** The feet of a map prefab whose drawings all have an entry, or null to keep its cells. */
function prefabFeet(prefab: MapPrefabDocumentV2, object: MapObjectInstance, solid: boolean): readonly FootBox[] | null {
  // Cells without a drawing are an authored barrier.
  if (prefab.placements.length === 0) return null;
  const feet: FootBox[] = [];
  for (const placement of prefab.placements) {
    const bounds = objectBounds(placement.assetName);
    if (bounds === null) return null;
    if (!solid && bounds.solid !== true) continue;
    const x = (placement.tileX - prefab.pivot.tileX) * 16, y = (placement.tileY - prefab.pivot.tileY) * 16;
    for (const foot of bounds.feet) {
      const [left, top, right, bottom] = transformed(foot, placement.quarterTurns, placement.flipX, 1);
      feet.push(transformed([left + x, top + y, right + x, bottom + y], object.quarterTurns, object.flipX, object.scale ?? 1));
    }
  }
  return feet;
}
const QUARTER = TILE_SIZE_FIXED / 4;
/** True when one enabled map object also blocks boats on water (e.g. a ferry or a stone tower in a lake). */
export function mapObjectBlocksWater(document: MapObjectConnectionRecords, object: MapObjectInstance): boolean {
  const prefab = object.enabled ? mapObjectPrefab(document, object) : null;
  return prefab !== null && prefab.placements.some(placement => objectBounds(placement.assetName)?.water === true);
}
/** What one enabled map object blocks on the ground, in the order every producer lists it. */
export function mapObjectCollisionObstacles(document: MapObjectConnectionRecords, object: MapObjectInstance): readonly CollisionObstacle[] {
  const prefab = object.enabled ? mapObjectPrefab(document, object) : null;
  if (prefab === null) return [];
  const house = mapHouseFeet(prefab, object);
  if (house !== null) return footObstacles(house, object.tileX, object.tileY);
  const solid = prefab.cells.some(cell => cell.collisionMask !== 0);
  // Ground stamps are surfaces: they block only where their author drew cells.
  if (!solid && object.layer === 'ground') return [];
  const joined = mapObjectConnectionMasks(document).get(object.id);
  if (joined !== undefined) {
    const feet = joinFeet(joined.family, joined.mask);
    if (feet !== null) return solid || JOIN_BOUNDS[joined.family]!.solid === true ? footObstacles(feet, object.tileX, object.tileY) : [];
  }
  const feet = prefabFeet(prefab, object, solid);
  if (feet !== null) return footObstacles(feet, object.tileX, object.tileY);
  return mapObjectCollisionCells(document, object).flatMap(cell => {
    const obstacles: CollisionObstacle[] = [];
    for (let bit = 0; bit < 16; bit += 1) {
      if ((cell.collisionMask & (1 << bit)) === 0) continue;
      const left = cell.tileX * TILE_SIZE_FIXED + (bit % 4) * QUARTER, top = cell.tileY * TILE_SIZE_FIXED + Math.floor(bit / 4) * QUARTER;
      obstacles.push({ left, top, right: left + QUARTER - 1, bottom: top + QUARTER - 1 });
    }
    return obstacles;
  });
}

/** What one map landmark blocks on the ground, or null when its kind has no entry of its own. */
export function mapLandmarkFeetObstacles(
  landmarks: readonly MapLandmarkInstance[], landmark: MapLandmarkInstance,
): readonly CollisionObstacle[] | null {
  if (landmark.kind === 'farm_fence') return footObstacles(joinFeet('wood_fence', landmarkFenceMask(landmarks, landmark))!, landmark.tileX, landmark.tileY);
  const bounds = objectBoundsForKind(landmark.kind);
  return bounds === null ? null : footObstacles(bounds.feet.map(foot => transformed(foot, landmark.quarterTurns, landmark.flipX, landmark.scale ?? 1)), landmark.tileX, landmark.tileY);
}
const landmarkFences = new WeakMap<readonly MapLandmarkInstance[], ReadonlySet<string>>();
function landmarkFenceMask(landmarks: readonly MapLandmarkInstance[], landmark: MapLandmarkInstance): number {
  let fences = landmarkFences.get(landmarks);
  if (fences === undefined) {
    fences = new Set(landmarks.filter(row => row.enabled && (row.kind === 'farm_fence' || row.kind === 'farm_gate')).map(row => `${row.tileX}:${row.tileY}`));
    landmarkFences.set(landmarks, fences);
  }
  return fenceJoinMask(landmark.tileX, landmark.tileY, (x, y) => fences.has(`${x}:${y}`));
}

/** Foot boxes of the things of a plan, in pixels of the space. `object-bounds.json` states them, as for everything else that stands. */
export function roomThingBoxes(registry: ContentRegistry, plan: RoomPlan): readonly RoomBox[] {
  return (plan.things ?? []).flatMap(({ object, at: [x, y] }) => {
    const components = registry.objects.get(object)?.components, asset = components?.sprite?.asset;
    if (components?.collision?.blocksMovement !== true || asset === undefined) return [];
    // Older furniture states its base in its own row.
    const [half, depth] = components?.furniture ?? [], base: readonly RoomBox[] = typeof half === 'number' && typeof depth === 'number' ? [[-half, -depth, half, 0]] : [];
    return (objectBounds(asset)?.feet ?? base).map(([left, top, right, bottom]): RoomBox => [x + left, y + top, x + right, y + bottom]);
  });
}

export interface PlacedObjectRow {
  /** Identifies an authored fitting or a wheel that moves water. */
  readonly id?: bigint;
  readonly kind: string; readonly definitionId?: string;
  readonly tileX: number; readonly tileY: number;
  readonly open: boolean; readonly lit?: boolean; readonly stateJson?: string;
}
/** What is stored with a placed thing, or nothing if it cannot be read. */
function storedState(row: Pick<PlacedObjectRow, 'stateJson'>): Readonly<Record<string, string | number | boolean>> {
  try {
    const state: unknown = JSON.parse(row.stateJson || '{}');
    return typeof state === 'object' && state !== null && !Array.isArray(state) ? state as Record<string, string | number | boolean> : {};
  } catch { return {}; }
}
/** The pieces at the sides of a placed thing that join the walls round it: the piers of a gate. */
export function placedPosts(
  registry: Pick<ContentRegistry, 'objects' | 'tilesets'>, definition: ObjectContentDefinition | null, tileX: number, tileY: number,
): readonly (Pick<ConnectedObjectCell, 'tileX' | 'tileY' | 'family'> & { readonly definition: ObjectContentDefinition })[] {
  return (definition?.components.sprite?.posts ?? []).flatMap(({ object, tilesEast }) => {
    const post = registry.objects.get(object), family = connectedObjectDefinitionFamily(post, connectedObjectCatalogue(registry.tilesets));
    return post === undefined || post.retired === true || family === null ? [] : [{ tileX: tileX + tilesEast, tileY, family, definition: post }];
  });
}
/** A gate as it stands when it is open, or null for a thing that does not open to let people through. */
export function openedGate<Row extends PlacedObjectRow>(registry: ContentRegistry, row: Row): Row | null {
  const definition = placeableObjectDefinition(registry, row), { collision, overrides = [] } = definition?.components ?? {};
  if (collision?.when?.state !== 'open' && !overrides.some(({ when, sprite }) => sprite !== undefined && when['open'] === true)) return null;
  return { ...row, open: true, stateJson: JSON.stringify({ ...storedState(row), open: true }) };
}
/** A gate as it stands when it is shut, or null for a thing that does not open to let people through. */
export function closedGate<Row extends PlacedObjectRow>(registry: ContentRegistry, row: Row): Row | null {
  const definition = placeableObjectDefinition(registry, row), { collision, overrides = [] } = definition?.components ?? {};
  if (collision?.when?.state !== 'open' && !overrides.some(({ when, sprite }) => sprite !== undefined && when['open'] === true)) return null;
  return { ...row, open: false, stateJson: JSON.stringify({ ...storedState(row), open: false }) };
}
const sluices = new WeakMap<object, ReadonlyMap<string, RoomSluice>>();
/** The sluice a placed wheel moves, or nothing for any other thing. */
export function sluiceOfWheel(registry: Pick<ContentRegistry, 'spaces'>, { id }: Pick<PlacedObjectRow, 'id'>): RoomSluice | undefined {
  if (id === undefined || registry.spaces === undefined) return undefined;
  let known = sluices.get(registry.spaces);
  if (known === undefined) sluices.set(registry.spaces, known = new Map([...registry.spaces.values()].flatMap(space => space.retired === true ? [] : space.roomPlan?.sluices ?? []).map(sluice => [sluice.wheel, sluice])));
  return known.size === 0 ? undefined : known.get(String(id));
}
const turnedRow = (row: PlacedObjectRow): boolean => (storedState(row)['open'] ?? row.open) === true;
/** The wheels among everything placed that are turned now. */
export function turnedWheels(registry: Pick<ContentRegistry, 'spaces'>, rows: Iterable<PlacedObjectRow>): ReadonlySet<string> {
  const turned = new Set<string>();
  for (const row of rows) if (sluiceOfWheel(registry, row) !== undefined && turnedRow(row)) turned.add(String(row.id));
  return turned;
}
/** What each placed object blocks, a wheel with the ways it floods and the grates it holds. Pass every placed object that is standing in
 * the space: a fence takes its shape from the pieces beside it, as its drawing does. */
export function placedObjectObstacles(registry: ContentRegistry, rows: readonly PlacedObjectRow[]): readonly (readonly CollisionObstacle[])[] {
  const catalogue = connectedObjectCatalogue(registry.tilesets);
  const cells = new Map<PlacedObjectRow, ConnectedObjectCell>(), posts = new Map<PlacedObjectRow, readonly ConnectedObjectCell[]>();
  const definitions = rows.map(row => {
    const definition = placeableObjectDefinition(registry, row), family = connectedObjectDefinitionFamily(definition, catalogue);
    if (definition !== null && family !== null) cells.set(row, { tileX: row.tileX, tileY: row.tileY, elevation: 0, space: 0, family, definition });
    if (definition?.components.sprite?.posts !== undefined) posts.set(row, placedPosts(registry, definition, row.tileX, row.tileY).map(post => ({ ...post, elevation: 0, space: 0 })));
    return definition;
  });
  let index: ReturnType<typeof connectedObjectIndex> | undefined;
  const mask = (cell: ConnectedObjectCell) => (index ??= connectedObjectIndex([...cells.values(), ...[...posts.values()].flat()], catalogue))(cell);
  const body = (row: PlacedObjectRow, at: number): readonly CollisionObstacle[] => {
    if (!runtimePlaceableBlocksMovement(registry, row)) return [];
    // Use the actual feet of the room fitting, not a second, differently sized base.
    const fitting = row.id === undefined ? undefined : publicToolFitting(row.id);
    if (fitting && row.tileX === fitting[3] && row.tileY === fitting[4]) {
      const plan = registry.spaces.get(publicToolSpace(fitting[1]))?.roomPlan;
      if (plan) {
        const unit = FIXED_UNITS_PER_PIXEL;
        return roomThingBoxes(registry, { ...plan, things: plan.things?.filter(t => t.object === fitting[5]) ?? [] })
          .map(([l, t, r, b]) => ({ left: l * unit, top: t * unit, right: r * unit - 1, bottom: b * unit - 1 }));
      }
    }
    const cell = cells.get(row);
    if (cell !== undefined) {
      // A gate is drawn across its whole tile whatever stands beside it.
      const gate = definitions[at]!.components.sprite?.fenceJoin !== true;
      const feet = joinFeet(cell.family, mask(cell) | (gate ? FENCE_JOIN_EAST | FENCE_JOIN_WEST : 0));
      if (feet !== null) return footObstacles(feet, row.tileX, row.tileY, !connectedObjectIsTall(cell.family));
    }
    const sprite = definitions[at]?.components.sprite;
    // A gate that stands open has another picture, which stands on other feet.
    const asset = definitions[at]?.components.overrides?.some(({ sprite: other }) => other?.asset !== undefined) === true
      ? resolveObjectDefinitionAppearance(definitions[at]!, { open: row.open, ...storedState(row) }).sprite?.asset : sprite?.asset;
    const bounds = asset === undefined ? null : objectBounds(asset);
    // The travel tent has no rear room. The island tent’s guy ropes extend past the
    // north edge of the pitch, but only the canvas inside the pitch has solid feet.
    if (bounds && row.kind === 'camp_tent' && row.id !== undefined && isCampPiece(row.id)) {
      return footObstacles(bounds.feet.map(([l, t, r, b]) => [l, Math.max(t, -32), r, b]), row.tileX, row.tileY);
    }
    if (bounds !== null) return [...footObstacles(bounds.feet, row.tileX, row.tileY, LOW_OBJECTS.has(asset!)),
      ...(sprite!.parts ?? []).flatMap(part => part.flat === true ? [] : footObstacles(objectBounds(part.asset)?.feet ?? [], row.tileX, row.tileY - (part.rowsBack ?? 0)))];
    // Unavailable content stays solid rather than opening a passage.
    if (definitions[at] === null) return [tileObstacle(row.tileX, row.tileY)];
    return runtimeObjectFootprintTiles(registry, row).map(tile => tileObstacle(tile.tileX, tile.tileY));
  };
  return rows.map((row, index) => {
    const sides = posts.get(row), sluice = sluiceOfWheel(registry, row);
    if (sluice !== undefined) return [...body(row, index), ...roomLowObstacles(roomSluiceBoxes(sluice, turnedRow(row)))];
    return sides === undefined ? body(row, index) : [...body(row, index),
      ...sides.flatMap(post => footObstacles(joinFeet(post.family, mask(post)) ?? [], post.tileX, post.tileY, !connectedObjectIsTall(post.family)))];
  });
}
/** The tiles from which a placed thing joins its neighbours: its own, and those of its posts. */
export const placedJoinTiles = (registry: ContentRegistry, row: PlacedObjectRow): readonly { readonly tileX: number; readonly tileY: number }[] =>
  [row, ...placedPosts(registry, placeableObjectDefinition(registry, row), row.tileX, row.tileY)];
/** A chest row or a combat target: one drawing on one tile. A target is `low`, because it stops a shot by itself. */
export function standingObjectObstacles(
  assetName: string | undefined, tileX: number, tileY: number, low = assetName !== undefined && LOW_OBJECTS.has(assetName),
): readonly CollisionObstacle[] {
  const bounds = assetName === undefined ? null : objectBounds(assetName);
  return bounds === null ? [{ ...tileObstacle(tileX, tileY), ...(low ? { low } : {}) }] : footObstacles(bounds.feet, tileX, tileY, low);
}
export const CHEST_ASSET = 'prop_cf_chest';

/** A wild hive on its stump, or a nest on the ground. */
export function hiveObstacles(hive: { readonly kind: string; readonly tileX: number; readonly tileY: number }): readonly CollisionObstacle[] {
  return standingObjectObstacles(hive.kind === 'nest' ? 'prop_cf_bee_nest' : 'prop_cf_bee_hive', hive.tileX, hive.tileY);
}

/** Fence pieces all join: the homestead's boundary, whose gate is its southern exit. */
export function boundaryObstacles(
  tiles: readonly { readonly tileX: number; readonly tileY: number; readonly kind: 'fence' | 'gate' }[], gateOpen: boolean,
): readonly CollisionObstacle[] {
  const keys = new Set(tiles.map(tile => `${tile.tileX}:${tile.tileY}`));
  return tiles.flatMap(tile => tile.kind === 'gate' && gateOpen ? []
    : footObstacles(joinFeet('wood_fence', fenceJoinMask(tile.tileX, tile.tileY, (x, y) => keys.has(`${x}:${y}`)))!, tile.tileX, tile.tileY, true));
}
/** The tent's ground area; `homesteadTentFootprint` stays the area a tent reserves. */
export function homesteadTentObstacles(anchorX: number, anchorY: number, large: boolean): readonly CollisionObstacle[] {
  return footObstacles(objectBoundsForKind(large ? 'homestead_tent_large' : 'homestead_tent_marker')!.feet, anchorX, anchorY);
}
/** The bed and bookshelf every residence and Marlow's tent are built with. */
export function interiorFixtureObstacles(generator: string): readonly CollisionObstacle[] {
  if (generator !== 'residence' && generator !== 'marlow_tent') return [];
  const shelf = generator === 'marlow_tent' ? MARLOW_TENT_BOOKSHELF_TILE : RESIDENCE_BOOKSHELF_TILE;
  return [
    ...fixtureObstacles('residence_bed', RESIDENCE_BED_TILE.tileX, RESIDENCE_BED_TILE.tileY)!,
    ...fixtureObstacles('residence_bookshelf', shelf.tileX, shelf.tileY)!,
  ];
}
/** A table that holds items for everybody, such as the one in Marlow's tent. */
export function spaceSurfaceObstacles(registry: ContentRegistry, row: RuntimeSpaceSurfaceReference & { readonly kind: string }): readonly CollisionObstacle[] {
  const whole = runtimeSpaceSurfaceObstacle(registry, row);
  if (whole === null) return [];
  const bounds = objectBoundsForKind(row.kind);
  return bounds === null ? [whole] : footObstacles(bounds.feet, row.tileX, row.tileY);
}
/** Fixed room pieces, whose foot line is the top edge of their tile. */
export function fixtureObstacles(assetOrKind: string | undefined, tileX: number, tileY: number): readonly CollisionObstacle[] | null {
  const bounds = assetOrKind === undefined ? null : objectBoundsForKind(assetOrKind) ?? objectBounds(assetOrKind);
  return bounds === null ? null : footObstacles(bounds.feet, tileX, tileY - 1);
}
