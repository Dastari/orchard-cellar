import { afterEach, describe, expect, it, vi } from 'vitest';
import { receiverFrameSource, ReceiverFrameCache, RECEIVER_TINT_PAGE_BYTES, withWorldReceiverLight } from './receiver-frame-source.js';
import { groundSpriteSource, hasGroundSpriteSource, withGroundSpriteSource } from './ground-light-source.js';
import { worldAssetFrameSource } from './world-asset-presentation.js';
import { createCanvas } from '@napi-rs/canvas';
import { canvasDensity, type AssetFrameSource, type LoadedAsset } from '@orchard/ui';

afterEach(() => vi.unstubAllGlobals());
function canvasFactory() {
  const created: HTMLCanvasElement[] = [];
  const calls: string[] = [];
  let lost = false;
  vi.stubGlobal('document', { createElement: () => {
    const context = { setTransform: vi.fn(), clearRect: () => calls.push('clear'), drawImage: () => calls.push('draw'), fillRect: vi.fn(),
      save: () => calls.push('save'), restore: () => calls.push('restore'), beginPath: vi.fn(), rect: vi.fn(), clip: () => calls.push('clip'), isContextLost: () => lost };
    const canvas = { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement;
    created.push(canvas); return canvas;
  } });
  return { created, calls, loseContext: () => { lost = true; } };
}
const source: AssetFrameSource = { image: {} as CanvasImageSource, x: 0, y: 0, width: 16, height: 16 };
const color = (i: number) => ({ r: i & 255, g: (i >> 8) & 255, b: 127 });

it('restores nested upright and flat scopes on the same context after a draw throws', () => {
  canvasFactory();
  const context = {} as CanvasRenderingContext2D;
  const outer = new ReceiverFrameCache(), inner = new ReceiverFrameCache();
  const first = outer.source(source, color(1)), second = inner.source(source, color(2));
  const check = (expected: AssetFrameSource) => {
    expect(receiverFrameSource(context, source)).toBe(expected);
    expect(groundSpriteSource(context, source, 0, 0)).toBe(expected);
    expect(hasGroundSpriteSource(context)).toBe(expected !== source);
  };
  withWorldReceiverLight(context, outer, color(1), () => withGroundSpriteSource(context, () => first, () => {
    check(first);
    expect(() => withWorldReceiverLight(context, inner, color(2), () => withGroundSpriteSource(context, () => second, () => {
      check(second);
      throw new Error('draw failed');
    }))).toThrow('draw failed');
    check(first);
  }));
  check(source);
});

describe('bounded shelf-packed receiver tint pages', () => {
  it('tints redrawn art at its own density on pages of their own, with native rectangles outside', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    const paint = (size: number, colour: string) => {
      const canvas = createCanvas(size, size), context = canvas.getContext('2d'); context.fillStyle = colour; context.fillRect(0, 0, size, size);
      context.clearRect(0, 0, size / 4, size / 4); context.fillStyle = '#000000'; context.fillRect(size - 1, size - 1, 1, 1); return canvas as unknown as CanvasImageSource;
    };
    const native = { image: paint(4, '#ffffff'), x: 0, y: 0, width: 4, height: 4, emissiveSpans: [2, 0, 2] }, half = { r: 128, g: 128, b: 128 };
    const cache = new ReceiverFrameCache(RECEIVER_TINT_PAGE_BYTES, 8, 'compact');
    cache.source(native, half);
    const art = { image: paint(8, '#ffffff'), density: 2, y: 0 }, dense = cache.source(native, half, art), again = cache.source(native, half, art);
    expect(again).toBe(dense); expect(dense).toMatchObject({ width: 4, height: 4 }); expect(canvasDensity(dense.image)).toBe(2);
    const pixel = (x: number, y: number) => [...(dense.image as unknown as ReturnType<typeof createCanvas>).getContext('2d').getImageData(dense.x * 2 + x, dense.y * 2 + y, 1, 1).data];
    expect(pixel(0, 0)[3]).toBe(0); expect(pixel(5, 1)).toEqual([128, 128, 128, 255]);
    // The last pixel is one of 64, not one of 16, and glowing native pixels stay bright.
    expect(pixel(7, 7)).toEqual([0, 0, 0, 255]); expect(pixel(6, 7)).toEqual([128, 128, 128, 255]); expect(pixel(3, 5)).toEqual([255, 255, 255, 255]);
    expect(cache.source(native, half)).not.toBe(dense);
  });
  it('keeps a see-through shadow dark under any light', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    const canvas = createCanvas(4, 4), context = canvas.getContext('2d'); context.fillStyle = 'rgba(0,0,0,0.35)'; context.fillRect(0, 0, 4, 2);
    const { image, x, y } = new ReceiverFrameCache(RECEIVER_TINT_PAGE_BYTES, 8, 'compact').source({ image: canvas as unknown as CanvasImageSource, x: 0, y: 0, width: 4, height: 4 }, { r: 230, g: 200, b: 250 });
    const pixels = (image as unknown as ReturnType<typeof createCanvas>).getContext('2d').getImageData(x, y, 4, 4).data;
    expect([...pixels.slice(0, 4)]).toEqual([0, 0, 0, 89]); expect(pixels[2 * 16 + 3]).toBe(0);
  });
  it('retains hot gameplay tints while recycling only the cold page under moving light', () => {
    const { created } = canvasFactory();
    const cache = new ReceiverFrameCache(RECEIVER_TINT_PAGE_BYTES, 2, 'compact');
    const tile = { ...source, width: 128, height: 128 };
    const hot = cache.source(tile, color(1));
    const cold = cache.source(tile, color(2));
    expect(cache.source(tile, color(1))).toBe(hot);
    expect(cache.source(tile, color(3)).image).toBe(cold.image);
    expect(cache.source(tile, color(1))).toBe(hot);
    expect(cache.source(tile, color(2))).not.toBe(cold);
    expect(cache.bytes).toBe(2 * 128 * 128 * 4);
    expect(created).toHaveLength(2);
    cache.reset();
    expect(cache.bytes).toBe(0);
  });

  it('does not wrap a wide sprite onto a narrower shelf even with vertical space', () => {
    canvasFactory();
    const cache = new ReceiverFrameCache(RECEIVER_TINT_PAGE_BYTES, 256, 'compact');
    const small = cache.source(source, color(1));
    const wide = cache.source({ ...source, width: 192 }, color(2));
    expect(wide.image).not.toBe(small.image);
    expect((wide.image as HTMLCanvasElement).width).toBe(192);
    expect(cache.bytes).toBe((128 + 192) * 128 * 4);
  });

  it('makes room for a full-size sprite without exceeding the gameplay byte budget', () => {
    const { created, loseContext } = canvasFactory();
    const cache = new ReceiverFrameCache(RECEIVER_TINT_PAGE_BYTES, 256, 'compact');
    const large = { ...source, width: 512, height: 2048 };
    cache.source(source, color(1));
    cache.source(large, color(2));
    expect(created[0]!.width).toBe(0);
    expect(cache.bytes).toBe(RECEIVER_TINT_PAGE_BYTES);
    cache.source(source, color(3));
    expect(created[1]!.width).toBe(0);
    expect(cache.bytes).toBe(128 * 128 * 4);
    loseContext();
    expect(() => cache.source(source, color(3))).toThrow('receiver_frame_surface_unavailable');
    expect(cache.bytes).toBe(0);
  });

  it('shares a page while keeping emissive rectangles and clip scopes separate', () => {
    const { calls } = canvasFactory(); const cache = new ReceiverFrameCache();
    const dim = cache.source(source, color(1));
    const flame = { ...source, emissiveSpans: [2, 3, 4] };
    const bright = cache.source(flame, color(1));
    expect(bright.image).toBe(dim.image); expect(bright.x).toBe(16); expect(dim.x).toBe(0);
    expect(cache.source(flame, color(1))).toBe(bright); expect(cache.source(source, color(1))).toBe(dim);
    expect(calls).toEqual(['save', 'clip', 'clear', 'draw', 'draw', 'restore', 'save', 'clip', 'clear', 'draw', 'draw', 'draw', 'restore']);
    expect(cache.bytes).toBe(RECEIVER_TINT_PAGE_BYTES);
  });
  it('reuses one page across20,000 colours by evicting complete generations', () => {
    const { created } = canvasFactory(), cache = new ReceiverFrameCache();
    for (let i = 0; i < 20_000; i++) cache.source(source, color(i));
    expect(created).toHaveLength(1); expect(cache.allocations).toBe(1); expect(cache.surfaces).toBe(1);
    expect(cache.reuses).toBe(4); expect(cache.builds).toBe(20_000); expect(cache.bytes).toBe(RECEIVER_TINT_PAGE_BYTES);
    cache.reset(); expect(cache.bytes).toBe(0); expect(cache.surfaces).toBe(0);
    expect(created.every((canvas) => canvas.width === 0 && canvas.height === 0)).toBe(true);
  });
  it('allocates no surfaces or tint entries over600 repeated warm frames', () => {
    const { created } = canvasFactory(), cache = new ReceiverFrameCache();
    const warm = Array.from({ length: 4 }, (_, index) => cache.source(source, color(index)));
    for (let frame = 0; frame < 600; frame++) for (let index = 0; index < 4; index++) expect(cache.source(source, color(index))).toBe(warm[index]);
    expect(created).toHaveLength(1); expect(cache.builds).toBe(4); expect(cache.reuses).toBe(0);
  });
  it('rolls shelves and recycles the least recently used full page generation', () => {
    const { created } = canvasFactory(), cache = new ReceiverFrameCache(RECEIVER_TINT_PAGE_BYTES * 2, 2);
    const large = { ...source, width: 512, height: 2048 };
    const first = cache.source(large, color(1)), second = cache.source(large, color(2));
    expect(cache.source(large, color(1))).toBe(first);
    const third = cache.source(large, color(3));
    expect(third.image).toBe(second.image); expect(third.image).not.toBe(first.image);
    expect(created).toHaveLength(2); expect(cache.reuses).toBe(1);
    const builds = cache.builds;
    expect(cache.source(large, color(2))).not.toBe(second);
    expect(cache.builds).toBe(builds + 1);
    const shelves = new ReceiverFrameCache();
    const left = shelves.source({ ...source, width: 300, height: 10 }, color(1));
    const right = shelves.source({ ...source, width: 200, height: 20 }, color(2));
    const next = shelves.source({ ...source, width: 300, height: 10 }, color(3));
    expect([left.x, left.y, right.x, right.y, next.x, next.y]).toEqual([0, 0, 300, 0, 0, 20]);
  });
  it('rejects undersized budgets/oversized frames without allocating and preserves white passthrough', () => {
    const { created } = canvasFactory();
    for (const budget of [0, RECEIVER_TINT_PAGE_BYTES - 1]) {
      const cache = new ReceiverFrameCache(budget);
      expect(cache.source(source, { r: 255, g: 255, b: 255 })).toBe(source);
      expect(() => cache.source(source, color(1))).toThrow('receiver_frame_budget_exceeded');
    }
    const cache = new ReceiverFrameCache();
    for (const large of [{ ...source, width: 513 }, { ...source, height: 2049 }]) expect(() => cache.source(large, color(1))).toThrow('receiver_frame_budget_exceeded');
    expect(created).toHaveLength(0);
  });
  it('honours a page-count cap even when the byte budget permits more pages', () => {
    canvasFactory(); const cache = new ReceiverFrameCache(RECEIVER_TINT_PAGE_BYTES * 2, 1);
    for (let i = 0; i < 10; i++) cache.source({ ...source, width: 512, height: 2048 }, color(i));
    expect(cache.surfaces).toBe(1); expect(cache.allocations).toBe(1); expect(cache.reuses).toBe(9);
  });
  it('applies persistent palette transforms before mutable receiver tint sources', () => {
    canvasFactory(); const cache = new ReceiverFrameCache();
    const frame = { x: 0, y: 0, width: 16, height: 16, durationTicks: 0 };
    const asset = { image: source.image, metadata: { animations: { base: [frame] } } } as unknown as LoadedAsset;
    const context = {} as CanvasRenderingContext2D;
    const originals: CanvasImageSource[] = [];
    const transform = (input: AssetFrameSource) => { originals.push(input.image); return input; };
    for (let i = 0; i < 10; i++) withWorldReceiverLight(context, cache, color(i), () => worldAssetFrameSource(context, asset, frame, transform));
    expect(originals).toEqual(Array(10).fill(source.image));
  });
  it('rejects a lost page on cache hits and releases its backing before fallback', () => {
    const { loseContext, created } = canvasFactory(), cache = new ReceiverFrameCache();
    cache.source(source, color(1)); loseContext();
    expect(() => cache.source(source, color(1))).toThrow('receiver_frame_surface_unavailable');
    expect(cache.bytes).toBe(0); expect(cache.surfaces).toBe(0); expect(created[0]!.width).toBe(0);
  });
  it('rejects unavailable contexts without retaining a partially allocated page', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => null }) });
    const cache = new ReceiverFrameCache();
    expect(() => cache.source(source, color(1))).toThrow('receiver_frame_surface_unavailable');
    expect(cache.bytes).toBe(0); expect(cache.surfaces).toBe(0);
  });
});
