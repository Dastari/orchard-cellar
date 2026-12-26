import { table, t } from 'spacetimedb/server';
import { openHold, writeHold } from './filled-containers.js';
import type { WorldReducerContext } from './index.js';

type Identity = WorldReducerContext['sender'];
type ShipBoatDb = Pick<WorldReducerContext['db'], 'ship_boat' | 'ship_hold' | 'world_npc'>;
type CargoDb = Pick<WorldReducerContext['db'], 'ship_boat' | 'ship_hold' | 'container' | 'placeable_container_cell' | 'inventory_overflow' | 'inventory_overflow_retry'>;

/** The rowing boat of a ship while it is in the water. One that is aboard has no row, and no entity either. */
export const ship_boat = table({ name: 'ship_boat' }, {
  boatId: t.u64().primaryKey(), shipId: t.u64().unique(),
  /** Who let it down. */ crew: t.identity(),
});

const outing = (db: Pick<ShipBoatDb, 'ship_boat'>, id: bigint) => db.ship_boat.boatId.find(id) ?? db.ship_boat.shipId.find(id);
/** A ship whose people went ashore in its boat waits for them, and so does the boat: nobody else takes either, or they would be left behind. */
export function mayBoard(db: Pick<ShipBoatDb, 'ship_boat' | 'ship_hold'>, id: bigint, actor: Identity): boolean {
  const out = outing(db, id);
  return out === null || out.crew.isEqual(actor) || db.ship_hold.boatId.find(out.shipId)?.owner.isEqual(actor) === true;
}
/** Nobody can sink the empty ship or the empty boat of people who are ashore either. */
export const waitsForCrew = (db: Pick<ShipBoatDb, 'ship_boat'>, { id, rider }: { readonly id: bigint; readonly rider: Identity | undefined }): boolean => rider === undefined && outing(db, id) !== null;
/** Whether this ship's rowing boat is currently stowed aboard rather than out on the water. Hook for deck drawing. */
export const hasBoatAboard = (db: Pick<ShipBoatDb, 'ship_boat'>, shipId: bigint): boolean => db.ship_boat.shipId.find(shipId) === null;

/** The numbers of boats are used again. What was between a ship and its boat ends with either of them. */
export function forgetOuting(db: Pick<ShipBoatDb, 'ship_boat'>, id: bigint): void {
  db.ship_boat.boatId.delete(id);
  db.ship_boat.shipId.delete(id);
}
/** The boat of a ship that comes aboard again: null while it is aboard already, `out` while somebody else sits in it. */
export function boatToTakeUp(db: ShipBoatDb, shipId: bigint, actor: Identity): bigint | 'out' | null {
  const out = db.ship_boat.shipId.find(shipId);
  if (out === null) return null;
  const rider = db.world_npc.id.find(out.boatId)?.rider;
  return rider === undefined || rider.isEqual(actor) ? out.boatId : 'out';
}

/** What lay in the boat goes into the hold of the ship, as far as there is room and both belong to one person. The rest stays in the boat. Returns what went over. */
export function stowBoatCargo(db: CargoDb, boatId: bigint, shipId: bigint): readonly { readonly itemKind: string; readonly quantity: number }[] {
  const from = db.ship_hold.boatId.find(boatId), to = db.ship_hold.boatId.find(shipId);
  if (from === null || to === null || !from.owner.isEqual(to.owner)) return [];
  const boat = openHold(db, from), ship = openHold(db, to), used = new Set(ship.cells.map(({ index }) => index));
  const free = Array.from({ length: ship.capacity }, (_, index) => index).filter(index => !used.has(index)), moved = boat.cells.slice(0, free.length);
  if (moved.length === 0) return [];
  writeHold(db, boat, boat.cells.slice(moved.length));
  writeHold(db, ship, [...ship.cells, ...moved.map((cell, at) => ({ ...cell, index: free[at]! }))].sort((a, b) => a.index - b.index));
  return moved;
}
