import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { uiTestArt } from '../lab/testing/art.js';
import { UiRoot } from '../runtime/root.js';
import { DeedCard, DEED_LAND, DEED_SIZES, DEED_STEP_MS, paintDeed, placeDeed, type DeedModel, type DeedRoom, type DeedShape } from './index.js';

const deed: DeedModel = { place: 'Main Island, parcel 167', lines: ['Bounded in the east by the river.', 'Fit to build: 77 parts in 100.'], brief: ['River in the east', 'Room to build: 77%'], price: '5', state: 'open', owner: '', survey: null };
const land = (side: number) => ({ width: side, height: side, rgba: new Uint8ClampedArray(side * side * 4).fill(255).map((_, i) => i % 4 === 0 ? 0 : i % 4 === 3 ? 255 : 200) });
const sealed: DeedModel = { ...deed, state: 'sealed', owner: 'Wren' };
/** How many pixels of the sheet are nearly this colour. */
function count(sheet: ReturnType<typeof paintDeed>, red: number, green: number, blue: number, off = 12): number {
  const { data } = sheet.pixels;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255 && Math.abs(data[i]! - red) < off && Math.abs(data[i + 1]! - green) < off && Math.abs(data[i + 2]! - blue) < off) n += 1;
  return n;
}

describe('the sheet of a deed', () => {
  it('shows the survey in every shape, and an empty plate while there is none', () => {
    for (const shape of ['tall', 'wide', 'slip'] as DeedShape[]) {
      const side = DEED_LAND[shape];
      expect(count(paintDeed({ ...deed, survey: land }, shape), 0, 200, 200, 30), shape).toBeGreaterThan(side * side * .9);
      expect(count(paintDeed(deed, shape), 0, 200, 200, 30), shape).toBe(0);
    }
  });
  it('writes the name and presses the seal only on a granted deed', () => {
    const pen = (sheet: ReturnType<typeof paintDeed>): number => count(sheet, 0x2b, 0x2a, 0x52), wax = (sheet: ReturnType<typeof paintDeed>): number => count(sheet, 0xa9, 0x23, 0x34, 6);
    const open = paintDeed(deed, 'tall'), written = paintDeed(sealed, 'tall', { step: 0 }), done = paintDeed(sealed, 'tall');
    expect([pen(open), wax(open)]).toEqual([0, 0]);
    expect(pen(written)).toBeGreaterThan(20); expect(wax(written)).toBe(0);
    expect(pen(done)).toBeGreaterThan(pen(written)); expect(wax(done)).toBeGreaterThan(200);
  });
  it('gives a reason in red ink', () => { expect(count(paintDeed({ ...deed, state: 'refused', lines: ['Too much water.'] }, 'tall'), 0xa0, 0x1c, 0x2c)).toBeGreaterThan(count(paintDeed(deed, 'tall'), 0xa0, 0x1c, 0x2c) + 200); });
  it('keeps long names and many lines on the sheet', () => {
    const name = 'Maximiliana of the Far Meadow and the Old Mill', lines = Array.from({ length: 12 }, () => 'A line that is far too long to stand on one row of the sheet.');
    const long = paintDeed({ ...sealed, owner: name, lines }, 'tall'), short = paintDeed(sealed, 'tall');
    // The seal, the coin and the edge are where they always are.
    expect(long.coin).toEqual(short.coin); expect(count(long, 0xa9, 0x23, 0x34, 6)).toBe(count(short, 0xa9, 0x23, 0x34, 6));
  });
});

const room = (width: number, height: number, more: Partial<DeedRoom> = {}): DeedRoom => ({ width, height, dpr: 1, size: 1, touch: false, mode: 'look', keep: [], ...more });
describe('where the sheet lies', () => {
  it('is a whole sheet at the left of a desktop, and a slip on a phone', () => {
    expect(placeDeed(room(1280, 720))).toMatchObject({ shape: 'tall', density: 1, box: { x: 20, width: DEED_SIZES.tall.width } });
    expect(placeDeed(room(390, 844, { dpr: 3, touch: true }))).toMatchObject({ shape: 'slip', density: 3, width: 374 });
    expect(placeDeed(room(844, 390, { dpr: 3, touch: true })).shape).toBe('slip');
    expect(placeDeed(room(360, 640, { dpr: 3, touch: true }))).toMatchObject({ shape: 'slip', width: 344 });
  });
  it('opens in the middle to be read, wide where a tall one has no room', () => {
    expect(placeDeed(room(390, 844, { dpr: 3, touch: true, mode: 'read' })).shape).toBe('tall');
    expect(placeDeed(room(844, 390, { dpr: 3, touch: true, mode: 'read' })).shape).toBe('wide');
  });
  it('grows with the size of the interface, and always by whole screen pixels', () => {
    expect(placeDeed(room(2560, 1440, { size: 2 })).density).toBe(2);
    for (const dpr of [1, 1.25, 1.5, 2, 2.625, 3]) for (const [width, height] of [[1280, 720], [1920, 1080], [844, 390], [390, 844]] as const) for (const mode of ['look', 'read'] as const) {
      const { density, box } = placeDeed(room(width, height, { dpr, mode }));
      expect(Number.isInteger(density)).toBe(true);
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width); expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
  });
  it('leaves the rest of the interface in sight', () => {
    // The HUD of a 1280 x 720 window. There is no room for the sheet above the three buttons at the lower left, so it covers those and nothing else.
    const keep = [{ x: 8, y: 8, width: 432, height: 68 }, { x: 342, y: 580, width: 144, height: 58 }, { x: 342, y: 646, width: 596, height: 62 }, { x: 1016, y: 8, width: 256, height: 224 }], cover = [{ x: 12, y: 652, width: 158, height: 56 }];
    const { box, shape } = placeDeed(room(1280, 720, { keep, cover }));
    expect(shape).toBe('tall'); expect(placeDeed(room(1280, 720, { keep: [...keep, ...cover] })).shape).toBe('slip');
    const high = placeDeed(room(1920, 1080, { keep: keep.map(each => each.y > 300 ? { ...each, y: each.y + 360 } : each), cover: [{ x: 12, y: 1012, width: 158, height: 56 }] })).box;
    expect(high.y + high.height).toBeLessThanOrEqual(1004);
    for (const each of keep) expect(box.x < each.x + each.width && each.x < box.x + box.width && box.y < each.y + each.height && each.y < box.y + box.height).toBe(false);
  });
});

describe('the card', () => {
  it('signs and seals in three pictures, at once for who wants no motion', async () => {
    for (const reducedMotion of [false, true]) {
      const root = new UiRoot({ art: await uiTestArt(), scale: 1, reducedMotion }), card = new DeedCard({ art: root.art!, root, onUnroll: () => undefined, onClose: () => undefined });
      const view = { width: 1280, height: 720, dpr: 1, size: 1, touch: false, keep: [], scale: 2, reading: false };
      const wax = (now: number): boolean => { const canvas = createCanvas(1280, 720), context = canvas.getContext('2d'); context.scale(2, 2); card.draw(context as unknown as CanvasRenderingContext2D, now); const { box } = card.placed!, { data } = context.getImageData(box.x + 230, box.y + 500, 80, 80); for (let i = 0; i < data.length; i += 4) if (data[i]! > 150 && data[i + 1]! < 45) return true; return false; };
      card.update(deed, view); expect(wax(0)).toBe(false);
      card.update(sealed, view); card.grant(1000);
      expect(wax(1000 + DEED_STEP_MS / 2)).toBe(reducedMotion);
      expect(wax(1000 + DEED_STEP_MS * 2.5)).toBe(true);
      card.dispose(); root.dispose();
    }
  });
});
