import { table, t } from 'spacetimedb/server';
import { positionCollides, type CollisionMap, type ContentRegistry } from '@orchard/sim';
import { PASSAGE_REACH, crewPassage, crewPlace, crewPlaces, crewShip, passageEnd, passageFare, passageNow, passageOf, passagePlace, seaPassages, type SeaPassage } from '@orchard/sim/sea-passage';
import { headingFacing } from '@orchard/sim/sailing';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import type { WorldReducerContext } from './index.js';

/** Who rides on a passage (wiki Roadmap/The Crossing North). Everybody sees it, so that everybody draws them on deck. The craft itself has no row: it goes by the clock. */
export const passage_rider = table({ name: 'passage_rider', public: true }, {
  identity: t.identity().primaryKey(), passage: t.string(), /** Where they want to go: the first or the second end. */ toEnd: t.u8(), place: t.u8(), paid: t.u32(),
});

type Identity = WorldReducerContext['sender'];
type Db = Pick<WorldReducerContext['db'], 'passage_rider' | 'player_wallet'>;
interface Place { readonly spaceId: number; readonly x: number; readonly y: number }
const FIXED_PER_PIXEL = TILE_SIZE_FIXED / 16;

/** The passage somebody can go aboard from here, or null. */
export function passageHere(registry: ContentRegistry, from: Place): { readonly passage: SeaPassage; readonly end: 0 | 1 } | null {
  for (const passage of seaPassages(registry)) for (const end of [0, 1] as const) {
    const { spaceId, tileX, tileY } = passageEnd(passage, end), dx = from.x / TILE_SIZE_FIXED - tileX - .5, dy = from.y / TILE_SIZE_FIXED - tileY - .5;
    if (spaceId === from.spaceId && dx * dx + dy * dy <= PASSAGE_REACH * PASSAGE_REACH) return { passage, end };
  }
  return null;
}
/** Pays and goes aboard, while the craft lies here. */
export function boardPassage(db: Db, registry: ContentRegistry, who: Identity, from: Place, tick: bigint): Place {
  const here = passageHere(registry, from);
  if (here === null) throw new Error('passage_not_here');
  if (db.passage_rider.identity.find(who) !== null) throw new Error('passage_aboard');
  const { passage, end } = here, now = passageNow(passage, Number(tick));
  if (!now.waiting || now.end !== end) throw new Error('passage_away');
  const taken = new Set([...db.passage_rider.iter()].filter(rider => rider.passage === passage.id).map(({ place }) => place)), place = Array.from({ length: passage.places }, (_, one) => one).find(one => !taken.has(one));
  if (place === undefined) throw new Error('passage_full');
  const wallet = db.player_wallet.identity.find(who), price = BigInt(passageFare(passage, end));
  if (wallet === null || wallet.balanceBronze < price) throw new Error('passage_too_dear');
  if (price > 0n) db.player_wallet.identity.update({ ...wallet, balanceBronze: wallet.balanceBronze - price });
  db.passage_rider.insert({ identity: who, passage: passage.id, toEnd: 1 - end, place, paid: Number(price) });
  return riderAt(passage, now, place);
}
/** Goes ashore again before it leaves, and has the money back. */
export function leavePassage(db: Db, registry: ContentRegistry, who: Identity, tick: bigint): { readonly passage: SeaPassage; readonly end: 0 | 1 } {
  const rider = db.passage_rider.identity.find(who), passage = rider === null ? null : passageOf(registry, rider.passage);
  if (rider === null || passage === null) throw new Error('passage_not_aboard');
  const now = passageNow(passage, Number(tick));
  if (!now.waiting) throw new Error('passage_under_way');
  const wallet = db.player_wallet.identity.find(who);
  if (wallet !== null && rider.paid > 0 && now.end !== rider.toEnd) db.player_wallet.identity.update({ ...wallet, balanceBronze: wallet.balanceBronze + BigInt(rider.paid) });
  db.passage_rider.identity.delete(who);
  return { passage, end: now.end };
}
/** Goes along on a ship that somebody else steers. Whoever is not in the game gives up their place when no other is left; the answer names them, for they must be put on land. */
export function joinCrew(db: Pick<Db, 'passage_rider'>, who: Identity, boat: { readonly id: bigint; readonly kind: string }, online: (who: Identity) => boolean): Identity | null {
  if (db.passage_rider.identity.find(who) !== null) throw new Error('passage_aboard');
  const passage = crewPassage(boat.id), aboard = [...db.passage_rider.iter()].filter(rider => rider.passage === passage), taken = new Set(aboard.map(({ place }) => place));
  let place = Array.from({ length: crewPlaces(boat.kind) }, (_, one) => one).find(one => !taken.has(one)), out: Identity | null = null;
  if (place === undefined) {
    const away = aboard.find(({ identity }) => !online(identity));
    if (away === undefined) throw new Error('passage_full');
    place = away.place; out = away.identity; db.passage_rider.identity.delete(away.identity);
  }
  db.passage_rider.insert({ identity: who, passage, toEnd: 0, place, paid: 0 });
  return out;
}
export interface CrewedShip { readonly kind: string; readonly spaceId: number; readonly x: number; readonly y: number; readonly heading: number }
export function crewAt({ kind, spaceId, x, y, heading }: CrewedShip, place: number): Place & { readonly facing: string } {
  const [right, down] = crewPlace(kind, heading, place);
  return { spaceId, x: Math.round(x + right * FIXED_PER_PIXEL), y: Math.round(y + down * FIXED_PER_PIXEL), facing: headingFacing(heading) };
}
export function riderAt(passage: SeaPassage, now: ReturnType<typeof passageNow>, place: number): Place & { readonly facing: string } {
  const [x, y] = passagePlace(passage.craft, now.heading, place);
  return { spaceId: now.spaceId, x: Math.round(now.x * TILE_SIZE_FIXED + x * FIXED_PER_PIXEL), y: Math.round(now.y * TILE_SIZE_FIXED + y * FIXED_PER_PIXEL), facing: headingFacing(now.heading) };
}
/** Free ground where the passage ends, the nearest first. */
export function ashore(passage: SeaPassage, end: 0 | 1, ground: CollisionMap): Place {
  const { spaceId, tileX, tileY } = passageEnd(passage, end), at = (dx: number, dy: number) => ({ spaceId, x: (tileX + dx) * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: (tileY + dy) * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 });
  for (let ring = 0; ring <= PASSAGE_REACH; ring += 1) for (let dy = -ring; dy <= ring; dy += 1) for (let dx = -ring; dx <= ring; dx += 1)
    if (Math.max(Math.abs(dx), Math.abs(dy)) === ring && !positionCollides(at(dx, dy), ground)) return at(dx, dy);
  return at(0, 0);
}

/** A harbour on this side of a sea crossing, for crew too far out to reach any bank. */
export function rescueHarbour(registry: ContentRegistry, spaceId: number, ground: CollisionMap): Place | null {
  for (const route of seaPassages(registry)) {
    if (route.craft !== 'ship' || passageEnd(route, 0).spaceId === passageEnd(route, 1).spaceId) continue;
    for (const end of [0, 1] as const) {
      if (passageEnd(route, end).spaceId !== spaceId) continue;
      const bank = ashore(route, end, ground);
      if (!positionCollides(bank, ground)) return bank;
    }
  }
  return null;
}

export interface PassageServices {
  readonly position: (who: Identity) => (Place & { readonly facing: string }) | null;
  /** Carries somebody along on deck. */ readonly carry: (who: Identity, to: Place & { readonly facing: string }) => void;
  /** Puts somebody on land; they are no rider any more. */ readonly land: (who: Identity, to: Place) => void;
  readonly ground: (spaceId: number) => CollisionMap;
  /** A ship that somebody steers, or lay still; null when it is gone. */ readonly ship: (id: bigint) => CrewedShip | null;
  /** Whoever lost the ship under their feet comes to the nearest bank. */ readonly overboard: (who: Identity) => void;
}
/** One tick of all passages: riders go along, and ashore where they wanted to go. A passage that was closed lands them where it began. */
export function tickPassages(db: Db, registry: ContentRegistry, tick: bigint, { position, carry, land, ground, ship, overboard }: PassageServices): void {
  for (const rider of [...db.passage_rider.iter()]) {
    const crewed = crewShip(rider.passage);
    if (crewed !== null) {
      const under = ship(crewed), from = position(rider.identity);
      if (under !== null && from !== null) { const to = crewAt(under, rider.place); if (to.x !== from.x || to.y !== from.y || to.spaceId !== from.spaceId || to.facing !== from.facing) carry(rider.identity, to); }
      else { db.passage_rider.identity.delete(rider.identity); if (from !== null) overboard(rider.identity); }
      continue;
    }
    const passage = passageOf(registry, rider.passage), here = position(rider.identity);
    if (here === null || passage === null) {
      db.passage_rider.identity.delete(rider.identity);
      // A passage that is closed while somebody rides puts them ashore where it begins.
      const closed = [...registry.seas.values()].flatMap(({ passages }) => passages).find(({ id }) => id === rider.passage), end = closed?.ends[0], spaceId = closed === undefined ? undefined : registry.spaces.get(closed.legs[0]!.space)?.spaceId;
      if (here !== null && end !== undefined && spaceId !== undefined) land(rider.identity, { spaceId, x: end.at[0] * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: end.at[1] * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 });
      else if (here !== null) overboard(rider.identity);
      continue;
    }
    const now = passageNow(passage, Number(tick));
    if (now.waiting && now.end === rider.toEnd) { db.passage_rider.identity.delete(rider.identity); land(rider.identity, ashore(passage, now.end, ground(passageEnd(passage, now.end).spaceId))); }
    else carry(rider.identity, riderAt(passage, now, rider.place));
  }
}
