import { shipCargoCapacity, stowedCapacity } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';

type Identity = WorldReducerContext['sender'];
type CargoDb = Pick<WorldReducerContext['db'], 'ship_hold' | 'inventory_overflow' | 'inventory_overflow_retry'>;

/** Called on launch, on boarding or reconnecting, and when the pilot learns or unlearns. Stowage makes the hold larger for
 * its owner. A hold that has to shrink keeps the stacks it has room for no longer: it closes only its empty last slots. */
export function ensureShipHold(db: CargoDb, boatId: bigint, kind: string, owner: Identity, stowage = 0): void {
  const hold = db.ship_hold.boatId.find(boatId);
  const room = stowedCapacity(shipCargoCapacity(kind), stowage);
  if (hold === null) {
    db.ship_hold.insert({ id: 0n, boatId, owner, capacity: room, cells: [] });
    return;
  }
  if (!hold.owner.isEqual(owner)) return;
  const capacity = hold.cells.reduce((slots, cell) => Math.max(slots, cell.index + 1), room);
  if (capacity !== hold.capacity) db.ship_hold.id.update({ ...hold, capacity });
}

/** Only the server's current live mount is eligible. Boarding another player's boat grants no cargo rights. */
export function pilotHold(db: CargoDb, actor: Identity, boat: { id: bigint; health: number; rider: Identity | undefined } | null) {
  if (!boat || !boat.health || !boat.rider?.isEqual(actor)) return null;
  const hold = db.ship_hold.boatId.find(boat.id);
  return hold?.owner.isEqual(actor) ? hold : null;
}

/** Called in the same transaction as vessel removal. Keep even retired kinds in the owner's
 * overflow so the normal drain can retry when inventory space or content becomes available. */
export function recoverShipCargo(db: CargoDb, boatId: bigint): void {
  const hold = db.ship_hold.boatId.find(boatId);
  if (!hold) return;
  for (const { itemKind, quantity, durability, lit } of hold.cells) {
    db.inventory_overflow.insert({ id: 0n, identity: hold.owner, itemKind, quantity, durability, lit });
  }
  if (hold.cells.length && db.inventory_overflow_retry.identity.find(hold.owner) !== null) {
    db.inventory_overflow_retry.identity.delete(hold.owner);
  }
  db.ship_hold.id.delete(hold.id);
}
