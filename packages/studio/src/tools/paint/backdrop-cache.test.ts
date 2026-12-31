import { describe, expect, it, vi } from 'vitest';
import { BackdropCache } from '../map/paint-overlays.js';

function fakeCanvas() {
  const offCtx = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    imageSmoothingEnabled: true,
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => offCtx),
  };
  return { canvas: canvas as unknown as HTMLCanvasElement, offCtx };
}

function fakeMainCtx(scale = 1) {
  return {
    getTransform: () => ({ a: scale, b: 0, c: 0, d: scale, e: 0, f: 0 }),
    imageSmoothingEnabled: false,
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

describe('BackdropCache', () => {
  it('renders once and blits from cache while inputs stay unchanged', () => {
    const { canvas } = fakeCanvas();
    const cache = new BackdropCache(() => canvas);
    const main = fakeMainCtx(2);
    const render = vi.fn();
    const doc = {}, terrainId = {}, terrain = {}, markers: readonly unknown[] = [], art = {};
    const key = { tileX: 10, tileY: 20, share: 0.55, document: doc, terrainIdentity: terrainId, terrain, liveMarkers: markers, visualVersion: 1, art };
    const bounds = { x: 80, y: 26, width: 800, height: 500 };

    cache.draw(main, bounds, key, render);
    cache.draw(main, bounds, key, render);
    cache.draw(main, bounds, key, render);

    expect(render).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledWith(expect.anything(), { x: 0, y: 0, width: 800, height: 500 });
    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(1000);
    expect(main.drawImage).toHaveBeenCalledTimes(3);
  });

  it('re-renders when position, share, size, document, visualVersion or liveMarkers change', () => {
    const { canvas } = fakeCanvas();
    const cache = new BackdropCache(() => canvas);
    const main = fakeMainCtx(1);
    const render = vi.fn();
    const base = { tileX: 10, tileY: 20, share: 0.55, document: {}, terrainIdentity: {}, terrain: {}, liveMarkers: [], visualVersion: 1, art: {} };
    const bounds = { x: 80, y: 26, width: 400, height: 300 };

    cache.draw(main, bounds, base, render);
    cache.draw(main, bounds, { ...base, tileX: 11 }, render);
    cache.draw(main, bounds, { ...base, tileX: 11, share: 0.62 }, render);
    cache.draw(main, { ...bounds, width: 500 }, { ...base, tileX: 11, share: 0.62 }, render);
    cache.draw(main, { ...bounds, width: 500 }, { ...base, tileX: 11, share: 0.62, document: {} }, render);
    cache.draw(main, { ...bounds, width: 500 }, { ...base, tileX: 11, share: 0.62, document: {}, visualVersion: 2 }, render);
    cache.draw(main, { ...bounds, width: 500 }, { ...base, tileX: 11, share: 0.62, document: {}, visualVersion: 2, liveMarkers: [] }, render);

    expect(render).toHaveBeenCalledTimes(7);
    cache.dispose();
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });
});
