import { createCanvas, ImageData } from '@napi-rs/canvas';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import { afterEach, expect, it, vi } from 'vitest';
import { LookHold, lookSheets, personLook, wardrobeArt, wardrobeLooks } from '../../wardrobe/index.js';
import { repositoryWardrobe } from '../../wardrobe/testing.js';
import { uiTestAsset } from '../lab/testing/art.js';
import { paintUiCharacterPortrait, UI_CHARACTER_PORTRAIT_ASSETS } from './character-portrait.js';

// In a file of its own: the page has one wardrobe, and here it has to load through this test's own fetch.
afterEach(() => { vi.unstubAllGlobals(); });
const appearance = { hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_white_brown', shoesKind: 'brown', hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' } as const;
it('holds the previous wardrobe figure in paintUiCharacterPortrait while a new hair sheet loads instead of falling back to the old atlas (BUG-226)', async () => {
  vi.stubGlobal('ImageData', ImageData);
  vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
  const source = await repositoryWardrobe();
  const index = (await source.index()) as { files: Record<string, [string, string]> };
  let releaseUndercut!: () => void;
  const undercutGate = new Promise<void>(resolve => { releaseUndercut = resolve; });
  vi.stubGlobal('fetch', async (url: string) => {
    const file = url.split('/').at(-1)!.split('?')[0]!;
    if (file === 'wardrobe.json') return new Response(JSON.stringify(index));
    if (file === index.files['hair_undercut']![0]) await undercutGate;
    return new Response(await source.picture(file) as BodyInit);
  });
  await wardrobeArt.load();
  const initial = { ...appearance, hairKind: 'bob', hairColour: 'blonde' } as const;
  const next = { ...initial, hairKind: 'undercut' } as const;
  await Promise.all(lookSheets(personLook(initial), wardrobeArt.wardrobe!).map(sheet => wardrobeArt.request(sheet, 1)));
  const rigAssets = new Map<string, ReturnType<typeof uiTestAsset>>(UI_CHARACTER_PORTRAIT_ASSETS.map(name => [name, uiTestAsset(name, 'characters')]));
  const fallbackAsset = vi.fn((name: string) => rigAssets.get(name));
  const hold = new LookHold(wardrobeArt);
  const rect = { x: 0, y: 0, width: 64, height: 80 };

  const drawToBytes = (choice: PlayerAppearanceSelection) => {
    const canvas = createCanvas(64, 80);
    paintUiCharacterPortrait(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, choice, 'down', rect, fallbackAsset, 'character:self', hold);
    return Buffer.from(canvas.getContext('2d').getImageData(0, 0, 64, 80).data);
  };

  const beforeBytes = drawToBytes(initial);
  fallbackAsset.mockClear();
  const loadingBytes = drawToBytes(next);
  // Must keep the old wardrobe figure and never fall back to the old atlas while loading.
  expect(fallbackAsset).not.toHaveBeenCalled();
  expect(loadingBytes.equals(beforeBytes)).toBe(true);

  releaseUndercut();
  await wardrobeArt.request('hair_undercut', 1);
  const readyBytes = drawToBytes(next);
  expect(readyBytes.equals(beforeBytes)).toBe(false);
  wardrobeLooks.clear();
});
