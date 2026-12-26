import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it, vi } from 'vitest';
import type { LoadedAsset } from '@orchard/ui';
import { artStyleMap } from './art-styles.js';
import { bendPixels, bentBox, dress, ownLight, placedPicture, shiningSpans, silhouette, stylePixels, type Pixels } from './dressed-art.js';

const picture = (width: number, height: number, colour: (x: number, y: number) => number): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const c = colour(x, y); data.set([c >> 16, c >> 8 & 255, c & 255, 255], (y * width + x) * 4); }
  return { width, height, data };
};
const filled = ({ width, data }: Pixels, x: number, y: number) => data[(y * width + x) * 4 + 3]! > 0;

describe('dressed pictures', () => {
  it('bends a picture so that its foot follows the wall of a round room', () => {
    const bend = { radius: 88, offset: 40, middleY: 0 };
    for (const density of [1, 2]) {
      const bent = bendPixels(picture(30 * density, 20 * density, () => 0x808080), bend, density), box = bentBox(bend, 30, 20);
      expect([bent.width, bent.height]).toEqual([box.width * density, box.height * density]);
      const home = -Math.sqrt(88 ** 2 - 40 ** 2);
      let columns = 0;
      for (let i = 0; i < bent.width; i++) {
        let last = -1, count = 0;
        for (let j = 0; j < bent.height; j++) if (filled(bent, i, j)) { last = j; count++; }
        if (count === 0) continue;
        columns++;
        // Every column is whole, and ends where the wall meets the floor.
        expect(count).toBe(20 * density);
        const dx = 40 + box.left + (i + .5) / density;
        expect(Math.abs((last + 1) / density + box.top - (-Math.sqrt(88 ** 2 - dx ** 2) - home))).toBeLessThanOrEqual(1.5);
      }
      // Seen from the side it is narrower.
      expect(columns / density).toBeLessThan(28);
      expect(columns / density).toBeGreaterThan(24);
    }
  });
  it('leaves a picture whole in the middle of the wall, and keeps one at the end inside the room', () => {
    const middle = bendPixels(picture(16, 10, () => 0x808080), { radius: 88, offset: 0, middleY: 0 }, 1);
    expect(middle.data.filter((_, at) => at % 4 === 3 && middle.data[at]! > 0).length).toBeGreaterThanOrEqual(150);
    const box = bentBox({ radius: 88, offset: 86, middleY: 0 }, 40, 10);
    expect(86 + box.left + box.width).toBeLessThanOrEqual(90);
  });
  it('leaves out what a case before the wall hides', () => {
    // The wall meets the floor 88 pixels above the middle; the case covers all below 95 pixels, on the right half.
    const bent = bendPixels(picture(16, 20, () => 0x808080), { radius: 88, offset: 0, middleY: 0, behind: { key: 'case', hides: (dx, dy) => dx > 0 && dy > -95 } }, 1);
    const box = bentBox({ radius: 88, offset: 0, middleY: 0 }, 16, 20), rows = (dx: number) => Array.from({ length: bent.height }, (_, y) => y).filter(y => filled(bent, dx - box.left, y)).length;
    expect(rows(-3)).toBe(20); expect(rows(3)).toBe(13);
  });
  it('dresses what a canvas gives, whose size and data are no fields of its own, and cuts it at the foot', () => {
    const plain = picture(8, 6, () => 0x808080);
    class Given { get width() { return plain.width; } get height() { return plain.height; } get data() { return plain.data; } }
    const bend = { radius: 88, offset: 0, middleY: 0 }, { pixels } = dress(new Given(), { style: 'tower', bend, foot: 5 }, 1);
    expect(pixels).toEqual(bendPixels({ width: 8, height: 5, data: plain.data }, bend, 1));
    expect(dress(new Given(), { style: 'tower', foot: 5 }, 1).pixels.width).toBe(8);
  });
  it('cuts off what is taller than the wall it hangs on, and leaves the drawing itself alone', () => {
    const plain = picture(4, 12, () => 0x808080), rows = ({ height, ...rest }: Pixels) => Array.from({ length: height }, (_, y) => filled({ height, ...rest }, 1, y));
    for (const density of [1, 2]) {
      const { pixels } = dress(plain, { style: 'tower', foot: 10 / density, tall: 7 / density }, density);
      expect(rows(pixels)).toEqual(Array.from({ length: 12 }, (_, y) => y >= 3));
    }
    expect(rows(plain)).not.toContain(false);
    expect(dress(plain, { style: 'tower', foot: 10, tall: 11 }, 1).pixels.data).toBe(plain.data);
  });
  it('keeps the pace of the drawing for a placed piece, and draws it untouched where its row says no style', () => {
    const asset = (fps?: number) => ({ metadata: { animationMeta: fps === undefined ? {} : { base: { fps } } } }) as unknown as LoadedAsset, slow = asset(2);
    for (const style of [undefined, 'tower ', 'pink']) expect(placedPicture(slow, 'base', style, 1600)).toEqual({ asset: slow, animation: 'base', frame: 3 });
    expect(placedPicture(asset(), 'base', undefined, 1600).frame).toBe(12);
  });
  it('looks a colour up before the wall shades it, so that bone stays bone and light stays light in every style', () => {
    const bend = { radius: 40, offset: 25, middleY: 0 };
    for (const style of ['grave', 'frost'] as const) for (const colour of [0xe6cda4, 0xd49c36, 0xffa214]) {
      const flat = artStyleMap(style)(colour), plain = picture(9, 1, () => colour), { pixels } = dress(plain, { style, bend, foot: 1 }, 1), wizards = dress(plain, { style: 'tower', bend, foot: 1 }, 1).pixels;
      const at = Array.from({ length: pixels.width * pixels.height }, (_, k) => k).find(k => pixels.data[k * 4 + 3] === 255)!;
      for (const [channel, shift] of [16, 8, 0].entries()) expect(Math.abs(pixels.data[at * 4 + channel]! - (flat >> shift & 255) * (wizards.data[at * 4]! / (colour >> 16))), style).toBeLessThan(2);
    }
  });
  it('leaves apples dark that have the colours of a flame, for only a drawing that names its light has one', () => {
    expect(ownLight({}, [0, 0, 1])).toEqual([]);
    expect(ownLight({ emissiveFrames: { base: [[0, 0, 1]] } }, [0, 0, 1])).toEqual([0, 0, 1]);
  });
  it('turns colours, lets shadows be and keeps light at full tone', () => {
    const lit = picture(2, 1, x => x === 0 ? 0xffa214 : 0x808080), bent = bendPixels(picture(9, 1, () => 0xffa214), { radius: 40, offset: 25, middleY: 0 }, 1);
    expect(shiningSpans(lit)).toEqual([0, 0, 1]);
    expect([...bent.data].filter((_, at) => at % 4 === 0 && bent.data[at + 3]! > 0).every(red => red === 0xff)).toBe(true);
    lit.data[7] = 90;
    stylePixels(lit, artStyleMap('frost'));
    expect([...lit.data]).toEqual([0x3c, 0x92, 0xe6, 255, 0x80, 0x80, 0x80, 90]);
  });
  it('has an outline for reeds and washing that only sway, and none for a picture without any frame', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    const image = createCanvas(8, 4), context = image.getContext('2d'); context.fillStyle = '#486018'; context.fillRect(5, 1, 2, 3);
    const only = (animations: object) => ({ image, anchor: [2, 4], metadata: { animations } }) as unknown as LoadedAsset, frame = { x: 4, y: 0, width: 4, height: 4 };
    for (const animation of ['base', 'sway', 'idle']) {
      const outline = silhouette(only({ [animation]: [frame, { ...frame, x: 0 }] }))!;
      expect([outline.width, outline.height, outline.solid.reduce((sum, on) => sum + on, 0)], animation).toEqual([4, 4, 6]);
    }
    expect(silhouette(only({}))).toBeNull();
    vi.unstubAllGlobals();
  });
});
