import { describe, expect, it, vi } from 'vitest';
import { estateSiteCheck, planRun, type EstateSite } from './industrial-layout.js';

const plot = 10000;
const mine = 10002;
const tile = (tileX: number, tileY: number, spaceId = plot) => ({ spaceId, tileX, tileY });
function estate(changes: Partial<EstateSite> = {}): EstateSite {
  return {
    home: { spaceId: plot, residenceSpaceId: mine - 1 },
    role: 'builder',
    spaceId: plot,
    buildAllowed: true,
    obstruction: () => null,
    excavated: () => false,
    ...changes,
  };
}

describe('estate construction sites', () => {
  it('checks roles, instance ownership, space restrictions and build flags before consulting terrain', () => {
    const obstruction = vi.fn(() => null);
    for (const role of [null, 'guest', 'worker'] as const) {
      expect(estateSiteCheck(estate({ role, obstruction }))(tile(68, 60))).toBe('permission');
    }
    for (const spaceId of [0, mine - 1, 9001]) {
      expect(estateSiteCheck(estate({ spaceId, obstruction }))(tile(68, 60, spaceId))).toBe('permission');
    }
    expect(estateSiteCheck(estate({ buildAllowed: false, role: 'owner', obstruction }))(tile(68, 60))).toBe(
      'permission',
    );
    expect(estateSiteCheck(estate({ obstruction }))(tile(68, 60, mine))).toBe('permission');
    expect(obstruction).not.toHaveBeenCalled();
  });

  it('honours upgraded plot boundaries and preserves entrances and the entire tent', () => {
    const check = estateSiteCheck(estate());
    for (const [x, y] of [
      [64, 77],
      [64, 78],
      [62, 50],
      [66, 54],
      [64, 55],
      [64, 56],
    ] as const) {
      expect(check(tile(x, y))).toBe('entrance');
    }
    expect(check(tile(48, 67))).toBe('outside');
    expect(check(tile(49, 67))).toBeNull();
    expect(estateSiteCheck(estate({ home: { spaceId: plot, sizeTier: 1 } }))(tile(48, 67))).toBeNull();
  });

  it('uses the actual starter floor, preserves the ladder and reads legacy dig anchors', () => {
    const check = estateSiteCheck(estate({ spaceId: mine, excavated: (x, y) => x === 101 && y === 201 }));
    expect(check(tile(512, 498, mine))).toBe('entrance');
    expect(check(tile(512, 499, mine))).toBe('entrance');
    expect(check(tile(512, 500, mine))).toBeNull();
    for (const x of [100, 101]) for (const y of [200, 201]) expect(check(tile(x, y, mine))).toBeNull();
    expect(check(tile(102, 200, mine))).toBe('rock');
    expect(check(tile(1024, 1, mine))).toBe('outside');
  });
});

describe('connected belt and track drags', () => {
  it('snaps ports on both sides of every joint in all quadrants, including reversed and axial drags', () => {
    const offset = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] } as const;
    for (const dx of [-4, 0, 4])
      for (const dy of [-3, 0, 3])
        for (const firstAxis of ['x', 'y'] as const) {
          const request = { start: tile(70, 65), end: tile(70 + dx, 65 + dy), firstAxis };
          const result = planRun(request, estateSiteCheck(estate()));
          if (!result.ok) throw Error(result.reason);
          expect(result.pieces).toHaveLength(1 + Math.abs(dx) + Math.abs(dy));
          expect(result.corners).toBe(dx && dy ? 1 : 0);
          expect(result.straight + result.corners).toBe(result.pieces.length);
          expect(result.pieces.at(-1)).toMatchObject(request.end);
          for (const [index, p] of result.pieces.entries()) {
            const next = result.pieces[index + 1];
            if (!next) continue;
            const [x, y] = offset[p.output];
            const [rx, ry] = offset[next.input];
            expect([p.tileX + x, p.tileY + y]).toEqual([next.tileX, next.tileY]);
            expect([next.tileX + rx, next.tileY + ry]).toEqual([p.tileX, p.tileY]);
          }
        }
  });

  it('connects machine ports even for a single corner and rejects a port folding onto itself', () => {
    const request = { start: tile(70, 65), end: tile(70, 65), firstAxis: 'x', input: 'south' } as const;
    const check = estateSiteCheck(estate());
    expect(planRun({ ...request, output: 'east' }, check)).toMatchObject({ ok: true, corners: 1, straight: 0 });
    expect(planRun({ ...request, output: 'south' }, check)).toEqual({
      ok: false,
      reason: 'turn',
      tile: request.start,
    });
  });

  it('revalidates every tile without silently changing an occupied bend or granting a partial run', () => {
    const request = { start: tile(68, 60), end: tile(72, 65), firstAxis: 'x' } as const;
    const occupied = new Set<string>();
    const check = estateSiteCheck(
      estate({ obstruction: (p) => (occupied.has(p.tileX + ',' + p.tileY) ? 'occupied' : null) }),
    );
    expect(planRun(request, check).ok).toBe(true);
    occupied.add('72,60');
    expect(planRun(request, check)).toEqual({ ok: false, reason: 'occupied', tile: tile(72, 60) });
    expect(planRun({ ...request, firstAxis: 'y' }, check).ok).toBe(true);
  });

  it('bounds work on invalid drags and validates every cell of a long underground run', () => {
    const start = tile(10, 10, mine);
    const check = vi.fn(() => null);
    for (const end of [tile(80, 80), tile(80.2, 80, mine), tile(50000, 20, mine)]) {
      expect(planRun({ start, end, firstAxis: 'y' }, check).ok).toBe(false);
    }
    expect(check).not.toHaveBeenCalled();
    expect(planRun({ start, end: tile(1010, 10, mine), firstAxis: 'y' }, check)).toMatchObject({
      ok: true,
      straight: 1001,
    });
    expect(check).toHaveBeenCalledTimes(1001);
  });
});
