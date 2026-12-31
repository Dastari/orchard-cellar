import { UI_TONE_FACES, resolveUiTextContrast, uiContrastRatio, type UiTextContrast } from '../skin/contrast.js';
import { UI_GROUNDS, type UiGround, type UiGroundInks } from '../skin/grounds.js';
import { attachAtlasDetail } from '../../atlas-detail.js';
import { artDetailVersion, artSurfaceDensity, drawArt } from '../../art-density.js';
import { loadPixelUi, type PixelUi } from '../../pixel-ui.js';
import { selectAtlasFrame } from '../../sprite.js';
import { nineSlicePatches } from '../../nine-slice.js';
import type { UiRect } from '../../geometry.js';
import { loadUiIconSet, UI_ICON_NAMES, type UiIconSet } from '../../ui-icons.js';
import { loadKitSkin, type UiLoadedSkin, type UiLoadedSkinFamily } from '../skin/load.js';
import type { UiElement } from '../runtime/element.js';
import type { UiTone } from '../tokens.js';

export interface UiKitArt {
  readonly missingArt?: boolean;
  readonly pixel: PixelUi;
  readonly skin: UiLoadedSkin<'frame' | 'button' | 'book' | 'icon' | 'slot' | 'meter' | 'cursor' | 'feedback' | 'slider' | 'toggle' | 'selector' | 'equipment' | 'kit'>;
  readonly icons: UiIconSet;
}
export async function loadUiKitArt(options: { readonly families?: readonly (keyof UiKitArt['skin'])[]; readonly icons?: readonly (typeof UI_ICON_NAMES)[number][] } = {}): Promise<UiKitArt> {
  const [pixel, skin, icons] = await Promise.all([loadPixelUi(),
    loadKitSkin(options.families ?? ['frame', 'button', 'book', 'icon', 'slot', 'meter', 'cursor', 'feedback', 'slider', 'toggle', 'selector', 'equipment', 'kit']), loadUiIconSet(options.icons ?? UI_ICON_NAMES)]);
  const unloaded: UiKitArt['skin'] = { frame:{}, button:{}, book:{}, icon:{}, slot:{}, meter:{}, cursor:{}, feedback:{}, slider:{}, toggle:{}, selector:{}, equipment:{}, kit:{} };
  return { pixel, skin: { ...unloaded, ...skin }, icons };
}
/** Ties the denser copies to art that another bundle of the page loaded. Each bundle keeps its own list of them, so a desk that
 * is handed the game's art would otherwise draw the first, native drawing of every frame, field and button. The index of the packed
 * sheets holds these pages too, and a page asks for one index only. */
export function adoptUiKitArt(art: UiKitArt): UiKitArt {
  const pages = [art.pixel.font, art.pixel.headerFont, art.pixel.panel, ...Object.values(art.skin).flatMap(family => Object.values(family).map(({ asset }) => asset))];
  for (const { image, metadata } of pages) if (image instanceof HTMLImageElement) attachAtlasDetail(image, metadata.image, true);
  return art;
}
/** Surface inheritance is also used by text nested in layout-only containers. */
export function uiElementTone(element: UiElement): UiTone {
  for (let node: UiElement | null = element; node; node = node.parent) {
    if (typeof node.props['tone'] === 'string') return node.props['tone'] as UiTone;
  }
  return 'neutral';
}
/** The ground an element stands on: its nearest window's, unless a painted surface of its own comes first. */
export function uiElementGround(element: UiElement): UiGroundInks | null {
  for (let node: UiElement | null = element; node; node = node.parent) {
    if (typeof node.props['ground'] === 'string') return UI_GROUNDS[node.props['ground'] as UiGround];
    // On the glass of the editor a line to choose is of glass as well, so its words stay light.
    if (node.props['row']) return node.parent && uiElementGround(node.parent) === UI_GROUNDS.pane ? UI_GROUNDS.pane : null;
    if (node.props['buttonSurface'] || typeof node.props['tone'] === 'string') return null;
  }
  return null;
}
/** Whether this stands on the glass of the editor, where buttons, fields and lists are of glass too. */
export const uiOnPane = (element: UiElement): boolean => element.parent !== null && uiElementGround(element.parent) === UI_GROUNDS.pane;
/** The glass under words that cannot be pressed now. */
const OFF_PANE: UiGroundInks = { ...UI_GROUNDS.pane, text: UI_GROUNDS.pane.muted };
const groundContrasts = new Map<UiGroundInks, UiTextContrast>();
function groundContrast(ground: UiGroundInks): UiTextContrast {
  let contrast = groundContrasts.get(ground);
  if (!contrast) groundContrasts.set(ground, contrast = Object.freeze({ mode: ground.dark ? 'light' : 'dark', color: ground.text, ratio: uiContrastRatio(ground.face, ground.text) }));
  return contrast;
}
/** Text and symbols share the contrast of their nearest painted surface. */
export function uiElementTextContrast(element: UiElement): UiTextContrast {
  for (let node: UiElement | null = element; node; node = node.parent) {
    if (node.props['buttonSurface']) return resolveUiTextContrast(node.disabled ? 'muted' : uiElementTone(node), 'label', node.disabled ? 'button_disabled' : node.props['pressed'] ? 'button_pressed' : 'button_idle');
    if (typeof node.props['ground'] === 'string') return groundContrast(UI_GROUNDS[node.props['ground'] as UiGround]);
    if (node.props['row'] && uiOnPane(node)) return groundContrast(node.disabled ? OFF_PANE : UI_GROUNDS.pane);
    if (typeof node.props['tone'] === 'string') return resolveUiTextContrast(uiElementTone(node));
  }
  return resolveUiTextContrast('neutral');
}
const surfaceCache = new Map<string, HTMLCanvasElement | OffscreenCanvas>();
/** Enough for one full screen of frames at twice the native pixels. */
const SURFACE_PIXELS = 8_000_000;
const skinIds = new WeakMap<object, number>(); let nextSkinId = 0, cachedPixels = 0;
function skinCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas;
}
export function uiSkinFrame(entry: UiLoadedSkinFamily[string]) {
  const source = selectAtlasFrame(entry.asset.metadata, entry.entry.group, entry.entry.index);
  if (!source || !entry.entry.crop) return source;
  const [x, y, width, height] = entry.entry.crop;
  return { ...source, x: source.x + x, y: source.y + y, width, height };
}

interface SliceRun { readonly source: number; readonly from: number; readonly to: number; readonly length: number }
/** One axis of a frame whose motifs stay whole: as many as fit stand in the middle, and the plain first column of the
 * repeat fills what is left on both sides. */
function wholeRuns(start: number, size: number, before: number, after: number, length: number): SliceRun[] {
  const head = Math.min(before, Math.ceil(length / 2)), tail = Math.min(after, length - head), room = length - head - tail, motif = size - before - after;
  const count = Math.floor(room / motif), spare = room - count * motif, left = Math.floor(spare / 2), runs: SliceRun[] = [{ source: start, from: head, to: 0, length: head }];
  if (left > 0) runs.push({ source: start + before, from: 1, to: head, length: left });
  for (let index = 0; index < count; index++) runs.push({ source: start + before, from: motif, to: head + left + index * motif, length: motif });
  if (spare > left) runs.push({ source: start + before, from: 1, to: head + left + count * motif, length: spare - left });
  runs.push({ source: start + size - tail, from: tail, to: length - tail, length: tail });
  return runs.filter(run => run.length > 0);
}
/** Existing nine-slice geometry, with no second device-space rounding. */
export function paintUiSkin(context: CanvasRenderingContext2D, skin: UiLoadedSkinFamily, key: string, rect: UiRect, fill = true): void {
  if (rect.width <= 0 || rect.height <= 0) return;
  const entry = skin[key];
  if (!entry) throw new Error(`Unknown UI skin entry: ${key}`);
  const source = uiSkinFrame(entry);
  if (!source) throw new Error(`Missing UI skin frame: ${key}`);
  const slice = entry.entry.slice ?? (entry.entry.sizing === 'segmented' ? [Math.max(1, Math.floor(source.height / 3)), 0, Math.max(1, Math.floor(source.height / 3)), 0] as const : undefined);
  if (slice) {
    const draw = (target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, bounds: UiRect) => {
      if (entry.entry.whole) {
        const across = wholeRuns(source.x, source.width, slice[0], slice[2], bounds.width);
        for (const y of wholeRuns(source.y, source.height, slice[1], slice[3], bounds.height)) for (const x of across)
          drawArt(target, entry.asset.image, x.source, y.source, x.from, y.from, bounds.x + x.to, bounds.y + y.to, x.length, y.length);
        return;
      }
      for (const patch of nineSlicePatches(source, bounds, slice)) {
        const s = patch.source, d = patch.destination;
        if (!fill && s.x >= source.x + slice[0] && s.x < source.x + source.width - slice[2]
          && s.y >= source.y + slice[1] && s.y < source.y + source.height - slice[3]) continue;
        drawArt(target, entry.asset.image, s.x, s.y, s.width, s.height, d.x, d.y, d.width, d.height);
      }
    };
    // Assemble tiled source pixels before device scaling. Separate fractional-DPR
    // draw calls expose hairline seams between otherwise adjacent tile patches.
    let identity = skinIds.get(entry); if (identity === undefined) { identity = ++nextSkinId; skinIds.set(entry, identity); }
    const density = artSurfaceDensity(context, entry.asset.image);
    const cacheKey = `${identity}:${rect.width}:${rect.height}:${fill}${density === 1 ? '' : `:${density}:${artDetailVersion()}`}`;
    let canvas = surfaceCache.get(cacheKey);
    if (!canvas) {
      const created = skinCanvas(rect.width * density, rect.height * density);
      const target = created?.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (!created || !target) { draw(context, rect); return; }
      target.imageSmoothingEnabled = false; if (density > 1) target.scale(density, density); draw(target, { ...rect, x: 0, y: 0 }); canvas = created;
      const pixels = rect.width * rect.height * density * density;
      if (pixels <= SURFACE_PIXELS) {
        if (cachedPixels + pixels > SURFACE_PIXELS) { surfaceCache.clear(); cachedPixels = 0; }
        surfaceCache.set(cacheKey, canvas); cachedPixels += pixels;
      }
    }
    if (density === 1) context.drawImage(canvas, rect.x, rect.y);
    else context.drawImage(canvas, rect.x, rect.y, rect.width, rect.height);

  } else {
    const scale = Math.max(1, Math.floor(Math.min(rect.width / source.width, rect.height / source.height)));
    const width = source.width * scale, height = source.height * scale;
    drawArt(context, entry.asset.image, source.x, source.y, source.width, source.height,
      rect.x + Math.floor((rect.width - width) / 2), rect.y + Math.floor((rect.height - height) / 2), width, height);
  }
}

/** Visible failure state uses kit tokens and an existing licensed symbol. */
export function paintUiMissingArt(context: CanvasRenderingContext2D, rect: UiRect, art: UiKitArt): void {
  context.fillStyle = UI_TONE_FACES.muted.frame.face; context.fillRect(rect.x, rect.y, rect.width, rect.height);
  context.strokeStyle = resolveUiTextContrast('muted').color; context.lineWidth = 1;
  context.strokeRect(rect.x + 0.5, rect.y + 0.5, Math.max(0, rect.width - 1), Math.max(0, rect.height - 1));
  if (rect.width >= 16 && rect.height >= 16) context.drawImage(art.icons.box.image, rect.x + Math.floor((rect.width - 16) / 2), rect.y + Math.floor((rect.height - 16) / 2), 16, 16);
}
