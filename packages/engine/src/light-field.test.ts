import { createCanvas } from '@napi-rs/canvas';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lightField, mergeLightField, shineLightFields } from './light-field.js';
import type { PointLight } from './lighting.js';

afterEach(() => vi.unstubAllGlobals());
const light = (field: ReturnType<typeof lightField>): PointLight => ({ worldX: 0, worldY: 0, radiusTiles: 1, color: { r: 0, g: 0, b: 0 }, field });

describe('light worked out beforehand', () => {
  it('lies over the lightmap where it belongs, and the brighter value stays', () => {
    const field = lightField(8, 4, 2, 2, () => [.5, .25, 1]), pixels = new Uint8ClampedArray(4 * 3 * 4), luma = new Uint8Array(12), faces = new Uint8ClampedArray(4 * 3 * 4);
    pixels[(1 * 4 + 1) * 4] = 200;
    mergeLightField(field, 1, 0, 4, 3, pixels, luma, faces);
    const at = (x: number, y: number) => [...pixels.slice((y * 4 + x) * 4, (y * 4 + x) * 4 + 3)];
    expect(at(1, 1)).toEqual([200, 64, 255]); expect(at(2, 2)).toEqual([128, 64, 255]);
    expect(at(0, 1)).toEqual([0, 0, 0]); expect(at(3, 1)).toEqual([0, 0, 0]); expect(at(1, 0)).toEqual([0, 0, 0]);
    expect(luma[5]).toBe(Math.round(128 * .2126 + 64 * .7152 + 255 * .0722)); expect([...faces.slice(20, 23)]).toEqual([128, 64, 255]);
  });
  it('brightens above full light near a lamp, but never more than the pictures do', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    const canvas = createCanvas(16, 8), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    context.fillStyle = 'rgb(100,100,100)'; context.fillRect(0, 0, 16, 8);
    shineLightFields(context, [light(lightField(0, 0, 2, 2, () => [1.1, .7, 3]))], 0, 0, 1);
    const pixel = (x: number) => [...context.getImageData(x, 4, 1, 1).data.slice(0, 3)];
    expect(Math.abs(pixel(2)[0]! - 110)).toBeLessThanOrEqual(1); expect(pixel(2)[1]).toBe(100); expect(Math.abs(pixel(2)[2]! - 125)).toBeLessThanOrEqual(1);
    expect(pixel(12)).toEqual([100, 100, 100]);
  });
  it('costs nothing where no light is above full', () => { expect(lightField(0, 0, 4, 4, () => [1, .9, .2]).over).toBeNull(); });
});
