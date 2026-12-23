import { registerArtDetail, type LoadedAsset } from '@orchard/ui';
import type { ArtStyle } from '@orchard/sim/art-styles';
import { roomCircle, ROOM_FITTING_HEIGHT, type RoomFitting, type RoomPlanRoom } from '@orchard/sim/room-plan';
import { artStyleMap } from './art-styles.js';
import { FITTING_SHADOW, fittingPaint } from './room-fitting-paint.js';
import { markCanvasRevision } from './webgl/hooks.js';

/** The near halves of the fittings of a round room, as pictures that stand before people (wiki: Roadmap/Mage Tower). */
const RADIANS = Math.PI / 180;
const DENSITY = 2;
interface Piece { readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly pixels: Uint32Array }
/** The near half in pieces, painted at two pixels for one native pixel; 0 is empty. Native box, from the middle of the room. */
function nearPiece(radius: number, fitting: RoomFitting, from: number, to: number): Piece | null {
  const paint = fittingPaint(radius, fitting, false, from, to), edge = Math.ceil(radius) + 1, size = edge * 2 * DENSITY, all = new Uint32Array(size * size);
  let x0 = size, y0 = size, x1 = 0, y1 = 0;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const colour = paint((i + .5) / DENSITY - edge, (j + .5) / DENSITY - edge);
    if (colour === null || colour === FITTING_SHADOW) continue;
    all[j * size + i] = colour; x0 = Math.min(x0, i); y0 = Math.min(y0, j); x1 = Math.max(x1, i); y1 = Math.max(y1, j);
  }
  if (x1 < x0) return null;
  const left = Math.floor(x0 / DENSITY), top = Math.floor(y0 / DENSITY), width = Math.floor(x1 / DENSITY) + 1 - left, height = Math.floor(y1 / DENSITY) + 1 - top, pixels = new Uint32Array(width * height * 4);
  for (let j = 0; j < height * DENSITY; j++) pixels.set(all.subarray((top * DENSITY + j) * size + left * DENSITY, (top * DENSITY + j) * size + (left + width) * DENSITY), j * width * DENSITY);
  return { left: left - edge, top: top - edge, width, height, pixels };
}
function canvasOf(pixels: Uint32Array, width: number, height: number, style: ArtStyle): HTMLCanvasElement {
  const canvas = document.createElement('canvas'), map = artStyleMap(style);
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('No canvas for a fitting');
  const image = context.createImageData(width, height);
  pixels.forEach((colour, index) => {
    if (colour === 0) return;
    const shown = map(colour), at = index * 4;
    image.data[at] = shown >> 16; image.data[at + 1] = shown >> 8 & 255; image.data[at + 2] = shown & 255; image.data[at + 3] = 255;
  });
  context.putImageData(image, 0, 0);
  markCanvasRevision(canvas);
  return canvas;
}
/** One of each four painted pixels, where two or more are filled. */
function native({ width, height, pixels }: Piece): Uint32Array {
  const out = new Uint32Array(width * height), wide = width * DENSITY;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = y * DENSITY * wide + x * DENSITY, filled = [pixels[at]!, pixels[at + 1]!, pixels[at + wide]!, pixels[at + wide + 1]!].filter(colour => colour !== 0);
    if (filled.length >= 2) out[y * width + x] = filled.reduce((best, colour) => filled.filter(other => other === colour).length > filled.filter(other => other === best).length ? colour : best);
  }
  return out;
}
export interface NearFitting { readonly asset: LoadedAsset; /** Where the picture hangs in the room, and its foot line. */ readonly x: number; readonly y: number; readonly foot: number }
const pieces = new WeakMap<RoomPlanRoom, readonly NearFitting[]>();
/** Each piece takes one light, so a long bench is cut into stretches of this many degrees. */
const STRETCH = 30;
/** The near halves of a room's fittings, which hide the feet of whoever stands behind them. */
export function nearFittings(room: RoomPlanRoom): readonly NearFitting[] {
  let known = pieces.get(room);
  if (known !== undefined) return known;
  const circle = roomCircle(room), list: NearFitting[] = [], style = room.style ?? 'tower';
  if (circle !== undefined) for (const fitting of room.fittings ?? []) for (let from = fitting.from; from < fitting.to; from += STRETCH) {
    const piece = nearPiece(circle[2], fitting, from * RADIANS, Math.min(fitting.to, from + STRETCH) * RADIANS);
    if (piece === null) continue;
    const { left, top, width, height } = piece, image = canvasOf(native(piece), width, height, style), frame = { x: 0, y: 0, width, height, durationTicks: 1 };
    registerArtDetail(image, { [DENSITY]: [{ y: 0, height, bytes: width * height * 16, load: () => Promise.resolve(canvasOf(piece.pixels, width * DENSITY, height * DENSITY, style)) }] });
    const x = Math.round(circle[0] + left + width / 2), y = circle[1] + top + height;
    list.push({ x, y, foot: y + (fitting.height ?? ROOM_FITTING_HEIGHT[fitting.look]), asset: { assetId: -1, name: 'room_fitting', image, anchor: [x - circle[0] - left, height], collision: [], tags: [], atlasRevision: -1,
      placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false }, metadata: { image: '', animations: { base: [frame] }, animationMeta: {}, variants: {}, states: {} } } });
  }
  pieces.set(room, known = list);
  return known;
}
