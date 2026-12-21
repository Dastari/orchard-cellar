import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim';
import type { PortBerth } from '@orchard/sim/living/freight';
import {
  assertExactHoldCargo,
  assertOwnerPrivacyAndShipment,
  holdItemCount,
  planSloopRouteToPort,
  simplifySloopWaypoints,
  steeringDirectionToward,
  tileCenterFixed,
} from './freight-voyage-helpers.js';

function makeWaterMap(width: number, height: number, isBlocked: (x: number, y: number) => boolean): CollisionMap {
  const blocked = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      blocked[y * width + x] = isBlocked(x, y) ? 1 : 0;
    }
  }
  return { width, height, blocked, obstacles: [] };
}

describe('freight-voyage-helpers', () => {
  it('computes 8-way steering directions and stops inside arrival tolerance', () => {
    const origin = tileCenterFixed(10, 10);
    expect(steeringDirectionToward(origin, tileCenterFixed(14, 10))).toBe('right');
    expect(steeringDirectionToward(origin, tileCenterFixed(6, 10))).toBe('left');
    expect(steeringDirectionToward(origin, tileCenterFixed(10, 6))).toBe('up');
    expect(steeringDirectionToward(origin, tileCenterFixed(10, 14))).toBe('down');
    expect(steeringDirectionToward(origin, tileCenterFixed(14, 6))).toBe('upRight');
    expect(steeringDirectionToward(origin, tileCenterFixed(6, 14))).toBe('downLeft');
    expect(steeringDirectionToward(origin, { x: origin.x + 10, y: origin.y - 10 })).toBeNull();
  });

  it('plans and simplifies a sloop open-water route around a reef to a destination berth', () => {
    // 32x24 open-water basin with a central rock barrier requiring a detour.
    const water = makeWaterMap(
      32,
      24,
      (x, y) => x === 0 || y === 0 || x === 31 || y === 23 || (x >= 14 && x <= 17 && y <= 14),
    );
    const destPort: PortBerth = {
      quayId: 'test:quay',
      townId: 'test',
      spaceId: 0,
      tileX: 29,
      tileY: 6,
      reachTiles: 4,
    };
    const path = planSloopRouteToPort(water, { tileX: 5, tileY: 6 }, destPort);
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(15);
    // Route must detour south of the reef (y > 14 + sloop clearance).
    expect(path!.some((step) => step.tileY >= 17)).toBe(true);

    const waypoints = simplifySloopWaypoints(water, path!, 24);
    expect(waypoints.length).toBeGreaterThanOrEqual(2);
    expect(waypoints.length).toBeLessThan(path!.length);
    expect(waypoints[0]).toEqual(tileCenterFixed(5, 6));
    const last = path![path!.length - 1]!;
    expect(waypoints[waypoints.length - 1]).toEqual(tileCenterFixed(last.tileX, last.tileY));
  });

  it('returns null when destination port is in a disconnected inland water body', () => {
    const water = makeWaterMap(32, 24, (x) => x === 16);
    const destPort: PortBerth = {
      quayId: 'isolated:quay',
      townId: 'isolated',
      spaceId: 0,
      tileX: 26,
      tileY: 12,
      reachTiles: 4,
    };
    expect(planSloopRouteToPort(water, { tileX: 5, tileY: 12 }, destPort)).toBeNull();
  });

  it('enforces owner privacy and exact cargo invariants across shipments and ship holds', () => {
    const ownerRow = {
      lotId: 'shipment/99',
      status: 'aboard_ship',
      itemKind: 'apple',
      quantity: 2,
      destination: 'cinderwake',
      atQuay: true,
    };
    expect(assertOwnerPrivacyAndShipment([ownerRow], [], [], { status: 'aboard_ship', quantity: 2 })).toEqual(
      ownerRow,
    );
    expect(() => assertOwnerPrivacyAndShipment([ownerRow], [ownerRow], [], { status: 'aboard_ship' })).toThrow(
      /non-owner client/,
    );
    expect(() =>
      assertOwnerPrivacyAndShipment(
        [ownerRow],
        [],
        [{ id: 1n, boatId: 100n, capacity: 16, cells: [] }],
        { status: 'aboard_ship' },
      ),
    ).toThrow(/own_ship_holds/);

    const hold = {
      id: 7n,
      boatId: 101n,
      capacity: 16,
      cells: [
        { index: 0, itemKind: 'plank', quantity: 3 },
        { index: 1, itemKind: 'apple', quantity: 2 },
      ],
    };
    expect(holdItemCount(hold, 'apple')).toBe(2);
    expect(holdItemCount(hold, 'plank')).toBe(3);
    expect(() => assertExactHoldCargo(hold, { apple: 2, plank: 3 })).not.toThrow();
    expect(() => assertExactHoldCargo(hold, { apple: 1, plank: 3 })).toThrow(/Hold cargo mismatch/);
  });

  it('keeps scripts/freight-voyage-run.sh syntactically valid and isolated on an ephemeral port', () => {
    const scriptPath = resolve(import.meta.dirname, 'freight-voyage-run.sh');
    execFileSync('bash', ['-n', scriptPath]);
    const content = readFileSync(scriptPath, 'utf8');
    expect(content).toContain('/tmp/orchard-freight-voyage.XXXXXXXX');
    expect(content).toContain('orchard-freight-voyage-$port');
    expect(content).toContain('trap cleanup EXIT');
    expect(content).not.toContain('orchard-cellar-world');
    expect(TILE_SIZE_FIXED).toBe(256);
  });
});
