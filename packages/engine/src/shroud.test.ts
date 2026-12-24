import { createCanvas, ImageData, type SKRSContext2D } from '@napi-rs/canvas';
import { lookSheets, wardrobeArt, type WardrobeLook } from '@orchard/ui/wardrobe';
import { wardrobeFetch } from '@orchard/ui/wardrobe/testing';
import { writeFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { appearanceLook, drawPlayerFigure, withFigureGuise } from './player-figure.js';
import { applyShroud, shroudFinish, shroudSolid, shroudStepOf, type ShroudStep } from './shroud.js';

const stored = { hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', pantsKind: 'farmer_blue', shoesKind: 'brown' };
const canvas = (side = 80): { context: CanvasRenderingContext2D; raw: SKRSContext2D } => { const raw = createCanvas(side, side).getContext('2d'); return { raw, context: raw as unknown as CanvasRenderingContext2D }; };
let look: WardrobeLook;
beforeAll(async () => {
  vi.stubGlobal('fetch', await wardrobeFetch()); vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
  look = appearanceLook(stored); await wardrobeArt.load(); await Promise.all(lookSheets(look, wardrobeArt.wardrobe!).map(sheet => wardrobeArt.request(sheet)));
});
afterAll(() => vi.unstubAllGlobals());

const drawn = (step: ShroudStep, solid = 1): Uint8ClampedArray => {
  const { context, raw } = canvas();
  withFigureGuise(shroudFinish(step), solid, () => drawPlayerFigure(context, look, { group: 'walk_right', index: 1 }, false, { x: 40, y: 60, cameraX: 0, cameraY: 0, zoom: 1 }));
  expect(context.globalAlpha).toBe(1);
  return raw.getImageData(0, 0, 80, 80).data;
};
/** The chest, well above the smoke. */
const warmth = (data: Uint8ClampedArray): number => { let sum = 0; for (let y = 20; y < 42; y += 1) for (let x = 0; x < 80; x += 1) { const at = (y * 80 + x) * 4; if (data[at + 3]! > 0) sum += data[at]! - data[at + 2]!; } return sum; };

it('sinks further into blue with every step', () => {
  const steps = ([0, 1, 2, 3] as const).map(step => warmth(drawn(step)));
  expect(steps[0]).toBeGreaterThan(steps[1]!); expect(steps[1]).toBeGreaterThan(steps[2]!); expect(steps[2]).toBeGreaterThan(steps[3]!);
  expect(steps[3]).toBeLessThan(0);
});
it('keeps the outline of the body whole and puts smoke at the feet only', () => {
  const plain = drawn(0), hidden = drawn(3);
  for (let y = 0; y < 44; y += 1) for (let x = 0; x < 80; x += 1) expect(hidden[(y * 80 + x) * 4 + 3], `${x},${y}`).toBe(plain[(y * 80 + x) * 4 + 3]);
  const reach = (data: Uint8ClampedArray, y: number): number => Array.from({ length: 80 }, (_, x) => data[(y * 80 + x) * 4 + 3]! > 0).filter(Boolean).length;
  expect(reach(hidden, 51)).toBeGreaterThan(reach(plain, 51));
});
it('shows a stranger half see-through and leaves the next drawing alone', () => {
  const at = (42 * 80 + 40) * 4 + 3, whole = drawn(3)[at]!;
  expect(whole).toBe(255); expect(drawn(3, .5)[at]).toBeCloseTo(128, -1); expect(drawn(3)[at]).toBe(255);
});
it('is the same picture at both densities', () => {
  const small = new Uint8ClampedArray(64 * 64 * 4), large = new Uint8ClampedArray(128 * 128 * 4);
  applyShroud(small, 64, 64, 1); applyShroud(large, 128, 128, 1);
  for (let y = 0; y < 64; y += 1) for (let x = 0; x < 64; x += 1) expect(large[(y * 2 * 128 + x * 2) * 4 + 3]).toBe(small[(y * 64 + x) * 4 + 3]);
});
it('is whole for oneself and friends, and fainter for strangers the better one hides and the further off', () => {
  expect(shroudSolid(3, true, 20)).toBe(1); expect(shroudSolid(0, false, 20)).toBe(1);
  expect(shroudSolid(3, false, 3)).toBe(.55); expect(shroudSolid(3, false, 7)).toBe(.22); expect(shroudSolid(1, false, 3)).toBeGreaterThan(shroudSolid(2, false, 3));
  expect([undefined, 0, 2, 3, 9, NaN].map(shroudStepOf)).toEqual([0, 0, 2, 3, 3, 0]);
});
it.runIf(process.env.SHROUD_PICTURE)('draws a picture to look at', () => {
  const zoom = 4, sheet = createCanvas(4 * 60 * zoom, 2 * 64 * zoom), out = sheet.getContext('2d'); out.imageSmoothingEnabled = false;
  for (const [row, ground] of ['#4c9a48', '#1d3b2c'].entries()) for (const step of [0, 1, 2, 3] as const) {
    out.fillStyle = ground; out.fillRect(step * 60 * zoom, row * 64 * zoom, 60 * zoom, 64 * zoom);
    const one = canvas(); one.raw.putImageData(new ImageData(new Uint8ClampedArray(drawn(step)), 80, 80), 0, 0);
    out.drawImage(one.raw.canvas, 10, 8, 60, 64, step * 60 * zoom, row * 64 * zoom, 60 * zoom, 64 * zoom);
  }
  writeFileSync(process.env.SHROUD_PICTURE!, sheet.toBuffer('image/png'));
});
