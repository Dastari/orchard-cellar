import { describe, expect, it, vi } from 'vitest';
import { SPYGLASS } from '@orchard/sim/spyglass';
import { facingWay, Spyglass, spyglassKey, type SpyglassStand } from './spyglass-glass.js';
import { SPYGLASS_RING, spyglassInk, spyglassRadius } from './spyglass-ring.js';
import { SPYGLASS_DEADBAND_TILES, SPYGLASS_DYNAMIC_RADIUS_TILES, spyglassQueries, spyglassViewTile, spyglassWindowBounds, SpyglassWindow } from './net/spyglass-window.js';
import { tileBoundsArea, topsideDynamicWindowBounds } from './net/topside-fog-subscriptions.js';

const SIZE = 1024, at = { x: 500 * 16 + 8, y: 500 * 16 + 8 };
function glass(way: number | null = 4) {
  const row = { way }, asked: number[] = [];
  const network = { ownSpyglassLook: () => row.way === null ? null : { way: row.way }, lookThroughSpyglass: vi.fn(async (next: number) => { asked.push(next); }), lowerSpyglass: vi.fn(async () => undefined) };
  const view = new Spyglass(network);
  const frame = (now: number, more: Partial<SpyglassStand> = {}) => view.frame({ ...at, outside: true, worldSizeTiles: SIZE, now, calm: false, ...more });
  return { view, row, asked, network, frame };
}

describe('the eye behind a spyglass', () => {
  it('is far away only while the world says so', () => {
    const { view, row, frame } = glass(null);
    expect(frame(0)).toBeNull(); expect(view.looking).toBe(false);
    row.way = 4; expect(frame(16)).toEqual({ x: at.x + SPYGLASS.distance * 16, y: at.y }); expect(view.looking).toBe(true);
    expect(frame(32, { outside: false })).toBeNull(); expect(view.looking).toBe(false);
  });
  it('comes back at once when one lowers the glass, and stays back until the world has heard', async () => {
    const { view, row, network, frame } = glass();
    frame(0); await view.lower();
    expect(network.lowerSpyglass).toHaveBeenCalledOnce(); expect(frame(16)).toBeNull();
    row.way = null; frame(32); row.way = 4; expect(frame(48)).not.toBeNull();
  });
  it('looks on when the world did not take the call', async () => {
    const { view, network, frame } = glass();
    network.lowerSpyglass.mockRejectedValueOnce(new Error('not_connected'));
    frame(0); await expect(view.lower()).rejects.toThrow(); expect(frame(16)).not.toBeNull();
  });
  it('goes along the circle over the shorter side, and jumps for those who want no movement', () => {
    const { row, frame } = glass(0);
    frame(0); row.way = 15;
    const half = frame(200)!; expect(half.x).toBeLessThan(at.x); expect(half.x).toBeGreaterThan(at.x - 15 * 16);
    expect(frame(1200)!.x).toBe(at.x - 15 * 16);
    row.way = 8; expect(frame(1201, { calm: true })).toEqual({ x: at.x, y: at.y + 640 });
  });
  it('turns one step after another towards the held direction', () => {
    const { view, row, asked, frame } = glass(4);
    frame(0); view.turn('up', 100); expect(asked).toEqual([]);
    view.turn('up', 500); expect(asked).toEqual([3]);
    view.turn('up', 600); expect(asked).toEqual([3]);
    row.way = 3; frame(620); view.turn('up', 800); expect(asked).toEqual([3]); view.turn('up', 1200); expect(asked).toEqual([3, 2]);
    row.way = 0; frame(1300); expect(view.turn('up', 3000)).toBeNull(); expect(view.turn('idle', 3000)).toBeNull();
  });
  it('follows the pointer over the keys until it is let go', () => {
    const { view, asked, frame } = glass(4);
    frame(0); view.pull([0, 200]); view.turn('up', 1000); expect(asked).toEqual([5]);
    view.pull(null); view.turn('up', 2000); expect(asked).toEqual([5, 3]);
  });
  it('is raised the way one stands', () => {
    expect(['up', 'right', 'down', 'left', 'upRight'].map(facingWay)).toEqual([0, 4, 8, 12, 2]);
  });
  it('leaves chat and the size of the picture alone, and lets no tool work', () => {
    expect(['KeyW', 'ArrowLeft', 'KeyE', 'Escape', 'KeyF', 'Enter', 'Minus', 'KeyQ', 'Digit1', 'KeyI'].map(spyglassKey))
      .toEqual(['steer', 'steer', 'lower', 'lower', 'lower', 'pass', 'pass', 'swallow', 'swallow', 'swallow']);
  });
});

describe('the ring', () => {
  it('shows all that the glass shows, or as much as fits', () => {
    expect(spyglassRadius(1920, 1080, 3)).toBe(480);
    expect(spyglassRadius(390, 844, 3)).toBeLessThanOrEqual(195 - SPYGLASS_RING);
    expect(spyglassRadius(390, 844, 3)).toBeGreaterThan(150);
  });
  it('is dark outside, brass on the rim and clear in the middle', () => {
    expect(spyglassInk(0, 0, 100)[3]).toBe(0); expect(spyglassInk(-80, -80, 100)).toEqual([242, 203, 94, 255]);
    expect(spyglassInk(118, 0, 100)).toEqual([14, 10, 18, 255]); expect(spyglassInk(0, 96, 100)[3]).toBe(115);
  });
});

describe('the window of the glass', () => {
  it('holds the whole round at the edge of the map too', () => {
    expect(spyglassViewTile(500, 500, 4, SIZE)).toEqual([540, 500]); expect(spyglassViewTile(1010, 5, 2, SIZE)).toEqual([SIZE - 1 - 12, 12]);
    const { tileBounds } = spyglassWindowBounds(12, 12, SPYGLASS_DYNAMIC_RADIUS_TILES, SIZE);
    expect(tileBounds).toEqual({ minX: 0, minY: 0, maxX: 26, maxY: 26 });
  });
  it('is small beside the usual one', () => {
    const far = tileBoundsArea(spyglassWindowBounds(500, 500, SPYGLASS_DYNAMIC_RADIUS_TILES, SIZE).tileBounds);
    expect(far / tileBoundsArea(topsideDynamicWindowBounds(500, 500, SIZE).tileBounds)).toBeLessThan(.21);
    expect(spyglassQueries([500, 500], SIZE).length).toBeLessThanOrEqual(30);
  });
  function windows() {
    const asked: { applied: () => void; failed: () => void; active: boolean }[] = [];
    const window = new SpyglassWindow((_queries, applied, failed) => {
      const one = { applied: () => { one.active = true; applied(); }, failed, active: false }; asked.push(one);
      return { isActive: () => one.active, unsubscribe: () => { one.active = false; } };
    });
    return { window, asked, open: () => asked.map(one => one.active) };
  }
  it('lets the old piece go only when the new one is there', () => {
    const { window, asked, open } = windows();
    window.follow([500, 500], SIZE); asked[0]!.applied(); window.follow([515, 503], SIZE);
    expect(open()).toEqual([true, false]); asked[1]!.applied(); expect(open()).toEqual([false, true]);
  });
  it('gives up a piece that nobody wants any more, also when it comes late', () => {
    const { window, asked, open } = windows();
    window.follow([500, 500], SIZE); window.follow([515, 503], SIZE); asked[1]!.applied(); asked[0]!.applied();
    expect(open()).toEqual([false, true]);
    window.follow([530, 510], SIZE); window.follow(null, SIZE); asked[2]!.applied();
    expect(open()).toEqual([false, false, false]); expect(window.active).toBe(false);
  });
  it('follows a ship, but not every tile, and asks once when it fails', () => {
    const { window, asked } = windows();
    window.follow([500, 500], SIZE); window.follow([500 + SPYGLASS_DEADBAND_TILES, 500], SIZE); expect(asked).toHaveLength(1);
    asked[0]!.failed(); window.follow([500, 500], SIZE); expect(asked).toHaveLength(1);
    window.follow([503, 500], SIZE); expect(asked).toHaveLength(2);
  });
});
