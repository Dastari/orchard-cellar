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
  expect([...pixels.slice(0, 8)]).toEqual([126, 126, 126, 255, 255, 142, 62, 255]);
  expect(pixels[8]).toBeGreaterThan(pixels[9]!);
  expect(pixels[9]).toBeGreaterThan(pixels[10]!);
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

it('keeps the floor and the player at least as bright at their feet when a torch is lit', () => {
  // The floor is the approved grey stone, the other samples are pale hair and skin.
  for (const [r, g, b] of [[73, 77, 91], [221, 222, 235], [224, 164, 117]] as const) {
    for (const level of [0, .2, .4, .55, .75, .9, 1]) {
      const texel = new Uint8ClampedArray([255 * level, 142 * level, 62 * level, 255]);
      const facing = new Uint8Array(1);
      caveSight(texel, 1, 1, .5, .5, 12, sight, facing);
      const brightness = (red: number, green: number, blue: number) =>
        .2126 * red * r + .7152 * green * g + .0722 * blue * b;
      expect(brightness(texel[0]!, texel[1]!, texel[2]!)).toBeGreaterThanOrEqual(brightness(126, 126, 126));
      expect(facing[0]).toBeGreaterThanOrEqual(126);
    }
  }
});

it('keeps the basic torch footprint when raising the light on the stone beside it', () => {
  const basic = new BasicObjectLight((w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement);
  const floor = (intensityPerMille: number) => {
    const ctx = createCanvas(128, 128).getContext('2d');
    ctx.fillStyle = '#494d5b';
    ctx.fillRect(0, 0, 128, 128);
    basic.composite(ctx as unknown as CanvasRenderingContext2D, 128, 128, 1, 0, 0, { r: 21, g: 23, b: 34 },
      [sight, { ...lamp, profile: 'flame', intensityPerMille, color: { r: 255, g: 184, b: 104 } }]);
    const sample = (x: number) => {
      const rgb = ctx.getImageData(x, 32, 1, 1).data;
      return rgb[0]! * .2126 + rgb[1]! * .7152 + rgb[2]! * .0722;
    };
    return [sample(40), sample(76)] as const;
  };
  const original = floor(1000), bright = floor(1450);
  expect(bright[0]).toBeGreaterThanOrEqual(58.2 * .9);
  expect(bright[0]).toBeLessThanOrEqual(58.2 * 1.1);
  expect(bright[1]).toBe(original[1]);
});
