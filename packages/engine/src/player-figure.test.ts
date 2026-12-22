import { createCanvas, ImageData, type SKRSContext2D } from '@napi-rs/canvas';
import { lookSheets, wardrobeArt, wardrobeGpuFigures, type WardrobeLook } from '@orchard/ui/wardrobe';
import { wardrobeFetch } from '@orchard/ui/wardrobe/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { appearanceLook, drawPlayerFigure } from './player-figure.js';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './webgl/hooks.js';

const stored = { hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', pantsKind: 'farmer_blue', shoesKind: 'brown' };
const place = { x: 40, y: 60, cameraX: 0, cameraY: 0, zoom: 1 };
const canvas = (): { context: CanvasRenderingContext2D; raw: SKRSContext2D } => { const raw = createCanvas(80, 80).getContext('2d'); return { raw, context: raw as unknown as CanvasRenderingContext2D }; };
const need = async (look: WardrobeLook): Promise<void> => { await wardrobeArt.load(); await Promise.all(lookSheets(look, wardrobeArt.wardrobe!).map(sheet => wardrobeArt.request(sheet))); };
beforeAll(async () => {
  vi.stubGlobal('fetch', await wardrobeFetch()); vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
});
afterAll(() => vi.unstubAllGlobals());

it('leaves the drawing to the atlas until the sheets are here', async () => {
  const { context, raw } = canvas();
  expect(drawPlayerFigure(context, appearanceLook(stored), { group: 'idle_down', index: 0 }, false, place)).toBeUndefined();
  expect(raw.getImageData(0, 0, 80, 80).data.every(value => value === 0)).toBe(true);
});
it('stands on its foot, mirrored about it when it looks left, and names hand and tip', async () => {
  const look = appearanceLook(stored, 'sword'); await need(look);
  const right = canvas(), left = canvas(), pose = { group: 'swing_sword_right', index: 0 };
  expect(drawPlayerFigure(right.context, look, pose, false, place)).toEqual({ holding: true, hand: { x: 46, y: 49 }, tip: { x: 47, y: 44 } });
  expect(drawPlayerFigure(left.context, look, pose, true, place)).toEqual({ holding: true, hand: { x: 34, y: 49 }, tip: { x: 33, y: 44 } });
  const row = (context: SKRSContext2D, y: number): boolean[] => Array.from({ length: 80 }, (_, x) => context.getImageData(x, y, 1, 1).data[3] !== 0);
  for (const y of [30, 45, 50]) expect(row(left.raw, y).slice(1), String(y)).toEqual(row(right.raw, y).slice(1).reverse().slice(-79));
  // The shoes of the shared rig end eight pixels above its anchor.
  expect(row(right.raw, 51).some(Boolean)).toBe(true); expect(row(right.raw, 54).some(Boolean)).toBe(false);
});
it('asks for the tool of the atlas only when the wardrobe has none for the pose, behind an actor who faces away', async () => {
  const drawTool = vi.fn(), look = appearanceLook(stored); await need(look);
  const { context } = canvas(), order: string[] = [], image = vi.spyOn(context, 'drawImage').mockImplementation(() => { order.push('figure'); }); drawTool.mockImplementation(() => order.push('tool'));
  drawPlayerFigure(context, look, { group: 'swing_axe_up', index: 0 }, false, place, { drawTool }); drawPlayerFigure(context, look, { group: 'swing_axe_down', index: 0 }, false, place, { drawTool });
  expect(order).toEqual(['tool', 'figure', 'figure', 'tool']);
  drawTool.mockClear(); const axe = appearanceLook(stored, 'iron_axe'); await need(axe);
  expect(drawPlayerFigure(context, axe, { group: 'swing_axe_down', index: 0 }, false, place, { drawTool })?.holding).toBe(true); expect(drawTool).not.toHaveBeenCalled(); image.mockRestore();
});
it('turns a sleeping player to stone', async () => {
  const look = appearanceLook(stored); await need(look); const { context, raw } = canvas(); drawPlayerFigure(context, look, { group: 'idle_down', index: 0 }, false, place, { stone: true });
  const { data } = raw.getImageData(0, 0, 80, 80); let seen = 0;
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] !== 0) { seen += 1; expect(Math.max(data[at]!, data[at + 1]!, data[at + 2]!) - Math.min(data[at]!, data[at + 1]!, data[at + 2]!)).toBeLessThan(16); }
  expect(seen).toBeGreaterThan(150);
});
it('serves WebGL from a fixed pool of canvases with revisions', async () => {
  const images = new Set<CanvasImageSource>(), revisions = new Set<number>(), target = { drawImage() {} } as unknown as CanvasRenderingContext2D;
  registerWebGLWorldBackend(target, { associateSource(source: { image: CanvasImageSource }, options: { revision?: number }) { images.add(source.image); if (options.revision !== undefined) revisions.add(options.revision); return source; } } as unknown as Parameters<typeof registerWebGLWorldBackend>[1]);
  try {
    let drawn = 0;
    for (const hairKind of ['hair_1_brown', 'hair_2_black', 'hair_5_grey']) for (const shirtKind of ['farmer_green', 'farmer_blue', 'farmer_red']) {
      const look = appearanceLook({ ...stored, hairKind, shirtKind }); await need(look);
      for (let index = 0; index < 40; index += 1) if (drawPlayerFigure(target, look, { group: 'fish_cast_down', index }, false, place)) drawn += 1;
    }
    expect(drawn).toBe(360); expect(revisions.size).toBe(360); expect(images.size).toBe(wardrobeGpuFigures.limit);
  } finally { unregisterWebGLWorldBackend(target); }
});
