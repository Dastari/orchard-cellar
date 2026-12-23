import { afterEach, expect, it, vi } from 'vitest';
import { drawLampGlints, pushLampReflections } from './lamp-glints.js';
import type { PointLight } from './lighting.js';
import type { TerrainArray } from './terrain-sampling.js';

const SIZE = 40, NIGHT = { r: 70, g: 78, b: 170 };
/** A river of water, eight tiles wide, through a meadow. */
const river = () => ({ width: SIZE, height: SIZE, version: 1, biomes: Uint8Array.from({ length: SIZE * SIZE }, (_, i) => (i % SIZE >= 16 && i % SIZE < 24 ? 0 : 4)), elevations: new Uint8Array(SIZE * SIZE) }) as unknown as TerrainArray;
const lamp = (tileX: number, more: Partial<PointLight> = {}): PointLight => ({ worldX: tileX * 16, worldY: 300, receiverDirectionWorldY: 320, radiusTiles: 7, color: { r: 255, g: 194, b: 116 }, intensityPerMille: 2300, profile: 'steady', ...more });
function draw(terrain: TerrainArray, lights: PointLight[], ambient = NIGHT, timeMs = 500) {
  const dashes: { x: number; y: number; width: number; alpha: number }[] = [];
  const context = { save() {}, restore() {}, fillStyle: '', globalAlpha: 1, drawImage() {}, fillRect(x: number, y: number, width: number) { dashes.push({ x, y, width, alpha: this.globalAlpha }); } };
  drawLampGlints(context as unknown as CanvasRenderingContext2D, terrain, lights, ambient, 0, 0, 1, SIZE * 16, SIZE * 16, timeMs);
  return dashes;
}

it('puts a few glints on the water near a lamp and none on the banks', () => {
  const dashes = draw(river(), [lamp(15)]);
  expect(dashes.length).toBeGreaterThan(2);
  expect(dashes.length).toBeLessThanOrEqual(16);
  for (const { x, width } of dashes) {
    expect(x).toBeGreaterThanOrEqual(16 * 16);
    expect(x + width).toBeLessThanOrEqual(24 * 16);
  }
});

it('leaves the river alone by day, away from lamps and beside windows and fires', () => {
  const terrain = river();
  expect(draw(terrain, [lamp(15)], { r: 255, g: 255, b: 255 })).toEqual([]);
  expect(draw(terrain, [lamp(4)])).toEqual([]);
  expect(draw(terrain, [lamp(15, { unshaded: true }), lamp(15, { profile: 'flame' }), lamp(15, { intensityPerMille: 1000 })])).toEqual([]);
});

it('lets every glint come and go in its own time', () => {
  const terrain = river(), frames = [0, 400, 800, 1200, 1600, 2000].map(time => draw(terrain, [lamp(15)], NIGHT, time));
  expect(new Set(frames.map(frame => JSON.stringify(frame))).size).toBe(6);
});

afterEach(() => { vi.unstubAllGlobals(); });

it('lays a warm sheen on the open water that thins out along the banks', () => {
  let alpha: number[] = [], size = 0;
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({
    createImageData: (width: number) => { size = width; return { data: new Uint8ClampedArray(width * width * 4) }; },
    putImageData: (image: { data: Uint8ClampedArray }) => { alpha = Array.from(image.data.filter((_, i) => i % 4 === 3)); },
  }) }) });
  draw(river(), [lamp(15)]);
  // The picture starts nine tiles into the meadow (15 - 6), four texels to a tile.
  const row = (tile: number) => alpha.slice(Math.floor(size / 2) * size + (tile - 9) * 4, Math.floor(size / 2) * size + (tile - 8) * 4);
  expect(row(15)).toEqual([0, 0, 0, 0]);
  expect(row(16)[0]!).toBeLessThan(row(16)[3]!);
  expect(row(17)[0]!).toBeGreaterThan(100);
  expect(row(20)[0]!).toBeLessThan(row(17)[0]!);
});

it('mirrors a lamp on the water beside it at night, and leaves other lights alone', () => {
  const terrain = river(), lights = [lamp(14), lamp(4), lamp(14, { profile: 'flame' })];
  pushLampReflections(terrain, lights, NIGHT);
  expect(lights).toHaveLength(4);
  const mirror = lights[3]!;
  expect(mirror.unshaded).toBe(true);
  expect(mirror.worldX).toBeGreaterThan(16 * 16);
  expect(mirror.worldX).toBeLessThan(21 * 16);
  // The next frame finds the same light, so the light field keeps what it has worked out.
  const again = [lamp(14)];
  pushLampReflections(terrain, again, NIGHT);
  expect(again[1]).toBe(mirror);
  const day = [lamp(14)];
  pushLampReflections(terrain, day, { r: 255, g: 255, b: 255 });
  expect(day).toHaveLength(1);
});
