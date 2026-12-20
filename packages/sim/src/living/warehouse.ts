// Pure warehouse and depot lot storage. Preserves lot identity, quantities,
// per-owner title, capacity limits, return holds, and idempotent request receipts.

export type WarehouseRole = "warehouse" | "quay" | "depot";

export interface WarehouseStockRow {
  ownerId: string;
  itemKind: string;
  available: number;
  reserved: number;
}

export type WarehouseLotStatus =
  | "reserved"
  | "dispatched"
  | "cancelled"
  | "returned"
  | "received";

export interface WarehouseLotRecord {
  lotId: string;
  ownerId: string;
  itemKind: string;
  quantity: number;
  status: WarehouseLotStatus;
  updatedTick: number;
}

export interface WarehouseCapacityHold {
  lotId: string;
  ownerId: string;
  itemKind: string;
  quantity: number;
  kind: "inbound" | "return";
  reservedTick: number;
}

export type WarehouseReceiptKind =
  | "deposit"
  | "reserve"
  | "stage"
  | "dispatch"
  | "cancel"
  | "return"
  | "inbound_reserve"
  | "inbound_release"
  | "receive";

export interface WarehouseReceipt {
  requestId: string;
  warehouseId: string;
  townId: string;
  kind: WarehouseReceiptKind;
  lotId: string | null;
  ownerId: string;
  itemKind: string;
  quantity: number;
  tick: number;
}

export interface WarehouseRequestRecord {
  requestId: string;
  digest: string;
  receipt: WarehouseReceipt;
}

export interface WarehouseState {
  id: string;
  townId: string;
  ownerId: string;
  role: WarehouseRole;
  capacity: number;
  blocked: boolean;
  tick: number;
  stock: WarehouseStockRow[];
  lots: WarehouseLotRecord[];
  holds: WarehouseCapacityHold[];
  receipts: WarehouseReceipt[];
  requests: WarehouseRequestRecord[];
}

export interface WarehouseSpec {
  id: string;
  townId: string;
  ownerId: string;
  role: WarehouseRole;
  capacity: number;
  blocked?: boolean;
  initialStock?: readonly {
    ownerId: string;
    itemKind: string;
    quantity: number;
  }[];
}

export interface WarehouseOccupancy {
  capacity: number;
  physical: number;
  available: number;
  reserved: number;
  inboundHeld: number;
  returnHeld: number;
  free: number;
}

export interface WarehouseMutationResult {
  warehouse: WarehouseState;
  receipt: WarehouseReceipt;
  applied: boolean;
}

const MAX_QUANTITY = 0xffffffff;

function assertValid(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error(code);
}

function nonEmptyId(value: string, code: string): string {
  assertValid(typeof value === "string" && value.trim().length > 0, code);
  return value;
}

function positiveQty(value: number): number {
  assertValid(
    Number.isSafeInteger(value) && value >= 1 && value <= MAX_QUANTITY,
    "invalid_item_quantity",
  );
  return value;
}

function validTick(tick: number, floor: number): number {
  assertValid(
    Number.isSafeInteger(tick) && tick >= 0 && tick >= floor,
    "invalid_tick",
  );
  return tick;
}

function copyWarehouse(state: WarehouseState): WarehouseState {
  return {
    ...state,
    stock: state.stock.map((row) => ({ ...row })),
    lots: state.lots.map((lot) => ({ ...lot })),
    holds: state.holds.map((hold) => ({ ...hold })),
    receipts: state.receipts.map((receipt) => ({ ...receipt })),
    requests: state.requests.map((entry) => ({
      ...entry,
      receipt: { ...entry.receipt },
    })),
  };
}

function requestDigest(kind: WarehouseReceiptKind, payload: Record<string, unknown>): string {
  const normalized: Record<string, unknown> = { kind };
  for (const key of Object.keys(payload).sort()) {
    normalized[key] = payload[key];
  }
  return JSON.stringify(normalized);
}

function replayRequest(
  state: WarehouseState,
  requestId: string,
  digest: string,
): WarehouseMutationResult | null {
  nonEmptyId(requestId, "invalid_request_id");
  const prior = state.requests.find((entry) => entry.requestId === requestId);
  if (!prior) return null;
  assertValid(prior.digest === digest, "request_id_reused");
  return {
    warehouse: state,
    receipt: { ...prior.receipt },
    applied: false,
  };
}

function findOrCreateStockRow(
  state: WarehouseState,
  ownerId: string,
  itemKind: string,
): WarehouseStockRow {
  let row = state.stock.find(
    (entry) => entry.ownerId === ownerId && entry.itemKind === itemKind,
  );
  if (!row) {
    row = { ownerId, itemKind, available: 0, reserved: 0 };
    state.stock.push(row);
  }
  return row;
}

function pruneEmptyStock(state: WarehouseState) {
  state.stock = state.stock.filter(
    (row) => row.available > 0 || row.reserved > 0,
  );
}

export function warehouseOccupancy(state: WarehouseState): WarehouseOccupancy {
  let available = 0;
  let reserved = 0;
  for (const row of state.stock) {
    available += row.available;
    reserved += row.reserved;
  }
  let inboundHeld = 0;
  let returnHeld = 0;
  for (const hold of state.holds) {
    if (hold.kind === "inbound") inboundHeld += hold.quantity;
    else returnHeld += hold.quantity;
  }
  const physical = available + reserved;
  const free = Math.max(0, state.capacity - physical - inboundHeld - returnHeld);
  return {
    capacity: state.capacity,
    physical,
    available,
    reserved,
    inboundHeld,
    returnHeld,
    free,
  };
}

export function warehouseOwnerStock(
  state: WarehouseState,
  ownerId: string,
  itemKind?: string,
): { available: number; reserved: number; total: number } {
  let available = 0;
  let reserved = 0;
  for (const row of state.stock) {
    if (row.ownerId !== ownerId) continue;
    if (itemKind !== undefined && row.itemKind !== itemKind) continue;
    available += row.available;
    reserved += row.reserved;
  }
  return { available, reserved, total: available + reserved };
}

export function createWarehouse(spec: WarehouseSpec): WarehouseState {
  const id = nonEmptyId(spec.id, "invalid_warehouse_id");
  const townId = nonEmptyId(spec.townId, "invalid_town_id");
  const ownerId = nonEmptyId(spec.ownerId, "invalid_owner_id");
  assertValid(
    spec.role === "warehouse" || spec.role === "quay" || spec.role === "depot",
    "invalid_warehouse_role",
  );
  assertValid(
    Number.isSafeInteger(spec.capacity) &&
      spec.capacity >= 1 &&
      spec.capacity <= MAX_QUANTITY,
    "invalid_warehouse_capacity",
  );
  const state: WarehouseState = {
    id,
    townId,
    ownerId,
    role: spec.role,
    capacity: spec.capacity,
    blocked: Boolean(spec.blocked),
    tick: 0,
    stock: [],
    lots: [],
    holds: [],
    receipts: [],
    requests: [],
  };
  let total = 0;
  for (const entry of spec.initialStock ?? []) {
    const entryOwner = nonEmptyId(entry.ownerId, "invalid_owner_id");
    const itemKind = nonEmptyId(entry.itemKind, "invalid_item_kind");
    const qty = positiveQty(entry.quantity);
    total += qty;
    assertValid(total <= spec.capacity, "warehouse_full");
    const row = findOrCreateStockRow(state, entryOwner, itemKind);
    row.available += qty;
  }
  return state;
}

export function setWarehouseBlocked(
  state: WarehouseState,
  blocked: boolean,
): WarehouseState {
  if (state.blocked === blocked) return state;
  const next = copyWarehouse(state);
  next.blocked = blocked;
  return next;
}

function commitReceipt(
  next: WarehouseState,
  digest: string,
  receipt: WarehouseReceipt,
): WarehouseMutationResult {
  next.receipts.push({ ...receipt });
  next.requests.push({ requestId: receipt.requestId, digest, receipt: { ...receipt } });
  pruneEmptyStock(next);
  return { warehouse: next, receipt, applied: true };
}

export function depositWarehouseStock(
  state: WarehouseState,
  input: {
    requestId: string;
    ownerId: string;
    itemKind: string;
    quantity: number;
    tick: number;
  },
): WarehouseMutationResult {
  const ownerId = nonEmptyId(input.ownerId, "invalid_owner_id");
  const itemKind = nonEmptyId(input.itemKind, "invalid_item_kind");
  const quantity = positiveQty(input.quantity);
  const digest = requestDigest("deposit", { ownerId, itemKind, quantity });
  const prior = replayRequest(state, input.requestId, digest);
  if (prior) return prior;

  const tick = validTick(input.tick, state.tick);
  assertValid(!state.blocked, "warehouse_blocked");
  const occupancy = warehouseOccupancy(state);
  assertValid(occupancy.free >= quantity, "warehouse_full");

  const next = copyWarehouse(state);
  next.tick = tick;
  findOrCreateStockRow(next, ownerId, itemKind).available += quantity;
  return commitReceipt(next, digest, {
    requestId: input.requestId,
    warehouseId: next.id,
    townId: next.townId,
    kind: "deposit",
    lotId: null,
    ownerId,
    itemKind,
    quantity,
    tick,
  });
}

export function reserveWarehouseLot(
  state: WarehouseState,
  input: {
    requestId: string;
    lotId: string;
    ownerId: string;
    itemKind: string;
    quantity: number;
    tick: number;
  },
): WarehouseMutationResult {
  const lotId = nonEmptyId(input.lotId, "invalid_lot_id");
  const ownerId = nonEmptyId(input.ownerId, "invalid_owner_id");
  const itemKind = nonEmptyId(input.itemKind, "invalid_item_kind");
  const quantity = positiveQty(input.quantity);
  const digest = requestDigest("reserve", { lotId, ownerId, itemKind, quantity });
  const prior = replayRequest(state, input.requestId, digest);
  if (prior) return prior;

  const tick = validTick(input.tick, state.tick);
  assertValid(!state.blocked, "warehouse_blocked");
  assertValid(
    !state.lots.some((lot) => lot.lotId === lotId),
    "duplicate_freight_lot",
  );
  const currentRow = state.stock.find(
    (entry) => entry.ownerId === ownerId && entry.itemKind === itemKind,
  );
  assertValid(
    currentRow && currentRow.available >= quantity,
    "insufficient_stock",
  );

  const next = copyWarehouse(state);
  next.tick = tick;
  const row = findOrCreateStockRow(next, ownerId, itemKind);
  row.available -= quantity;
  row.reserved += quantity;
  next.lots.push({
    lotId,
    ownerId,
    itemKind,
    quantity,
    status: "reserved",
    updatedTick: tick,
  });
  return commitReceipt(next, digest, {
    requestId: input.requestId,
    warehouseId: next.id,
    townId: next.townId,
    kind: "reserve",
    lotId,
    ownerId,
    itemKind,
    quantity,
    tick,
  });
}

/** Stage an inbound lot directly as a reserved lot (e.g. cart unload at a quay). */
export function stageReservedLot(
  state: WarehouseState,
  input: {
    requestId: string;
    lotId: string;
    ownerId: string;
    itemKind: string;
    quantity: number;
    tick: number;
  },
): WarehouseMutationResult {
  const lotId = nonEmptyId(input.lotId, "invalid_lot_id");
  const ownerId = nonEmptyId(input.ownerId, "invalid_owner_id");
  const itemKind = nonEmptyId(input.itemKind, "invalid_item_kind");
  const quantity = positiveQty(input.quantity);
  const digest = requestDigest("stage", { lotId, ownerId, itemKind, quantity });
  const prior = replayRequest(state, input.requestId, digest);
  if (prior) return prior;

  const existing = state.lots.find((lot) => lot.lotId === lotId);
  if (existing) {
    assertValid(
      existing.status === "reserved" &&
        existing.ownerId === ownerId &&
        existing.itemKind === itemKind &&
        existing.quantity === quantity,
      "duplicate_freight_lot",
    );
    const receipt = state.receipts.find(
      (r) => r.kind === "stage" && r.lotId === lotId,
    );
    assertValid(receipt, "duplicate_freight_lot");
    return { warehouse: state, receipt: { ...receipt }, applied: false };
  }

  const tick = validTick(input.tick, state.tick);
  assertValid(!state.blocked, "destination_blocked");
  const holdIdx = state.holds.findIndex(
    (h) => h.lotId === lotId && h.kind === "inbound",
  );
  const holdQty = holdIdx >= 0 ? state.holds[holdIdx]!.quantity : 0;
  const occupancy = warehouseOccupancy(state);
  assertValid(occupancy.free + holdQty >= quantity, "destination_full");

  const next = copyWarehouse(state);
  next.tick = tick;
  if (holdIdx >= 0) next.holds.splice(holdIdx, 1);
  findOrCreateStockRow(next, ownerId, itemKind).reserved += quantity;
  next.lots.push({
    lotId,
    ownerId,
    itemKind,
    quantity,
    status: "reserved",
    updatedTick: tick,
  });
  return commitReceipt(next, digest, {
    requestId: input.requestId,
    warehouseId: next.id,
    townId: next.townId,
    kind: "stage",
    lotId,
    ownerId,
    itemKind,
    quantity,
    tick,
  });
}

/** Physically hand a reserved lot off to a carrier (cart or ship).
 * Optionally retains a return-capacity hold until the leg settles. */
export function dispatchReservedLot(
  state: WarehouseState,
  input: {
    requestId: string;
    lotId: string;
    tick: number;
    holdReturnSlot?: boolean;
  },
): WarehouseMutationResult {
  const lotId = nonEmptyId(input.lotId, "invalid_lot_id");
  const holdReturnSlot = Boolean(input.holdReturnSlot);
  const digest = requestDigest("dispatch", { lotId, holdReturnSlot });
  const prior = replayRequest(state, input.requestId, digest);
  if (prior) return prior;

  const tick = validTick(input.tick, state.tick);
  assertValid(!state.blocked, "warehouse_blocked");
  const lot = state.lots.find((entry) => entry.lotId === lotId);
  assertValid(lot && lot.status === "reserved", "lot_not_reserved");

  const next = copyWarehouse(state);
  next.tick = tick;
  const target = next.lots.find((entry) => entry.lotId === lotId)!;
  const row = findOrCreateStockRow(next, target.ownerId, target.itemKind);
  assertValid(row.reserved >= target.quantity, "insufficient_reserved_stock");
  row.reserved -= target.quantity;
  target.status = "dispatched";
  target.updatedTick = tick;
  if (holdReturnSlot) {
    next.holds.push({
      lotId,
      ownerId: target.ownerId,
      itemKind: target.itemKind,
      quantity: target.quantity,
      kind: "return",
      reservedTick: tick,
    });
  }
  return commitReceipt(next, digest, {
    requestId: input.requestId,
    warehouseId: next.id,
    townId: next.townId,
    kind: "dispatch",
    lotId,
    ownerId: target.ownerId,
    itemKind: target.itemKind,
    quantity: target.quantity,
    tick,
  });
}

/** Release a warehouse's return-slot hold once the departing leg settles downstream. */
export function releaseWarehouseReturnHold(
  state: WarehouseState,
  lotId: string,
): WarehouseState {
  const idx = state.holds.findIndex(
    (h) => h.lotId === lotId && h.kind === "return",
  );
  if (idx < 0) return state;
  const next = copyWarehouse(state);
  next.holds.splice(idx, 1);
  return next;
}

/** Cancel a lot that is still physically reserved inside this warehouse,
 * returning its units from reserved back to the owner's available stock. */
export function cancelWarehouseReservation(
  state: WarehouseState,
  input: {
    requestId: string;
    lotId: string;
    tick: number;
  },
): WarehouseMutationResult {
  const lotId = nonEmptyId(input.lotId, "invalid_lot_id");
  const digest = requestDigest("cancel", { lotId });
  const prior = replayRequest(state, input.requestId, digest);
  if (prior) return prior;

  const tick = validTick(input.tick, state.tick);
  const lot = state.lots.find((entry) => entry.lotId === lotId);
  assertValid(lot && lot.status === "reserved", "lot_not_reserved");

  const next = copyWarehouse(state);
  next.tick = tick;
  const target = next.lots.find((entry) => entry.lotId === lotId)!;
  const row = findOrCreateStockRow(next, target.ownerId, target.itemKind);
  assertValid(row.reserved >= target.quantity, "insufficient_reserved_stock");
  row.reserved -= target.quantity;
  row.available += target.quantity;
  target.status = "cancelled";
  target.updatedTick = tick;
  return commitReceipt(next, digest, {
    requestId: input.requestId,
    warehouseId: next.id,
    townId: next.townId,
    kind: "cancel",
    lotId,
    ownerId: target.ownerId,
    itemKind: target.itemKind,
    quantity: target.quantity,
    tick,
  });
}

/** Physically return a cancelled or recalled lot back into a warehouse as available stock. */
export function returnLotToWarehouse(
  state: WarehouseState,
  input: {
    requestId: string;
    lotId: string;
    ownerId: string;
    itemKind: string;
    quantity: number;
    tick: number;
  },
): WarehouseMutationResult {
  const lotId = nonEmptyId(input.lotId, "invalid_lot_id");
  const ownerId = nonEmptyId(input.ownerId, "invalid_owner_id");
  const itemKind = nonEmptyId(input.itemKind, "invalid_item_kind");
  const quantity = positiveQty(input.quantity);
  const digest = requestDigest("return", { lotId, ownerId, itemKind, quantity });
  const prior = replayRequest(state, input.requestId, digest);
  if (prior) return prior;

  const existing = state.lots.find((entry) => entry.lotId === lotId);
  if (existing?.status === "returned") {
    assertValid(
      existing.ownerId === ownerId &&
        existing.itemKind === itemKind &&
        existing.quantity === quantity,
      "lot_return_mismatch",
    );
    const receipt = state.receipts.find(
      (r) => r.kind === "return" && r.lotId === lotId,
    );
    assertValid(receipt, "lot_return_mismatch");
    return { warehouse: state, receipt: { ...receipt }, applied: false };
  }

  const tick = validTick(input.tick, state.tick);
  assertValid(!state.blocked, "warehouse_blocked");
  const holdIdx = state.holds.findIndex(
    (h) => h.lotId === lotId && h.kind === "return",
  );
  const holdQty = holdIdx >= 0 ? state.holds[holdIdx]!.quantity : 0;
  const occupancy = warehouseOccupancy(state);
  assertValid(occupancy.free + holdQty >= quantity, "warehouse_full");

  const next = copyWarehouse(state);
  next.tick = tick;
  if (holdIdx >= 0) next.holds.splice(holdIdx, 1);
  findOrCreateStockRow(next, ownerId, itemKind).available += quantity;
  const target = next.lots.find((entry) => entry.lotId === lotId);
  if (target) {
    target.status = "returned";
    target.updatedTick = tick;
  } else {
    next.lots.push({
      lotId,
      ownerId,
      itemKind,
      quantity,
      status: "returned",
      updatedTick: tick,
    });
  }
  return commitReceipt(next, digest, {
    requestId: input.requestId,
    warehouseId: next.id,
    townId: next.townId,
    kind: "return",
    lotId,
    ownerId,
    itemKind,
    quantity,
    tick,
  });
}

export function reserveInboundCapacity(
  state: WarehouseState,
  input: {
    requestId: string;
    lotId: string;
    ownerId: string;
    itemKind: string;
    quantity: number;
    tick: number;
  },
): WarehouseMutationResult {
  const lotId = nonEmptyId(input.lotId, "invalid_lot_id");
  const ownerId = nonEmptyId(input.ownerId, "invalid_owner_id");
  const itemKind = nonEmptyId(input.itemKind, "invalid_item_kind");
  const quantity = positiveQty(input.quantity);
  const digest = requestDigest("inbound_reserve", {
    lotId,
    ownerId,
    itemKind,
    quantity,
  });
  const prior = replayRequest(state, input.requestId, digest);
  if (prior) return prior;

  const tick = validTick(input.tick, state.tick);
  assertValid(!state.blocked, "destination_blocked");
  assertValid(
    !state.holds.some((h) => h.lotId === lotId && h.kind === "inbound"),
    "duplicate_inbound_hold",
  );
  const occupancy = warehouseOccupancy(state);
  assertValid(occupancy.free >= quantity, "destination_full");

  const next = copyWarehouse(state);
  next.tick = tick;
  next.holds.push({
    lotId,
    ownerId,
    itemKind,
    quantity,
    kind: "inbound",
    reservedTick: tick,
  });
  return commitReceipt(next, digest, {
    requestId: input.requestId,
    warehouseId: next.id,
    townId: next.townId,
    kind: "inbound_reserve",
    lotId,
    ownerId,
    itemKind,
    quantity,
    tick,
  });
}

export function releaseInboundCapacity(
  state: WarehouseState,
  lotId: string,
): WarehouseState {
  const idx = state.holds.findIndex(
    (h) => h.lotId === lotId && h.kind === "inbound",
  );
  if (idx < 0) return state;
  const next = copyWarehouse(state);
  next.holds.splice(idx, 1);
  return next;
}

/** Receive a delivered lot into a depot warehouse. Preserves ownership,
 * enforces capacity & access, and prevents duplicate receipts across replays. */
export function receiveWarehouseLot(
  state: WarehouseState,
  input: {
    requestId: string;
    lotId: string;
    ownerId: string;
    itemKind: string;
    quantity: number;
    tick: number;
  },
): WarehouseMutationResult {
  const lotId = nonEmptyId(input.lotId, "invalid_lot_id");
  const ownerId = nonEmptyId(input.ownerId, "invalid_owner_id");
  const itemKind = nonEmptyId(input.itemKind, "invalid_item_kind");
  const quantity = positiveQty(input.quantity);
  const digest = requestDigest("receive", { lotId, ownerId, itemKind, quantity });
  const prior = replayRequest(state, input.requestId, digest);
  if (prior) return prior;

  const existing = state.lots.find((entry) => entry.lotId === lotId);
  if (existing?.status === "received") {
    assertValid(
      existing.ownerId === ownerId &&
        existing.itemKind === itemKind &&
        existing.quantity === quantity,
      "duplicate_lot_receipt",
    );
    const receipt = state.receipts.find(
      (r) => r.kind === "receive" && r.lotId === lotId,
    );
    assertValid(receipt, "duplicate_lot_receipt");
    return { warehouse: state, receipt: { ...receipt }, applied: false };
  }
  assertValid(!existing, "duplicate_freight_lot");

  const tick = validTick(input.tick, state.tick);
  assertValid(!state.blocked, "destination_blocked");
  const holdIdx = state.holds.findIndex(
    (h) => h.lotId === lotId && h.kind === "inbound",
  );
  const holdQty = holdIdx >= 0 ? state.holds[holdIdx]!.quantity : 0;
  const occupancy = warehouseOccupancy(state);
  assertValid(occupancy.free + holdQty >= quantity, "destination_full");

  const next = copyWarehouse(state);
  next.tick = tick;
  if (holdIdx >= 0) next.holds.splice(holdIdx, 1);
  findOrCreateStockRow(next, ownerId, itemKind).available += quantity;
  next.lots.push({
    lotId,
    ownerId,
    itemKind,
    quantity,
    status: "received",
    updatedTick: tick,
  });
  return commitReceipt(next, digest, {
    requestId: input.requestId,
    warehouseId: next.id,
    townId: next.townId,
    kind: "receive",
    lotId,
    ownerId,
    itemKind,
    quantity,
    tick,
  });
}
