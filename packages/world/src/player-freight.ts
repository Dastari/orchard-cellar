import { SenderError } from 'spacetimedb/server';
import type { ContentRegistry } from '@orchard/sim';
import { vesselAtPort, type CommercialShipment } from '@orchard/sim/living/freight';
import {
  WILLOWHARBOUR_COMMERCIAL_DEFAULTS as ports,
  cancelCommercialFreight,
  depositToWarehouse,
  dispatchBusinessFreight,
  ensureWarehouse,
  requireWarehouse,
  saveWarehouse,
  resolvePortBerth,
  recoverShipFreightOnVesselLoss,
  transferQuayLotToShip,
  unloadShipLotToDepot,
  type CommercialFreightDb,
  type FreightVessel,
} from './freight.js';
import type { WorldReducerContext } from './index.js';

type Actor = WorldReducerContext['sender'];
type Reader = { freight_lot: { id: { find: (key: string) => { ledger: string } | null } } };
const key = (actor: Actor) => 'manifest/' + actor.toHexString();
type Ticket = { lotId: string; collected: boolean };
export function shipmentFor(db: Reader, actor: Actor) {
  const pointer = db.freight_lot.id.find(key(actor));
  if (!pointer) return null;
  const ticket: Ticket = JSON.parse(pointer.ledger);
  const row = db.freight_lot.id.find(ticket.lotId);
  const lot: CommercialShipment | null = row ? JSON.parse(row.ledger) : null;
  if (!lot || lot.kind !== 'commercial_shipment' || lot.ownerId !== actor.toHexString())
    throw new SenderError('Invalid freight manifest');
  return { lot, collected: ticket.collected };
}
function writeTicket(db: CommercialFreightDb, actor: Actor, data: Ticket) {
  const id = key(actor),
    row = { id, ledger: JSON.stringify(data) };
  if (db.freight_lot.id.find(id)) db.freight_lot.id.update(row);
  else db.freight_lot.insert(row);
}
export function shipmentNotice(db: Reader, actor: Actor) {
  const current = shipmentFor(db, actor);
  if (!current) return [];
  const { lot, collected } = current;
  return [
    {
      lotId: lot.lotId,
      status: collected ? 'collected' : lot.status,
      itemKind: lot.itemKind,
      quantity: lot.quantity,
      destination: lot.destinationTownId,
      atQuay: lot.stagedTick !== null,
    },
  ];
}

// The ship hold is fungible. Permit normal sorting, but keep the manifested
// quantity aboard until it is unloaded by the current owner at the depot.
export function checkManifest(
  db: Reader,
  owner: Actor,
  boat: bigint,
  cells: readonly { itemKind: string; quantity: number }[],
) {
  const lot = shipmentFor(db, owner)?.lot;
  if (lot?.status !== 'aboard_ship' || lot.boatId !== String(boat)) return;
  const remaining = cells.reduce((n, c) => (c.itemKind === lot.itemKind ? n + c.quantity : n), 0);
  if (remaining < lot.quantity) throw new SenderError('Unload the freight at its destination first.');
}
/** The goods of a shipment went from the boat of a ship into its hold: the shipment goes on from there. If they did not all find room, it ends as with a lost boat. */
export function moveManifest(db: CommercialFreightDb, fromBoat: bigint, toShip: bigint, cells: readonly { itemKind: string; quantity: number }[]) {
  const hold = db.ship_hold.boatId.find(toShip), lot = hold && shipmentFor(db, hold.owner)?.lot;
  if (!hold || !lot || lot.status !== 'aboard_ship' || lot.boatId !== String(fromBoat)) return;
  if (cells.reduce((sum, cell) => (cell.itemKind === lot.itemKind ? sum + cell.quantity : sum), 0) < lot.quantity) return;
  db.freight_lot.id.update({ id: lot.lotId, ledger: JSON.stringify({ ...lot, boatId: String(toShip), holdId: String(hold.id) }) });
}
export function recoverManifest(db: CommercialFreightDb, boatId: bigint, tick: bigint) {
  const hold = db.ship_hold.boatId.find(boatId);
  if (!hold) return;
  const lot = shipmentFor(db, hold.owner)?.lot;
  recoverShipFreightOnVesselLoss(db, {
    requestId: 'sink/' + boatId + '/' + tick,
    boatId,
    tick: Number(tick),
    lotIds: lot?.status === 'aboard_ship' && lot.boatId === String(boatId) ? [lot.lotId] : [],
  });
}

export function freightAction(
  db: CommercialFreightDb,
  registry: ContentRegistry,
  actor: Actor,
  request: { action: string; expectedLot: string },
  access: {
    boat: FreightVessel | null;
    atStable: () => boolean;
    atPort: (port: string) => boolean;
    take: (item: string, count: number) => void;
    give: (item: string, count: number) => boolean;
    /** Cargo reached the depot it was meant for. */
    delivered?: (quantity: number) => void;
  },
) {
  const current = shipmentFor(db, actor);
  const action = request.action,
    ownerId = actor.toHexString();
  if (request.expectedLot !== (current?.lot.lotId ?? '')) throw new SenderError('Shipment changed');
  if (action === 'orchard' || action === 'cinderwake') {
    if (current && !current.collected && current.lot.status !== 'recovered')
      throw new SenderError('Finish the current shipment first.');
    if (!access.atStable()) throw new SenderError('Visit the stable loading pad on foot.');
    const tick = db.world_clock.id.find(0)!.authorityTick;
    // Only one cart can dispatch per tick. Its public job ID carries no identity.
    const lotId = 'shipment/' + tick;
    const destinationDepotId = action === 'orchard' ? ports.orchardDepotId : ports.cinderwakeDepotId;
    const destinationQuayId = action === 'orchard' ? ports.orchardQuayId : ports.cinderwakeQuayId;
    const { originTownId, originWarehouseId, originQuayId } = ports;
    ensureWarehouse(db, {
      id: originWarehouseId,
      townId: originTownId,
      role: 'warehouse',
      ownerId: 'municipality',
      capacity: 64,
    });
    ensureWarehouse(db, {
      id: originQuayId,
      townId: originTownId,
      role: 'quay',
      ownerId: 'municipality',
      capacity: 64,
    });
    ensureWarehouse(db, {
      id: destinationDepotId,
      townId: action,
      role: 'depot',
      ownerId: 'municipality',
      capacity: 64,
    });
    const itemKind = 'apple',
      quantity = 2;
    access.take(itemKind, quantity);
    depositToWarehouse(db, originWarehouseId, { requestId: lotId + '/stock', ownerId, itemKind, quantity });
    dispatchBusinessFreight(db, {
      requestId: lotId + '/send',
      lotId,
      ownerId,
      itemKind,
      quantity,
      originTownId,
      originWarehouseId,
      originQuayId,
      destinationTownId: action,
      destinationDepotId,
      destinationQuayId,
      reserveDestinationCapacity: true,
    });
    writeTicket(db, actor, { lotId, collected: false });
    return;
  }
  if (!current || current.collected) throw new SenderError('No open shipment');
  const { lot } = current;
  const { lotId, status } = lot;
  const input = {
    requestId: lotId + '/' + action,
    lotId,
    actor,
    actorId: ownerId,
    boat: access.boat,
    registry,
  };
  if (action === 'cancel' && (status === 'cart_in_transit' || status === 'staged_at_quay')) {
    cancelCommercialFreight(db, input);
  } else if (action === 'load' && status === 'staged_at_quay') {
    transferQuayLotToShip(db, input);
  } else if (action === 'unload' && status === 'aboard_ship') {
    unloadShipLotToDepot(db, input);
    access.delivered?.(lot.quantity);
  } else if (action === 'collect' && (status === 'delivered' || status === 'cancelled')) {
    const depot = status === 'delivered';
    const port = depot ? lot.destinationQuayId : lot.originQuayId;
    const near =
      depot || lot.stagedTick !== null
        ? access.boat
          ? vesselAtPort(access.boat, resolvePortBerth(port))
          : access.atPort(port)
        : access.atStable();
    if (!near) throw new SenderError('Visit the collection point.');
    const warehouse = requireWarehouse(
      db,
      depot ? lot.destinationDepotId : lot.stagedTick !== null ? lot.originQuayId : lot.originWarehouseId,
    );
    const stock = warehouse.stock.find((s) => s.ownerId === ownerId && s.itemKind === lot.itemKind);
    if (warehouse.blocked || !stock || stock.available < lot.quantity)
      throw new SenderError('Shipment unavailable');
    if (!access.give(lot.itemKind, lot.quantity)) throw new SenderError('Make room in your backpack.');
    stock.available -= lot.quantity;
    saveWarehouse(db, warehouse);
    writeTicket(db, actor, { lotId, collected: true });
  } else throw new SenderError('Shipment changed');
}
