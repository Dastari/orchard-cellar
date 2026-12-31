import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../../atlas-detail.js', () => ({ attachAtlasDetail: vi.fn() }));
vi.mock('../../pixel-ui.js', () => ({ loadPixelUi: vi.fn(async () => ({ font: 'body', headerFont: 'header' })) }));
vi.mock('../skin/load.js', () => ({ loadKitSkin: vi.fn(async (families: readonly string[]) => Object.fromEntries(families.map(family => [family, { loaded: true }]))) }));
vi.mock('../../ui-icons.js', () => ({ UI_ICON_NAMES: ['box', 'heart'], loadUiIconSet: vi.fn(async (names: readonly string[]) => Object.fromEntries(names.map(name => [name, { loaded: true }]))) }));
import { loadKitSkin } from '../skin/load.js';
import { loadUiIconSet } from '../../ui-icons.js';
import { attachAtlasDetail } from '../../atlas-detail.js';
import { adoptUiKitArt, loadUiKitArt, type UiKitArt } from './art.js';
afterEach(() => { vi.unstubAllGlobals(); });
it('loads only startup families and explicitly requested icons while retaining default full loading', async () => {
  const small = await loadUiKitArt({ families: ['frame','meter','feedback'], icons: [] });
  expect(loadKitSkin).toHaveBeenLastCalledWith(['frame','meter','feedback']);
  expect(loadUiIconSet).toHaveBeenLastCalledWith([]);
  expect(small.skin.button).toEqual({}); expect(small.icons).toEqual({});
  await loadUiKitArt();
  expect(vi.mocked(loadKitSkin).mock.calls.at(-1)?.[0]).toHaveLength(13);
  expect(loadUiIconSet).toHaveBeenLastCalledWith(['box','heart']);
});
it('ties the denser copies to every sheet that another bundle loaded, from the one index of the packed sheets', () => {
  class Page {} vi.stubGlobal('HTMLImageElement', Page);
  const sheet = (image: string) => ({ image: new Page(), metadata: { image } }), font = sheet('font.png'), header = sheet('header.png'), panel = sheet('panel.png'), field = sheet('field.png'), button = sheet('button.png');
  const art = { pixel: { font, headerFont: header, panel }, skin: { frame: { field: { asset: field } }, button: { primary: { asset: button } } }, icons: {} } as unknown as UiKitArt;
  expect(adoptUiKitArt(art)).toBe(art);
  expect(vi.mocked(attachAtlasDetail).mock.calls).toEqual([font, header, panel, field, button].map(({ image, metadata }) => [image, metadata.image, true]));
});
