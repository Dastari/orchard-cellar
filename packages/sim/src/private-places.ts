import { parseContentDefinition, type SupportedContentDefinition } from './content/definitions.js';
import type { ContentRegistry } from './content/registry.js';
import { validateContentDefinitions } from './content/validate.js';
import { compiledSpaceProjection, type SpaceContentDefinition } from './content/world-definition.js';
import { PLAYER_HITBOX_FOOT_OFFSET, positionCollides } from './movement.js';
import { roomPlanCollisionForSpace } from './room-plan-space.js';
import { TILE_SIZE_FIXED } from './state.js';

/**
 * Private places: spaces that are not in the content everybody is sent.
 *
 * Each is an ordinary space with a room plan, and owns all its doors: the ways in from elsewhere and the ways out. A way
 * in has to be found. A way back to an open or previously visited space is known on arrival.
 */
export const PRIVATE_SPACES = { first: 64_000, last: 65_399 } as const, PRIVATE_DOORS = { first: 4_200_000_000, last: 4_200_999_999 } as const;
export const isPrivateSpace = (spaceId: number): boolean => spaceId >= PRIVATE_SPACES.first && spaceId <= PRIVATE_SPACES.last;

export interface PrivateDoor {
  readonly id: number; readonly kind: string; readonly place: number;
  readonly fromSpace: number; readonly fromTileX: number; readonly fromTileY: number;
  readonly toSpace: number; readonly toTileX: number; readonly toTileY: number;
}

export function parsePrivatePlace(json: string | object): SpaceContentDefinition {
  const raw: unknown = typeof json === 'string' ? JSON.parse(json) : json;
  // Check before parsing, since the general content parser can discard unknown fields.
  if (raw === null || typeof raw !== 'object' || !roomFieldsOnly(raw)) throw new Error('expected_a_quiet_room_plan');
  const definition = parseContentDefinition('space', raw);
  if (definition.kind !== 'space') throw new Error('private_place_is_not_a_space');
  return definition;
}

/** The content with these places in it. What is already in the open always wins, so a place can never cover it. */
export function registryWithPlaces(registry: ContentRegistry, places: readonly SpaceContentDefinition[], contentHash = registry.contentHash): ContentRegistry {
  const taken = new Set([...registry.spaces.values()].map(({ spaceId }) => spaceId));
  const added = places.filter(({ id, spaceId }) => !registry.definitions.has(id) && !taken.has(spaceId));
  if (added.length === 0) return registry;
  const entries = added.map((space) => [space.id, space] as const);
  return Object.freeze({
    ...registry, contentHash,
    definitions: new Map<string, SupportedContentDefinition>([...registry.definitions, ...entries]),
    spaces: new Map<string, SpaceContentDefinition>([...registry.spaces, ...entries]),
    compiled: Object.freeze({ ...registry.compiled, spaces: Object.freeze([...registry.compiled.spaces, ...added.map(compiledSpaceProjection)]) }),
  });
}

/** The doors of these places, as the world uses them. `registry` has the places in it. */
export const privateDoors = (registry: ContentRegistry, places: readonly SpaceContentDefinition[]): readonly PrivateDoor[] => places.flatMap((place) => (place.portals ?? []).flatMap((door) => {
  const from = registry.spaces.get(door.fromSpace)?.spaceId, to = registry.spaces.get(door.toSpace)?.spaceId;
  return from === undefined || to === undefined ? [] : [{ id: Number(door.runtimeId), kind: door.portalKind, place: place.spaceId,
    fromSpace: from, fromTileX: door.fromTileX, fromTileY: door.fromTileY, toSpace: to, toTileX: door.toTileX, toTileY: door.toTileY }];
}));

/** What somebody knows who has found these doors: each place they lead to, with the doors of it that are known. */
export function knownPlaces(found: Iterable<PrivateDoor>, doorsOf: (place: number) => Iterable<PrivateDoor>): ReadonlyMap<number, ReadonlySet<number>> {
  const known = new Map<number, Set<number>>();
  for (const door of found) {
    for (const space of [door.fromSpace, door.toSpace]) if (isPrivateSpace(space) && !known.has(space)) known.set(space, new Set());
    known.get(door.place)?.add(door.id);
  }
  // A route back may be shown. Never expand the graph into the next undiscovered room.
  for (const [space, ids] of known) for (const door of doorsOf(space)) {
    if (door.fromSpace === space && (!isPrivateSpace(door.toSpace) || known.has(door.toSpace))) ids.add(door.id);
  }
  return known;
}

/** The way back in, for somebody who comes out through a door they had not found from the other side. */
export const wayBack = (doors: Iterable<PrivateDoor>, out: PrivateDoor): PrivateDoor | undefined => [...doors].find((door) => door.place === out.place
  && door.fromSpace === out.toSpace && door.toSpace === out.fromSpace && Math.abs(door.fromTileX - out.toTileX) <= 1 && Math.abs(door.fromTileY - out.toTileY) <= 1);

/** The place as somebody is sent it: without the doors they have not found. */
export const placeWithDoors = (place: SpaceContentDefinition, known: ReadonlySet<number>): SpaceContentDefinition =>
  ({ ...place, portals: (place.portals ?? []).filter(({ runtimeId }) => known.has(Number(runtimeId))) });

/** Fields that the world copies into tables everybody can read, or that belong to other kinds of spaces. */
const ROOM_FIELDS = new Set<string>([
  'id', 'kind', 'schemaVersion', 'retired', 'replacement', 'spaceId', 'name', 'sizeTiles', 'generator', 'environment',
  'ambient', 'weather', 'audioBed', 'ownerOnly', 'roomPlan', 'sight', 'portals',
] satisfies (keyof SpaceContentDefinition)[]);
function roomFieldsOnly(raw: object): boolean {
  return Object.entries(raw).every(([key, value]) => value === undefined || ROOM_FIELDS.has(key));
}

/** Everything that is wrong with the places, for the content as it would be. An empty list means that they fit. */
export function privatePlaceProblems(registry: ContentRegistry, places: readonly SpaceContentDefinition[]): readonly string[] {
  const problems: string[] = [], ids = new Set<string>(), spaces = new Set<number>(), doors = new Set<string>();
  const open = new Set([...registry.spaces.values()].flatMap(({ portals }) => (portals ?? []).map(({ runtimeId }) => runtimeId))), taken = new Set([...registry.spaces.values()].map(({ spaceId }) => spaceId));
  for (const place of places) {
    const wrong = (what: string) => { problems.push(`${place.id}: ${what}`); };
    if (registry.definitions.has(place.id) || ids.has(place.id)) wrong('the id is taken');
    if (taken.has(place.spaceId) || spaces.has(place.spaceId)) wrong(`the space number ${place.spaceId} is taken`);
    if (!isPrivateSpace(place.spaceId)) wrong(`the space number must be ${PRIVATE_SPACES.first} to ${PRIVATE_SPACES.last}`);
    if (place.generator !== 'room_plan' || place.roomPlan === undefined) wrong('it must be a room plan');
    if (place.retired === true) wrong('take the file away instead of retiring it');
    if (!roomFieldsOnly(place)) wrong('only a quiet room plan and its doors are allowed');
    ids.add(place.id); spaces.add(place.spaceId);
    for (const door of place.portals ?? []) {
      const number = Number(door.runtimeId);
      if (open.has(door.runtimeId) || doors.has(door.runtimeId)) wrong(`the door number ${door.runtimeId} is taken`);
      if (!Number.isInteger(number) || String(number) !== door.runtimeId || !(number >= PRIVATE_DOORS.first && number <= PRIVATE_DOORS.last)) wrong(`the door number ${door.runtimeId} must be ${PRIVATE_DOORS.first} to ${PRIVATE_DOORS.last}`);
      if ((door.fromSpace === place.id) === (door.toSpace === place.id)) wrong(`the door ${door.runtimeId} must lead in or out`);
      doors.add(door.runtimeId);
    }

  }
  if (problems.length > 0) return problems;
  const whole = registryWithPlaces(registry, places);
  for (const { definitionId, message } of validateContentDefinitions([...whole.definitions.values()]).errors) if (definitionId !== undefined && ids.has(definitionId)) problems.push(`${definitionId}: ${message}`);
  // One uses a door from a tile beside it, and comes out exactly on the tile behind it.
  for (const place of places) for (const door of place.portals ?? []) for (const [space, tileX, tileY, reach] of [[door.fromSpace, door.fromTileX, door.fromTileY, 1], [door.toSpace, door.toTileX, door.toTileY, 0]] as const) {
    const definition = whole.spaces.get(space), collision = definition?.roomPlan === undefined ? null : roomPlanCollisionForSpace(whole, definition.spaceId);
    if (definition === undefined || definition.retired === true) { problems.push('unknown endpoint'); continue; }
    if (tileX < 0 || tileY < 0 || tileX >= definition.sizeTiles || tileY >= definition.sizeTiles) { problems.push(`${place.id}: the door ${door.runtimeId} lies outside`); continue; }
    const stands = (x: number, y: number) => collision === null || !positionCollides({ x: x * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: y * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 + PLAYER_HITBOX_FOOT_OFFSET }, collision);
    const beside = Array.from({ length: (reach * 2 + 1) ** 2 }, (_, at) => stands(tileX - reach + at % (reach * 2 + 1), tileY - reach + Math.floor(at / (reach * 2 + 1))));
    if (!beside.includes(true)) problems.push(`${place.id}: nobody can stand at the door ${door.runtimeId}, tile ${tileX},${tileY}`);
  }
  // A cycle alone is insufficient. Trace both directions starting in public space.
  const routes = privateDoors(whole, places), safe = new Set<number>(), reachable = new Set<number>();
  for (let previous = -1; previous !== safe.size + reachable.size;) {
    previous = safe.size + reachable.size;
    for (const door of routes) {
      if (!isPrivateSpace(door.toSpace) || safe.has(door.toSpace)) safe.add(door.fromSpace);
      if (!isPrivateSpace(door.fromSpace) || reachable.has(door.fromSpace)) reachable.add(door.toSpace);
    }
  }
  if (places.some(place => !safe.has(place.spaceId))) problems.push('no way out');
  if (places.some(place => !reachable.has(place.spaceId))) problems.push('no way in');
  return problems;
}
