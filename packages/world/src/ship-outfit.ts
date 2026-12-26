import { chance, type ChanceDb } from './chance.js';
import { table, t } from 'spacetimedb/server';
import { calendarAtTick, runtimeMaxStack, SIM_STEPS_PER_AUTHORITY_TICK, statelessRoll, type ContentRegistry } from '@orchard/sim';
import { SHIP_DATA } from '@orchard/sim/sailing';
import { fittedShip, holdLevel, netOut, SHIP_PARTS, shipPartOf } from '@orchard/sim/ship-parts';
import { groundAt, seaOf } from '@orchard/sim/sea-streams';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import { openHold, writeHold } from './filled-containers.js';
import { cartOfHold } from './horse-carts.js';
import type { WorldReducerContext } from './index.js';

/** What everybody sees of a ship: how full its hold is and what is fitted to it (wiki Roadmap/The Crossing North). A ship without a row is empty and plain. */
export const ship_outfit = table({ name: 'ship_outfit', public: true }, {
  boatId: t.u64().primaryKey(), /** 0 empty to 3 full. */ load: t.u8(), parts: t.array(t.string()),
});

type Identity = WorldReducerContext['sender'];
type OutfitDb = Pick<WorldReducerContext['db'], 'ship_outfit'>;
type HoldDb = Pick<WorldReducerContext['db'], 'ship_hold' | 'container' | 'placeable_container_cell' | 'inventory_overflow' | 'inventory_overflow_retry'>;
interface Boat { readonly id: bigint; readonly kind: string }

export const partsOf = (db: OutfitDb, boatId: bigint): readonly string[] => db.ship_outfit.boatId.find(boatId)?.parts ?? [];
/** The ship somebody sails, with everything fitted to it. Null for a rowing boat. */
export const shipOf = (db: OutfitDb, boat: Boat) => fittedShip(boat.kind, partsOf(db, boat.id));

function put(db: OutfitDb, boatId: bigint, change: { readonly load?: number; readonly parts?: string[] }): void {
  const row = db.ship_outfit.boatId.find(boatId);
  if (row === null) { if ((change.load ?? 0) > 0 || (change.parts?.length ?? 0) > 0) db.ship_outfit.insert({ boatId, load: 0, parts: [], ...change }); }
  else if (change.parts !== undefined || change.load !== row.load) db.ship_outfit.boatId.update({ ...row, ...change });
}
/** After anything went into a hold or out of it. A cart shows its load on its own row (`horse-carts.ts`). */
export function showLoad(db: OutfitDb & HoldDb, boatId: bigint): void {
  if (cartOfHold(boatId) !== null) return;
  const row = db.ship_hold.boatId.find(boatId), hold = row === null ? null : openHold(db, row);
  put(db, boatId, { load: hold === null ? 0 : holdLevel(hold.cells.length, hold.capacity) });
}

/** Whoever steers their own ship fits a part to it. Returns the item that is used up. */
export function fitPart(db: OutfitDb & HoldDb, actor: Identity, boat: Boat | null, itemKind: string): string {
  const part = shipPartOf(itemKind);
  if (part === null) throw new Error('ship_part_unknown');
  if (boat === null || SHIP_DATA[boat.kind] === undefined) throw new Error('ship_part_no_ship');
  if (db.ship_hold.boatId.find(boat.id)?.owner.isEqual(actor) !== true) throw new Error('ship_of_somebody_else');
  const parts = partsOf(db, boat.id);
  if (parts.includes(part)) throw new Error('ship_part_fitted');
  put(db, boat.id, { parts: [...parts, part] });
  return itemKind;
}
/** The ship is gone. What was fitted to it goes to its owner with the cargo; so this is asked before the hold is given up. */
export function loseOutfit(db: OutfitDb & HoldDb, boatId: bigint, give: (owner: Identity, itemKind: string) => void): void {
  const owner = db.ship_hold.boatId.find(boatId)?.owner;
  if (owner !== undefined) for (const part of partsOf(db, boatId)) { const item = SHIP_PARTS[part]?.item; if (item !== undefined) give(owner, item); }
  db.ship_outfit.boatId.delete(boatId);
}

/** One tick of a ship that may have a net out: one catch in so many tiles of water, more often where the fish are. Into the hold, as far as there is room. */
export function haulNet(db: OutfitDb & HoldDb & ChanceDb, registry: ContentRegistry, boat: Boat, helm: Parameters<typeof netOut>[1],
  from: { readonly spaceId: number; readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }, calendarTick: bigint, tick: bigint): boolean {
  const net = SHIP_DATA[boat.kind]?.net;
  if (net === undefined || !netOut(boat.kind, helm)) return false;
  const way = Math.round(Math.hypot(to.x - from.x, to.y - from.y)), sea = seaOf(registry, from.spaceId);
  if (way === 0 || sea === null) return false;
  const tiles = groundAt(sea, to, calendarAtTick(Number(calendarTick) * SIM_STEPS_PER_AUTHORITY_TICK)) === null ? net.tiles : net.groundTiles;
  if (statelessRoll(chance(db, ['ship.net', boat.id, tick]), tiles * TILE_SIZE_FIXED) > way) return false;
  const row = db.ship_hold.boatId.find(boat.id);
  if (row === null) return false;
  const hold = openHold(db, row), most = runtimeMaxStack(registry, net.item) ?? 1;
  const stack = hold.cells.find(({ itemKind, quantity }) => itemKind === net.item && quantity < most), taken = new Set(hold.cells.map(({ index }) => index));
  const free = stack !== undefined ? -1 : Array.from({ length: hold.capacity }, (_, index) => index).find(index => !taken.has(index));
  if (free === undefined) return false;
  writeHold(db, hold, stack !== undefined ? hold.cells.map(cell => cell === stack ? { ...cell, quantity: cell.quantity + 1 } : cell)
    : [...hold.cells, { index: free, itemKind: net.item, quantity: 1, durability: 0, lit: false }].sort((a, b) => a.index - b.index));
  if (stack === undefined) showLoad(db, boat.id);
  return true;
}
