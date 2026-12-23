import { spellChance, type SpellRamp } from './spell-effects.js';
import { markCanvasRevision } from './webgl/hooks.js';
import { markCanvasDensity } from './world-detail.js';

/**
 * The door of light. Its skin is worked out pixel by pixel into one small canvas per door, because what makes it look
 * deep cannot be cut into finished frames: the far land slides behind the opening as you walk past, the walls of the
 * throat run inwards, and the skin ripples where somebody has just gone through. One door is about 14,000 pixels at two
 * pixels per native one and is painted thirty times a second; everything else about it follows from its life and the time.
 *
 * Times are authority ticks (20 a second). Lengths are native world pixels, measured from the middle of the foot.
 */
export const TRAVEL_RAMP: SpellRamp = ['#0f3a44', '#1f6f74', '#3fb3a8', '#7ff0d8', '#c9fff0', '#ffffff'];
/** From the first spark until the door can be walked through. */
export const PORTAL_OPENING_TICKS = 26;
/** This long before its end the door begins to say so. */
export const PORTAL_WARNING_TICKS = 100;
/** The last moments: it shuts to a line and the line to a spark. Then only traces are left. */
export const PORTAL_CLOSING_TICKS = 14;
export const PORTAL_AFTER_TICKS = 46;
/** Half the width and half the height of the opening, and the height of its middle. */
export const PORTAL_RX = 14, PORTAL_RY = 22, PORTAL_MIDDLE = 25;
const WIDTH = 60, HEIGHT = 72, FOOT_X = 30, FOOT_Y = 62;
export const PORTAL_SIZE = { width: WIDTH, height: HEIGHT, footX: FOOT_X, footY: FOOT_Y } as const;

/** A picture of the far land, one pixel for each native one there. (x, y) lies in the middle of the door. */
export interface PortalPicture { readonly width: number; readonly height: number; readonly x: number; readonly y: number; readonly data: Uint8ClampedArray }
export interface PortalView {
  readonly id: number;
  tick: number;
  /** The caster began to draw the sign, and the door tore open. */
  begun: number;
  opened: number;
  closes: number;
  /** Where the viewer stands: -1 far to the left of the door, 1 far to the right; and above or below it. */
  lookX: number;
  lookY: number;
  /** Ticks at which somebody went through. */
  readonly ripples: number[];
  picture: PortalPicture | undefined;
  /** The light over there, 0..1 for each colour. */
  readonly far: [number, number, number];
  /** Reduced motion: it stands still and says the same. */
  calm: boolean;
}
export const createPortalView = (id: number): PortalView => ({ id, tick: 0, begun: 0, opened: 0, closes: 0, lookX: 0, lookY: 0, ripples: [], picture: undefined, far: [1, 1, 1], calm: false });

const clamp = (v: number, low = 0, high = 1): number => v < low ? low : v > high ? high : v;
const ease = (v: number): number => { const t = clamp(v); return t * t * (3 - 2 * t); };
const out = (v: number): number => 1 - (1 - clamp(v)) ** 3;
/** The beats of the warning, in ticks before the end. They come faster and faster. */
export const PORTAL_BEATS: readonly number[] = [100, 76, 56, 40, 28, 20];

export interface PortalShape {
  /** The part of the full width and height. */ wide: number; tall: number;
  /** 0 smooth, 1 torn like a rip in cloth. */ torn: number;
  /** 0 it is only light, 1 the far land is clear. */ clear: number;
  /** 1 while it stands; above it flares. */ glow: number;
  /** 0..1 within a beat of the warning. */ beat: number;
}
const shape: PortalShape = { wide: 0, tall: 0, torn: 0, clear: 0, glow: 0, beat: 0 };
/** The form of the door at that moment. The answer is reused by the next call. */
export function portalShape(age: number, left: number, calm = false): PortalShape {
  shape.wide = shape.tall = shape.clear = shape.glow = 1; shape.torn = shape.beat = 0;
  if (age < 0 || left <= 0) { shape.wide = shape.tall = shape.clear = shape.glow = 0; return shape; }
  if (age < PORTAL_OPENING_TICKS) {
    // A spark, a rip that runs up and down, a held breath, and then it is thrown open.
    const rip = out((age - 3) / 7), t = age - 12, spring = t <= 0 ? 0 : calm ? ease(t / 10) : 1 - Math.exp(-t * .34) * Math.cos(t * .62);
    shape.tall = Math.max(.05, rip) * (1 - .1 * Math.max(0, spring - 1)); shape.wide = .05 + .05 * rip + .9 * spring; shape.torn = 1 - ease((age - 12) / 10); shape.clear = ease((age - 13) / 9);
    shape.glow = age < 3 ? .3 + age * .2 : age < 12 ? 1 : 1 + 1.1 * Math.exp(-(t) * .22);
  }
  if (left < PORTAL_WARNING_TICKS) {
    let beat = 0; for (const at of PORTAL_BEATS) { const since = at - left; if (since >= 0 && since < 9) beat = Math.max(beat, Math.sin(Math.PI * clamp(since / 9) ** .6)); }
    const tired = 1 - left / PORTAL_WARNING_TICKS; shape.beat = beat;
    shape.wide = 1 - .16 * tired - (calm ? 0 : .13 * beat); shape.tall = 1 - .05 * tired - (calm ? 0 : .03 * beat); shape.torn = .12 + .4 * tired; shape.clear = 1 - .25 * tired; shape.glow = 1 - .25 * tired - .3 * beat;
  }
  if (left < PORTAL_CLOSING_TICKS) {
    const t = PORTAL_CLOSING_TICKS - left, shut = ease(t / 7), fall = ease((t - 6) / 7);
    shape.wide = .84 * (1 - shut) + .07; shape.tall = .95 * (1 - fall) + .03; shape.torn = .5 + .5 * shut; shape.clear = .75 * (1 - shut); shape.glow = 1 + .9 * shut; shape.beat = 0;
  }
  return shape;
}

// ---- chance in polar form: 256 steps round the door, 64 in time or depth, both without a seam ------------------------
const AROUND = 256, DEEP = 64;
const grain = (() => {
  const table = new Float32Array(AROUND * DEEP);
  for (const [cols, rows, weight, seed] of [[16, 8, .6, 3], [32, 16, .28, 5], [64, 32, .12, 7]] as const)
    for (let y = 0; y < DEEP; y += 1) for (let x = 0; x < AROUND; x += 1) {
      const u = x / AROUND * cols, v = y / DEEP * rows, i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j), at = (p: number, q: number): number => spellChance((i + p) % cols, (j + q) % rows, seed);
      table[y * AROUND + x]! += weight * ((at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b);
    }
  return table;
})();
const at = (round: number, deep: number): number => grain[(deep & DEEP - 1) * AROUND + (round & AROUND - 1)]!;

const abgr = (hex: string): number => { const v = parseInt(hex.slice(1), 16); return (0xff000000 | (v & 255) << 16 | v & 0xff00 | v >> 16) >>> 0; };
const LIGHT = Uint32Array.from(TRAVEL_RAMP, abgr), ROCK = Uint32Array.from(['#0f0f1f', '#2f3558', '#5d6a90', '#7c8aae', '#c6d2e2'], abgr);
/** The dark end of the throat. */
const DEPTHS = Uint32Array.from(['#0a2430', '#0f3a44', '#1f6f74', '#3fb3a8', '#7ff0d8', '#c9fff0'], abgr);

// ---- the chips of rock that hold the rim -------------------------------------------------------------------------------
const CHIPS = 11;
interface Chip { readonly angle: number; readonly w: number; readonly h: number; readonly pixels: Uint32Array; readonly lieX: number; readonly lieY: number }
/** Chips are drawn at two pixels per native one, and every other pixel is taken where only one is wanted. */
const chips: readonly Chip[] = Array.from({ length: CHIPS }, (_, n) => {
  const angle = n / CHIPS * Math.PI * 2 + .2, w = 6 + Math.floor(spellChance(n, 3, 5) * 6), h = 6 + Math.floor(spellChance(n, 4, 5) * 5), W = w + 2, H = h + 2, pixels = new Uint32Array(W * H), lean = spellChance(n, 6) - .5;
  const solid = (p: number, q: number): boolean => Math.abs((p + .5 - w / 2) / (w / 2)) ** 1.7 + Math.abs((q + .5 - h / 2) / (h / 2)) ** 1.7 + (p + q) * lean * .06 < 1;
  for (let q = -1; q <= h; q += 1) for (let p = -1; p <= w; p += 1) {
    const inward = -(Math.cos(angle) * (p - w / 2) / w + Math.sin(angle) * (q - h / 2) / h), k = p / w + q / h;
    pixels[(q + 1) * W + p + 1] = !solid(p, q) ? solid(p - 1, q) || solid(p + 1, q) || solid(p, q - 1) || solid(p, q + 1) ? ROCK[0]! : 0 : inward > .24 ? LIGHT[3]! : k < .7 ? ROCK[4]! : k < 1.2 ? ROCK[3]! : k < 1.6 ? ROCK[2]! : ROCK[1]!;
  }
  const side = Math.cos(angle) < 0 ? -1 : 1;
  return { angle, w: W, h: H, pixels, lieX: side * (7 + spellChance(n, 9) * 15), lieY: -1.5 + spellChance(n, 10) * 7 };
});
/** Chips let go one after another while the door runs out, so that you can count what is left. */
export const portalChipFalls = (n: number): number => PORTAL_WARNING_TICKS - 6 - (n * 7 % CHIPS) * 7.4;

interface Sheet { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; image: ImageData; words: Uint32Array; density: 1 | 2; revision: number; shown: number;
  /** Prepared for this form of the door: the angle, the distance to the rim, and the distance in the throat. */ wide: number; tall: number; round: Uint8Array; edge: Float32Array }
function createSheet(width: number, height: number, density: 1 | 2): Sheet | null {
  const canvas = document.createElement('canvas'); canvas.width = width * density; canvas.height = height * density;
  const context = canvas.getContext('2d'); if (context === null) return null;
  if (density > 1) markCanvasDensity(canvas, density);
  const image = context.createImageData(canvas.width, canvas.height), size = canvas.width * canvas.height;
  return { canvas, context, image, words: new Uint32Array(image.data.buffer, image.data.byteOffset, size), density, revision: 0, shown: -1e9, wide: -1, tall: -1, round: new Uint8Array(size), edge: new Float32Array(size) };
}
function publish(sheet: Sheet): void { sheet.context.putImageData(sheet.image, 0, 0); sheet.revision += 1; markCanvasRevision(sheet.canvas, sheet.revision); }

/** Works out where each pixel lies in an oval of this form. Only needed again when the form has changed. */
function prepare(sheet: Sheet, wide: number, tall: number): void {
  if (sheet.wide === wide && sheet.tall === tall) return;
  sheet.wide = wide; sheet.tall = tall;
  const { density, round, edge } = sheet, W = WIDTH * density, H = HEIGHT * density, rx = Math.max(.7, PORTAL_RX * wide), ry = Math.max(.7, PORTAL_RY * tall);
  for (let j = 0, i = 0; j < H; j += 1) { const y = (j + .5) / density - FOOT_Y + PORTAL_MIDDLE; for (let k = 0; k < W; k += 1, i += 1) {
    const x = (k + .5) / density - FOOT_X, u = x / rx, v = y / ry, q = Math.sqrt(u * u + v * v), g = Math.sqrt(u * u / (rx * rx) + v * v / (ry * ry));
    edge[i] = g < 1e-4 ? -rx : (q - 1) * q / g; round[i] = Math.round((Math.atan2(v, u) / (Math.PI * 2) + 1) * AROUND) & 255;
  } }
}

/** How long a passing stays visible in the skin. */
const RIPPLE = 22;
function paintDoor(sheet: Sheet, view: PortalView): void {
  const { words, density, round, edge } = sheet, W = WIDTH * density, H = HEIGHT * density, age = view.tick - view.opened, left = view.closes - view.tick, form = portalShape(age, left, view.calm), { torn, clear, beat } = form, calm = view.calm, t = calm ? 0 : view.tick;
  const steady = age >= PORTAL_OPENING_TICKS && left >= PORTAL_WARNING_TICKS, step = steady ? 1 : 64;
  prepare(sheet, Math.round(form.wide * step) / step, Math.round(form.tall * step) / step);
  words.fill(0);
  if (form.tall > 0) {
    const wide = sheet.wide, tall = sheet.tall, breath = steady && !calm ? Math.sin(t * .11 + view.id) * .35 : 0, slim = PORTAL_RX * wide;
    // The far opening is a little smaller and lies behind the near one: it slides against it when the viewer walks.
    const throat = Math.min(3.2, slim * .3), shiftX = view.lookX * throat * .72, shiftY = view.lookY * throat * .4, ix = Math.max(.1, slim - 2.2 - throat), iy = Math.max(.1, PORTAL_RY * tall - 2.2 - throat), open = slim > 4.5;
    let push = 0, wave = 0; for (const tick of view.ripples) { const since = view.tick - tick; if (since >= 0 && since < RIPPLE) { const now = (1 - since / RIPPLE) ** 1.5; if (now > push) { push = now; wave = since; } } }
    const picture = view.picture, far = view.far, spin = t * 1.6, flow = t * .9, drift = calm ? 0 : Math.sin(t * .021 + view.id * 2) * 1.6, sway = calm ? 0 : Math.cos(t * .017) * 1.1, bright = 1 + push * .35;
    for (let j = 0, i = 0; j < H; j += 1) for (let k = 0; k < W; k += 1, i += 1) {
      const raw = edge[i]!; if (raw > 8) continue;
      const a = round[i]!, wobble = (at(a + spin * .4, flow * .5) - .5) * 1.5 + (torn > 0 ? (at(a * 3 + (view.tick >> 1) * 37, 11) - .5) * 5 * torn * Math.min(1, slim / 4) : 0), d = raw - breath - wobble - push * Math.sin(wave * .8) * .9;
      if (d > 0) {
        // Licks of light that lean with the turning of the rim.
        const lick = at(a + spin + d * 5, flow * 1.5 - d * 2.2), high = (lick - .5) * (16 + form.glow * 5 + push * 9) - beat * 2; if (d < .55) words[i] = LIGHT[3]!; else if (d < high) words[i] = LIGHT[d < high * .4 ? 3 : d < high * .75 ? 2 : 1]!;
        continue;
      }
      if (d > -.95 || !open) { words[i] = LIGHT[beat > .45 && d < -.4 ? 4 : 5]!; continue; }
      if (d > -1.7) { words[i] = LIGHT[at(a + spin * 1.3, flow) > .57 ? 5 : 4]!; continue; }
      if (d > -2.2) { words[i] = LIGHT[3]!; continue; }
      const x = (k + .5) / density - FOOT_X - shiftX, y = (j + .5) / density - FOOT_Y + PORTAL_MIDDLE - shiftY, u = x / ix, v = y / iy, q = Math.sqrt(u * u + v * v);
      if (q >= 1) {
        // The wall of the throat: streaks that wind and run away from you, darker the deeper they are.
        const deep = clamp((-2.2 - d) / (throat * 1.5)), n = at(a * 2 - deep * 26 + spin * .7, flow * 1.3 + deep * 9), lip = q < 1.075 && at(a + spin * .5, 40) > .42;
        words[i] = lip ? LIGHT[3]! : DEPTHS[clamp(Math.floor(3.4 - deep * 3 + (n - .5) * 5.4), 0, 5)]!; continue;
      }
      // What lies beyond. The skin bends it: large in the middle, drawn together near the rim, and it carries waves.
      const bend = 1.85 + q * q * .7, ring = Math.sin(q * 11 - (push > 0 ? wave * .9 : t * .16)), amp = (calm ? 0 : .55) + push * 6.5, w = ring * amp, glint = at(a + q * 46 - spin * .5, flow * .7 + q * 12);
      const mist = 1 - clear + push * .3; if (mist > .02 && at(a + spin, q * 30 + flow) < mist * 1.1 - .1) { words[i] = LIGHT[q + mist < .8 ? 5 : q < .8 ? 4 : 3]!; continue; }
      if (q > .5 && glint > .795 - push * .14) { words[i] = LIGHT[q > .82 ? 3 : 4]!; continue; }
      if (picture === undefined) { words[i] = DEPTHS[clamp(Math.floor(1 + (at(a + q * 60 - spin, flow + q * 20) - .3) * 6), 0, 4)]!; continue; }
      const sx = clamp(Math.floor(picture.x + x * bend * 1.12 + u * w + view.lookX * 7 + drift), 0, picture.width - 1), sy = clamp(Math.floor(picture.y + y * bend * 1.12 + v * w + view.lookY * 4 + sway), 0, picture.height - 1), s = (sy * picture.width + sx) * 4, { data } = picture;
      // Deeper in shade towards the rim, in two steps, so that the opening looks hollow.
      const shade = (q > .9 ? .62 : q > .76 ? .84 : 1) * bright, r = data[s]! * far[0] * shade, g = data[s + 1]! * far[1] * shade, b = data[s + 2]! * far[2] * shade;
      words[i] = (0xff000000 | (b > 255 ? 255 : b) << 16 | (g > 255 ? 255 : g) << 8 | (r > 255 ? 255 : r)) >>> 0;
    }
  }
  paintChips(sheet, view, form.wide, form.tall, beat, W, H);
}
function paintChips(sheet: Sheet, view: PortalView, wide: number, tall: number, beat: number, W: number, H: number): void {
  const { words, density } = sheet, age = view.tick - view.opened, left = view.closes - view.tick, t = view.calm ? 0 : view.tick;
  for (let n = 0; n < CHIPS; n += 1) {
    const chip = chips[n]!, bob = 2.6 + Math.sin(t * .16 + n * 2.3) * .9, a = chip.angle + Math.sin(t * .05 + n * 1.9) * .05, shiver = beat > 0 && !view.calm ? (spellChance(n, Math.floor(view.tick), 4) - .5) * 2.2 * beat : 0;
    const heldX = Math.cos(a) * (PORTAL_RX * wide + bob) + shiver, heldY = -PORTAL_MIDDLE + Math.sin(a) * (PORTAL_RY * tall + bob), falls = portalChipFalls(n);
    let x = heldX, y = heldY;
    // They leap out of the ground one after another when the rip opens ...
    const rise = clamp((age - 5 - n % 5 * 1.3) / 11); if (rise <= 0) continue;
    if (rise < 1) { const p = out(rise); x = chip.lieX + (heldX - chip.lieX) * p; y = chip.lieY + (heldY - chip.lieY) * p - Math.sin(p * Math.PI) * 9; }
    // ... and drop, hop once and lie there when it lets go of them.
    const since = falls - left; if (since > 0) {
      const drop = Math.max(1, Math.sqrt((chip.lieY + 60) * .9)), p = since / drop; const from = -PORTAL_MIDDLE + Math.sin(chip.angle) * (PORTAL_RY * .95 + 2.6), fromX = Math.cos(chip.angle) * (PORTAL_RX * .9 + 2.6), hop = (since - drop) / 6;
      x = fromX + (chip.lieX - fromX) * Math.min(1, p); y = p < 1 ? from + (chip.lieY - from) * p * p : chip.lieY - (hop < 1 ? Math.sin(hop * Math.PI) * 3 : 0);
    }
    const gone = clamp((-left - 14) / (PORTAL_AFTER_TICKS - 18)); if (gone >= 1) continue;
    const px = Math.round((x + FOOT_X) * density - chip.w * density / 4), py = Math.round((y + FOOT_Y) * density - chip.h * density / 4), jump = density === 2 ? 1 : 2, dull = since > 0;
    for (let q = 0, v = py; q < chip.h; q += jump, v += 1) for (let p = 0, u = px; p < chip.w; p += jump, u += 1) {
      let c = chip.pixels[q * chip.w + p]!; if (c === 0 || u < 0 || v < 0 || u >= W || v >= H || gone > 0 && spellChance(p + n * 9, q, 6) < gone) continue;
      if (dull && c === LIGHT[3]) c = since < 8 ? LIGHT[2]! : ROCK[2]!;
      words[v * W + u] = c;
    }
  }
}

// ---- the sign on the ground -------------------------------------------------------------------------------------------
const SIGN_W = 88, SIGN_H = 46, SIGN_X = 44, SIGN_Y = 23, REACH = 36;
export const PORTAL_SIGN = { width: SIGN_W, height: SIGN_H, x: SIGN_X, y: SIGN_Y } as const;
/** Twelve strokes round the foot. One goes out in every twelfth part of the time: the door carries its own clock. */
export const PORTAL_STROKES = 12;
export const portalStrokesLit = (view: Pick<PortalView, 'tick' | 'opened' | 'closes'>): number => { const life = view.closes - view.opened; return life <= 0 ? 0 : clamp(Math.ceil((view.closes - view.tick) / life * PORTAL_STROKES), 0, PORTAL_STROKES); };
function paintSign(sheet: Sheet, view: PortalView): void {
  const { words, density } = sheet, W = SIGN_W * density, H = SIGN_H * density, age = view.tick - view.opened, left = view.closes - view.tick, lit = age < 0 ? PORTAL_STROKES : portalStrokesLit(view), t = view.calm ? 0 : view.tick;
  words.fill(0);
  const drawn = clamp((view.tick - view.begun + 1) / Math.max(1, view.opened - view.begun)) + (left <= 0 ? 1 : 0), gone = clamp((-left - 6) / (PORTAL_AFTER_TICKS - 10)), pull = view.calm ? -1 : 1 - (t * .02 + .3) % 1, form = portalShape(age, left, view.calm), pool = Math.min(1, form.wide) * 25;
  for (let j = 0, i = 0; j < H; j += 1) { const v = ((j + .5) / density - SIGN_Y) * 2; for (let k = 0; k < W; k += 1, i += 1) {
    const x = (k + .5) / density - SIGN_X, r = Math.sqrt(x * x + v * v); if (r > REACH + 4) continue;
    const turn = (Math.atan2(v, x) / (Math.PI * 2) + 1.25) % 1, round = turn * AROUND | 0;
    if (gone > 0 && spellChance(k >> 1, j >> 1, 3) < gone) continue;
    let tone = -1, clearness = 255;
    if (turn <= drawn) {
      const stroke = Math.floor(turn * PORTAL_STROKES), within = turn * PORTAL_STROKES - stroke, on = stroke < lit && left > 0, late = stroke === lit - 1 && left > 0, bend = (stroke % 2 ? 1 : -1) * (r - REACH * .84) * .02, line = Math.abs(within - .5 - bend) * r * Math.PI * 2 / PORTAL_STROKES;
      if (r > REACH * .72 && r < REACH * .96 && line < .95) tone = on ? late && Math.floor(view.tick / 5) % 2 === 1 && !view.calm ? 2 : 4 : 0;
      else if (r > REACH * .78 && r < REACH * .88 && Math.abs(line - 3.1) < .7 && stroke % 3 === 1) tone = on ? 3 : 0;
      else if (Math.abs(r - REACH) < .85) tone = on ? at(round + t * 1.5, 20) > .52 ? 4 : 3 : 0;
      else if (Math.abs(r - REACH * .66) < .6) tone = on ? 2 : 0;
    }
    if (tone === 0 && clearness === 255) clearness = 170;
    if (tone < 0 && left > 0) {
      // Rings that are drawn in to the door, and the pool that its light makes at the foot.
      if (pull >= 0 && Math.abs(r - (6 + pull * (REACH - 8))) < .5 && at(round + t, 5) > .47 && age > PORTAL_OPENING_TICKS) { tone = 3; clearness = 120; }
      else if (r < pool) { tone = r < pool * .5 ? 4 : 3; clearness = r < pool * .5 ? 112 : r < pool * .78 ? 78 : 44; }
    }
    if (tone >= 0) words[i] = (LIGHT[tone]! & 0xffffff | clearness << 24) >>> 0;
  } }
}

export interface PortalDrawing { readonly canvas: HTMLCanvasElement; readonly revision: number }
/** Keeps the canvases of the doors on show and paints them again when it is time. */
export class PortalArt {
  private readonly doors = new Map<number, { door: Sheet; sign: Sheet; used: number }>();
  private clock = 0;
  /** How many canvases were painted, for the cost test. */
  painted = 0;
  constructor(private readonly most = 6) {}
  beginFrame(): void { this.clock += 1; }
  private sheets(id: number, density: 1 | 2): { door: Sheet; sign: Sheet; used: number } | null {
    let pair = this.doors.get(id);
    if (pair === undefined || pair.door.density !== density) {
      const door = createSheet(WIDTH, HEIGHT, density), sign = createSheet(SIGN_W, SIGN_H, density); if (door === null || sign === null) return null;
      if (pair !== undefined) this.release(pair); this.doors.set(id, pair = { door, sign, used: this.clock });
      if (this.doors.size > this.most) for (const [other, old] of this.doors) if (other !== id && old.used < this.clock - 1) { this.release(old); this.doors.delete(other); break; }
    }
    pair.used = this.clock; return pair;
  }
  private release(pair: { door: Sheet; sign: Sheet }): void { for (const { canvas } of [pair.door, pair.sign]) canvas.width = canvas.height = 0; }
  clear(): void { for (const pair of this.doors.values()) this.release(pair); this.doors.clear(); }
  /** Whether anything of this door can still be seen. */
  static shows(view: PortalView): boolean { return view.tick >= view.begun && view.tick < view.closes + PORTAL_AFTER_TICKS; }
  door(view: PortalView, density: 1 | 2): HTMLCanvasElement | null {
    if (view.tick < view.opened) return null;
    const sheet = this.sheets(view.id, density)?.door; if (sheet === undefined) return null;
    // Thirty pictures a second while it stands; every picture while it is torn open or shuts. Doors take turns.
    const age = view.tick - view.opened, left = view.closes - view.tick, quick = age < PORTAL_OPENING_TICKS || left < PORTAL_CLOSING_TICKS, pace = view.calm && !quick ? 10 : quick ? .3 : .64;
    if (view.tick < sheet.shown || view.tick - sheet.shown >= pace) { sheet.shown = view.tick; paintDoor(sheet, view); publish(sheet); this.painted += 1; }
    return sheet.canvas;
  }
  sign(view: PortalView, density: 1 | 2): HTMLCanvasElement | null {
    const sheet = this.sheets(view.id, density)?.sign; if (sheet === undefined) return null;
    const pace = view.tick - view.opened < PORTAL_OPENING_TICKS ? .9 : 2;
    if (view.tick < sheet.shown || view.tick - sheet.shown >= pace) { sheet.shown = view.tick; paintSign(sheet, view); publish(sheet); this.painted += 1; }
    return sheet.canvas;
  }
}
