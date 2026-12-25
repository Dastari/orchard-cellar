import { atlasFrames, deriveArtDetail, type AtlasFrame, type LoadedAsset } from '@orchard/ui';
import { isArtStyle, type ArtStyle } from '@orchard/sim/art-styles';
import { artStyleMap, shines, type StyleMap } from './art-styles.js';
import { isLoadingArt } from './lazy-art.js';
import type { Silhouette } from './person-cover.js';
import { markCanvasRevision } from './webgl/hooks.js';

/**
 * One drawing, dressed for its place: turned into another style of the set, and bent along the wall of a round room. Both
 * work on the pixels of a frame, on the native ones and on the denser copy alike, so no style needs drawings of its own.
 */
export interface Bend {
  readonly radius: number;
  /** Where the middle of the picture hangs, from the middle of the room. */
  readonly offset: number;
  /** Middle of the room, down the page. Only its place between two pixels matters. */
  readonly middleY: number;
  /** What stands before the wall there, from the middle of the room: the picture is not seen behind it. */
  readonly behind?: { readonly key: string; readonly hides: (dx: number, dy: number) => boolean };
}
export interface Pixels { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }

/** The rows where the floor begins below the wall, as the room painter draws them: whole pixels of that density. */
const footRow = ({ radius, middleY }: Bend, dx: number, density: number): number =>
  Math.ceil((middleY - Math.sqrt(Math.max(0, radius * radius - dx * dx))) * density - .5) / density;
/** Native box of a bent picture round the point it hangs from. */
export function bentBox(bend: Bend, width: number, height: number): { readonly left: number; readonly top: number; readonly width: number; readonly height: number } {
  const { radius, offset } = bend, along = Math.asin(Math.max(-1, Math.min(1, offset / radius))) * radius, limit = Math.PI / 2 * radius;
  const at = (u: number) => Math.sin(Math.max(-limit, Math.min(limit, u)) / radius) * radius;
  const x0 = at(along - width / 2), x1 = at(along + width / 2), home = footRow(bend, offset, 1);
  const feet = [x0, x1, offset, ...(x0 < 0 && x1 > 0 ? [0] : [])].map(dx => footRow(bend, dx, 1) - home);
  const left = Math.floor(x0 - offset) - 1, top = Math.floor(Math.min(...feet) - height) - 1;
  return { left, top, width: Math.ceil(x1 - offset) + 1 - left, height: Math.ceil(Math.max(...feet)) + 1 - top };
}
/** Bends a picture that is `density` times as fine as native. Its foot follows the wall, and it turns to or from the light with it.
 * `map` changes the colours before the wall shades them: a style knows only the colours of the set itself. */
export function bendPixels({ width, height, data }: Pixels, bend: Bend, density: number, map?: StyleMap): Pixels {
  const box = bentBox(bend, width / density, height / density), out = { width: box.width * density, height: box.height * density };
  const bent = new Uint8ClampedArray(out.width * out.height * 4), { radius, offset } = bend, along = Math.asin(Math.max(-1, Math.min(1, offset / radius))) * radius, home = footRow(bend, offset, 1);
  for (let i = 0; i < out.width; i++) {
    const dx = offset + box.left + (i + .5) / density;
    if (Math.abs(dx) >= radius) continue;
    const from = Math.floor((Math.asin(dx / radius) * radius - along) * density + width / 2);
    if (from < 0 || from >= width) continue;
    const foot = Math.round((footRow(bend, dx, density) - home - box.top) * density), bright = 1 - dx / radius * .16;
    for (let row = 0; row < height; row++) {
      const j = foot - height + row, at = (j * out.width + i) * 4, source = (row * width + from) * 4;
      if (j < 0 || j >= out.height || data[source + 3] === 0) continue;
      if (bend.behind?.hides(dx, home + box.top + (j + .5) / density - bend.middleY) === true) continue;
      const own = data[source]! << 16 | data[source + 1]! << 8 | data[source + 2]!, lit = shines(own) ? 1 : bright, colour = map === undefined || data[source + 3] !== 255 ? own : map(own);
      bent[at] = (colour >> 16) * lit; bent[at + 1] = (colour >> 8 & 255) * lit; bent[at + 2] = (colour & 255) * lit;
      bent[at + 3] = data[source + 3]!;
    }
  }
  return { ...out, data: bent };
}
/** Changes the colours in place. Shadows keep their own. */
export function stylePixels({ data }: Pixels, map: StyleMap): void {
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] === 255) {
    const colour = map(data[at]! << 16 | data[at + 1]! << 8 | data[at + 2]!);
    data[at] = colour >> 16; data[at + 1] = colour >> 8 & 255; data[at + 2] = colour & 255;
  }
}
/** Row, first pixel and length of every run that shines by itself. */
export function shiningSpans({ width, height, data }: Pixels): readonly number[] {
  const spans: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let end = x;
    while (end < width && data[(y * width + end) * 4 + 3] === 255 && shines(data[(y * width + end) * 4]! << 16 | data[(y * width + end) * 4 + 1]! << 8 | data[(y * width + end) * 4 + 2]!)) end++;
    if (end > x) { spans.push(y, x, end - x); x = end; }
  }
  return spans;
}

/** A bent picture ends at its `foot`, the row it is anchored by. `tall` is the room above that row: a wall hides what is taller. */
interface Dress { readonly style: ArtStyle; readonly bend?: Bend; readonly foot: number; readonly tall?: number }
export function dress({ width, height, data: whole }: Pixels, { style, bend, foot, tall }: Dress, density: number): { readonly pixels: Pixels; readonly spans: readonly number[] } {
  const over = tall === undefined ? 0 : Math.max(0, (foot - tall) * density) * width * 4, data = over === 0 ? whole : whole.slice().fill(0, 0, over);
  // Which pixels shine is asked before the colours change.
  // An ImageData has no fields of its own, so it is taken apart by name.
  const map = style === 'tower' ? undefined : artStyleMap(style), flat = { width, height: Math.min(height, foot * density), data };
  if (bend !== undefined) return { pixels: bendPixels(flat, bend, density, map), spans: density === 1 ? shiningSpans(bendPixels(flat, bend, 1)) : [] };
  const pixels = { width, height, data }, spans = density === 1 ? shiningSpans(pixels) : [];
  if (map !== undefined) stylePixels(pixels, map);
  return { pixels, spans };
}
function read(image: CanvasImageSource, x: number, y: number, width: number, height: number): Pixels {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('No canvas to dress a picture on');
  context.drawImage(image, x, y, width, height, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);
  canvas.width = canvas.height = 0;
  return pixels;
}
function canvasOf({ width, height, data }: Pixels): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('No canvas to dress a picture on');
  context.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  markCanvasRevision(canvas);
  return canvas;
}
/** Apples have the colours of a flame and do not burn: a piece whose drawing names no colour that shines stays dark in every style. */
export const ownLight = ({ emissiveFrames }: Pick<LoadedAsset, 'emissiveFrames'>, spans: readonly number[]): readonly number[] => emissiveFrames === undefined ? [] : spans;
function dressFrame(asset: LoadedAsset, frame: AtlasFrame, how: Dress): LoadedAsset {
  const { pixels, spans } = dress(read(asset.image, frame.x, frame.y, frame.width, frame.height), how, 1), image = canvasOf(pixels), { width, height } = pixels;
  deriveArtDetail(image, asset.image, frame, (page, rect) =>
    canvasOf(dress(read(page, rect.x, rect.y, rect.width, rect.height), how, rect.width / frame.width).pixels), { width, height });
  const box = how.bend === undefined ? undefined : bentBox(how.bend, frame.width, Math.min(frame.height, how.foot)), rest: { -readonly [Key in keyof LoadedAsset]: LoadedAsset[Key] } = { ...asset };
  delete rest.bakedShadow;
  // A bent picture hangs by the point under its middle.
  return { ...rest, image, anchor: box === undefined ? asset.anchor : [-box.left, -box.top], emissiveFrames: { base: [ownLight(asset, spans)] },
    metadata: { ...asset.metadata, animations: { base: [{ ...frame, x: 0, y: 0, width, height }] }, variants: {}, states: {} } };
}

const dressed = new WeakMap<LoadedAsset, Map<string, readonly LoadedAsset[]>>();
/** The frames of an animation, each a picture of its own whose only frame is `base`. The asset itself when nothing has to change. `room` is how much wall there is above the point it hangs from. */
export function dressedArt(asset: LoadedAsset, animation: string, style: ArtStyle = 'tower', bend?: Bend, room = Infinity): readonly LoadedAsset[] | null {
  const foot = asset.anchor[1], cut = room < foot;
  if (isLoadingArt(asset) || (style === 'tower' && bend === undefined && !cut)) return null;
  const key = `${animation}:${style}${bend === undefined ? '' : `:${bend.radius}:${bend.offset}:${bend.middleY % 1}:${bend.behind?.key ?? ''}`}${cut ? `:${room}` : ''}`;
  let known = dressed.get(asset);
  if (known === undefined) dressed.set(asset, known = new Map());
  let frames = known.get(key);
  if (frames === undefined) known.set(key, frames = atlasFrames(asset.metadata, animation).map(frame => dressFrame(asset, frame, { style, foot, ...(cut ? { tall: room } : {}), ...(bend === undefined ? {} : { bend: { ...bend, middleY: bend.middleY % 1 } }) })));
  return frames;
}

const silhouettes = new WeakMap<LoadedAsset, Silhouette>();
/** What to draw of a placed piece at a moment, for the style its row says, if any: moving parts keep the pace of the drawing. */
export function placedPicture(asset: LoadedAsset, animation: string, style: unknown, now: number): { readonly asset: LoadedAsset; readonly animation: string; readonly frame: number } {
  const frame = Math.floor(now / 1000 * (asset.metadata.animationMeta?.[animation]?.fps ?? 8));
  const frames = isArtStyle(style) ? dressedArt(asset, animation, style) : null;
  return frames === null || frames.length === 0 ? { asset, animation, frame } : { asset: frames[frame % frames.length]!, animation: 'base', frame: 0 };
}
/** The outline of a standing picture, from its first frame. What only sways or idles has no `base`. */
export function silhouette(asset: LoadedAsset): Silhouette | null {
  if (isLoadingArt(asset)) return null;
  let known = silhouettes.get(asset);
  if (known === undefined) {
    const first = atlasFrames(asset.metadata, 'base')[0] ?? Object.values(asset.metadata.animations)[0]?.[0];
    if (first === undefined) return null;
    const { x, y, width, height } = first, { data } = read(asset.image, x, y, width, height), solid = new Uint8Array(width * height);
    for (let at = 0; at < solid.length; at++) solid[at] = data[at * 4 + 3] === 255 ? 1 : 0;
    silhouettes.set(asset, known = { width, height, anchor: [asset.anchor[0], asset.anchor[1]], solid });
  }
  return known;
}
