import { heldItemLook } from '@orchard/ui/wardrobe/items';
import { readWardrobeCatalogue } from '@orchard/ui/wardrobe/repository';
import { expect, it } from 'vitest';
import { assetsRoot, readJson } from '../assets/load.js';
import { carriedItems, fewColours, repositoryItems, shrink } from './carried-things.js';

const cell = (width: number, height: number, paint: (x: number, y: number) => number) => ({ width, height, rgba: Uint32Array.from({ length: width * height }, (_, at) => paint(at % width, Math.floor(at / width))) });

it('leaves no item without a way to be carried: a design with a class, or a size', async () => {
  const items = await readJson(new URL('content/items.json', assetsRoot)) as readonly { readonly id: string }[], things = new Map((await repositoryItems()).map(({ kind, size }) => [kind, size]));
  const { held, carries } = (await readWardrobeCatalogue(new URL('wardrobe/', assetsRoot))).catalogue as unknown as { held: Record<string, { carry: string }>; carries: Record<string, unknown> };
  for (const kind of items.map(({ id }) => id.slice('item:'.length)).filter(kind => kind !== 'empty')) {
    const design = heldItemLook(kind); expect(design === undefined ? things.has(kind) : carries[held[design.design]?.carry ?? ''] !== undefined, kind).toBe(true);
  }
  expect([things.get('chest'), things.get('archery_target'), things.get('apple')]).toEqual(['big', 'big', 'small']);
});
it('takes a new item without a line of its own', () => {
  expect(carriedItems([{ id: 'item:moon_cheese', icon: { asset: 'icon_moon_cheese' }, tags: [] }, { id: 'item:moon_oven', icon: { asset: 'icon_moon_oven' }, tags: ['item.placeable'] }]))
    .toEqual([{ kind: 'moon_cheese', asset: 'icon_moon_cheese', size: 'small' }, { kind: 'moon_oven', asset: 'icon_moon_oven', size: 'big' }]);
});
it('makes a picture smaller without half-transparent pixels, with a dark line round it', () => {
  const small = shrink(cell(32, 32, (x, y) => x >= 4 && x < 28 && y >= 8 && y < 20 ? 0xff40c0ff : 0x10ffffff), 12);
  expect([small.width, small.height]).toEqual([12, 6]); expect([...small.rgba].every(colour => colour >>> 24 === 255)).toBe(true);
  expect(small.rgba[2 * 12 + 5]).toBe(0xff40c0ff); expect(small.rgba[0]! & 255).toBeLessThan(110);
  expect(shrink(cell(4, 4, () => 0), 12).width).toBe(0);
});
it('brings a sheet down to one palette', () => {
  const many = cell(32, 32, (x, y) => (0xff000000 | x * 8 << 16 | y * 8 << 8 | (x * y & 255)) >>> 0), [few] = fewColours([many]);
  expect(new Set(few!.rgba).size).toBeLessThanOrEqual(255); expect(new Set(few!.rgba).size).toBeGreaterThan(200); expect(fewColours([few!])[0]).toBe(few);
});
