import { shipCargoCapacity, stowedCapacity } from '@orchard/sim';
import { openHold, recoverHold, type OpenHold } from './filled-containers.js';
import type { WorldReducerContext } from './index.js';

type Identity = WorldReducerContext['sender'];
type CargoDb = Pick<WorldReducerContext['db'], 'ship_hold' | 'container' | 'placeable_container_cell' | 'inventory_overflow'
  | 'inventory_overflow_retry'>;

/** Called on launch, on boarding or reconnecting, and when the pilot learns or unlearns. Stowage makes the hold larger for
 * its owner. A hold that has to shrink keeps the stacks it has room for no longer: it closes only its empty last slots. */
export function ensureShipHold(db: CargoDb, boatId: bigint, kind: string, owner: Identity, stowage = 0): void {
  const row = db.ship_hold.boatId.find(boatId);
  const room = stowedCapacity(shipCargoCapacity(kind), stowage);
  if (row === null) {
    openHold(db, db.ship_hold.insert({ id: 0n, boatId, owner, capacity: room, cells: [], container: undefined }), kind);
    return;
  }
  if (!row.owner.isEqual(owner)) return;
  const hold = openHold(db, row, kind);
  const capacity = hold.cells.reduce((slots, cell) => Math.max(slots, cell.index + 1), room);
  if (capacity !== hold.capacity) db.ship_hold.id.update({ ...db.ship_hold.id.find(hold.id)!, capacity });
}

/** Only the server's current live mount is eligible. Boarding another player's boat grants no cargo rights. */
export function pilotHold(
  db: CargoDb, actor: Identity, boat: { id: bigint; health: number; rider: Identity | undefined } | null,
): OpenHold | null {
  if (!boat || !boat.health || !boat.rider?.isEqual(actor)) return null;
  return ownHold(db, actor, boat.id);
}

/** The hold of somebody's own ship, whether they stand beside it or steer it. */
export function ownHold(db: CargoDb, actor: Identity, boatId: bigint): OpenHold | null {
  const hold = db.ship_hold.boatId.find(boatId);
  return hold?.owner.isEqual(actor) ? openHold(db, hold) : null;
}

/** Called in the same transaction as vessel removal. Keep even retired kinds in the owner's
 * overflow so the normal drain can retry when inventory space or content becomes available. */
export function recoverShipCargo(db: CargoDb, boatId: bigint): void {
  const hold = db.ship_hold.boatId.find(boatId);
  if (hold) recoverHold(db, hold);
}
