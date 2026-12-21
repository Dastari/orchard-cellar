import assert from 'node:assert/strict';
import {
  boatProjectileBounds,
  bowChargedRangePixels,
  bowProjectileTargetOrigin,
  encodedBowTargetAim,
  FIXED_UNITS_PER_PIXEL,
} from '../packages/sim/src/index.js';

export interface ShipmentNoticeLike {
  readonly lotId: string;
  readonly status: string;
  readonly itemKind: string;
  readonly quantity: number;
  readonly destination: string;
  readonly atQuay: boolean;
}

export interface ShipHoldCellLike {
  readonly index: number;
  readonly itemKind: string;
  readonly quantity: number;
}

export interface ShipHoldLike {
  readonly id: bigint;
  readonly boatId: bigint;
  readonly capacity: number;
  readonly cells: readonly ShipHoldCellLike[];
}

export interface OverflowRowLike {
  readonly id: bigint;
  readonly itemKind: string;
  readonly quantity: number;
}

export interface SqlSnapshotResult {
  readonly schema: {
    readonly elements: readonly { readonly name: { readonly some: string } }[];
  };
  readonly rows: readonly (readonly unknown[])[];
}

export interface FreightLedgerCheckInput {
  readonly freightLotSnapshot: readonly [SqlSnapshotResult, ...SqlSnapshotResult[]];
  readonly shipHoldSnapshot: readonly [SqlSnapshotResult, ...SqlSnapshotResult[]];
  readonly overflowSnapshot: readonly [SqlSnapshotResult, ...SqlSnapshotResult[]];
  readonly sloopSnapshot: readonly [SqlSnapshotResult, ...SqlSnapshotResult[]];
  readonly lotId: string;
  readonly ownerId: string;
  readonly boatId: bigint;
  readonly itemKind: string;
  readonly quantity: number;
  readonly destinationDepotId: string;
}

export interface FreightLedgerSummary {
  readonly status: string;
  readonly recoveredTick: number;
  readonly recoveryRequestId: string;
  readonly destinationInboundHeld: number;
  readonly destinationOwnerAvailable: number;
}

export function verifyOwnerShipment(
  ownerRows: readonly ShipmentNoticeLike[],
  bystanderRows: readonly ShipmentNoticeLike[],
  expected: Partial<ShipmentNoticeLike>,
): ShipmentNoticeLike {
  assert.deepEqual(
    bystanderRows,
    [],
    'own_shipment must stay empty for non-owner connected clients',
  );
  assert.equal(ownerRows.length, 1, `Expected 1 owner shipment row, got ${ownerRows.length}`);
  const row = ownerRows[0]!;
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(
      row[key as keyof ShipmentNoticeLike],
      value,
      `Unexpected shipment.${key}: expected ${String(value)}, got ${String(row[key as keyof ShipmentNoticeLike])}`,
    );
  }
  return row;
}

export function verifyOwnerShipHold(
  ownerHolds: readonly ShipHoldLike[],
  bystanderHolds: readonly ShipHoldLike[],
  boatId: bigint,
  expectedItems: Readonly<Record<string, number>>,
): ShipHoldLike {
  assert.deepEqual(
    bystanderHolds,
    [],
    'own_ship_holds must stay empty for non-owner connected clients',
  );
  const hold = ownerHolds.find((row) => row.boatId === boatId);
  if (!hold) {
    throw new assert.AssertionError({ message: `Expected owner ship_hold for boat ${String(boatId)}` });
  }
  for (const [itemKind, expectedQuantity] of Object.entries(expectedItems)) {
    const actualQuantity: number = hold.cells
      .filter((cell) => cell.itemKind === itemKind)
      .reduce((sum, cell) => sum + cell.quantity, 0);
    assert.equal(
      actualQuantity,
      expectedQuantity,
      `Expected ${expectedQuantity} ${itemKind} in hold for boat ${String(boatId)}, got ${actualQuantity}`,
    );
  }
  return hold;
}

export function verifyRecoveredBalancesAndInventory(input: {
  readonly phase: string;
  readonly ownerApples: number;
  readonly ownerPlanks: number;
  readonly bystanderApples: number;
  readonly bystanderPlanks: number;
  readonly expectedOwnerApples: number;
  readonly expectedOwnerPlanks: number;
  readonly expectedBystanderApples: number;
  readonly expectedBystanderPlanks: number;
  readonly ownerOverflow: readonly OverflowRowLike[];
  readonly bystanderOverflow: readonly OverflowRowLike[];
  readonly ownerHolds: readonly ShipHoldLike[];
  readonly bystanderHolds: readonly ShipHoldLike[];
  readonly currentWallets: readonly [bigint, bigint];
  readonly baselineWallets: readonly [bigint, bigint];
}): void {
  const { phase } = input;
  assert.equal(
    input.ownerApples,
    input.expectedOwnerApples,
    `[${phase}] Owner apple count mismatch (expected exact single recovery without duplication)`,
  );
  assert.equal(
    input.ownerPlanks,
    input.expectedOwnerPlanks,
    `[${phase}] Owner plank count mismatch (expected exact single recovery without duplication)`,
  );
  assert.equal(
    input.bystanderApples,
    input.expectedBystanderApples,
    `[${phase}] Non-owner must never receive recovered apples`,
  );
  assert.equal(
    input.bystanderPlanks,
    input.expectedBystanderPlanks,
    `[${phase}] Non-owner must never receive recovered planks`,
  );
  assert.deepEqual(
    input.ownerOverflow,
    [],
    `[${phase}] Expected owner inventory_overflow to be drained after recovery`,
  );
  assert.deepEqual(
    input.bystanderOverflow,
    [],
    `[${phase}] Expected non-owner inventory_overflow to remain empty`,
  );
  assert.deepEqual(
    input.ownerHolds,
    [],
    `[${phase}] Expected owner ship_hold rows to be removed after vessel loss`,
  );
  assert.deepEqual(
    input.bystanderHolds,
    [],
    `[${phase}] Expected non-owner ship_hold rows to remain empty`,
  );
  assert.deepEqual(
    input.currentWallets.map(String),
    input.baselineWallets.map(String),
    `[${phase}] Expected no bronze payout on lost/recovered commercial freight`,
  );
}

function sqlColumnIndex(result: SqlSnapshotResult, columnName: string): number {
  const idx = result.schema.elements.findIndex((el) => el.name.some === columnName);
  if (idx < 0) {
    throw new assert.AssertionError({ message: `Missing column ${columnName} in SQL snapshot` });
  }
  return idx;
}

export function verifyFreightRecoveryLedger(input: FreightLedgerCheckInput): FreightLedgerSummary {
  const freightResult = input.freightLotSnapshot[0];
  const shipHoldResult = input.shipHoldSnapshot[0];
  const overflowResult = input.overflowSnapshot[0];
  const sloopResult = input.sloopSnapshot[0];

  assert.equal(
    shipHoldResult.rows.length,
    0,
    `Expected 0 ship_hold rows after vessel loss, got ${shipHoldResult.rows.length}`,
  );
  assert.equal(
    overflowResult.rows.length,
    0,
    `Expected 0 inventory_overflow rows after drain, got ${overflowResult.rows.length}`,
  );
  assert.equal(
    sloopResult.rows.length,
    0,
    `Expected 0 orchard_sloop world_npc rows after sinking, got ${sloopResult.rows.length}`,
  );

  const idIdx = sqlColumnIndex(freightResult, 'id');
  const ledgerIdx = sqlColumnIndex(freightResult, 'ledger');
  const byId = new Map<string, string>(
    freightResult.rows.map((row) => [String(row[idIdx]), String(row[ledgerIdx])]),
  );

  const rawShipment = byId.get(input.lotId);
  if (!rawShipment) {
    throw new assert.AssertionError({
      message: `Missing freight_lot row for commercial shipment ${input.lotId}`,
    });
  }
  const shipment = JSON.parse(rawShipment) as {
    kind?: string;
    lotId?: string;
    ownerId?: string;
    itemKind?: string;
    quantity?: number;
    status?: string;
    boatId?: string | null;
    receipt?: unknown;
    recovery?: {
      lotId?: string;
      requestId?: string;
      ownerId?: string;
      itemKind?: string;
      quantity?: number;
      boatId?: string | null;
      recoveredTick?: number;
    } | null;
    requests?: readonly { action?: string }[];
  };

  assert.equal(shipment.kind, 'commercial_shipment');
  assert.equal(shipment.lotId, input.lotId);
  assert.equal(shipment.ownerId, input.ownerId);
  assert.equal(shipment.itemKind, input.itemKind);
  assert.equal(shipment.quantity, input.quantity);
  assert.equal(shipment.status, 'recovered');
  assert.equal(shipment.boatId, String(input.boatId));
  assert.equal(
    shipment.receipt,
    null,
    'Lost vessel shipment must never carry a commercial delivery receipt',
  );
  if (!shipment.recovery) {
    throw new assert.AssertionError({ message: `Expected recovery receipt on shipment ${input.lotId}` });
  }
  assert.equal(shipment.recovery.lotId, input.lotId);
  assert.equal(shipment.recovery.ownerId, input.ownerId);
  assert.equal(shipment.recovery.itemKind, input.itemKind);
  assert.equal(shipment.recovery.quantity, input.quantity);
  assert.equal(shipment.recovery.boatId, String(input.boatId));
  assert(
    typeof shipment.recovery.recoveredTick === 'number' && shipment.recovery.recoveredTick > 0,
    'Expected positive recoveredTick on recovery receipt',
  );
  const recoverRequests = (shipment.requests ?? []).filter((r) => r.action === 'recover');
  assert.equal(
    recoverRequests.length,
    1,
    `Expected exactly 1 recovery audit record, got ${recoverRequests.length}`,
  );

  const rawDepot = byId.get('warehouse:' + input.destinationDepotId);
  if (!rawDepot) {
    throw new assert.AssertionError({
      message: `Missing destination depot row warehouse:${input.destinationDepotId}`,
    });
  }
  const depot = JSON.parse(rawDepot) as {
    holds?: readonly { lotId?: string; kind?: string; quantity?: number }[];
    stock?: readonly { ownerId?: string; itemKind?: string; available?: number; reserved?: number }[];
  };
  const inboundHeld = (depot.holds ?? [])
    .filter((hold) => hold.lotId === input.lotId)
    .reduce((sum, hold) => sum + (hold.quantity ?? 0), 0);
  assert.equal(
    inboundHeld,
    0,
    `Expected destination depot inbound hold for ${input.lotId} to be released, got ${inboundHeld}`,
  );
  const ownerStock = (depot.stock ?? []).find(
    (entry) => entry.ownerId === input.ownerId && entry.itemKind === input.itemKind,
  );
  const destinationOwnerAvailable = ownerStock?.available ?? 0;
  assert.equal(
    destinationOwnerAvailable,
    0,
    `Expected 0 destination depot stock for lost shipment ${input.lotId}, got ${destinationOwnerAvailable}`,
  );

  return {
    status: shipment.status,
    recoveredTick: shipment.recovery.recoveredTick,
    recoveryRequestId: String(shipment.recovery.requestId ?? ''),
    destinationInboundHeld: inboundHeld,
    destinationOwnerAvailable,
  };
}

export function computeBowAimToBoat(
  shooter: { readonly x: number; readonly y: number },
  boat: { readonly x: number; readonly y: number; readonly facing: string; readonly kind?: string },
  chargeMs: number,
): { readonly aimX: number; readonly aimY: number; readonly distancePixels: number } {
  const origin = bowProjectileTargetOrigin(shooter);
  const bounds = boatProjectileBounds(boat);
  const targetX = (bounds.left + bounds.right) / 2;
  const targetY = (bounds.top + bounds.bottom) / 2;
  const dxPx = (targetX - origin.x) / FIXED_UNITS_PER_PIXEL;
  const dyPx = (targetY - origin.y) / FIXED_UNITS_PER_PIXEL;
  const distancePixels = Math.hypot(dxPx, dyPx);
  const maxRange = bowChargedRangePixels(chargeMs);
  assert(
    distancePixels <= maxRange,
    `Boat is ${distancePixels.toFixed(1)}px away, exceeding charged bow range ${maxRange.toFixed(1)}px`,
  );
  const encoded = encodedBowTargetAim(dxPx, dyPx, maxRange);
  if (!encoded) {
    throw new assert.AssertionError({ message: 'Could not compute valid bow aim vector to boat' });
  }
  return { aimX: encoded.x, aimY: encoded.y, distancePixels };
}
