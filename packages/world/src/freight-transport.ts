import { SenderError } from "spacetimedb/server";
import {
  runtimeMaxStack,
  runtimeStoredStackCodec,
  type ContentRegistry,
} from "@orchard/sim";
import {
  cancelCommercialShipment,
  DEFAULT_FREIGHT_PORTS,
  dispatchShipmentByCart,
  freightFrame,
  loadShipmentToShip,
  recallShipmentToOrigin,
  recoverCommercialShipment,
  reserveCommercialShipment,
  reserveOrderDigest,
  stepCommercialCart,
  unloadShipmentToDepot,
  type CommercialFreightReceipt,
  type CommercialShipment,
  type Freight,
  type FreightRecoveryReceipt,
  type PortBerth,
  type ReserveShipmentInput,
} from "@orchard/sim/living/freight";
import type { Clearance } from "../../sim/src/living/survey.js";
import type { WorldReducerContext } from "./index.js";
import { writeHold } from "./filled-containers.js";
import { pilotHold, recoverShipCargo } from "./ship-cargo.js";
import {
  currentAuthorityTick,
  requireWarehouse,
  saveWarehouse,
  WAREHOUSE_ROW_PREFIX,
  warehouseStockSummary,
} from "./warehouse.js";

type Identity = WorldReducerContext["sender"];

export type CommercialFreightDb = Pick<
  WorldReducerContext["db"],
  | "willow_cart"
  | "freight_lot"
  | "ship_hold"
  | "container"
  | "placeable_container_cell"
  | "inventory_overflow"
  | "inventory_overflow_retry"
  | "world_clock"
>;

export interface FreightVessel {
  readonly id: bigint;
  readonly kind: string;
  readonly health: number;
  readonly x: number;
  readonly y: number;
  readonly spaceId: number;
  readonly rider: Identity | undefined;
}

export interface BusinessFreightOrder {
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
  tick?: number;
}

export const WILLOWHARBOUR_COMMERCIAL_DEFAULTS = Object.freeze({
  originTownId: "willowharbour",
  originWarehouseId: "willowharbour:stable_warehouse",
  originQuayId: "willowharbour:freight_quay",
  orchardTownId: "orchard",
  orchardDepotId: "orchard:receiving_depot",
  orchardQuayId: "orchard:quay",
  cinderwakeTownId: "cinderwake",
  cinderwakeDepotId: "cinderwake:receiving_depot",
  cinderwakeQuayId: "cinderwake:quay",
});

function toSenderError(error: unknown): never {
  if (error instanceof SenderError) throw error;
  throw new SenderError(error instanceof Error ? error.message : String(error));
}

function validateLotId(lotId: string): string {
  if (
    typeof lotId !== "string" ||
    !lotId.trim() ||
    lotId.startsWith(WAREHOUSE_ROW_PREFIX)
  ) {
    throw new SenderError("invalid_lot_id");
  }
  return lotId;
}

export function isCommercialShipmentRow(value: unknown): value is CommercialShipment {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "commercial_shipment"
  );
}

export function resolvePortBerth(quayId: string, override?: PortBerth): PortBerth {
  const berth = override ?? DEFAULT_FREIGHT_PORTS[quayId];
  if (!berth || berth.quayId !== quayId) {
    throw new SenderError("unknown_freight_port");
  }
  return berth;
}

export function readCommercialShipment(
  db: Pick<CommercialFreightDb, "freight_lot">,
  lotId: string,
): CommercialShipment | null {
  const row = db.freight_lot.id.find(validateLotId(lotId));
  if (!row) return null;
  const parsed: unknown = JSON.parse(row.ledger);
  return isCommercialShipmentRow(parsed) ? parsed : null;
}

export function readCommercialReceipt(
  db: Pick<CommercialFreightDb, "freight_lot">,
  lotId: string,
): CommercialFreightReceipt | null {
  const shipment = readCommercialShipment(db, lotId);
  return shipment?.receipt ? { ...shipment.receipt } : null;
}

function requireShipment(
  db: Pick<CommercialFreightDb, "freight_lot">,
  lotId: string,
): CommercialShipment {
  const shipment = readCommercialShipment(db, lotId);
  if (!shipment) throw new SenderError("freight_lot_not_found");
  return shipment;
}

function saveShipment(
  db: Pick<CommercialFreightDb, "freight_lot">,
  shipment: CommercialShipment,
): void {
  const ledger = JSON.stringify(shipment);
  if (db.freight_lot.id.find(shipment.lotId)) {
    db.freight_lot.id.update({ id: shipment.lotId, ledger });
  } else {
    db.freight_lot.insert({ id: shipment.lotId, ledger });
  }
}

function readCart(db: Pick<CommercialFreightDb, "willow_cart">): Freight | null {
  const row = db.willow_cart.id.find(0);
  return row ? (JSON.parse(row.motion) as Freight) : null;
}

function writeCart(
  db: Pick<CommercialFreightDb, "willow_cart">,
  vehicle: Freight,
  item: string,
  quantity: number,
): void {
  const empty = freightFrame(vehicle).empty;
  const nextRow = {
    id: 0,
    motion: JSON.stringify(vehicle),
    item: empty ? "" : item,
    quantity: empty ? 0 : quantity,
  };
  if (db.willow_cart.id.find(0)) {
    db.willow_cart.id.update(nextRow);
  } else {
    db.willow_cart.insert(nextRow);
  }
}

/** Step 1: Atomically reserve a commercial lot in the origin warehouse (and optionally
 * reserve receiving space in the destination depot). Idempotent on reconnect replay. */
export function reserveBusinessFreightLot(
  db: Pick<CommercialFreightDb, "freight_lot" | "world_clock">,
  order: BusinessFreightOrder,
): { shipment: CommercialShipment; applied: boolean } {
  const lotId = validateLotId(order.lotId);
  if (typeof order.requestId !== "string" || !order.requestId.trim()) {
    throw new SenderError("invalid_request_id");
  }
  const existingRow = db.freight_lot.id.find(lotId);
  if (existingRow) {
    const parsed: unknown = JSON.parse(existingRow.ledger);
    if (isCommercialShipmentRow(parsed)) {
      const prior = parsed.requests.find((r) => r.requestId === order.requestId);
      if (prior) {
        if (prior.digest !== reserveOrderDigest(order)) {
          throw new SenderError("request_id_reused");
        }
        return { shipment: parsed, applied: false };
      }
    }
    throw new SenderError("duplicate_freight_lot");
  }

  const originWarehouse = requireWarehouse(db, order.originWarehouseId);
  const destinationDepot = requireWarehouse(db, order.destinationDepotId);
  const tick = order.tick ?? currentAuthorityTick(db);

  const input: ReserveShipmentInput = {
    requestId: order.requestId,
    lotId,
    ownerId: order.ownerId,
    ...(order.carrierId !== undefined ? { carrierId: order.carrierId } : {}),
    itemKind: order.itemKind,
    quantity: order.quantity,
    originTownId: order.originTownId,
    originWarehouseId: order.originWarehouseId,
    originQuayId: order.originQuayId,
    destinationTownId: order.destinationTownId,
    destinationDepotId: order.destinationDepotId,
    destinationQuayId: order.destinationQuayId,
    ...(order.reserveDestinationCapacity !== undefined
      ? { reserveDestinationCapacity: order.reserveDestinationCapacity }
      : {}),
    tick,
  };

  let result: ReturnType<typeof reserveCommercialShipment>;
  try {
    result = reserveCommercialShipment(originWarehouse, destinationDepot, input);
  } catch (error) {
    toSenderError(error);
  }

  saveWarehouse(db, result.originWarehouse);
  if (result.destinationDepot !== destinationDepot) {
    saveWarehouse(db, result.destinationDepot);
  }
  saveShipment(db, result.shipment);
  return { shipment: result.shipment, applied: true };
}

/** Step 2: Assign the idle cart team to carry a reserved warehouse lot to the origin quay. */
export function dispatchReservedBusinessFreight(
  db: Pick<CommercialFreightDb, "willow_cart" | "freight_lot" | "world_clock">,
  input: { requestId: string; lotId: string; tick?: number },
): { shipment: CommercialShipment; vehicle: Freight; applied: boolean } {
  const shipment = requireShipment(db, input.lotId);
  const originWarehouse = requireWarehouse(db, shipment.originWarehouseId);
  const current = readCart(db);
  if (!current) throw new SenderError("freight_unavailable");
  const tick = input.tick ?? currentAuthorityTick(db);

  let result: ReturnType<typeof dispatchShipmentByCart>;
  try {
    result = dispatchShipmentByCart(shipment, originWarehouse, current, {
      requestId: input.requestId,
      tick,
    });
  } catch (error) {
    toSenderError(error);
  }

  if (result.applied) {
    saveWarehouse(db, result.originWarehouse);
    saveShipment(db, result.shipment);
    writeCart(db, result.vehicle, result.shipment.itemKind, result.shipment.quantity);
  }
  return {
    shipment: result.shipment,
    vehicle: result.vehicle,
    applied: result.applied,
  };
}

/** Combined business convenience hook: reserve lot at origin warehouse and immediately
 * dispatch the idle cart to the origin quay in one atomic transaction. */
export function dispatchBusinessFreight(
  db: Pick<CommercialFreightDb, "willow_cart" | "freight_lot" | "world_clock">,
  order: BusinessFreightOrder,
): { shipment: CommercialShipment; vehicle: Freight; applied: boolean } {
  const existing = readCommercialShipment(db, order.lotId);
  if (existing?.requests.some((r) => r.requestId === order.requestId)) {
    const prior = existing.requests.find((r) => r.requestId === order.requestId)!;
    if (prior.digest !== reserveOrderDigest(order)) throw new SenderError("request_id_reused");
    const cart = readCart(db);
    if (!cart) throw new SenderError("freight_unavailable");
    return { shipment: existing, vehicle: cart, applied: false };
  }

  // Validate cart availability and quay existence before committing reservation writes.
  const current = readCart(db);
  if (current?.stage !== "idle") throw new SenderError("freight_unavailable");
  requireWarehouse(db, order.originQuayId);

  const reserved = reserveBusinessFreightLot(db, order);
  return dispatchReservedBusinessFreight(db, {
    requestId: order.requestId + "/dispatch",
    lotId: reserved.shipment.lotId,
    ...(order.tick !== undefined ? { tick: order.tick } : {}),
  });
}

/** Called by `moveFreight` during the world tick whenever the cart's active lot
 * is a commercial freight shipment. */
export function advanceCommercialFreightCart(
  db: Pick<CommercialFreightDb, "willow_cart" | "freight_lot">,
  vehicle: Freight,
  shipment: CommercialShipment,
  tick: number,
  check: Clearance,
): { vehicle: Freight; shipment: CommercialShipment } {
  const originWarehouse = requireWarehouse(db, shipment.originWarehouseId);
  const quayWarehouse = requireWarehouse(db, shipment.originQuayId);
  const destinationDepot = requireWarehouse(db, shipment.destinationDepotId);

  const next = stepCommercialCart(
    shipment,
    vehicle,
    originWarehouse,
    quayWarehouse,
    destinationDepot,
    tick,
    check,
  );

  if (next.originWarehouse !== originWarehouse) saveWarehouse(db, next.originWarehouse);
  if (next.quayWarehouse !== quayWarehouse) saveWarehouse(db, next.quayWarehouse);
  if (next.destinationDepot !== destinationDepot) saveWarehouse(db, next.destinationDepot);
  if (
    next.shipment.status !== shipment.status ||
    next.shipment.cartLedger !== shipment.cartLedger ||
    next.shipment.cartPackingReceipt !== shipment.cartPackingReceipt ||
    next.shipment.cartQuayReceipt !== shipment.cartQuayReceipt
  ) {
    saveShipment(db, next.shipment);
  }
  writeCart(db, next.vehicle, next.shipment.itemKind, next.shipment.quantity);
  return { vehicle: next.vehicle, shipment: next.shipment };
}

/** Step 3: Transfer a lot staged at the origin quay into a piloted vessel's `ship_hold`. */
export function transferQuayLotToShip(
  db: CommercialFreightDb,
  input: {
    requestId: string;
    lotId: string;
    actor: Identity;
    actorId: string;
    boat: FreightVessel | null;
    registry: ContentRegistry;
    port?: PortBerth;
    tick?: number;
  },
): { shipment: CommercialShipment; applied: boolean } {
  const shipment = requireShipment(db, input.lotId);
  const quayWarehouse = requireWarehouse(db, shipment.originQuayId);
  const hold = pilotHold(db, input.actor, input.boat);
  if (!hold || !input.boat) throw new SenderError("cargo_unavailable");

  const port = resolvePortBerth(shipment.originQuayId, input.port);
  const codec = runtimeStoredStackCodec(input.registry);
  const maxStack = runtimeMaxStack(input.registry, shipment.itemKind);
  if (maxStack === null) throw new SenderError("invalid_item_kind");
  const tick = input.tick ?? currentAuthorityTick(db);

  let result: ReturnType<typeof loadShipmentToShip>;
  try {
    result = loadShipmentToShip(
      shipment,
      quayWarehouse,
      hold,
      input.boat,
      port,
      codec,
      maxStack,
      { requestId: input.requestId, actorId: input.actorId, tick },
    );
  } catch (error) {
    toSenderError(error);
  }

  if (result.applied && result.cells !== null) {
    writeHold(db, hold, result.cells);
    saveWarehouse(db, result.quayWarehouse);
    saveShipment(db, result.shipment);
  }
  return { shipment: result.shipment, applied: result.applied };
}

/** Step 4: Unload a manifested lot from ship storage into the receiving depot
 * and issue exactly one immutable delivery receipt. */
export function unloadShipLotToDepot(
  db: CommercialFreightDb,
  input: {
    requestId: string;
    lotId: string;
    actor: Identity;
    actorId: string;
    boat: FreightVessel | null;
    registry: ContentRegistry;
    port?: PortBerth;
    tick?: number;
  },
): {
  shipment: CommercialShipment;
  receipt: CommercialFreightReceipt;
  applied: boolean;
} {
  const shipment = requireShipment(db, input.lotId);
  const destinationDepot = requireWarehouse(db, shipment.destinationDepotId);
  const hold = pilotHold(db, input.actor, input.boat);
  if (!hold || !input.boat) throw new SenderError("cargo_unavailable");

  const port = resolvePortBerth(shipment.destinationQuayId, input.port);
  const codec = runtimeStoredStackCodec(input.registry);
  const tick = input.tick ?? currentAuthorityTick(db);

  let result: ReturnType<typeof unloadShipmentToDepot>;
  try {
    result = unloadShipmentToDepot(
      shipment,
      destinationDepot,
      hold,
      input.boat,
      port,
      codec,
      { requestId: input.requestId, actorId: input.actorId, tick },
    );
  } catch (error) {
    toSenderError(error);
  }

  if (result.applied && result.cells !== null) {
    writeHold(db, hold, result.cells);
    saveWarehouse(db, result.destinationDepot);
    saveShipment(db, result.shipment);
  }
  return {
    shipment: result.shipment,
    receipt: result.receipt,
    applied: result.applied,
  };
}

/** Cancel a commercial shipment before ship boarding (warehouse, in-transit cart, or quay). */
export function cancelCommercialFreight(
  db: Pick<CommercialFreightDb, "willow_cart" | "freight_lot" | "world_clock">,
  input: {
    requestId: string;
    lotId: string;
    actorId: string;
    tick?: number;
  },
): { shipment: CommercialShipment; applied: boolean } {
  const shipment = requireShipment(db, input.lotId);
  const originWarehouse = requireWarehouse(db, shipment.originWarehouseId);
  const quayWarehouse = requireWarehouse(db, shipment.originQuayId);
  const destinationDepot = requireWarehouse(db, shipment.destinationDepotId);
  const vehicle = readCart(db);
  const tick = input.tick ?? currentAuthorityTick(db);

  let result: ReturnType<typeof cancelCommercialShipment>;
  try {
    result = cancelCommercialShipment(
      shipment,
      originWarehouse,
      quayWarehouse,
      destinationDepot,
      vehicle,
      { requestId: input.requestId, actorId: input.actorId, tick },
    );
  } catch (error) {
    toSenderError(error);
  }

  if (result.applied) {
    if (result.originWarehouse !== originWarehouse) saveWarehouse(db, result.originWarehouse);
    if (result.quayWarehouse !== quayWarehouse) saveWarehouse(db, result.quayWarehouse);
    if (result.destinationDepot !== destinationDepot) saveWarehouse(db, result.destinationDepot);
    if (result.vehicle && result.vehicle !== vehicle) {
      writeCart(db, result.vehicle, result.shipment.itemKind, result.shipment.quantity);
    }
    saveShipment(db, result.shipment);
  }
  return { shipment: result.shipment, applied: result.applied };
}

/** Safe recall to origin quay for an interrupted voyage. Never completes delivery. */
export function recallShipLotToOrigin(
  db: CommercialFreightDb,
  input: {
    requestId: string;
    lotId: string;
    actor: Identity;
    actorId: string;
    boat: FreightVessel | null;
    registry: ContentRegistry;
    originPort?: PortBerth;
    tick?: number;
  },
): { shipment: CommercialShipment; applied: boolean } {
  const shipment = requireShipment(db, input.lotId);
  const quayWarehouse = requireWarehouse(db, shipment.originQuayId);
  const destinationDepot = requireWarehouse(db, shipment.destinationDepotId);
  const hold = pilotHold(db, input.actor, input.boat);
  if (!hold || !input.boat) throw new SenderError("cargo_unavailable");

  const port = resolvePortBerth(shipment.originQuayId, input.originPort);
  const codec = runtimeStoredStackCodec(input.registry);
  const tick = input.tick ?? currentAuthorityTick(db);

  let result: ReturnType<typeof recallShipmentToOrigin>;
  try {
    result = recallShipmentToOrigin(
      shipment,
      quayWarehouse,
      destinationDepot,
      hold,
      input.boat,
      port,
      codec,
      { requestId: input.requestId, actorId: input.actorId, tick },
    );
  } catch (error) {
    toSenderError(error);
  }

  if (result.applied && result.cells !== null) {
    writeHold(db, hold, result.cells);
    saveWarehouse(db, result.quayWarehouse);
    saveWarehouse(db, result.destinationDepot);
    saveShipment(db, result.shipment);
  }
  return { shipment: result.shipment, applied: result.applied };
}

function collectShipments(
  db: Pick<CommercialFreightDb, "freight_lot">,
  lotIds?: readonly string[],
): CommercialShipment[] {
  const results: CommercialShipment[] = [];
  if (lotIds) {
    for (const lotId of lotIds) {
      const s = readCommercialShipment(db, lotId);
      if (s) results.push(s);
    }
    return results;
  }
  const table = db.freight_lot as unknown as {
    iter?: () => Iterable<{ id: string; ledger: string }>;
  };
  if (typeof table.iter === "function") {
    for (const row of table.iter()) {
      if (row.id.startsWith(WAREHOUSE_ROW_PREFIX)) continue;
      const parsed: unknown = JSON.parse(row.ledger);
      if (isCommercialShipmentRow(parsed)) results.push(parsed);
    }
  }
  return results;
}

/** Shared vessel-loss hook: call in the same transaction as boat removal/sinking.
 * Recovers every manifested shipment aboard `boatId` once, releases destination
 * capacity holds, and drains physical `ship_hold` cells via `recoverShipCargo`. */
export function recoverShipFreightOnVesselLoss(
  db: CommercialFreightDb,
  input: {
    requestId: string;
    boatId: bigint;
    reason?: string;
    lotIds?: readonly string[];
    tick?: number;
  },
): { recoveries: FreightRecoveryReceipt[] } {
  const boatKey = String(input.boatId);
  const reason = input.reason ?? "vessel_lost";
  const tick = input.tick ?? currentAuthorityTick(db);
  const shipments = collectShipments(db, input.lotIds).filter(
    (s) => s.boatId === boatKey && (s.status === "aboard_ship" || s.status === "recovered"),
  );

  const recoveries: FreightRecoveryReceipt[] = [];
  for (const shipment of shipments) {
    const destinationDepot = requireWarehouse(db, shipment.destinationDepotId);
    let result: ReturnType<typeof recoverCommercialShipment>;
    try {
      result = recoverCommercialShipment(shipment, destinationDepot, {
        requestId: input.requestId + "/" + shipment.lotId,
        reason,
        tick,
      });
    } catch (error) {
      toSenderError(error);
    }
    if (result.applied) {
      saveWarehouse(db, result.destinationDepot);
      saveShipment(db, result.shipment);
    }
    recoveries.push(result.recovery);
  }

  recoverShipCargo(db, input.boatId);
  return { recoveries };
}

export function listBusinessShipments(
  db: Pick<CommercialFreightDb, "freight_lot">,
  ownerId: string,
  lotIds?: readonly string[],
): CommercialShipment[] {
  return collectShipments(db, lotIds).filter((s) => s.ownerId === ownerId);
}

/** Ergonomic business-facing freight service bound to a world DB and registry. */
export function createBusinessFreightService(
  db: CommercialFreightDb,
  registry: ContentRegistry,
  ports?: Readonly<Record<string, PortBerth>>,
) {
  const portFor = (quayId: string, override?: PortBerth) =>
    override ?? ports?.[quayId];

  return {
    reserve: (order: BusinessFreightOrder) => reserveBusinessFreightLot(db, order),
    dispatchReserved: (input: { requestId: string; lotId: string; tick?: number }) =>
      dispatchReservedBusinessFreight(db, input),
    reserveAndDispatch: (order: BusinessFreightOrder) => dispatchBusinessFreight(db, order),
    loadAboardShip: (input: {
      requestId: string;
      lotId: string;
      actor: Identity;
      actorId: string;
      boat: FreightVessel | null;
      port?: PortBerth;
      tick?: number;
    }) => {
      const shipment = readCommercialShipment(db, input.lotId);
      const port = shipment ? portFor(shipment.originQuayId, input.port) : input.port;
      return transferQuayLotToShip(db, {
        ...input,
        registry,
        ...(port !== undefined ? { port } : {}),
      });
    },
    unloadAtDepot: (input: {
      requestId: string;
      lotId: string;
      actor: Identity;
      actorId: string;
      boat: FreightVessel | null;
      port?: PortBerth;
      tick?: number;
    }) => {
      const shipment = readCommercialShipment(db, input.lotId);
      const port = shipment ? portFor(shipment.destinationQuayId, input.port) : input.port;
      return unloadShipLotToDepot(db, {
        ...input,
        registry,
        ...(port !== undefined ? { port } : {}),
      });
    },
    cancel: (input: { requestId: string; lotId: string; actorId: string; tick?: number }) =>
      cancelCommercialFreight(db, input),
    recallToOrigin: (input: {
      requestId: string;
      lotId: string;
      actor: Identity;
      actorId: string;
      boat: FreightVessel | null;
      originPort?: PortBerth;
      tick?: number;
    }) => {
      const shipment = readCommercialShipment(db, input.lotId);
      const originPort = shipment
        ? portFor(shipment.originQuayId, input.originPort)
        : input.originPort;
      return recallShipLotToOrigin(db, {
        ...input,
        registry,
        ...(originPort !== undefined ? { originPort } : {}),
      });
    },
    recoverVessel: (input: {
      requestId: string;
      boatId: bigint;
      reason?: string;
      lotIds?: readonly string[];
      tick?: number;
    }) => recoverShipFreightOnVesselLoss(db, input),
    getShipment: (lotId: string) => readCommercialShipment(db, lotId),
    getReceipt: (lotId: string) => readCommercialReceipt(db, lotId),
    listShipments: (ownerId: string, lotIds?: readonly string[]) =>
      listBusinessShipments(db, ownerId, lotIds),
    getWarehouseStock: (warehouseId: string, ownerId?: string, itemKind?: string) =>
      warehouseStockSummary(db, warehouseId, ownerId, itemKind),
  };
}
