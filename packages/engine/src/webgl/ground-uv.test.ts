import { expect, it } from 'vitest';
import { groundLightBasis, type WebGLLightField } from './world-pass-webgl.js';

const field = { left: 0, top: 0, width: 100, height: 100 } as WebGLLightField;
const out = () => ({ u: 0, v: 0, ux: 0, vx: 0, uy: 0, vy: 0 });
const corners = (light: ReturnType<typeof out>) => [0, 1, 2, 3].map((corner) => [
  light.u + (corner & 1 ? light.ux : 0) + (corner & 2 ? light.uy : 0),
  light.v + (corner & 1 ? light.vx : 0) + (corner & 2 ? light.vy : 0)].map((value) => Number(value.toFixed(4))));

it('maps reflected, rotated and plain ground sprites to their own light corners', () => {
  const turned = { field, worldX: 40, worldY: 50, basis: { a: 0, b: -2, c: -2, d: 0 } };
  expect(corners(groundLightBasis(out(), turned, 0, 0, 10, 5))).toEqual([[.4, .5], [.4, .3], [.3, .5], [.3, .3]]);
  expect(corners(groundLightBasis(out(), { field, worldX: 40, worldY: 50 }, 0, 0, 10, 5))).toEqual([[.4, .5], [.5, .5], [.4, .55], [.5, .55]]);
});
it('keeps part of a sprite on the coordinates it has inside the whole sprite', () => {
  const ground = { field, worldX: 40, worldY: 50, basis: { a: 0, b: -2, c: -2, d: 0 } };
  const whole = groundLightBasis(out(), ground, 0, 0, 10, 10), part = groundLightBasis(out(), ground, 5, 4, 1, 1);
  expect(part.u).toBeCloseTo(whole.u + whole.ux * .5 + whole.uy * .4); expect(part.v).toBeCloseTo(whole.v + whole.vx * .5 + whole.vy * .4);
});
