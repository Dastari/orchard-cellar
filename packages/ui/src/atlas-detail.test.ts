import { describe, expect, it, vi } from 'vitest';
import { worldArt } from './art-density.js';
import { attachAtlasDetail, parseAtlasDetail } from './atlas-detail.js';

const file = (digit: string) => `atlas-${digit.repeat(64)}.png`;
const index = (bands: unknown) => ({ schemaVersion: 1, pages: { [file('a')]: { 2: bands } } });
describe('detail art index', () => {
  it('accepts bands with and without peers', () => {
    const value = index([[0, 32, file('b'), [1]], [32, 32, file('c'), [0]], [64, 32, file('d')]]);
    expect(parseAtlasDetail(value)).toBe(value);
  });
  it.each([
    ['a peer that does not exist', [[0, 32, file('b'), [1]]]], ['a peer that is no position', [[0, 32, file('b'), ['0']]]],
    ['a list that is no list', [[0, 32, file('b'), 1]]], ['a file outside the atlas', [[0, 32, '../x.png']]], ['an empty band', [[0, 0, file('b')]]],
  ])('refuses %s', (_name, bands) => { expect(() => parseAtlasDetail(index(bands))).toThrow('Invalid atlas detail page'); });
});

it('prepares the bands once per image, including assets loaded while the index is pending', async () => {
  const width = vi.fn(() => 32);
  const page = () => ({ get naturalWidth() { return width(); } }) as HTMLImageElement;
  const first = page(), second = page(), plain = page();
  const attach = (image: HTMLImageElement) => attachAtlasDetail(image, file('a'), '/index');
  class DetailImage {
    readonly complete = true;
    readonly naturalWidth = 64;
    readonly naturalHeight = 64;
  }
  vi.stubGlobal('document', {});
  vi.stubGlobal('Image', DetailImage);
  vi.stubGlobal('fetch', async () => Response.json(index([[0, 32, file('b')]])));
  try {
    attach(first);
    attach(first);
    attach(second);
    attachAtlasDetail(plain, file('c'), '/index');
    expect(worldArt(plain, 0, 16, 2)).toBe('pending');
    await vi.waitFor(() => expect(worldArt(plain, 0, 16, 2)).toBeNull());
    attach(first);
    attachAtlasDetail(plain, file('c'), '/index');
    expect(worldArt(plain, 0, 16, 2)).toBeNull();
    await Promise.resolve();
    expect(width).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(worldArt(first, 0, 16, 2)).toMatchObject({ density: 2, image: expect.any(DetailImage) }));
    expect(worldArt(second, 0, 16, 2)).toMatchObject({ density: 2, image: expect.any(DetailImage) });
  } finally { vi.unstubAllGlobals(); }
});
