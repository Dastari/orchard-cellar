import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { describe, expect, it, vi } from 'vitest';
import { FarmDeedCard, type FarmDeedCardModel } from './farm-deed-card.js';
import { uiTestArt } from './kit/lab/testing/art.js';

const place = { width: 480, height: 270, top: 48, bottom: 40 };
const farm: FarmDeedCardModel = { title: 'A farm here', lines: ['River in the east', 'Cliff in the south, with a stair', 'Room to build: 62%'], refused: false, picture: null };
/** Rows and columns of the canvas that were drawn on. */
function drawn(canvas: Canvas): { left: number; right: number; top: number; bottom: number } {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), box = { left: Infinity, right: -1, top: Infinity, bottom: -1 };
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) { const x = (i >> 2) % canvas.width, y = Math.floor((i >> 2) / canvas.width); box.left = Math.min(box.left, x); box.right = Math.max(box.right, x); box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y); }
  return box;
}

describe('FarmDeedCard', () => {
  it('shows the picture and the list inside the screen, and nothing without a deed in the hand', async () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1), querySelector: () => null });
    const card = new FarmDeedCard(await uiTestArt()), show = (model: FarmDeedCardModel | null, at = place) => {
      const canvas = createCanvas(at.width, at.height);
      card.update(model, at); card.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, 0);
      return drawn(canvas);
    };
    expect(show(null).right).toBe(-1);
    const land = show(farm), none = show({ title: 'No farm here', lines: ['A road or a bridge lies here.'], refused: true, picture: null });
    expect(land.left).toBeGreaterThanOrEqual(4); expect(land.right).toBeLessThan(145); expect(land.top).toBeGreaterThanOrEqual(4); expect(land.bottom).toBeLessThan(270);
    expect(land.bottom - land.top).toBeGreaterThan(170);
    expect(none.bottom - none.top).toBeLessThan(70);
    const long = show({ ...farm, lines: [...farm.lines, 'Good soil: 40%', 'Others may pass on foot or by boat in the south-west'] });
    expect(long.top).toBeGreaterThanOrEqual(4); expect(long.bottom).toBeLessThan(270);
    card.dispose();
    vi.unstubAllGlobals();
  });
});
