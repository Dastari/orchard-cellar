import { SenderError } from "spacetimedb/server";
import {
  createWarehouse,
  depositWarehouseStock,
  setWarehouseBlocked,
  warehouseOccupancy,
  warehouseOwnerStock,
  type WarehouseMutationResult,
  type WarehouseOccupancy,
  type WarehouseSpec,
  type WarehouseState,
} from "@orchard/sim/living/freight";
import type { WorldReducerContext } from "./index.js";

export type WarehouseDb = Pick<
  WorldReducerContext["db"],
  "freight_lot" | "world_clock"
>;

export const WAREHOUSE_ROW_PREFIX = "warehouse:";

function toSenderError(error: unknown): never {
  if (error instanceof SenderError) throw error;
  throw new SenderError(error instanceof Error ? error.message : String(error));
}

export function warehouseRowId(warehouseId: string): string {
  if (
    typeof warehouseId !== "string" ||
    !warehouseId.trim() ||
    warehouseId.startsWith(WAREHOUSE_ROW_PREFIX)
  ) {
    throw new SenderError("invalid_warehouse_id");
  }
  return WAREHOUSE_ROW_PREFIX + warehouseId;
}

export function currentAuthorityTick(db: Pick<WarehouseDb, "world_clock">): number {
  const row = db.world_clock.id.find(0);
  if (!row) throw new SenderError("world_clock_missing");
  return Number(row.authorityTick);
}

export function readWarehouse(
  db: Pick<WarehouseDb, "freight_lot">,
  warehouseId: string,
): WarehouseState | null {
  const row = db.freight_lot.id.find(warehouseRowId(warehouseId));
  return row ? (JSON.parse(row.ledger) as WarehouseState) : null;
}

export function requireWarehouse(
  db: Pick<WarehouseDb, "freight_lot">,
  warehouseId: string,
): WarehouseState {
  const warehouse = readWarehouse(db, warehouseId);
  if (!warehouse) throw new SenderError("warehouse_not_found");
  return warehouse;
}

export function saveWarehouse(
  db: Pick<WarehouseDb, "freight_lot">,
  state: WarehouseState,
): void {
  const id = warehouseRowId(state.id);
  const ledger = JSON.stringify(state);
  if (db.freight_lot.id.find(id)) {
    db.freight_lot.id.update({ id, ledger });
  } else {
    db.freight_lot.insert({ id, ledger });
  }
}

/** Idempotently create a warehouse/quay/depot row. Existing warehouses keep
 * their live stock and receipts unchanged across reloads or re-seeding. */
export function ensureWarehouse(
  db: Pick<WarehouseDb, "freight_lot">,
  spec: WarehouseSpec,
): WarehouseState {
  const existing = readWarehouse(db, spec.id);
  if (existing) return existing;
  let created: WarehouseState;
  try {
    created = createWarehouse(spec);
  } catch (error) {
    toSenderError(error);
  }
  saveWarehouse(db, created);
  return created;
}

export function depositToWarehouse(
  db: WarehouseDb,
  warehouseId: string,
  input: {
    requestId: string;
    ownerId: string;
    itemKind: string;
    quantity: number;
    tick?: number;
  },
): WarehouseMutationResult {
  const warehouse = requireWarehouse(db, warehouseId);
  const tick = input.tick ?? currentAuthorityTick(db);
  let result: WarehouseMutationResult;
  try {
    result = depositWarehouseStock(warehouse, { ...input, tick });
  } catch (error) {
    toSenderError(error);
  }
  if (result.applied) saveWarehouse(db, result.warehouse);
  return result;
}

export function setWarehouseAccess(
  db: Pick<WarehouseDb, "freight_lot">,
  warehouseId: string,
  blocked: boolean,
): WarehouseState {
  const warehouse = requireWarehouse(db, warehouseId);
  const next = setWarehouseBlocked(warehouse, blocked);
  if (next !== warehouse) saveWarehouse(db, next);
  return next;
}

export interface WarehouseStockSummary {
  warehouseId: string;
  townId: string;
  role: WarehouseState["role"];
  blocked: boolean;
  occupancy: WarehouseOccupancy;
  ownerStock?: { available: number; reserved: number; total: number };
}

export function warehouseStockSummary(
  db: Pick<WarehouseDb, "freight_lot">,
  warehouseId: string,
  ownerId?: string,
  itemKind?: string,
): WarehouseStockSummary {
  const warehouse = requireWarehouse(db, warehouseId);
  return {
    warehouseId: warehouse.id,
    townId: warehouse.townId,
    role: warehouse.role,
    blocked: warehouse.blocked,
    occupancy: warehouseOccupancy(warehouse),
    ...(ownerId !== undefined
      ? { ownerStock: warehouseOwnerStock(warehouse, ownerId, itemKind) }
      : {}),
  };
}
