/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { vi } from 'vitest';
import { registerArtDetail } from '../../../art-density.js';
import type { LoadedAsset } from '../../../assets.js';
import type { AtlasFrame } from '../../../sprite.js';
import { UI_ICON_NAMES, type UiIconSet } from '../../../skin.js';
import { UI_LUCIDE_FILES } from '../../skin/lucide.js';
import { createUiSkinLoader } from '../../skin/load.js';
import type { UiKitArt } from '../../components/art.js';
interface Source {
  readonly name: string; readonly size: readonly [number, number]; readonly frames: Readonly<Record<string, readonly (readonly string[])[]>>;
  readonly sourcePalette?: Readonly<Record<string, string>>; readonly charset?: string;
  readonly glyphSize?: readonly [number, number]; readonly cellSize?: readonly [number, number]; readonly columns?: number;
}
const assets = new Map<string, LoadedAsset>();
export function uiTestAsset(name: string, category = name.startsWith('font_') ? 'fonts' : /^(?:automation|rail)_/u.test(name) ? 'props' : 'ui'): LoadedAsset {
  const cached = assets.get(name); if (cached) return cached;
  // A drawing lies in the folder of its kind, or one folder deeper.
  const folder = new URL(`../../../../../assets/${category}/`, import.meta.url), file = `${name}.${category === 'tiles' ? 'tile' : 'sprite'}.json`;
  const place = ['', ...readdirSync(folder, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? [`${entry.name}/`] : [])].map(inner => new URL(`${inner}${file}`, folder)).find(url => existsSync(url)) ?? new URL(file, folder);
  const source = JSON.parse(readFileSync(place, 'utf8')) as Source;
  const palette = source.sourcePalette ?? (JSON.parse(readFileSync(new URL('../../../../../assets/palette.json', import.meta.url), 'utf8')) as { colors: Record<string, string> }).colors;
  const count = Object.values(source.frames).reduce((sum, frames) => sum + frames.length, 0);
  const canvas = createCanvas(source.size[0], source.size[1] * count), context = canvas.getContext('2d');
  const animations: Record<string, AtlasFrame[]> = {}; let offset = 0;
  for (const [group, frames] of Object.entries(source.frames)) {
    animations[group] = [];
    for (const frame of frames) {
      for (let y = 0; y < source.size[1]; y++) for (let x = 0; x < source.size[0]; x++) {
        const key = frame[y]![x]!; if (key === '.') continue;
        const color = palette[key]; if (!color) throw new Error(`Missing test art palette ${name}/${key}`);
        context.fillStyle = color; context.fillRect(x, y + offset, 1, 1);
      }
      animations[group]!.push({ x: 0, y: offset, width: source.size[0], height: source.size[1], durationTicks: 5 }); offset += source.size[1];
    }
  }
  const asset: LoadedAsset = { assetId: assets.size + 1, name, image: canvas as unknown as CanvasImageSource, anchor: [0, 0], collision: [], tags: [], placement: { layer: 'ui', footprint: [1, 1], blocksMovement: false, builderAvailable: false }, atlasRevision: 1,
    metadata: { image: name, animations },
    font: source.charset ? { charset: source.charset, glyphSize: source.glyphSize!, cellSize: source.cellSize!, columns: source.columns! } : undefined };
  assets.set(name, asset); return asset;
}
/** Gives every loaded test asset its shipped detail drawing, for pictures that should look like the game on a dense
 * screen. A drawing loads when it is first painted enlarged, so paint twice with a turn of the event loop between. */
export function useUiTestDetailArt(): void {
  for (const [name, asset] of assets) for (const category of ['ui', 'props', 'machines', 'characters', 'tiles', 'fonts', 'icons']) {
    const file = new URL(`../../../../../assets/detail/${category}/${name}.hd2.png`, import.meta.url);
    if (!existsSync(file)) continue;
    const page = asset.image as unknown as { readonly width: number; readonly height: number };
    const frames = Object.values(asset.metadata.animations).flat();
    const bands = (density: 2 | 4, from: URL) => [{ y: 0, height: page.height, load: async () => {
      const strip = await loadImage(readFileSync(from)), canvas = createCanvas(page.width * density, page.height * density), context = canvas.getContext('2d');
      for (const [index, frame] of frames.entries()) context.drawImage(strip, index * frame.width * density, 0, frame.width * density, frame.height * density, frame.x * density, frame.y * density, frame.width * density, frame.height * density);
      return canvas as unknown as CanvasImageSource;
    } }];
    const finer = new URL(file.href.replace('.hd2.png', '.hd4.png'));
    registerArtDetail(asset.image, { 2: bands(2, file), ...(existsSync(finer) ? { 4: bands(4, finer) } : {}) });
  }
}
export async function uiTestArt(): Promise<UiKitArt> {
  vi.stubGlobal('document', { createElement: (tag: string) => { if (tag !== 'canvas') throw new Error(`Unexpected test DOM: ${tag}`); return createCanvas(1, 1); } });
  const skin = await createUiSkinLoader(async name => uiTestAsset(name))(['frame', 'button', 'book', 'icon', 'slot', 'meter', 'cursor', 'feedback', 'slider', 'toggle', 'selector', 'equipment', 'kit']);
  const entries = await Promise.all(UI_ICON_NAMES.map(async name => {
    const image = await loadImage(readFileSync(new URL(`../../../../public/ui/lucide/${UI_LUCIDE_FILES[name]}`, import.meta.url)));
    return [name, { image: image as unknown as CanvasImageSource, width: image.width, height: image.height }] as const;
  }));
  return { skin, pixel: { font: uiTestAsset('font_5x7'), headerFont: uiTestAsset('font_8x12'), panel: uiTestAsset('ui_cf_panel_wood') }, icons: Object.fromEntries(entries) as UiIconSet };
}
