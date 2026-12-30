/// <reference types="node" />
import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { itemDefinition } from '@orchard/sim';
import { drawArt, registerArtDetail } from './art-density.js';
import type { LoadedAsset } from './assets.js';
import { withWholePixels } from './device-pixels.js';
import type { AtlasFrame } from './sprite.js';
import { ui, type UiKitArt } from './kit/components/index.js';
import { paintUiSkin } from './kit/components/art.js';
import { UI_CHARACTER_PORTRAIT_ASSETS } from './kit/components/character-portrait.js';
import { DESIGN_SHEETS } from './kit/lab/design-sheets.js';
import { UI_LAB_ITEM_KINDS } from './kit/lab/inventory-mock.js';
import { UI_LAB_MACHINE_ITEMS, UI_LAB_MACHINE_LOOKS } from './kit/lab/machine-samples.js';
import { uiLabWorkbenchItems } from './kit/lab/workbench-samples.js';
import type { UiLabMocks } from './kit/lab/registry.js';
import { uiTestArt, uiTestAsset } from './kit/lab/testing/art.js';
import { UiRoot } from './kit/runtime/root.js';
import { setPixelTextDensity } from './pixel-ui.js';

type Context = CanvasRenderingContext2D;
/** Interface size and screen pixels to a CSS pixel: browser zooms and display scales, down to a phone and up to a dense screen. */
const GRID = [[1, 1.25], [1, 1.33], [1, 1.5], [1, 1.75], [2, 1.1], [2, 1.2], [2, 1.25], [2, 1.33], [3, 1.1], [2, 1.75]] as const;
const contextOf = (canvas: Canvas) => canvas.getContext('2d') as unknown as Context;
const pixels = (canvas: Canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;

const GAP = 3;
/** The same asset on a sheet of its own, every frame with a loud colour around it. Whatever colour shows, came from outside a frame. */
function onLoudSheet(asset: LoadedAsset, colour: string): LoadedAsset {
  let width = 0, height = GAP;
  const from: { readonly old: AtlasFrame; readonly now: AtlasFrame }[] = [], animations: Record<string, AtlasFrame[]> = {};
  for (const [name, frames] of Object.entries(asset.metadata.animations)) animations[name] = frames.map(old => {
    const now = { ...old, x: GAP, y: height }; from.push({ old, now }); height += old.height + GAP; width = Math.max(width, old.width + 2 * GAP); return now; });
  const page = (density: number) => {
    const canvas = createCanvas(width * density, height * density), context = contextOf(canvas);
    context.scale(density, density); context.imageSmoothingEnabled = false; context.fillStyle = colour; context.fillRect(0, 0, width, height);
    for (const { old, now } of from) { context.clearRect(now.x, now.y, now.width, now.height); drawArt(context, asset.image, old.x, old.y, old.width, old.height, now.x, now.y, now.width, now.height); }
    return canvas as unknown as CanvasImageSource;
  };
  const image = page(1), dense = (density: 2 | 4) => [{ y: 0, height, load: () => Promise.resolve(page(density)) }];
  registerArtDetail(image, { 2: dense(2), ...(asset.name.startsWith('icon_') ? { 4: dense(4) } : {}) });
  return { ...asset, image, metadata: { ...asset.metadata, animations } };
}

const LOUD = ['#ff00ff', '#00ff00'] as const;
let art: UiKitArt, looks: { readonly art: UiKitArt; readonly assets: ReadonlyMap<string, LoadedAsset> }[] = [];
beforeAll(async () => {
  art = await uiTestArt();
  const assets = new Map<string, LoadedAsset>();
  for (const name of ['tile_cf_grass', 'tile_cf_stone_cliff_variants']) assets.set(name, uiTestAsset(name, 'tiles'));
  const actor = uiTestAsset('npc_cf_desert_person_01', 'characters'); assets.set(actor.name, actor);
  for (const name of UI_CHARACTER_PORTRAIT_ASSETS) assets.set(name, uiTestAsset(name, 'characters'));
  for (const name of UI_LAB_MACHINE_LOOKS) assets.set(name, uiTestAsset(name, 'props'));
  for (const kind of [...UI_LAB_ITEM_KINDS, ...UI_LAB_MACHINE_ITEMS, ...uiLabWorkbenchItems()]) { const icon = itemDefinition(kind)?.iconKey; if (icon && !assets.has(icon)) assets.set(icon, uiTestAsset(icon, /^(?:item|prop)_/u.test(icon) ? 'props' : 'ui')); }
  looks = LOUD.map(colour => {
    const made = new Map<LoadedAsset, LoadedAsset>(), loud = (asset: LoadedAsset) => { let known = made.get(asset); if (!known) made.set(asset, known = onLoudSheet(asset, colour)); return known; };
    const skin = Object.fromEntries(Object.entries(art.skin).map(([family, entries]) => [family, Object.fromEntries(Object.entries(entries).map(([key, value]) => [key, { ...value, asset: loud(value.asset) }]))])) as unknown as UiKitArt['skin'];
    return { art: { ...art, skin }, assets: new Map([...assets].map(([name, asset]) => [name, loud(asset)])) };
  });
}, 60_000);
afterAll(() => { vi.unstubAllGlobals(); });

/** How many pixels of the two pictures differ, and where the first one is. */
function differing(one: Canvas, two: Canvas): string {
  const a = pixels(one), b = pixels(two); let count = 0, first = '';
  for (let at = 0; at < a.length; at += 4) if (Math.abs(a[at]! - b[at]!) + Math.abs(a[at + 1]! - b[at + 1]!) + Math.abs(a[at + 2]! - b[at + 2]!) > 2) { count += 1; first ||= ` from ${at / 4 % one.width},${Math.floor(at / 4 / one.width)}`; }
  return `${count}${first}`;
}

describe('the interface on whole screen pixels', () => {
  it.each(['glyph.plus', 'glyph.minus', 'glyph.search', 'glyph.next'])('%s shows nothing of its neighbours on the sheet at any scale', key => {
    for (const [scale, dpr] of GRID) for (const [x, y] of [[2, 2], [3, 5], [2.5, 3.5]] as const) {
      const [one, two] = looks.map(look => { const canvas = createCanvas(100, 100), context = contextOf(canvas); context.imageSmoothingEnabled = false; context.scale(scale * dpr, scale * dpr);
        withWholePixels(context, () => paintUiSkin(context, look.art.skin.icon, key, { x, y, width: 16, height: 16 })); return canvas; });
      expect(`${scale} x ${dpr} at ${x},${y}: ${differing(one!, two!)}`).toBe(`${scale} x ${dpr} at ${x},${y}: 0`);
    }
  });

  const windows = ['merchant-buy', 'merchant-sell', 'inventory', 'chest', 'trade', 'game-crafting-ready', 'book-character', 'settings-audio', 'dialogue', 'hud', 'live-furnace', 'bars-menus'];
  it.each(windows)('the window %s takes no pixel from outside a picture', async id => {
    const sheet = DESIGN_SHEETS.find(entry => entry.id === id)!;
    const show = (look: (typeof looks)[number], scale: number, dpr: number) => {
      // An odd window: centred, everything stands on half pixels.
      const width = 641, height = 361, canvas = createCanvas(Math.round(width * scale * dpr), Math.round(height * scale * dpr)), context = contextOf(canvas);
      const root = new UiRoot({ scale: 1, art: look.art }); root.resize(width, height); setPixelTextDensity(scale, dpr);
      const actor = look.assets.get('npc_cf_desert_person_01')!;
      const mocks: UiLabMocks = { art: look.art, activate: () => {}, assets: look.assets, actors: [{ id: actor.name, asset: actor.name, label: 'Desert Person 1', kind: 'npc', animations: Object.keys(actor.metadata.animations), companions: [] }] };
      root.mount(sheet.build(ui, mocks, 'desktop')); context.fillStyle = '#4c6b3c'; context.fillRect(0, 0, canvas.width, canvas.height);
      context.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0); root.drawInContext(context, 0); root.dispose(); return canvas;
    };
    // The finer drawings are asked for by the first picture and arrive before the second.
    for (const look of looks) for (let pass = 0; pass < 2; pass += 1) { show(look, 2, 1.2); await new Promise(resolve => { setTimeout(resolve, 0); }); }
    for (const [scale, dpr] of GRID) expect(`${scale} x ${dpr}: ${differing(show(looks[0]!, scale, dpr), show(looks[1]!, scale, dpr))}`).toBe(`${scale} x ${dpr}: 0`);
  }, 60_000);

  it('lets no ground through where two fills touch', () => {
    for (const [scale, dpr] of GRID) for (const start of [0, .5]) {
      const shown = ['#000000', '#ffffff'].map(ground => { const canvas = createCanvas(80, 40), context = contextOf(canvas); context.fillStyle = ground; context.fillRect(0, 0, 80, 40); context.scale(scale * dpr, scale * dpr);
        withWholePixels(context, () => { context.fillStyle = '#805030'; for (const [x, width] of [[2, 3], [5, 1.5], [6.5, .5], [7, 5]] as const) context.fillRect(start + x, start + 2, width, 5);
          context.beginPath(); context.rect(start + 2, start + 7, 10, 3); context.save(); context.clip(); context.fillRect(0, 0, 40, 40); context.restore(); });
        return canvas; });
      const left = Math.round((start + 2) * scale * dpr), right = Math.round((start + 12) * scale * dpr), middle = Math.round((start + 4) * scale * dpr);
      const inside = (canvas: Canvas, y: number) => [...canvas.getContext('2d').getImageData(left, y, right - left, 1).data];
      for (const y of [middle, Math.round((start + 7) * scale * dpr) - 1, Math.round((start + 7) * scale * dpr)]) expect(inside(shown[0]!, y)).toEqual(inside(shown[1]!, y));
      const beside = (canvas: Canvas, x: number) => [...canvas.getContext('2d').getImageData(x, middle, 1, 1).data];
      expect(beside(shown[0]!, left - 1)).toEqual([0, 0, 0, 255]); expect(beside(shown[0]!, right)).toEqual([0, 0, 0, 255]);
    }
  });

  it('draws frame lines whole, and keeps lines thinner than a pixel inside one', () => {
    const canvas = createCanvas(60, 60), context = contextOf(canvas); context.scale(1.75, 1.75);
    withWholePixels(context, () => { context.strokeStyle = '#ffffff'; context.lineWidth = 1; context.strokeRect(3.5, 3.5, 20, 12); });
    const data = pixels(canvas), alphas = new Set<number>(); for (let at = 3; at < data.length; at += 4) alphas.add(data[at]!);
    expect([...alphas].sort()).toEqual([0, 255]); expect(context.lineWidth).toBe(1);
    const thin = createCanvas(10, 10), pen = contextOf(thin); pen.scale(1.2, 1.2);
    withWholePixels(pen, () => { pen.fillStyle = '#ffffff'; pen.fillRect(0, 2.3, 8, .5); });
    const column = [...thin.getContext('2d').getImageData(4, 0, 1, 10).data].filter((_, at) => at % 4 === 3);
    expect(column.filter(alpha => alpha > 0)).toHaveLength(1);
  });

  it('leaves a canvas alone before and after, when it is turned, and for what places itself', () => {
    const canvas = createCanvas(20, 20), context = contextOf(canvas), half = () => { const [, , , alpha] = canvas.getContext('2d').getImageData(1, 5, 1, 1).data; context.save(); context.resetTransform(); context.clearRect(0, 0, 20, 20); context.restore(); return alpha!; };
    context.fillStyle = '#ffffff'; context.scale(1.5, 1.5);
    withWholePixels(context, () => context.fillRect(1, 1, 8, 8)); expect(half()).toBe(0);
    context.fillRect(1, 1, 8, 8); expect(half()).toBeGreaterThan(0);
  });

  it('tracks affine transforms in JS across save, translate, scale and restore without repeated getTransform calls', () => {
    const canvas = createCanvas(64, 64), context = contextOf(canvas);
    context.setTransform(2, 0, 0, 2, 4, 6);
    const spy = vi.spyOn(context, 'getTransform');
    withWholePixels(context, () => {
      for (let i = 0; i < 20; i++) {
        context.save();
        context.translate(i * 1.5, i * 0.5);
        context.scale(0.5, 0.5);
        context.fillStyle = '#ffffff';
        context.fillRect(1, 1, 4, 4);
        context.restore();
      }
      // Verify the tracked matrix still agrees with the native canvas transform after nested save/restore.
      context.save();
      context.translate(3, 5);
      context.scale(2, 2);
      context.fillRect(1, 1, 2, 2);
      context.restore();
      // 1-argument DOMMatrix2DInit setTransform keeps tracking without another getTransform read.
      context.setTransform({ a: 2, b: 0, c: 0, d: 2, e: 4, f: 6 });
      context.fillRect(2, 2, 2, 2);
    });
    expect(spy).toHaveBeenCalledTimes(1);
    const m = context.getTransform();
    expect([m.a, m.b, m.c, m.d, m.e, m.f]).toEqual([2, 0, 0, 2, 4, 6]);
  });
});
