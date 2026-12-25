import { readFileSync } from 'node:fs';
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { LoadedAsset } from '@orchard/ui';
import { afterEach, expect, it } from 'vitest';
import { loadingArtAsset, setLazyArtLoaderForTests } from './lazy-art.js';
import { drawShip, SHIP_HEADINGS, shipHeading, shipLayers, shipSheet, SLOOP_ART, type ShipLayer, type ShipPose } from './ship-art.js';

interface Sprite { readonly size: [number, number]; readonly anchor: [number, number]; readonly frames: { readonly sheet: [string[]] }; readonly sourcePalette: Readonly<Record<string, string>>; readonly bakedShadowColor?: string }
const sprites = SLOOP_ART.headings.map(({ asset }) => JSON.parse(readFileSync(new URL(`../../assets/props/${asset}.sprite.json`, import.meta.url), 'utf8')) as Sprite);
const pose: ShipPose = { heading: 0, sails: 0, side: 'port', anchor: 'up', moving: false, load: 0, seconds: 0 };
const all = SHIP_HEADINGS.map((name, heading) => ({ name, heading }));
const rectangles = (of: ShipPose): readonly ShipLayer[] => shipLayers(SLOOP_ART, of).filter((layer): layer is ShipLayer => layer !== 'helm');

function sheet(heading: number): LoadedAsset {
  const { size: [width, height], frames, sourcePalette } = sprites[heading]!, image = createCanvas(width, height), context = image.getContext('2d');
  frames.sheet[0].forEach((row, y) => [...row].forEach((pixel, x) => {
    if (pixel !== '.') { context.fillStyle = sourcePalette[pixel]!; context.fillRect(x, y, 1, 1); }
  }));
  return { ...loadingArtAsset(), name: SLOOP_ART.headings[heading]!.asset, image: image as unknown as CanvasImageSource,
    metadata: { image: '', animations: {}, states: { sheet: { x: 0, y: 0, width, height, durationTicks: 1 } } } };
}
const sheets = new Map<number, LoadedAsset>();
const loaded = (picture: number): LoadedAsset => {
  const heading = (picture + 16) % 16;
  if (!sheets.has(heading)) sheets.set(heading, sheet(heading));
  return sheets.get(heading)!;
};
const SIZE = 180, MIDDLE = [90, 120] as const;
function render(of: ShipPose, zoom = 1): SKRSContext2D {
  const context = createCanvas(SIZE * zoom, SIZE * zoom).getContext('2d'); context.imageSmoothingEnabled = false;
  expect(drawShip(context as unknown as CanvasRenderingContext2D, SLOOP_ART, of, ...MIDDLE, 0, 0, zoom, { sheet: loaded })).toBe(true);
  return context;
}
const pixels = (context: SKRSContext2D): Buffer => Buffer.from(context.getImageData(0, 0, context.canvas.width, context.canvas.height).data.buffer);
afterEach(() => { setLazyArtLoaderForTests(null); });

it.each(all)('$name: every layer lies inside its sheet, holds a picture and touches no other', ({ heading }) => {
  const { size: [width, height], anchor, frames: { sheet: [rows] }, bakedShadowColor } = sprites[heading]!;
  expect(anchor).toEqual([0, 0]);
  // The ship's shadow lies on the water in every light, so nothing may cut it out of the sheet.
  expect(bakedShadowColor).toBeUndefined();
  const taken = new Uint8Array(width * height);
  for (const [name, pictures] of Object.entries(shipHeading(SLOOP_ART, heading).layers)) for (const [x, y, w, h] of pictures) {
    expect([x >= 0, y >= 0, x + w <= width, y + h <= height], name).toEqual([true, true, true, true]);
    let drawn = 0;
    for (let row = y; row < y + h; row += 1) for (let column = x; column < x + w; column += 1) {
      expect(taken[row * width + column]).toBe(0); taken[row * width + column] = 1;
      if (rows[row]![column] !== '.') drawn += 1;
    }
    expect(drawn, name).toBeGreaterThan(0);
  }
});

it.each(all)('$name: all its parts are there for every order the helm can give', ({ heading }) => {
  for (const sails of [0, 1, 2] as const) for (const side of ['port', 'starboard'] as const) for (const anchor of ['up', 'falling', 'down', 'raising'] as const) {
    const layers = shipLayers(SLOOP_ART, { ...pose, heading, sails, side, anchor, load: 1, moving: sails > 0 });
    // Water, both halves of the hull, two sails, freight, flag, anchor and the place at the helm; with the anchor out also the rings round its chain.
    expect(layers).toHaveLength(anchor === 'up' ? 9 : 10);
    expect(layers.filter(layer => layer === 'helm')).toHaveLength(1);
    expect(shipLayers(SLOOP_ART, { ...pose, heading, sails, side, anchor })).toHaveLength(layers.length - 1);
  }
});

it('steers with the numbers of the sailing model', () => {
  expect(shipHeading(SLOOP_ART, 0).asset).toBe('ship_sloop_n');
  expect(shipHeading(SLOOP_ART, 4).asset).toBe('ship_sloop_e');
  expect([16, -1, 33].map(picture => shipHeading(SLOOP_ART, picture).asset)).toEqual(['ship_sloop_n', 'ship_sloop_nnw', 'ship_sloop_nne']);
});

it('supports a deck rowing-boat layer hook when ship art defines one', () => {
  const deckLayer: ShipLayer = [0, 0, 12, 8, -6, -4];
  const heading = SLOOP_ART.headings[0]!;
  const withDeckBoat = {
    kind: SLOOP_ART.kind,
    headings: SLOOP_ART.headings.map(entry => entry === heading ? {
      ...entry,
      order: { ...entry.order, furled: [...entry.order.furled, 'boat'] },
      layers: { ...entry.layers, boat: [deckLayer] },
    } : entry),
  };
  expect(shipLayers(withDeckBoat, { ...pose, boat: true })).toContainEqual(deckLayer);
  expect(shipLayers(withDeckBoat, { ...pose, boat: false })).not.toContainEqual(deckLayer);
});

it.each(all)('$name: sails, their side, anchor, freight and speed can all be seen', ({ heading }) => {
  const look = (change: Partial<ShipPose>): string => pixels(render({ ...pose, heading, ...change })).toString('base64');
  const looks = [look({}), look({ sails: 1 }), look({ sails: 2 }), look({ sails: 2, side: 'starboard' }), look({ anchor: 'down' }), look({ load: 1 }), look({ moving: true })];
  expect(new Set(looks).size).toBe(looks.length);
  expect(look({})).toBe(looks[0]);
});

it('moves the flag and the water with the clock, and starts them over without a gap', () => {
  const layers = (seconds: number) => rectangles({ ...pose, moving: true, seconds });
  expect(layers(0)).toEqual(layers(2)); expect(layers(0)).not.toEqual(layers(.3));
  expect(layers(-.1)).toHaveLength(layers(0).length);
});

it('puts whoever steers between the two halves of the hull, at the helm', () => {
  const heading = 4, seen: number[][] = [], drawn: string[] = [];
  const context = { imageSmoothingEnabled: false, drawImage: () => { drawn.push('layer'); } } as unknown as CanvasRenderingContext2D;
  drawShip(context, SLOOP_ART, { ...pose, heading }, 100, 200, 0, 0, 1, { sheet: loaded, helmsman: (x, y) => { seen.push([x, y]); drawn.push('helm'); } });
  const [x, y] = shipHeading(SLOOP_ART, heading).helm;
  expect(seen).toEqual([[100 + x, 200 + y]]);
  expect(drawn.indexOf('helm')).toBeGreaterThan(1); expect(drawn.at(-1)).toBe('layer');
});

it('is the whole ship again when drawn in two parts, for people on deck between them', () => {
  const drawn: string[] = [], context = { imageSmoothingEnabled: false, drawImage: (_image: unknown, ...at: number[]) => { drawn.push(at.join()); } } as unknown as CanvasRenderingContext2D;
  const draw = (part?: 'under' | 'over'): readonly string[] => { drawn.length = 0; drawShip(context, SLOOP_ART, pose, 100, 200, 0, 0, 1, { sheet: loaded, helmsman: () => { drawn.push('helm'); }, ...(part && { part }) }); return [...drawn]; };
  const whole = draw(), under = draw('under'), over = draw('over');
  expect([...under, ...over]).toEqual(whole); expect(under).toContain('helm'); expect(over.length).toBeGreaterThan(0);
});

it('keeps its layers together at every zoom and camera', () => {
  const one = pixels(render({ ...pose, heading: 3, sails: 2 })), three = pixels(render({ ...pose, heading: 3, sails: 2 }, 3));
  let different = 0;
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
    if (one.readUInt32LE((y * SIZE + x) * 4) !== three.readUInt32LE(((y * 3 + 1) * SIZE * 3 + x * 3 + 1) * 4)) different += 1;
  }
  expect(different).toBe(0);
});

it('fetches a heading when it is first shown, and keeps the last one until it is there', async () => {
  const asked: string[] = [], waiting = new Map<string, (asset: LoadedAsset) => void>();
  setLazyArtLoaderForTests(name => { asked.push(name); return new Promise(resolve => { waiting.set(name, resolve); }); });
  const images: unknown[] = [], context = { drawImage: (image: unknown) => { images.push(image); } } as unknown as CanvasRenderingContext2D;
  const draw = (heading: number): boolean => { images.length = 0; return drawShip(context, SLOOP_ART, { ...pose, heading }, 0, 0, 0, 0, 1, { ship: 'one' }); };
  const arrive = async (heading: number): Promise<void> => { waiting.get(SLOOP_ART.headings[heading]!.asset)!(loaded(heading)); await shipSheet(SLOOP_ART, heading).load(); };
  expect(draw(4)).toBe(false); expect(asked).toEqual(['ship_sloop_e']);
  await arrive(4);
  expect(draw(4)).toBe(true); expect(asked).toEqual(['ship_sloop_e', 'ship_sloop_ese', 'ship_sloop_ene']);
  expect(draw(5)).toBe(true); expect(images[0]).toBe(loaded(4).image);
  await arrive(5);
  expect(draw(5)).toBe(true); expect(images[0]).toBe(loaded(5).image);
});
