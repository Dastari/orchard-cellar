// Pure end-to-end commercial freight journey:
// origin warehouse -> cart -> origin quay -> ship cargo hold -> receiving depot.
// Preserves lot identity, quantities, ownership, capacity, cancellation,
// recovery, blocked-road / full-destination handling, and reconnect replay.

import { isSingleCopy } from "../item-containers.js";
import { cargoChanges, cargoContainer, type CargoCell, type ShipCargo } from "../ship-cargo.js";
import type { StoredStackCodec } from "../sparse-containers.js";
import { TOPSIDE_SPACE_ID } from "../spaces.js";
import { TILE_SIZE_FIXED } from "../state.js";
import type { CartJob } from "./cart.js";
import {
  cancelFreight,
  dispatchFreight,
  freightLedger,
  freightReceipt,
  stepFreight,
  type Freight,
} from "./freight.js";
import type { DeliveryLedger, DeliveryReceipt } from "./ledger.js";
import type { Clearance } from "./survey.js";
import {
  cancelWarehouseReservation,
  dispatchReservedLot,
  receiveWarehouseLot,
  releaseInboundCapacity,
  releaseWarehouseReturnHold,
  reserveInboundCapacity,
  reserveWarehouseLot,
  returnLotToWarehouse,
  stageReservedLot,
  warehouseOccupancy,
  type WarehouseState,
} from "./warehouse.js";

export interface PortBerth {
  readonly quayId: string;
  readonly townId: string;
  readonly spaceId: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly reachTiles: number;
  readonly cartUnloadTile?: readonly [number, number];
}

// Surveyed against live-map.json revision 15. Commercial berths are independent of ferry stops.
export const DEFAULT_FREIGHT_PORTS: Readonly<Record<string, PortBerth>> = Object.freeze({
  "willowharbour:freight_quay": Object.freeze({
    quayId: "willowharbour:freight_quay",
    townId: "willowharbour",
    spaceId: TOPSIDE_SPACE_ID,
    tileX: 219,
    tileY: 400,
    reachTiles: 4,
    cartUnloadTile: [199, 406] as const,
  }),
  "orchard:quay": Object.freeze({
    quayId: "orchard:quay",
    townId: "orchard",
    spaceId: TOPSIDE_SPACE_ID,
    // North coast. A sloop can berth at (445,291) and land here.
    // The passenger ferry at (407,317) is in a landlocked basin.
    tileX: 442,
    tileY: 291,
    reachTiles: 4,
  }),
  "cinderwake:quay": Object.freeze({
    quayId: "cinderwake:quay",
    townId: "cinderwake",
    spaceId: TOPSIDE_SPACE_ID,
    tileX: 644,
    tileY: 207,
    reachTiles: 4,
  }),
});

export function vesselAtPort(
  vessel: { readonly spaceId: number; readonly x: number; readonly y: number },
  port: PortBerth,
): boolean {
  if (vessel.spaceId !== port.spaceId) return false;
  const anchorX = (port.tileX + 0.5) * TILE_SIZE_FIXED;
  const anchorY = (port.tileY + 0.5) * TILE_SIZE_FIXED;
  return Math.hypot(vessel.x - anchorX, vessel.y - anchorY) <= port.reachTiles * TILE_SIZE_FIXED;
}

export type ShipmentStatus =
  | "reserved_at_warehouse"
  | "cart_in_transit"
  | "returning_by_cart"
  | "staged_at_quay"
  | "aboard_ship"
  | "delivered"
  | "cancelled"
  | "recovered";

export interface CommercialFreightReceipt {
  lotId: string;
  requestId: string;
  ownerId: string;
  carrierId: string;
  itemKind: string;
  quantity: number;
  originTownId: string;
  originWarehouseId: string;
  originQuayId: string;
  destinationTownId: string;
  destinationDepotId: string;
  destinationQuayId: string;
  boatId: string;
  holdId: string;
  cartPackingReceipt: DeliveryReceipt | null;
  cartQuayReceipt: DeliveryReceipt | null;
  loadedTick: number;
  deliveredTick: number;
}

export interface FreightRecoveryReceipt {
  lotId: string;
  requestId: string;
  ownerId: string;
  itemKind: string;
  quantity: number;
  reason: string;
  boatId: string | null;
  holdId: string | null;
  recoveredTick: number;
}

export interface ShipmentRequestRecord {
  requestId: string;
  digest: string;
  action: string;
  tick: number;
}

export interface CommercialShipment {
  kind: "commercial_shipment";
  version: 1;
  lotId: string;
  ownerId: string;
  carrierId: string;
  itemKind: string;
  quantity: number;
  originTownId: string;
  originWarehouseId: string;
  originQuayId: string;
  destinationTownId: string;
  destinationDepotId: string;
  destinationQuayId: string;
  reserveDestinationCapacity: boolean;
  status: ShipmentStatus;
  cartJob: CartJob | null;
  cartLedger: DeliveryLedger | null;
  cartPackingReceipt: DeliveryReceipt | null;
  cartQuayReceipt: DeliveryReceipt | null;
  boatId: string | null;
  holdId: string | null;
  createdTick: number;
  stagedTick: number | null;
  loadedTick: number | null;
  updatedTick: number;
  receipt: CommercialFreightReceipt | null;
  recovery: FreightRecoveryReceipt | null;
  requests: ShipmentRequestRecord[];
}

export interface ReserveShipmentInput {
  requestId: string;
  lotId: string;
  ownerId: string;
  carrierId?: string;
  itemKind: string;
  quantity: number;
  originTownId: string;
  originWarehouseId: string;
  originQuayId: string;
  destinationTownId: string;
  destinationDepotId: string;
  destinationQuayId: string;
  reserveDestinationCapacity?: boolean;
  tick: number;
}

function assertValid(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error(code);
}

function nonEmptyId(value: string, code: string): string {
  assertValid(typeof value === "string" && value.trim().length > 0, code);
  return value;
}

function validTick(tick: number, floor: number): number {
  assertValid(Number.isSafeInteger(tick) && tick >= 0 && tick >= floor, "invalid_tick");
  return tick;
}

function copyShipment(s: CommercialShipment): CommercialShipment {
  return JSON.parse(JSON.stringify(s)) as CommercialShipment;
}

function shipmentDigest(action: string, payload: Record<string, unknown>): string {
  const ordered: Record<string, unknown> = { action };
  for (const key of Object.keys(payload).sort()) ordered[key] = payload[key];
  return JSON.stringify(ordered);
}

function checkReplay(
  shipment: CommercialShipment,
  requestId: string,
  digest: string,
): boolean {
  nonEmptyId(requestId, "invalid_request_id");
  const prior = shipment.requests.find((r) => r.requestId === requestId);
  if (!prior) return false;
  assertValid(prior.digest === digest, "request_id_reused");
  return true;
}

export function reserveOrderDigest(input: {
  lotId: string;
  ownerId: string;
  carrierId?: string;
  itemKind: string;
  quantity: number;
  originWarehouseId: string;
  originQuayId: string;
  destinationDepotId: string;
  destinationQuayId: string;
  reserveDestinationCapacity?: boolean;
}): string {
  return shipmentDigest("reserve", {
    lotId: input.lotId,
    ownerId: input.ownerId,
    carrierId: input.carrierId ?? input.ownerId,
    itemKind: input.itemKind,
    quantity: input.quantity,
    originWarehouseId: input.originWarehouseId,
    originQuayId: input.originQuayId,
    destinationDepotId: input.destinationDepotId,
    destinationQuayId: input.destinationQuayId,
    reserveDestinationCapacity: Boolean(input.reserveDestinationCapacity),
  });
}

function authorizeActor(shipment: CommercialShipment, actorId: string): void {
  assertValid(
    actorId === shipment.ownerId || actorId === shipment.carrierId,
    "freight_unauthorized",
  );
}

/** Place a freight lot into existing ship storage cells using the shared
 * `cargoContainer` / `cargoChanges` pipeline without disturbing other cargo. */
export function loadLotIntoShipCargo(
  hold: ShipCargo,
  itemKind: string,
  quantity: number,
  codec: StoredStackCodec,
  maxStack: number,
): { cells: CargoCell[] } {
  nonEmptyId(itemKind, "invalid_item_kind");
  assertValid(
    Number.isSafeInteger(quantity) && quantity >= 1 && Number.isSafeInteger(maxStack) && maxStack >= 1,
    "invalid_item_quantity",
  );
  const before = cargoContainer(hold, codec);
  const template = codec.read(codec.write({ itemKind, quantity: 1 }));
  assertValid(template !== null, "invalid_item_kind");

  const slots = before.slots.map((slot) => (slot ? { ...slot } : null));
  let remaining = quantity;

  for (let i = 0; i < slots.length && remaining > 0; i++) {
    const slot = slots[i];
    if (
      !slot ||
      slot.itemKind !== itemKind ||
      isSingleCopy(slot) ||
      slot.durability !== template.durability ||
      slot.lit !== template.lit ||
      slot.quantity >= maxStack
    )
      continue;
    const add = Math.min(remaining, maxStack - slot.quantity);
    slot.quantity += add;
    remaining -= add;
  }

  for (let i = 0; i < slots.length && remaining > 0; i++) {
    if (slots[i] !== null) continue;
    const add = Math.min(remaining, maxStack);
    slots[i] = { ...template, quantity: add };
    remaining -= add;
  }

  assertValid(remaining === 0, "ship_hold_full");
  const after = { ...before, slots };
  const cells = cargoChanges(hold, after, codec);
  assertValid(cells !== null, "ship_hold_unchanged");
  return { cells };
}

/** Remove an exact manifested lot quantity from ship storage cells while
 * preserving all other unrelated cargo stacks intact. */
export function unloadLotFromShipCargo(
  hold: ShipCargo,
  itemKind: string,
  quantity: number,
  codec: StoredStackCodec,
): { cells: CargoCell[] } {
  nonEmptyId(itemKind, "invalid_item_kind");
  assertValid(Number.isSafeInteger(quantity) && quantity >= 1, "invalid_item_quantity");
  const before = cargoContainer(hold, codec);
  const slots = before.slots.map((slot) => (slot ? { ...slot } : null));

  let available = 0;
  for (const slot of slots) {
    if (slot && slot.itemKind === itemKind && !isSingleCopy(slot)) {
      available += slot.quantity;
    }
  }
  assertValid(available >= quantity, "ship_cargo_missing");

  let remaining = quantity;
  for (let i = slots.length - 1; i >= 0 && remaining > 0; i--) {
    const slot = slots[i];
    if (!slot || slot.itemKind !== itemKind || isSingleCopy(slot)) continue;
    const take = Math.min(remaining, slot.quantity);
    slot.quantity -= take;
    remaining -= take;
    if (slot.quantity === 0) slots[i] = null;
  }

  const after = { ...before, slots };
  const cells = cargoChanges(hold, after, codec);
  assertValid(cells !== null, "ship_hold_unchanged");
  return { cells };
}

/** Step 1: Reserve a commercial freight lot at the origin warehouse (and optionally
 * hold receiving capacity at the destination depot). */
export function reserveCommercialShipment(
  originWarehouse: WarehouseState,
  destinationDepot: WarehouseState,
  input: ReserveShipmentInput,
): {
  shipment: CommercialShipment;
  originWarehouse: WarehouseState;
  destinationDepot: WarehouseState;
} {
  const lotId = nonEmptyId(input.lotId, "invalid_lot_id");
  const ownerId = nonEmptyId(input.ownerId, "invalid_owner_id");
  const carrierId = input.carrierId ? nonEmptyId(input.carrierId, "invalid_carrier_id") : ownerId;
  const itemKind = nonEmptyId(input.itemKind, "invalid_item_kind");
  nonEmptyId(input.requestId, "invalid_request_id");
  assertValid(
    originWarehouse.id === input.originWarehouseId &&
      originWarehouse.townId === input.originTownId,
    "origin_warehouse_mismatch",
  );
  assertValid(
    destinationDepot.id === input.destinationDepotId &&
      destinationDepot.townId === input.destinationTownId,
    "destination_depot_mismatch",
  );
  assertValid(originWarehouse.id !== destinationDepot.id, "invalid_freight_route");
  const tick = validTick(input.tick, Math.max(originWarehouse.tick, destinationDepot.tick));
  const reserveDest = Boolean(input.reserveDestinationCapacity);

  const reservedOrigin = reserveWarehouseLot(originWarehouse, {
    requestId: input.requestId + "/origin-reserve",
    lotId,
    ownerId,
    itemKind,
    quantity: input.quantity,
    tick,
  });

  let nextDest = destinationDepot;
  if (reserveDest) {
    nextDest = reserveInboundCapacity(destinationDepot, {
      requestId: input.requestId + "/dest-hold",
      lotId,
      ownerId,
      itemKind,
      quantity: input.quantity,
      tick,
    }).warehouse;
  }

  const digest = reserveOrderDigest({
    lotId,
    ownerId,
    carrierId,
    itemKind,
    quantity: input.quantity,
    originWarehouseId: input.originWarehouseId,
    originQuayId: input.originQuayId,
    destinationDepotId: input.destinationDepotId,
    destinationQuayId: input.destinationQuayId,
    reserveDestinationCapacity: reserveDest,
  });

  const shipment: CommercialShipment = {
    kind: "commercial_shipment",
    version: 1,
    lotId,
    ownerId,
    carrierId,
    itemKind,
    quantity: input.quantity,
    originTownId: input.originTownId,
    originWarehouseId: input.originWarehouseId,
    originQuayId: input.originQuayId,
    destinationTownId: input.destinationTownId,
    destinationDepotId: input.destinationDepotId,
    destinationQuayId: input.destinationQuayId,
    reserveDestinationCapacity: reserveDest,
    status: "reserved_at_warehouse",
    cartJob: null,
    cartLedger: null,
    cartPackingReceipt: null,
    cartQuayReceipt: null,
    boatId: null,
    holdId: null,
    createdTick: tick,
    stagedTick: null,
    loadedTick: null,
    updatedTick: tick,
    receipt: null,
    recovery: null,
    requests: [{ requestId: input.requestId, digest, action: "reserve", tick }],
  };

  return {
    shipment,
    originWarehouse: reservedOrigin.warehouse,
    destinationDepot: nextDest,
  };
}

/** Step 2: Hand a reserved lot from the origin warehouse onto the idle cart team
 * to travel the surveyed Willowharbour lane to the freight quay. */
export function dispatchShipmentByCart(
  shipment: CommercialShipment,
  originWarehouse: WarehouseState,
  currentVehicle: Freight,
  input: { requestId: string; tick: number },
): {
  shipment: CommercialShipment;
  originWarehouse: WarehouseState;
  vehicle: Freight;
  applied: boolean;
} {
  const digest = shipmentDigest("dispatch_cart", { lotId: shipment.lotId });
  if (checkReplay(shipment, input.requestId, digest)) {
    return {
      shipment,
      originWarehouse,
      vehicle: currentVehicle,
      applied: false,
    };
  }
  assertValid(shipment.status === "reserved_at_warehouse", "shipment_not_reserved");
  assertValid(currentVehicle.stage === "idle", "freight_unavailable");
  const tick = validTick(input.tick, Math.max(shipment.updatedTick, originWarehouse.tick));

  const cartJob: CartJob = {
    townId: shipment.originTownId,
    jobId: shipment.lotId + "/packing",
    lotId: shipment.lotId,
    fromId: "stable",
    toId: "packing",
  };
  const run = dispatchFreight(
    cartJob,
    freightLedger(shipment.itemKind, shipment.quantity),
    tick,
    shipment.quantity,
  );
  const dispatched = dispatchReservedLot(originWarehouse, {
    requestId: input.requestId + "/origin-dispatch",
    lotId: shipment.lotId,
    tick,
    holdReturnSlot: true,
  });

  const next = copyShipment(shipment);
  next.status = "cart_in_transit";
  next.cartJob = cartJob;
  next.cartLedger = run.ledger;
  next.updatedTick = tick;
  next.requests.push({ requestId: input.requestId, digest, action: "dispatch_cart", tick });

  return {
    shipment: next,
    originWarehouse: dispatched.warehouse,
    vehicle: run.vehicle,
    applied: true,
  };
}

/** Step 2b: Advance the cart one authority tick. Handles blocked roads, traffic,
 * blocked/full quay staging, cancellation return-to-warehouse, and idempotent replay. */
export function stepCommercialCart(
  shipment: CommercialShipment,
  vehicle: Freight,
  originWarehouse: WarehouseState,
  quayWarehouse: WarehouseState,
  destinationDepot: WarehouseState,
  tick: number,
  check: Clearance,
): {
  shipment: CommercialShipment;
  vehicle: Freight;
  originWarehouse: WarehouseState;
  quayWarehouse: WarehouseState;
  destinationDepot: WarehouseState;
} {
  if (
    vehicle.stage === "idle" ||
    tick <= vehicle.state.tick ||
    !shipment.cartLedger ||
    !shipment.cartJob
  ) {
    return { shipment, vehicle, originWarehouse, quayWarehouse, destinationDepot };
  }

  const quayJob: CartJob = {
    ...shipment.cartJob,
    jobId: shipment.cartJob.jobId + "/freight",
    fromId: "packing",
    toId: "freight",
  };

  const siteCheck = (site: string): string | undefined => {
    if (site === "freight") {
      if (quayWarehouse.blocked) return "depot";
      const holdQty = quayWarehouse.holds
        .filter((h) => h.lotId === shipment.lotId && h.kind === "inbound")
        .reduce((sum, h) => sum + h.quantity, 0);
      if (warehouseOccupancy(quayWarehouse).free + holdQty < shipment.quantity) {
        return "depot";
      }
    }
    if (site === "stable" && vehicle.stage === "returning") {
      if (originWarehouse.blocked) return "depot";
    }
    return undefined;
  };

  const stepped = stepFreight(vehicle, shipment.cartLedger, tick, check, { siteCheck });
  const next = copyShipment(shipment);
  next.cartLedger = stepped.ledger;
  let nextOrigin = originWarehouse;
  let nextQuay = quayWarehouse;
  let nextDest = destinationDepot;

  // Check if leg 1 just delivered to the freight quay.
  const packingRec = freightReceipt(stepped.ledger, shipment.cartJob);
  const quayRec = freightReceipt(stepped.ledger, quayJob);
  if (packingRec && !next.cartPackingReceipt) {
    next.cartPackingReceipt = packingRec;
  }
  if (quayRec && next.status === "cart_in_transit") {
    const staged = stageReservedLot(nextQuay, {
      requestId: shipment.lotId + "/quay-stage",
      lotId: shipment.lotId,
      ownerId: shipment.ownerId,
      itemKind: shipment.itemKind,
      quantity: shipment.quantity,
      tick,
    });
    nextQuay = staged.warehouse;
    nextOrigin = releaseWarehouseReturnHold(nextOrigin, shipment.lotId);
    next.cartQuayReceipt = quayRec;
    next.status = "staged_at_quay";
    next.stagedTick = tick;
    next.updatedTick = tick;
  } else if (next.status === "returning_by_cart" && stepped.vehicle.stage === "idle") {
    const returned = returnLotToWarehouse(nextOrigin, {
      requestId: shipment.lotId + "/cart-return",
      lotId: shipment.lotId,
      ownerId: shipment.ownerId,
      itemKind: shipment.itemKind,
      quantity: shipment.quantity,
      tick,
    });
    nextOrigin = returned.warehouse;
    nextDest = releaseInboundCapacity(nextDest, shipment.lotId);
    next.status = "cancelled";
    next.updatedTick = tick;
  }

  return {
    shipment: next,
    vehicle: stepped.vehicle,
    originWarehouse: nextOrigin,
    quayWarehouse: nextQuay,
    destinationDepot: nextDest,
  };
}

/** Step 3: Transfer a staged quay lot into ship cargo storage (`ship_hold`),
 * enforcing berth reach, ownership/carrier authorization, and real slot capacity. */
export function loadShipmentToShip(
  shipment: CommercialShipment,
  quayWarehouse: WarehouseState,
  hold: ShipCargo,
  vessel: { readonly spaceId: number; readonly x: number; readonly y: number },
  originPort: PortBerth,
  codec: StoredStackCodec,
  maxStack: number,
  input: {
    requestId: string;
    actorId: string;
    tick: number;
  },
): {
  shipment: CommercialShipment;
  quayWarehouse: WarehouseState;
  cells: CargoCell[] | null;
  applied: boolean;
} {
  const boatId = String(hold.boatId);
  const holdId = String(hold.id);
  const digest = shipmentDigest("load_ship", {
    lotId: shipment.lotId,
    actorId: input.actorId,
    boatId,
    holdId,
    quayId: originPort.quayId,
  });
  if (checkReplay(shipment, input.requestId, digest)) {
    return { shipment, quayWarehouse, cells: null, applied: false };
  }

  authorizeActor(shipment, input.actorId);
  if (shipment.status === "aboard_ship") {
    assertValid(
      shipment.boatId === boatId && shipment.holdId === holdId,
      "shipment_already_loaded",
    );
    return { shipment, quayWarehouse, cells: null, applied: false };
  }
  assertValid(shipment.status === "staged_at_quay", "shipment_not_at_quay");
  assertValid(originPort.quayId === shipment.originQuayId, "wrong_origin_quay");
  assertValid(vesselAtPort(vessel, originPort), "vessel_out_of_port_reach");
  assertValid(!quayWarehouse.blocked, "quay_blocked");

  const tick = validTick(input.tick, Math.max(shipment.updatedTick, quayWarehouse.tick));
  const { cells } = loadLotIntoShipCargo(
    hold,
    shipment.itemKind,
    shipment.quantity,
    codec,
    maxStack,
  );
  const dispatched = dispatchReservedLot(quayWarehouse, {
    requestId: input.requestId + "/quay-dispatch",
    lotId: shipment.lotId,
    tick,
    holdReturnSlot: false,
  });

  const next = copyShipment(shipment);
  next.status = "aboard_ship";
  next.boatId = boatId;
  next.holdId = holdId;
  next.loadedTick = tick;
  next.updatedTick = tick;
  next.requests.push({ requestId: input.requestId, digest, action: "load_ship", tick });

  return {
    shipment: next,
    quayWarehouse: dispatched.warehouse,
    cells,
    applied: true,
  };
}

/** Step 4: Unload a manifested lot from ship storage into the receiving depot.
 * Enforces berth reach, hold integrity, depot capacity/access, and single receipt. */
export function unloadShipmentToDepot(
  shipment: CommercialShipment,
  destinationDepot: WarehouseState,
  hold: ShipCargo,
  vessel: { readonly spaceId: number; readonly x: number; readonly y: number },
  destinationPort: PortBerth,
  codec: StoredStackCodec,
  input: {
    requestId: string;
    actorId: string;
    tick: number;
  },
): {
  shipment: CommercialShipment;
  destinationDepot: WarehouseState;
  cells: CargoCell[] | null;
  receipt: CommercialFreightReceipt;
  applied: boolean;
} {
  const boatId = String(hold.boatId);
  const holdId = String(hold.id);
  const digest = shipmentDigest("unload_depot", {
    lotId: shipment.lotId,
    actorId: input.actorId,
    boatId,
    holdId,
    depotId: destinationDepot.id,
    quayId: destinationPort.quayId,
  });
  if (checkReplay(shipment, input.requestId, digest)) {
    assertValid(shipment.receipt !== null, "missing_freight_receipt");
    return {
      shipment,
      destinationDepot,
      cells: null,
      receipt: { ...shipment.receipt },
      applied: false,
    };
  }

  authorizeActor(shipment, input.actorId);
  if (shipment.status === "delivered" && shipment.receipt) {
    assertValid(
      shipment.boatId === boatId &&
        shipment.holdId === holdId &&
        shipment.destinationDepotId === destinationDepot.id &&
        shipment.destinationQuayId === destinationPort.quayId,
      "receipt_mismatch",
    );
    return {
      shipment,
      destinationDepot,
      cells: null,
      receipt: { ...shipment.receipt },
      applied: false,
    };
  }

  assertValid(shipment.status === "aboard_ship", "shipment_not_aboard_ship");
  assertValid(shipment.boatId === boatId && shipment.holdId === holdId, "wrong_vessel_hold");
  assertValid(destinationDepot.id === shipment.destinationDepotId, "wrong_destination_depot");
  assertValid(destinationPort.quayId === shipment.destinationQuayId, "wrong_destination_quay");
  assertValid(vesselAtPort(vessel, destinationPort), "vessel_out_of_port_reach");

  const tick = validTick(input.tick, Math.max(shipment.updatedTick, destinationDepot.tick));

  // Validate destination depot space & access before touching ship cells.
  const received = receiveWarehouseLot(destinationDepot, {
    requestId: input.requestId + "/depot-receive",
    lotId: shipment.lotId,
    ownerId: shipment.ownerId,
    itemKind: shipment.itemKind,
    quantity: shipment.quantity,
    tick,
  });
  const { cells } = unloadLotFromShipCargo(hold, shipment.itemKind, shipment.quantity, codec);

  const receipt: CommercialFreightReceipt = {
    lotId: shipment.lotId,
    requestId: input.requestId,
    ownerId: shipment.ownerId,
    carrierId: input.actorId,
    itemKind: shipment.itemKind,
    quantity: shipment.quantity,
    originTownId: shipment.originTownId,
    originWarehouseId: shipment.originWarehouseId,
    originQuayId: shipment.originQuayId,
    destinationTownId: shipment.destinationTownId,
    destinationDepotId: shipment.destinationDepotId,
    destinationQuayId: shipment.destinationQuayId,
    boatId,
    holdId,
    cartPackingReceipt: shipment.cartPackingReceipt ? { ...shipment.cartPackingReceipt } : null,
    cartQuayReceipt: shipment.cartQuayReceipt ? { ...shipment.cartQuayReceipt } : null,
    loadedTick: shipment.loadedTick ?? tick,
    deliveredTick: tick,
  };

  const next = copyShipment(shipment);
  next.status = "delivered";
  next.updatedTick = tick;
  next.receipt = receipt;
  next.requests.push({ requestId: input.requestId, digest, action: "unload_depot", tick });

  return {
    shipment: next,
    destinationDepot: received.warehouse,
    cells,
    receipt: { ...receipt },
    applied: true,
  };
}

/** Cancel a commercial freight shipment prior to ship loading.
 * - reserved_at_warehouse: releases warehouse reservation & destination hold immediately.
 * - cart_in_transit: aborts pre-pickup or reverses cart back to origin warehouse.
 * - staged_at_quay: returns quay lot to owner's available stock at quay & releases destination hold. */
export function cancelCommercialShipment(
  shipment: CommercialShipment,
  originWarehouse: WarehouseState,
  quayWarehouse: WarehouseState,
  destinationDepot: WarehouseState,
  currentVehicle: Freight | null,
  input: {
    requestId: string;
    actorId: string;
    tick: number;
  },
): {
  shipment: CommercialShipment;
  originWarehouse: WarehouseState;
  quayWarehouse: WarehouseState;
  destinationDepot: WarehouseState;
  vehicle: Freight | null;
  applied: boolean;
} {
  const digest = shipmentDigest("cancel", {
    lotId: shipment.lotId,
    actorId: input.actorId,
  });
  if (checkReplay(shipment, input.requestId, digest)) {
    return {
      shipment,
      originWarehouse,
      quayWarehouse,
      destinationDepot,
      vehicle: currentVehicle,
      applied: false,
    };
  }

  authorizeActor(shipment, input.actorId);
  if (shipment.status === "cancelled" || shipment.status === "returning_by_cart") {
    return {
      shipment,
      originWarehouse,
      quayWarehouse,
      destinationDepot,
      vehicle: currentVehicle,
      applied: false,
    };
  }
  assertValid(shipment.status !== "delivered", "shipment_already_delivered");
  assertValid(shipment.status !== "recovered", "shipment_already_recovered");
  assertValid(shipment.status !== "aboard_ship", "cargo_aboard_ship");

  const tick = validTick(
    input.tick,
    Math.max(shipment.updatedTick, originWarehouse.tick, quayWarehouse.tick, destinationDepot.tick),
  );
  const next = copyShipment(shipment);
  let nextOrigin = originWarehouse;
  let nextQuay = quayWarehouse;
  let nextDest = destinationDepot;
  let nextVehicle = currentVehicle;

  if (shipment.status === "reserved_at_warehouse") {
    nextOrigin = cancelWarehouseReservation(nextOrigin, {
      requestId: input.requestId + "/origin-cancel",
      lotId: shipment.lotId,
      tick,
    }).warehouse;
    nextDest = releaseInboundCapacity(nextDest, shipment.lotId);
    next.status = "cancelled";
  } else if (shipment.status === "cart_in_transit") {
    assertValid(
      currentVehicle && shipment.cartLedger && currentVehicle.state.job.lotId === shipment.lotId,
      "freight_unavailable",
    );
    const cancelled = cancelFreight(currentVehicle, shipment.cartLedger, tick);
    nextVehicle = cancelled.vehicle;
    next.cartLedger = cancelled.ledger;
    if (cancelled.status === "cancelled") {
      nextOrigin = returnLotToWarehouse(nextOrigin, {
        requestId: input.requestId + "/origin-return",
        lotId: shipment.lotId,
        ownerId: shipment.ownerId,
        itemKind: shipment.itemKind,
        quantity: shipment.quantity,
        tick,
      }).warehouse;
      nextDest = releaseInboundCapacity(nextDest, shipment.lotId);
      next.status = "cancelled";
    } else {
      next.status = "returning_by_cart";
    }
  } else if (shipment.status === "staged_at_quay") {
    nextQuay = cancelWarehouseReservation(nextQuay, {
      requestId: input.requestId + "/quay-cancel",
      lotId: shipment.lotId,
      tick,
    }).warehouse;
    nextDest = releaseInboundCapacity(nextDest, shipment.lotId);
    next.status = "cancelled";
  }

  next.updatedTick = tick;
  next.requests.push({ requestId: input.requestId, digest, action: "cancel", tick });

  return {
    shipment: next,
    originWarehouse: nextOrigin,
    quayWarehouse: nextQuay,
    destinationDepot: nextDest,
    vehicle: nextVehicle,
    applied: true,
  };
}

/** Safe recall to origin quay for an interrupted voyage. Unloads lot from ship
 * storage back into origin quay available stock and cancels the shipment without
 * ever issuing a delivery receipt. */
export function recallShipmentToOrigin(
  shipment: CommercialShipment,
  quayWarehouse: WarehouseState,
  destinationDepot: WarehouseState,
  hold: ShipCargo,
  vessel: { readonly spaceId: number; readonly x: number; readonly y: number },
  originPort: PortBerth,
  codec: StoredStackCodec,
  input: {
    requestId: string;
    actorId: string;
    tick: number;
  },
): {
  shipment: CommercialShipment;
  quayWarehouse: WarehouseState;
  destinationDepot: WarehouseState;
  cells: CargoCell[] | null;
  applied: boolean;
} {
  const boatId = String(hold.boatId);
  const holdId = String(hold.id);
  const digest = shipmentDigest("recall_origin", {
    lotId: shipment.lotId,
    actorId: input.actorId,
    boatId,
    holdId,
    quayId: originPort.quayId,
  });
  if (checkReplay(shipment, input.requestId, digest)) {
    return {
      shipment,
      quayWarehouse,
      destinationDepot,
      cells: null,
      applied: false,
    };
  }

  authorizeActor(shipment, input.actorId);
  assertValid(shipment.status === "aboard_ship", "shipment_not_aboard_ship");
  assertValid(shipment.boatId === boatId && shipment.holdId === holdId, "wrong_vessel_hold");
  assertValid(originPort.quayId === shipment.originQuayId, "wrong_origin_quay");
  assertValid(vesselAtPort(vessel, originPort), "vessel_out_of_port_reach");

  const tick = validTick(
    input.tick,
    Math.max(shipment.updatedTick, quayWarehouse.tick, destinationDepot.tick),
  );
  const returned = returnLotToWarehouse(quayWarehouse, {
    requestId: input.requestId + "/quay-recall",
    lotId: shipment.lotId,
    ownerId: shipment.ownerId,
    itemKind: shipment.itemKind,
    quantity: shipment.quantity,
    tick,
  });
  const { cells } = unloadLotFromShipCargo(hold, shipment.itemKind, shipment.quantity, codec);
  const nextDest = releaseInboundCapacity(destinationDepot, shipment.lotId);

  const next = copyShipment(shipment);
  next.status = "cancelled";
  next.updatedTick = tick;
  next.requests.push({ requestId: input.requestId, digest, action: "recall_origin", tick });

  return {
    shipment: next,
    quayWarehouse: returned.warehouse,
    destinationDepot: nextDest,
    cells,
    applied: true,
  };
}

/** Recover a shipment once after vessel loss / sinking or abandoned transit.
 * Releases destination inbound holds and emits exactly one recovery receipt. */
export function recoverCommercialShipment(
  shipment: CommercialShipment,
  destinationDepot: WarehouseState,
  input: {
    requestId: string;
    reason: string;
    tick: number;
  },
): {
  shipment: CommercialShipment;
  destinationDepot: WarehouseState;
  recovery: FreightRecoveryReceipt;
  applied: boolean;
} {
  const reason = nonEmptyId(input.reason, "invalid_recovery_reason");
  const digest = shipmentDigest("recover", { lotId: shipment.lotId, reason });
  if (checkReplay(shipment, input.requestId, digest)) {
    assertValid(shipment.recovery !== null, "missing_recovery_receipt");
    return {
      shipment,
      destinationDepot,
      recovery: { ...shipment.recovery },
      applied: false,
    };
  }
  if (shipment.status === "recovered" && shipment.recovery) {
    return {
      shipment,
      destinationDepot,
      recovery: { ...shipment.recovery },
      applied: false,
    };
  }
  assertValid(shipment.status === "aboard_ship", "shipment_not_recoverable");

  const tick = validTick(input.tick, Math.max(shipment.updatedTick, destinationDepot.tick));
  const nextDest = releaseInboundCapacity(destinationDepot, shipment.lotId);
  const recovery: FreightRecoveryReceipt = {
    lotId: shipment.lotId,
    requestId: input.requestId,
    ownerId: shipment.ownerId,
    itemKind: shipment.itemKind,
    quantity: shipment.quantity,
    reason,
    boatId: shipment.boatId,
    holdId: shipment.holdId,
    recoveredTick: tick,
  };

  const next = copyShipment(shipment);
  next.status = "recovered";
  next.updatedTick = tick;
  next.recovery = recovery;
  next.requests.push({ requestId: input.requestId, digest, action: "recover", tick });

  return {
    shipment: next,
    destinationDepot: nextDest,
    recovery: { ...recovery },
    applied: true,
  };
}
