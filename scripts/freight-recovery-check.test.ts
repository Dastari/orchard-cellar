import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED } from '../packages/sim/src/index.js';
import {
  computeBowAimToBoat,
  verifyFreightRecoveryLedger,
  verifyOwnerShipHold,
  verifyOwnerShipment,
  verifyRecoveredBalancesAndInventory,
  type SqlSnapshotResult,
} from './freight-recovery-helpers.js';

function sqlResult(columns: readonly string[], rows: readonly (readonly unknown[])[]): [SqlSnapshotResult] {
  return [
    {
      schema: { elements: columns.map((name) => ({ name: { some: name } })) },
      rows,
    },
  ];
}

describe('freight-recovery-helpers', () => {
  it('enforces owner-only shipment and ship-hold visibility', () => {
    const ownerLot = {
      lotId: 'shipment/99',
      status: 'aboard_ship',
      itemKind: 'apple',
      quantity: 2,
      destination: 'orchard',
      atQuay: true,
    };
    expect(verifyOwnerShipment([ownerLot], [], { status: 'aboard_ship', quantity: 2 })).toEqual(ownerLot);
    expect(() => verifyOwnerShipment([ownerLot], [ownerLot], { status: 'aboard_ship' })).toThrow(
      /non-owner connected clients/,
    );

    const hold = {
      id: 7n,
      boatId: 100n,
      capacity: 16,
      cells: [
        { index: 0, itemKind: 'apple', quantity: 2 },
        { index: 1, itemKind: 'plank', quantity: 3 },
      ],
    };
    expect(verifyOwnerShipHold([hold], [], 100n, { apple: 2, plank: 3 })).toEqual(hold);
    expect(() => verifyOwnerShipHold([hold], [hold], 100n, { apple: 2 })).toThrow(
      /own_ship_holds must stay empty/,
    );
    expect(() => verifyOwnerShipHold([hold], [], 100n, { apple: 3 })).toThrow(/Expected 3 apple/);
  });

  it('rejects duplicate goods, leaked non-owner recovery, undrained overflow, or stray payouts', () => {
    const valid = {
      phase: 'post-restart',
      ownerApples: 4,
      ownerPlanks: 3,
      bystanderApples: 0,
      bystanderPlanks: 0,
      expectedOwnerApples: 4,
      expectedOwnerPlanks: 3,
      expectedBystanderApples: 0,
      expectedBystanderPlanks: 0,
      ownerOverflow: [],
      bystanderOverflow: [],
      ownerHolds: [],
      bystanderHolds: [],
      currentWallets: [100n, 50n] as const,
      baselineWallets: [100n, 50n] as const,
    };
    expect(() => verifyRecoveredBalancesAndInventory(valid)).not.toThrow();
    expect(() => verifyRecoveredBalancesAndInventory({ ...valid, ownerApples: 6 })).toThrow(
      /Owner apple count mismatch/,
    );
    expect(() => verifyRecoveredBalancesAndInventory({ ...valid, bystanderApples: 2 })).toThrow(
      /Non-owner must never receive recovered apples/,
    );
    expect(() =>
      verifyRecoveredBalancesAndInventory({
        ...valid,
        ownerOverflow: [{ id: 1n, itemKind: 'apple', quantity: 2 }],
      }),
    ).toThrow(/inventory_overflow to be drained/);
    expect(() =>
      verifyRecoveredBalancesAndInventory({ ...valid, currentWallets: [100n, 80n] as const }),
    ).toThrow(/no bronze payout/);
  });

  it('validates SQL freight recovery ledger, released inbound holds, and absence of delivery receipts', () => {
    const ownerId = 'b'.repeat(64);
    const makeLedger = (overrides: {
      receipt?: unknown;
      requests?: { action: string }[];
      inboundHoldQty?: number;
      depotAvailable?: number;
      shipHoldRows?: unknown[][];
    } = {}) => ({
      freightLotSnapshot: sqlResult(
        ['id', 'ledger'],
        [
          [
            'shipment/42',
            JSON.stringify({
              kind: 'commercial_shipment',
              lotId: 'shipment/42',
              ownerId,
              itemKind: 'apple',
              quantity: 2,
              status: 'recovered',
              boatId: '100',
              receipt: overrides.receipt ?? null,
              recovery: {
                lotId: 'shipment/42',
                requestId: 'sink/100/500/shipment/42',
                ownerId,
                itemKind: 'apple',
                quantity: 2,
                boatId: '100',
                recoveredTick: 500,
              },
              requests: overrides.requests ?? [{ action: 'load_ship' }, { action: 'recover' }],
            }),
          ],
          [
            'warehouse:orchard:receiving_depot',
            JSON.stringify({
              holds:
                (overrides.inboundHoldQty ?? 0) > 0
                  ? [{ lotId: 'shipment/42', kind: 'inbound', quantity: overrides.inboundHoldQty }]
                  : [],
              stock:
                (overrides.depotAvailable ?? 0) > 0
                  ? [{ ownerId, itemKind: 'apple', available: overrides.depotAvailable, reserved: 0 }]
                  : [],
            }),
          ],
        ],
      ),
      shipHoldSnapshot: sqlResult(['id'], overrides.shipHoldRows ?? []),
      overflowSnapshot: sqlResult(['id'], []),
      sloopSnapshot: sqlResult(['id'], []),
      lotId: 'shipment/42',
      ownerId,
      boatId: 100n,
      itemKind: 'apple',
      quantity: 2,
      destinationDepotId: 'orchard:receiving_depot',
    });

    expect(verifyFreightRecoveryLedger(makeLedger())).toEqual({
      status: 'recovered',
      recoveredTick: 500,
      recoveryRequestId: 'sink/100/500/shipment/42',
      destinationInboundHeld: 0,
      destinationOwnerAvailable: 0,
    });

    expect(() =>
      verifyFreightRecoveryLedger(makeLedger({ receipt: { lotId: 'shipment/42' } })),
    ).toThrow(/never carry a commercial delivery receipt/);
    expect(() => verifyFreightRecoveryLedger(makeLedger({ inboundHoldQty: 2 }))).toThrow(
      /inbound hold .* to be released/,
    );
    expect(() => verifyFreightRecoveryLedger(makeLedger({ depotAvailable: 2 }))).toThrow(
      /0 destination depot stock/,
    );
    expect(() =>
      verifyFreightRecoveryLedger(
        makeLedger({ requests: [{ action: 'recover' }, { action: 'recover' }] }),
      ),
    ).toThrow(/Expected exactly 1 recovery audit record/);
    expect(() => verifyFreightRecoveryLedger(makeLedger({ shipHoldRows: [[1]] }))).toThrow(
      /Expected 0 ship_hold rows/,
    );
  });

  it('computes a valid charged bow aim vector from the freight pier onto the berthed orchard sloop', () => {
    const shooter = { x: 219.5 * TILE_SIZE_FIXED, y: 401.5 * TILE_SIZE_FIXED };
    const boat = {
      x: 221.5 * TILE_SIZE_FIXED,
      y: 403.5 * TILE_SIZE_FIXED,
      facing: 'right',
      kind: 'orchard_sloop',
    };
    const aim = computeBowAimToBoat(shooter, boat, 500);
    expect(aim.aimX).toBeGreaterThan(0);
    expect(aim.aimY).toBeGreaterThan(0);
    expect(aim.distancePixels).toBeGreaterThan(16);
    expect(aim.distancePixels).toBeLessThan(128);
  });

  it('keeps scripts/freight-recovery-run.sh syntactically valid and isolated to loopback ephemeral ports', () => {
    const scriptPath = resolve(import.meta.dirname, 'freight-recovery-run.sh');
    execFileSync('bash', ['-n', scriptPath]);
    const content = readFileSync(scriptPath, 'utf8');
    expect(content).toContain('mktemp -d /tmp/orchard-freight-recovery.XXXXXXXX');
    expect(content).toContain('trap cleanup EXIT');
    expect(content).toContain('127.0.0.1:$port');
    expect(content).toContain('--delete-data=never');
    expect(content).toContain('run restart');
  });
});
