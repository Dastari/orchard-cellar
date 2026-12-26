import { SenderError, table, t } from 'spacetimedb/server';
import { contentDefinitionsHash, type ContentRegistry } from '@orchard/sim';
import {
  isPrivateSpace, knownPlaces, parsePrivatePlace, placeWithDoors, privateDoors, privatePlaceProblems, registryWithPlaces, wayBack, type PrivateDoor,
} from '@orchard/sim/private-places';
import type { SpaceContentDefinition } from '@orchard/sim/content/world-definition';
import type { WorldReducerContext as Context } from './index.js';

/**
 * Places that are not in the content everybody is sent. The world keeps them
 * in private tables and sends a place only to a character who has found a door to it.
 */
export const private_place = table({ name: 'private_place' }, { spaceId: t.u16().primaryKey(), json: t.string(), hash: t.string() });
/** The same columns as `space_portal`, which everybody can read. */
export const private_place_door = table(
  { name: 'private_place_door', indexes: [{ accessor: 'by_from_space', algorithm: 'btree', columns: ['fromSpace'] }, { accessor: 'by_place', algorithm: 'btree', columns: ['place'] }] },
  {
    id: t.u32().primaryKey(), kind: t.string(), place: t.u16(),
    fromSpace: t.u16(), fromTileX: t.u16(), fromTileY: t.u16(), toSpace: t.u16(), toTileX: t.u16(), toTileY: t.u16(),
  },
);
export const player_private_door = table(
  { name: 'player_private_door', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] },
  { id: t.string().primaryKey(), identity: t.identity(), door: t.u32() },
);
// One indexed entry for the current visit, separate from permanent discoveries.
export const private_visit = table(
  { name: 'private_visit', indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }] },
  { account: t.identity().primaryKey(), spaceId: t.u16() },
);

export function currentVisit(ctx: Db, account: Who, spaceId: number): void {
  ctx.db.private_visit.account.delete(account);
  if (isPrivateSpace(spaceId)) ctx.db.private_visit.insert({ account, spaceId });
}

export const ownPrivatePlaceRow = t.object('OwnPrivatePlaceRecord', { spaceId: t.u16(), json: t.string() });

type Db = Pick<Context, 'db'>;
type Who = Context['sender'];

/** A row with the same number and hash is always the same place, so it is read once. */
const read = new Map<string, SpaceContentDefinition>();
function placeOf({ spaceId, json, hash }: { readonly spaceId: number; readonly json: string; readonly hash: string }): SpaceContentDefinition {
  const key = `${spaceId}:${hash}`;
  let place = read.get(key);
  if (place === undefined) read.set(key, place = parsePrivatePlace(json));
  return place;
}

const merged = new WeakMap<ContentRegistry, Map<string, ContentRegistry>>();
/** The content as it is in this space. Only a private place adds anything: itself. Nothing that is sent out may be read from it. */
export function registryAt(ctx: Db, open: ContentRegistry, spaceId: number): ContentRegistry {
  if (!isPrivateSpace(spaceId)) return open;
  const row = ctx.db.private_place.spaceId.find(spaceId);
  if (row === null) return open;
  let known = merged.get(open);
  if (known === undefined) merged.set(open, known = new Map());
  let whole = known.get(row.hash);
  if (whole === undefined) known.set(row.hash, whole = registryWithPlaces(open, [placeOf(row)], `${open.contentHash}+${row.hash}`));
  return whole;
}

/** The places a character knows, with the doors of each. */
function known(ctx: Db, who: Who): ReturnType<typeof knownPlaces> {
  const found = [...ctx.db.player_private_door.by_identity.filter(who)].flatMap(({ door }) => ctx.db.private_place_door.id.find(door) ?? []);
  return knownPlaces(found, (place) => ctx.db.private_place_door.by_place.filter(place));
}

/** What the caller has found: each place with the doors of it that they know. */
export function ownPrivatePlaceRows(ctx: Pick<Context, 'db' | 'sender'>): { spaceId: number; json: string }[] {
  return [...known(ctx, ctx.sender)].flatMap(([spaceId, doors]) => {
    const row = ctx.db.private_place.spaceId.find(spaceId);
    return row === null ? [] : [{ spaceId, json: JSON.stringify(placeWithDoors(placeOf(row), doors)) }];
  });
}

/** A door the character knows. One that is there and one that is not give the same answer to everybody else. */
export function privateDoorFor(ctx: Db, who: Who, id: number): PrivateDoor | null {
  const door = ctx.db.private_place_door.id.find(id);
  return door !== null && known(ctx, who).get(door.place)?.has(id) === true ? door : null;
}

function remember(ctx: Db, who: Who, door: PrivateDoor): void {
  const id = JSON.stringify([who.toHexString(), door.id]);
  if (ctx.db.player_private_door.id.find(id) === null) ctx.db.player_private_door.insert({ id, identity: who, door: door.id });
}

/** Somebody feels along the wall. What is in reach is theirs from now on; when nothing is there, nothing is said. */
export function findDoors(ctx: Db, who: Who, space: number, inReach: (door: PrivateDoor) => boolean): void {
  const candidates = [...ctx.db.private_place_door.by_from_space.filter(space)].filter(door => isPrivateSpace(door.toSpace) && inReach(door));
  if (candidates.length === 0) return;
  const learned = known(ctx, who);
  const door = candidates.find(one => !learned.get(one.place)?.has(one.id));
  if (door !== undefined) remember(ctx, who, door);
}

/** Who comes out through a door knows it from the other side as well. */
export function cameOut(ctx: Db, who: Who, door: PrivateDoor): void {
  const back = door.fromSpace === door.place ? wayBack(ctx.db.private_place_door.by_from_space.filter(door.toSpace), door) : undefined;
  if (back !== undefined) remember(ctx, who, back);
}

/** Changed content must not take away what a private place stands on. */
export const privatePlacesFit = (ctx: Db, next: ContentRegistry): boolean => {
  const places = [...ctx.db.private_place.iter()].map(placeOf);
  return places.length === 0 || privatePlaceProblems(next, places).length === 0;
};

/** What the release compares with its folder. */
export const privatePlacesHash = (ctx: Db): string => contentDefinitionsHash([...ctx.db.private_place.iter()].map(placeOf));

/**
 * Puts exactly these places in the place of those before. Nothing of them is said in an error: errors are sent out.
 * `sendOut` is called for each place that is gone, with the door people leave it by.
 */
export function replacePrivatePlaces(ctx: Db, open: ContentRegistry, source: string, sendOut: (space: number, door: PrivateDoor) => void): void {
  let places: readonly SpaceContentDefinition[];
  try { places = (JSON.parse(source) as object[]).map(parsePrivatePlace); } catch { throw new SenderError('private_places_unreadable'); }
  if (privatePlaceProblems(open, places).length > 0) throw new SenderError('private_places_do_not_fit');
  const next = privateDoors(registryWithPlaces(open, places), places), before = [...ctx.db.private_place_door.iter()];
  if (next.some(({ id }) => ctx.db.space_portal.id.find(id) !== null)) throw new SenderError('private_places_do_not_fit');
  const stays = new Set(places.map(({ spaceId }) => spaceId));
  // A removed or reassigned door cannot grant access to a new room.
  for (const row of [...ctx.db.player_private_door.iter()]) {
    const previous = ctx.db.private_place_door.id.find(row.door);
    if (!next.some(door => door.id === row.door && door.fromSpace === previous?.fromSpace && door.toSpace === previous.toSpace))
      ctx.db.player_private_door.id.delete(row.id);
  }
  for (const { spaceId } of [...ctx.db.private_place.iter()]) {
    const out = stays.has(spaceId) ? undefined : wayOut(before, spaceId);
    if (out !== undefined) sendOut(spaceId, out);
    ctx.db.private_place.spaceId.delete(spaceId);
  }
  for (const { id } of before) ctx.db.private_place_door.id.delete(id);
  for (const place of places) ctx.db.private_place.insert({ spaceId: place.spaceId, json: JSON.stringify(place), hash: contentDefinitionsHash([place]) });
  for (const door of next) ctx.db.private_place_door.insert({ ...door });
}
export const privateExit = (ctx: Db, spaceId: number): PrivateDoor | undefined => wayOut([...ctx.db.private_place_door.iter()], spaceId);

/** A door that leads into the open, through other places if need be. */
function wayOut(doors: readonly PrivateDoor[], from: number): PrivateDoor | undefined {
  const seen = new Set([from]), next = [from];
  for (let space = next.shift(); space !== undefined; space = next.shift()) for (const door of doors) if (door.fromSpace === space && !seen.has(door.toSpace)) {
    if (!isPrivateSpace(door.toSpace)) return door;
    seen.add(door.toSpace); next.push(door.toSpace);
  }
  return undefined;
}
