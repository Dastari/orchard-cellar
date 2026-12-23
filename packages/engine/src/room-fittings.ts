import { registerArtDetail, type LoadedAsset } from '@orchard/ui';
import type { ArtStyle } from '@orchard/sim/art-styles';
import { roomCircle, ROOM_FITTING_DEPTH, ROOM_FITTING_HEIGHT, type RoomFitting, type RoomPlanRoom } from '@orchard/sim/room-plan';
import { artStyleMap } from './art-styles.js';
import { hash, mod, noise, ROOM_RAMPS, tone, type Colour } from './room-plan-patterns.js';
import { markCanvasRevision } from './webgl/hooks.js';

/**
 * Furniture that follows the wall of a round room (wiki: Roadmap/Mage Tower): book cases, low cases and benches. On the far
 * half the front is seen, on the near half only the top. Ported from the drawing program of the approved pictures.
 */
const ramp = (text: string): readonly Colour[] => text.split(' ').map(hex => Number.parseInt(hex, 16));
const { walnut, brass, teal, violet, slate, crimson, bone } = ROOM_RAMPS;
const DARK = ramp('190e1c 2a1726 3f2531'), GOLD = ramp('5a1a1c 9c3812 d9690c f99c1c ffcb3a ffec86 fffbe0'), CORK = ramp('4a1e22 7d3a2b ab5c38 d5874e f2b273 ffd9a0'), GLASS = ramp('1c4458 2f6f80 4f9ea6 86ccc8 c4efe6 ffffff');
const LEATHER = ramp('33121f 5b2024 8a3a29 b85d35 df8b4b f7bd78'), TOPAZ = ramp('5c2410 9a4a0c d97d0a fbb01e ffd84f fff2a0 ffffff'), BLUE = ramp('1c1a52 26369a 2459d0 1c8cf0 3fc0ff 9be9ff f0fdff');
const SPINES = [crimson, ramp('16204e 214488 2b70bf 4a9fe2 8fd2fa'), teal, LEATHER, ramp('2a1448 4a2678 7341a4 a068cc d0a0ec'), ramp('33171c 63301f 965022 c57a2b e6a745 f9d67c fff5cf'),
  ramp('0c3b40 13624b 1f8f48 3cb64a 86dc58'), LEATHER, slate, ramp('3a1322 6b2428 9c3a2c c4573a e07f55 f5b083'), walnut];
const DRINKS = [ramp('0b3a58 0f6f92 1cb0c8 5ee6e4 b4fff4 ffffff'), ramp('24380c 45660f 72991a a8cf2c d9f25c faffbe'), crimson, violet, TOPAZ, ramp('0b2f3f 0e5550 12895a 2cc06a 7be88a d6ffc4 ffffff')];
const LYING = [teal, crimson, TOPAZ, violet, BLUE, bone];

/** Rows of books, or of bottles among them. `u` runs along the front, `v` up, `n` turns it to the light. */
function shelves(height: number, seed: number, bottles: number): (u: number, v: number, n: number) => Colour {
  const row = bottles > 0 ? 8.8 : 8.6, bay = bottles > 0 ? 19 : 22, foot = 3, crown = 3;
  return (u, v, n) => {
    const s = n * .12, U = u + bay * 40 + bay / 2, a = mod(U, bay), b = Math.floor(U / bay);
    if (v > height - crown) return tone(walnut, (v > height - .6 ? .9 : v > height - 1.2 ? .62 : v > height - crown + .5 ? .5 : .12) + s);
    if (v < foot) return tone(walnut, (v < .5 ? .1 : v > foot - .6 ? .74 : .42) + s);
    if (a < 2) return a > .4 && a < 1.6 && mod(v, row) < 1 ? tone(brass, .6 + s) : tone(walnut, (a < .5 ? .12 : a < 1.1 ? .72 : a < 1.6 ? .5 : .2) + s);
    const w = v - foot, r = Math.floor(w / row), q = mod(w, row), id = r * 31 + b * 7;
    if (q < 1.2) return tone(walnut, (q > .7 ? .84 : .46) + s);
    const up = q - 1.2, room = row - 1.2;
    if (hash(b, r, seed + 60) < bottles) {
      const i = Math.floor((a - 2) / 4), c = a - 2 - i * 4, k = hash(i, id, seed);
      if (k < .14 || c > 3.4) return tone(DARK, .5);
      const tall = 3.4 + k * 1.6;
      if (up < tall) return tone(DRINKS[Math.floor(k * 41) % 6]!, (c < 1 ? .8 : c < 2.4 ? .55 : .3) + s);
      return up < tall + 1.4 && c > 1 && c < 2.4 ? tone(up > tall + .7 ? CORK : GLASS, .7) : tone(DARK, .5);
    }
    for (let x = 2, i = 0; x < bay && i < 20; i++) {
      const k = hash(i, id, seed + 1), wide = 1.5 + Math.floor(k * 3) * .5;
      if (a < x + wide) {
        const t = hash(i, id, seed + 2), tall = room - .8 - Math.floor(t * 4) * .5, c = a - x;
        if (hash(i, id, seed + 3) > .93) return tone(DARK, .5);
        if (up > tall) return tone(DARK, up > tall + 1 ? .2 : .6);
        if (wide > 1.6 && t > .55 && (Math.abs(up - tall * .72) < .3 || Math.abs(up - tall * .25) < .3)) return tone(GOLD, .66);
        return tone(SPINES[Math.floor(hash(i, id, seed + 4) * SPINES.length)]!, (c < .5 ? .72 : c < wide - .5 ? .52 : .3) + s);
      }
      x += wide;
    }
    return tone(DARK, .4);
  };
}
const caseTop = (u: number, d: number): Colour => tone(walnut, d < .6 ? .92 : mod(d, 4) < .5 ? .34 : .66 - (noise(u * .2, d, 4) > .7 ? .12 : 0));
/** Top of a low case, with books and scrolls lying on it. */
const lowTop = (seed: number) => (u: number, d: number): Colour => {
  if (d < .5) return tone(walnut, .08);
  if (d < 1.2) return tone(walnut, .95);
  if (d > 8) return tone(walnut, .3);
  const k = Math.floor(u / 11), q = mod(u, 11), z = hash(k, seed);
  if (z > .4 && q > 1.5 && q < 8.5 && d > 2.4 && d < 6.8) {
    const cover = LYING[Math.floor(hash(k, seed, 2) * 6)]!;
    if (q < 2 || q > 8 || d < 2.9 || d > 6.3) return tone(cover, .08);
    if (z > .75 && Math.abs(q - 5) < .3) return tone(cover, .1);
    return q < 3 ? tone(brass, .7) : tone(cover, d < 4 ? .72 : .5);
  }
  return tone(walnut, .74 - (noise(u * .2, d, 4) > .7 ? .1 : 0) - (mod(u, 24) < .5 ? .4 : 0));
};
const cushion = (cloth: readonly Colour[]) => (u: number, d: number): Colour => tone(cloth, d < .5 ? .1 : d < 1.2 ? .74 : mod(u, 14) < .6 ? .16 : d > 8 ? .3 : .5);
/** Plain panels, for the front of a low piece. */
const panels = (height: number) => (u: number, v: number, n: number): Colour => {
  const q = mod(u + 330, 11), s = n * .12;
  if (v > height - 1) return tone(walnut, .84 + s);
  if (v < .8) return tone(walnut, .1);
  return tone(walnut, (q < .5 ? .14 : q > 2 && q < 9 && v > 2 && v < height - 2.4 ? .4 : .58) + s);
};
function looks({ look, seed }: RoomFitting, height: number) {
  if (look === 'bookcase') return { front: shelves(height, seed, 0), top: caseTop };
  if (look === 'bottle_case') return { front: shelves(height, seed, 1), top: caseTop };
  return { front: panels(height), top: look === 'low_case' ? lowTop(seed) : cushion(look === 'window_seat' ? teal : violet) };
}

const TAU = Math.PI * 2, RADIANS = Math.PI / 180, QUARTER = Math.PI / 2, SHADE = 3;
export const FITTING_SHADOW = -1;
/** Colour of a fitting at a point from the middle of the room, `FITTING_SHADOW` for the shadow at its foot, or null. */
type Paint = (dx: number, dy: number) => Colour | typeof FITTING_SHADOW | null;
/** `far` is the half with a front, which people stand before; the other half stands before them. */
export function fittingPaint(radius: number, fitting: RoomFitting, far: boolean, from = fitting.from * RADIANS, to = fitting.to * RADIANS): Paint {
  const height = fitting.height ?? ROOM_FITTING_HEIGHT[fitting.look], r1 = far ? radius : radius - .5, r0 = radius - ROOM_FITTING_DEPTH[fitting.look], { front, top } = looks(fitting, height);
  const ends = ([[fitting.from * RADIANS, -1], [fitting.to * RADIANS, 1]] as const).filter(([angle, side]) => angle >= from && angle <= to && Math.sin(angle) * side > .05 && (Math.cos(angle) >= 0) === far);
  const inside = (angle: number) => angle >= from && angle <= to && (Math.abs(mod(angle + Math.PI, TAU) - Math.PI) <= QUARTER) === far;
  return (dx, dy) => {
    if (far && Math.abs(dx) < r0) {
      const edge = -Math.sqrt(r0 * r0 - dx * dx), v = edge - dy, angle = Math.atan2(dx, -edge);
      if (inside(angle)) {
        if (v >= 0 && v < height) return front(angle * r0, v, -Math.sin(angle));
        if (v < 0 && v > -SHADE && Math.hypot(dx, dy) < r0) return FITTING_SHADOW;
      }
    }
    if (far) for (const [angle] of ends) {
      const a = Math.sin(angle) * r0, b = Math.sin(angle) * r1;
      if (dx < Math.min(a, b) || dx > Math.max(a, b)) continue;
      const deep = dx / Math.sin(angle), v = -Math.cos(angle) * deep - dy;
      if (v >= 0 && v < height) return tone(walnut, deep - r0 < .6 || v > height - 1 ? .8 : .42);
    }
    const y = dy + height, distance = Math.hypot(dx, y), plain = Math.atan2(dx, -y), angle = plain < from && plain + TAU <= to ? plain + TAU : plain;
    return distance >= r0 && distance <= r1 && inside(angle) ? top(angle * r1, distance - r0) : null;
  };
}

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
