import { shipCargoCapacity } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';

type Identity = WorldReducerContext['sender'];
type CargoDb = Pick<WorldReducerContext['db'], 'ship_hold' | 'inventory_overflow' | 'inventory_overflow_retry'>;

/** Called on launch, or on the first successful boarding/reconnect of a pre-hold boat. */
export function ensureShipHold(db: CargoDb, boatId: bigint, kind: string, owner: Identity): void {
  if (db.ship_hold.boatId.find(boatId) === null) {
    db.ship_hold.insert({ id: 0n, boatId, owner, capacity: shipCargoCapacity(kind), cells: [] });
  }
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
