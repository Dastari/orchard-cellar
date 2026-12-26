import { createCanvas } from '@napi-rs/canvas';
import { expect, it } from 'vitest';
import { BasicObjectLight } from './basic-object-light.js';
import { caveSight } from './cave-sight.js';
import type { PointLight } from './lighting.js';

const sight: PointLight = { worldX: 32, worldY: 32, radiusTiles: 3.4, color: { r: 126, g: 126, b: 126 }, sight: true };
const lamp: PointLight = { worldX: 32, worldY: 32, radiusTiles: 4, color: { r: 255, g: 142, b: 62 } };

it('raises only dark texels and leaves the colour of a nearby torch alone', () => {
  const pixels = new Uint8ClampedArray([0, 0, 0, 255, 255, 142, 62, 255, 96, 48, 24, 255]);
  caveSight(pixels, 3, 1, 1.5, .5, 12, sight);
  expect([...pixels]).toEqual([126, 126, 126, 255, 255, 142, 62, 255, 126, 63, 32, 255]);
});

it('keeps the basic lighting torch exactly as warm with sight in either order', () => {
  const basic = new BasicObjectLight((w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement);
  function centre(lights: PointLight[]) {
    const ctx = createCanvas(64, 64).getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 64, 64);
    basic.composite(ctx as unknown as CanvasRenderingContext2D, 64, 64, 1, 0, 0, { r: 21, g: 23, b: 34 }, lights);
    return [...ctx.getImageData(32, 32, 1, 1).data];
  }
  expect(centre([sight])[0]).toBeGreaterThan(100);
  expect(centre([sight, lamp])).toEqual(centre([lamp]));
  expect(centre([lamp, sight])).toEqual(centre([lamp]));
});
