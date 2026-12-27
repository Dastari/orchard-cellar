import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { drawHearthLine } from './hearth-font.js';

beforeAll(() => { vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterAll(() => { vi.unstubAllGlobals(); });

it('draws a line that comes back as one picture, with the same pixels', () => {
  for (const smooth of ['off', 'light', 'full'] as const) for (const rim of [false, true]) for (const zoom of [1, 2, 3]) {
    const show = (): { readonly calls: number; readonly pixels: Uint8ClampedArray } => {
      const canvas = createCanvas(400, 80), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      context.fillStyle = '#4c6b3c'; context.fillRect(0, 0, 400, 80); context.scale(zoom, zoom);
      const draw = vi.spyOn(context, 'drawImage');
      drawHearthLine(context, `Jolly foxes: ${zoom}2`, 4, 6, 1, 'text', '#fff0d2', zoom, rim, smooth);
      return { calls: draw.mock.calls.length, pixels: canvas.getContext('2d').getImageData(0, 0, 400, 80).data };
    };
    const first = show(), second = show(), third = show();
    expect(first.calls).toBe(13);
    expect([second.calls, third.calls]).toEqual([1, 1]);
    let most = 0;
    first.pixels.forEach((value, at) => { most = Math.max(most, Math.abs(value - third.pixels[at]!)); });
    expect(most, `${smooth} ${rim} ${zoom}`).toBeLessThanOrEqual(2);
  }
});
