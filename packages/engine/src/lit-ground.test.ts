import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCanvas, ImageData, type Canvas } from '@napi-rs/canvas';
import { renderOperationCounters, resetRenderOperationCounters, type AssetFrameSource } from '@orchard/ui';
import { celestialLightingAtCalendar } from './celestial-lighting.js';
import type { DirectionalCaster } from './directional-shadows.js';
import type { GroundSpriteBasis } from './ground-light-source.js';
import { TileLightmap } from './lighting.js';
import type { TerrainArray } from './terrain.js';
import { markCanvasRevision } from './webgl/hooks.js';
import { WorldLightingRenderer } from './world-lighting-renderer.js';

/** BUG-200: a coast lit each of its 264 strips on a canvas of its own in every frame. */
const terrain = { width: 40, height: 40, baseDatum: 0 } as TerrainArray;
const skyAt = (clockHours: number) => celestialLightingAtCalendar({ clockHours, continuousDay: 3.5, lunarProgress: 0, lunarIllumination: 1 });
const person = (worldX: number, worldY: number): DirectionalCaster => ({ owner: 'person', worldX, worldY, baseHeightSubunits: 0, heightSubunits: 6, contact: true, footprint: { left: -5, right: 5, top: -3, bottom: 2 } });
const FLIP: GroundSpriteBasis = { a: -1, b: 0, c: 0, d: 1 }, TURN: GroundSpriteBasis = { a: 0, b: 1, c: -1, d: 0 };

let composites: string[] = [];
beforeEach(() => {
  composites = [];
  vi.stubGlobal('document', { createElement: () => {
    const canvas = createCanvas(1, 1), context = canvas.getContext('2d'), draw = context.drawImage.bind(context) as (...args: unknown[]) => void;
    context.drawImage = ((...args: unknown[]) => { composites.push(context.globalCompositeOperation); draw(...args); }) as typeof context.drawImage;
    canvas.getContext = (() => context) as unknown as typeof canvas.getContext;
    return canvas;
  } });
  vi.stubGlobal('ImageData', ImageData);
});
afterEach(() => vi.unstubAllGlobals());

/** Rock with gaps and with see-through pixels. */
function sheet(shift = 0): Canvas {
  const canvas = createCanvas(256, 64), context = canvas.getContext('2d'), image = context.createImageData(256, 64);
  for (let i = 0; i < 256 * 64; i += 1) image.data.set([(i * 7 + shift) % 256, (i * 13) % 256, (i * 29) % 256, i % 11 === 0 ? 0 : i % 5 === 0 ? 100 : 255], i * 4);
  context.putImageData(image, 0, 0);
  return canvas;
}
interface Place { readonly source: AssetFrameSource; readonly x: number; readonly y: number; readonly basis?: GroundSpriteBasis }
const rows = (image: Canvas): readonly Place[] => Array.from({ length: 40 }, (_, i): Place => ({
  source: { image: image as unknown as CanvasImageSource, x: i % 7 * 16, y: i % 4 * 16, width: 16 * (1 + i % 3), height: 16, ...(i === 5 ? { emissiveSpans: [2, 3, 6] } : {}) },
  x: i % 8 * 32, y: Math.floor(i / 8) * 32, ...(i === 9 ? { basis: FLIP } : i === 10 ? { basis: TURN } : {}),
}));
function pixels({ image, x, y, width, height }: AssetFrameSource): Buffer {
  const canvas = createCanvas(width, height), context = canvas.getContext('2d');
  context.drawImage(image as unknown as Canvas, x, y, width, height, 0, 0, width, height);
  return Buffer.from(context.getImageData(0, 0, width, height).data);
}
/** Draws a frame with kept light and one with every strip lit anew, and compares all strips. */
function pair() {
  const kept = new WorldLightingRenderer(terrain), anew = new WorldLightingRenderer(terrain), map = new TileLightmap();
  anew.litGround.enabled = false;
  const frame = (places: readonly Place[], hours = 12, people: readonly DirectionalCaster[] = [], camera = 0): { readonly lit: number; readonly draws: readonly string[] } => {
    const paint = (world: WorldLightingRenderer): { readonly shown: Buffer[]; readonly lit: number; readonly draws: readonly string[] } => {
      world.begin(skyAt(hours), [], people, map, camera, 0, 256, 192, 1);
      resetRenderOperationCounters();
      const shown: Buffer[] = [], draws: string[] = [];
      for (const { source, x, y, basis } of places) { composites = []; const lit = world.groundSource(source, x, y, 0, basis); draws.push(...composites); shown.push(pixels(lit)); }
      return { shown, lit: renderOperationCounters.groundSourceOperations, draws };
    };
    const a = paint(kept), b = paint(anew);
    a.shown.forEach((one, i) => { expect(one.equals(b.shown[i]!), `strip ${i}`).toBe(true); });
    expect(b.lit).toBeGreaterThanOrEqual(places.length * 3);
    return a;
  };
  return { kept, frame };
}

it('lights ground that stands still once, and never again while its light stays', () => {
  const image = sheet(); markCanvasRevision(image);
  const { kept, frame } = pair(), places = rows(image);
  expect(frame(places).lit).toBe(120);
  expect(frame(places).lit).toBe(120);
  // All 40 on one sheet: a copy, one light for each, and one cut.
  const third = frame(places);
  expect(third.lit).toBe(0);
  expect(third.draws.filter((mode) => mode === 'destination-in')).toHaveLength(1);
  expect(third.draws.filter((mode) => mode === 'multiply')).toHaveLength(40);
  for (let i = 0; i < 20; i += 1) expect(frame(places).draws).toEqual([]);
  expect(kept.litGround.builds).toBe(40);
  expect(kept.bytes).toBeGreaterThanOrEqual(kept.litGround.bytes);
  kept.reset(); expect(kept.bytes).toBe(0);
});

it('lights just the changed strips even when many share a sheet (BUG-200)', () => {
  const a = sheet(), b = sheet(40);
  markCanvasRevision(a, 1); markCanvasRevision(b, 1);
  const { frame, kept } = pair(), places = [...rows(a).slice(0, 25), ...rows(b).slice(25)];
  for (let i = 0; i < 3; i++) frame(places);
  a.getContext('2d').drawImage(sheet(75), 0, 0); markCanvasRevision(a, 2);
  const before = kept.litGround.builds;
  const { draws } = frame(places);
  expect(kept.litGround.builds - before).toBe(25);
  expect(draws.filter(mode => mode === 'multiply')).toHaveLength(25);
  expect(draws.filter(mode => mode === 'destination-in')).toHaveLength(1);
  expect(frame(places).draws).toEqual([]);
});

it('shows the light of the moment, whatever the hour, and lights in one go', () => {
  const image = sheet(); markCanvasRevision(image);
  const { frame } = pair(), places = rows(image);
  for (let i = 0; i < 3; i += 1) frame(places, 17);
  for (const hours of [17.5, 18, 18.5, 19, 23]) {
    const { lit, draws } = frame(places, hours);
    expect(lit).toBe(0);
    expect(draws.filter((mode) => mode === 'destination-in').length).toBeLessThanOrEqual(1);
  }
  // The window of the light moves along with the camera; the light on the ground in it stays.
  expect(frame(places.filter(({ x }) => x >= 64), 23, [], 70).draws).toEqual([]);
});

it('leaves to the painter what a shadow lies on, and only that', () => {
  const image = sheet(); markCanvasRevision(image);
  const { frame } = pair(), places = rows(image);
  for (let i = 0; i < 3; i += 1) frame(places);
  for (let i = 0; i < 6; i += 1) {
    const { lit } = frame(places, 12, [person(100 + i * 3, 70)]);
    expect(lit).toBeGreaterThan(0); expect(lit).toBeLessThan(40);
  }
  expect(frame(places).lit).toBe(0);
});

it('sees ground that was painted again, and never keeps what may change unseen', () => {
  const image = sheet(); markCanvasRevision(image, 1);
  const { kept, frame } = pair(), places = rows(image);
  for (let i = 0; i < 3; i += 1) frame(places);
  image.getContext('2d').drawImage(sheet(90), 0, 0); markCanvasRevision(image, 2);
  expect(frame(places).lit).toBe(0);
  const unmarked = pair();
  for (let i = 0; i < 4; i += 1) expect(unmarked.frame(rows(sheet())).lit).toBe(120);
  expect(unmarked.kept.litGround.bytes).toBe(0);
  expect(kept.litGround.bytes).toBeGreaterThan(0);
});

it('takes no room for what moves, and gives it back when nothing is left to show', () => {
  const image = sheet(); markCanvasRevision(image);
  const { kept, frame } = pair(), one = rows(image)[0]!;
  for (let i = 0; i < 20; i += 1) frame([{ ...one, x: i / 2 }]);
  expect(kept.litGround.bytes).toBe(0);
  for (let i = 0; i < 4; i += 1) frame([one]);
  expect(kept.litGround.bytes).toBeGreaterThan(0);
  const other = { ...one, source: { ...one.source, image: sheet() as unknown as CanvasImageSource } };
  for (let i = 0; i < 310; i += 1) { kept.begin(skyAt(12), [], [], new TileLightmap(), 0, 0, 64, 64, 1); if (i % 100 === 0) kept.groundSource(other.source, 0, 0, 0); }
  kept.groundSource(other.source, 0, 0, 0);
  expect(kept.litGround.bytes).toBe(0);
});

it('stays within its room on a long walk, with the picture right all the way', () => {
  const image = sheet(); markCanvasRevision(image);
  const { kept, frame } = pair(), wide = rows(image);
  for (let step = 0; step < 12; step += 1) for (let i = 0; i < 3; i += 1) frame(wide.map((place, n) => ({ ...place, source: { ...place.source, x: n % 7 * 16 + step } })));
  expect(kept.litGround.bytes).toBeLessThanOrEqual(6 * 1024 * 768 * 8);
});

it('keeps semi-transparent shadows dark in cached ground sheets across full and partial repaints (BUG-174)', () => {
  const image = createCanvas(32, 16), context = image.getContext('2d');
  context.fillStyle = '#c8b89a'; context.fillRect(0, 0, 16, 16);
  context.fillStyle = 'rgba(0, 0, 0, 0.45)'; context.fillRect(16, 0, 16, 16);
  markCanvasRevision(image, 1);
  const { kept, frame } = pair();
  const place: Place = { source: { image: image as unknown as CanvasImageSource, x: 0, y: 0, width: 32, height: 16 }, x: 8, y: 8 };
  for (let i = 0; i < 3; i += 1) frame([place], 18);
  // Trigger a partial strip repaint via a moving shadow caster, then settle back.
  frame([place], 18, [person(16, 16)]);
  frame([place], 18);
  const lit = kept.groundSource(place.source, place.x, place.y, 0);
  const data = pixels(lit);
  const shadowOffset = (8 * 32 + 24) * 4;
  expect([data[shadowOffset], data[shadowOffset + 1], data[shadowOffset + 2]]).toEqual([0, 0, 0]);
  expect(data[shadowOffset + 3]).toBeGreaterThanOrEqual(113);
  expect(data[shadowOffset + 3]).toBeLessThanOrEqual(116);
});

it('skips a dropped art band even when its plain picture is still here (BUG-270)', () => {
  const plain = sheet(), fine = sheet(1);
  markCanvasRevision(plain); markCanvasRevision(fine);
  const { source } = rows(plain)[0]!, { litGround } = new WorldLightingRenderer(terrain);
  const scene = {
    plane: () => ({ left: 0, top: 0, step: 1, width: 64, height: 64, raster: { pixels: new Uint8ClampedArray(64 * 64 * 4), revision: 1 } }),
    stamps: () => [], surface: () => source.image,
  };
  const art = { image: fine as unknown as CanvasImageSource, density: 2, y: 0 };
  const frame = (current: typeof art | null) => {
    litGround.begin();
    return litGround.source(scene, source, 8, 8, 0, undefined, current);
  };
  frame(art); frame(art);
  // The cache drops the band between the second sighting and the first copy.
  Reflect.deleteProperty(art, 'image');
  expect(frame(null)).toBeNull();
  expect(litGround.builds).toBe(0);
  art.image = fine as unknown as CanvasImageSource;
  frame(art);
  expect(frame(art)).not.toBeNull();
});
