import { HEARTH_FACE_DATA, type HearthFaceData } from './hearth-font-data.js';
import { screenMatrix, withFreePixels } from './device-pixels.js';
import { readSmoothLetters, type SmoothLetters } from './smooth-letters-setting.js';

/** Hearth, the game's own letters (wiki: Decisions/UI-D2). Letters have different widths, so text is always measured,
 * never counted. `pixel-ui.ts` decides which face and size a line of text gets; this file knows the letters. */
export type HearthFace = keyof typeof HEARTH_FACE_DATA | 'display';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const NO_KERNING = /[0-9\s←→↑↓✓×÷+=<>#%@|•…°_]/u;
const ALIKE: Readonly<Record<string, string>> = { '\u2212': '-', '\u2010': '-', '\u2011': '-', '\u00a0': ' ' };

interface Glyph {
  readonly width: number; readonly top: number; readonly left: number; readonly advance: number; readonly right: number;
  /** One number for each row, first pixel in the highest of `width` bits. */
  readonly rows: readonly number[];
}
interface Face {
  readonly data: HearthFaceData; readonly glyphs: ReadonlyMap<string, Glyph>; readonly kerning: Map<string, number>;
  /** First and last row any letter uses, counted from the top of the capitals. */
  readonly above: number; readonly below: number; readonly widest: number;
}

function readFace(data: HearthFaceData): Face {
  const glyphs = new Map<string, Glyph>();
  let above = 0, below = data.cap, widest = 0;
  for (const entry of data.glyphs.split(' \n')) {
    const [character = ' ', ...codes] = Array.from(entry), values = codes.map(code => ALPHABET.indexOf(code));
    const [width = 0, top = 8, left = 8, right = 8, shift = 8, count = 0] = values;
    const groups = Math.ceil(width / 6), spare = groups * 6 - width;
    const rows = Array.from({ length: count }, (_, row) => values.slice(6 + row * groups, 6 + (row + 1) * groups)
      .reduce((bits, value) => bits * 64 + value, 0) / 2 ** spare);
    const first = top - 8 - data.ascent;
    glyphs.set(character, { width, top: first, left: left + shift - 16, right: right - 8, advance: left - 8 + width + right - 8, rows });
    if (count === 0) continue;
    above = Math.min(above, first); below = Math.max(below, first + count); widest = Math.max(widest, width);
  }
  // The middle dot between two facts ("Level 3 · 2 points") is the full stop, raised to the middle of the capitals.
  const stop = glyphs.get('.');
  if (stop !== undefined && !glyphs.has('·')) {
    glyphs.set('·', { ...stop, top: Math.floor((data.cap - stop.rows.length) / 2) });
  }
  return { data, glyphs, kerning: new Map(), above, below, widest };
}

const faces = new Map<HearthFace, Face>();
/** The great letters are not part of the start download: the screens that use them bring them along. */
export function bringHearthDisplay(data: HearthFaceData): void { if (!faces.has('display')) faces.set('display', readFace(data)); }
function faceOf(name: HearthFace): Face {
  let face = faces.get(name);
  if (face === undefined) {
    if (name === 'display') throw new Error('The great letters are not there yet');
    faces.set(name, face = readFace(HEARTH_FACE_DATA[name]));
  }
  return face;
}

/** Which of the face's letters stands for a character. One with an accent that Hearth does not have, as in a player's
 * name, is written without the accent. */
function letterOf(glyphs: { has(character: string): boolean }, character: string): string {
  const alike = ALIKE[character] ?? character;
  if (glyphs.has(alike)) return alike;
  const plain = character.normalize('NFD').charAt(0);
  return glyphs.has(plain) ? plain : '?';
}

function glyphOf(face: Face, character: string): Glyph { return face.glyphs.get(letterOf(face.glyphs, character))!; }

/** True when the letter is drawn as itself, or as the same letter without its accent, and not as a question mark. */
export function hearthKnows(character: string, name: HearthFace): boolean {
  return character === '?' || letterOf(faceOf(name).glyphs, character) !== '?';
}

/** Empty pixels between the last ink of a row and the letter's end, or between its start and the first ink. */
function space(glyph: Glyph | undefined, row: number, side: 'left' | 'right'): number {
  const bits = glyph?.rows[row - glyph.top] ?? 0;
  if (glyph === undefined || bits === 0) return 99;
  if (side === 'left') return glyph.width - 1 - Math.floor(Math.log2(bits)) + glyph.left;
  let trailing = 0;
  while (bits / 2 ** (trailing + 1) % 1 === 0) trailing += 1;
  return trailing + glyph.right;
}

/** Brings the nearest ink of two letters to the face's own gap. Rows look one pixel up and down, so arms do not touch. */
function kerningOf(face: Face, before: string, after: string): number {
  const { gap, least, kern, kernMore, tight, pairs } = face.data;
  if (kern === 0 || NO_KERNING.test(before) || NO_KERNING.test(after)) return 0;
  const pair = before + after, known = pairs[pair] ?? face.kerning.get(pair);
  if (known !== undefined) return known;
  const left = glyphOf(face, before), right = glyphOf(face, after);
  let nearest = 99;
  for (let row = face.above; row < face.below; row += 1) {
    for (const step of tight ? [0] : [-1, 0, 1]) nearest = Math.min(nearest, space(left, row, 'right') + space(right, row + step, 'left'));
  }
  const loose = (/[A-ZÀ-Þ]/u.test(before) && /[a-zß-ÿ.,]/u.test(after)) || /[.,’”“‘]/u.test(pair);
  const limit = loose ? kern + kernMore : kern;
  const value = nearest > gap ? Math.max(-limit, gap - nearest) : nearest < least ? least - nearest : 0;
  face.kerning.set(pair, value);
  return value;
}

export interface HearthLetter { readonly character: string; readonly width: number; readonly top: number; readonly left: number; readonly advance: number; readonly rows: readonly number[] }
/** Every letter of a face as rows of pixels, for the web font of the sign-in form (`packages/tools/src/sign-in-style.ts`).
 * `top` counts from the top of the capitals; the first pixel of a row is the highest of `width` bits. */
export function hearthLetters(name: HearthFace): readonly HearthLetter[] {
  return [...faceOf(name).glyphs].map(([character, { width, top, left, advance, rows }]) => ({ character, width, top, left, advance, rows }));
}
/** How far two letters move towards each other. */
export function hearthKerning(before: string, after: string, name: HearthFace): number { return kerningOf(faceOf(name), before, after); }

export function hearthMetrics(name: HearthFace): { readonly cap: number; readonly above: number; readonly below: number } {
  const face = faceOf(name);
  return { cap: face.data.cap, above: -face.above, below: face.below };
}

const penCache = new Map<string, readonly number[]>();
/** Where every letter starts, in the face's own pixels, followed by where the line ends. */
export function hearthPens(text: string, name: HearthFace): readonly number[] {
  const key = `${name}:${text}`, known = penCache.get(key);
  if (known !== undefined) return known;
  const face = faceOf(name), pens: number[] = [];
  let x = 0, before: string | undefined;
  for (const character of text) {
    if (before !== undefined) x += kerningOf(face, before, character);
    pens.push(x);
    x += glyphOf(face, character).advance; before = character;
  }
  pens.push(x);
  if (penCache.size > 4000) penCache.clear();
  penCache.set(key, pens);
  return pens;
}

export function hearthWidth(text: string, name: HearthFace): number { return hearthPens(text, name).at(-1)!; }

const COLUMNS = 16;
export interface HearthSheet {
  readonly image: HTMLCanvasElement;
  /** Screen pixels each letter pixel takes on the sheet. */
  readonly zoom: number;
}
const sheets = new Map<string, HearthSheet>();
const sheetFaces = new WeakMap<object, HearthFace>();
/** Which face a drawn image holds. Tests use it to see what text was painted. */
export function hearthFaceOfImage(image: object): HearthFace | undefined { return sheetFaces.get(image); }

function cell(face: Face): { readonly width: number; readonly height: number } {
  return { width: face.widest + 2, height: face.below - face.above + 2 };
}

const CORNERS: readonly (readonly [sx: -1 | 1, sy: -1 | 1])[] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

/** Fraction of subpixel `(u, v)` inside the right triangle `px / a + py / b <= 1` at corner `(sx, sy)`. */
function cornerCoverage(u: number, v: number, zoom: number, sx: -1 | 1, sy: -1 | 1, a: number, b: number): number {
  const step = 1 / zoom, lx = sx < 0 ? u * step : (zoom - 1 - u) * step, ly = sy < 0 ? v * step : (zoom - 1 - v) * step;
  if (lx / a + ly / b >= 1) return 0;
  if ((lx + step) / a + (ly + step) / b <= 1) return 1;
  let hits = 0;
  for (let j = 0; j < 4; j += 1) {
    const py = ly + (j + .5) * step * .25;
    for (let i = 0; i < 4; i += 1) {
      if ((lx + (i + .5) * step * .25) / a + py / b <= 1) hits += 1;
    }
  }
  return hits / 16;
}

interface Bevel { readonly sx: -1 | 1; readonly sy: -1 | 1; readonly a: number; readonly b: number; readonly strength: number }

/** Paints one glyph cell into a sheet, softening only the steps on slants and curves while upright and level strokes stay sharp. */
function paintSmoothedGlyph(
  context: CanvasRenderingContext2D, glyph: Glyph, left: number, top: number, rim: boolean, zoom: number, smooth: Exclude<SmoothLetters, 'off'>,
): void {
  const w = glyph.width, h = glyph.rows.length, stride = w + 2, totalRows = h + 2;
  const mask = new Uint8Array(stride * totalRows);
  for (let row = 0; row < h; row += 1) {
    const bits = glyph.rows[row]!;
    for (let x = 0; x < w; x += 1) {
      if (Math.floor(bits / 2 ** (w - 1 - x)) % 2 === 0) continue;
      if (!rim) { mask[(row + 1) * stride + (x + 1)] = 1; continue; }
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) mask[(row + 1 + dy) * stride + (x + 1 + dx)] = 1;
    }
  }
  const at = (x: number, y: number): 0 | 1 => x < -1 || y < -1 || x > w || y > h ? 0 : mask[(y + 1) * stride + (x + 1)] as 0 | 1;
  const full = smooth === 'full';
  const put = (x: number, y: number, width: number, height: number, alpha: number): void => {
    if (alpha <= .01) return;
    context.globalAlpha = Math.min(1, alpha);
    context.fillRect(x, y, width, height);
  };

  if (zoom === 1) {
    // At one screen pixel per letter pixel, filled ink stays 100% solid (no grey haze) and rims never expand outward.
    const alphas = full ? [.48, .34, .22] as const : [.28, .20, .13] as const;
    for (let y = -1; y <= h; y += 1) for (let x = -1; x <= w; x += 1) {
      if (at(x, y) === 1) { put(left + x, top + y, 1, 1, 1); continue; }
      if (rim) continue;
      let best = 0;
      for (const [sx, sy] of CORNERS) {
        if (at(x + sx, y) !== 1 || at(x, y + sy) !== 1) continue;
        let runH = 0, runV = 0;
        while (runH < 4 && at(x - runH * sx, y) === 0 && at(x - runH * sx, y + sy) === 1) runH += 1;
        while (runV < 4 && at(x, y - runV * sy) === 0 && at(x + sx, y - runV * sy) === 1) runV += 1;
        if (Math.min(runH, runV) !== 1) continue;
        const span = Math.max(runH, runV);
        if (span > 3) continue;
        const diag = at(x + sx, y + sy);
        const hCont = diag === 0 || at(x + 2 * sx, y) === 1 || at(x + sx, y - sy) === 1 || at(x + 2 * sx, y - sy) === 1;
        const vCont = diag === 0 || at(x, y + 2 * sy) === 1 || at(x - sx, y + sy) === 1 || at(x - sx, y + 2 * sy) === 1;
        if (!hCont || !vCont) continue;
        best = Math.max(best, alphas[span - 1]!);
      }
      if (best > 0) put(left + x, top + y, 1, 1, best);
    }
    context.globalAlpha = 1;
    return;
  }

  // At two or more screen pixels per letter pixel, slant/curve steps are beveled at native subpixel resolution.
  const reach = full ? .82 : .56;
  const fillStrength = full ? 1 : .78;
  const cutStrength = full ? (rim ? .85 : .95) : (rim ? .55 : .68);
  for (let y = -1; y <= h; y += 1) for (let x = -1; x <= w; x += 1) {
    const px = (left + x) * zoom, py = (top + y) * zoom;
    if (at(x, y) === 1) {
      const cuts: Bevel[] = [];
      for (const [sx, sy] of CORNERS) {
        if (at(x + sx, y) !== 0 || at(x, y + sy) !== 0 || at(x + sx, y + sy) !== 0) continue;
        const stepH = at(x - sx, y + sy) === 1, stepV = at(x + sx, y - sy) === 1;
        const backed = at(x - sx, y) === 1 && at(x, y - sy) === 1;
        const both2 = backed && at(x - 2 * sx, y + sy) === 1 && at(x + sx, y - 2 * sy) === 1;
        if (!((backed && (stepH || stepV || both2)) || (stepH && stepV))) continue;
        const a = stepH && stepV ? reach : both2 ? reach * .9 : stepV ? reach * 1.08 : reach * .64;
        const b = stepH && stepV ? reach : both2 ? reach * .9 : stepH ? reach * 1.08 : reach * .64;
        cuts.push({ sx, sy, a, b, strength: cutStrength });
      }
      if (cuts.length === 0) { put(px, py, zoom, zoom, 1); continue; }
      for (let v = 0; v < zoom; v += 1) for (let u = 0; u < zoom; u += 1) {
        let cut = 0;
        for (const bevel of cuts) cut += cornerCoverage(u, v, zoom, bevel.sx, bevel.sy, bevel.a, bevel.b) * bevel.strength;
        put(px + u, py + v, 1, 1, Math.max(0, 1 - cut));
      }
      continue;
    }
    if (rim) continue;
    const fills: Bevel[] = [];
    for (const [sx, sy] of CORNERS) {
      if (at(x + sx, y) !== 1 || at(x, y + sy) !== 1) continue;
      let runH = 0, runV = 0;
      while (runH < 4 && at(x - runH * sx, y) === 0 && at(x - runH * sx, y + sy) === 1) runH += 1;
      while (runV < 4 && at(x, y - runV * sy) === 0 && at(x + sx, y - runV * sy) === 1) runV += 1;
      if (Math.min(runH, runV) !== 1) continue;
      const span = Math.max(runH, runV);
      if (span > 3) continue;
      const diag = at(x + sx, y + sy);
      const hCont = diag === 0 || at(x + 2 * sx, y) === 1 || at(x + sx, y - sy) === 1 || at(x + 2 * sx, y - sy) === 1;
      const vCont = diag === 0 || at(x, y + 2 * sy) === 1 || at(x - sx, y + sy) === 1 || at(x - sx, y + 2 * sy) === 1;
      if (!hCont || !vCont) continue;
      const a = runH === runV ? reach : runH > runV ? reach * 1.12 : reach * (span === 2 ? .66 : .52);
      const b = runH === runV ? reach : runV > runH ? reach * 1.12 : reach * (span === 2 ? .66 : .52);
      fills.push({ sx, sy, a, b, strength: fillStrength });
    }
    if (fills.length === 0) continue;
    for (let v = 0; v < zoom; v += 1) for (let u = 0; u < zoom; u += 1) {
      let alpha = 0;
      for (const bevel of fills) alpha = Math.max(alpha, cornerCoverage(u, v, zoom, bevel.sx, bevel.sy, bevel.a, bevel.b) * bevel.strength);
      put(px + u, py + v, 1, 1, alpha);
    }
  }
  context.globalAlpha = 1;
}

/** All letters of a face in one colour, with one free pixel around each. `rim` draws their outline instead. */
function sheetOf(name: HearthFace, color: string, rim: boolean, zoom: number, smooth: SmoothLetters): HearthSheet | null {
  const key = `${name}:${color.toLowerCase()}:${rim ? 'rim' : 'ink'}:${zoom}:${smooth}`, known = sheets.get(key);
  if (known !== undefined) return known;
  const face = faceOf(name), { width, height } = cell(face), glyphs = [...face.glyphs.values()];
  const image = document.createElement('canvas');
  image.width = COLUMNS * width * zoom; image.height = Math.ceil(glyphs.length / COLUMNS) * height * zoom;
  const context = image.getContext('2d');
  if (context === null) return null;
  context.fillStyle = color;
  glyphs.forEach((glyph, index) => {
    const left = index % COLUMNS * width + 1, top = Math.floor(index / COLUMNS) * height + 1 + glyph.top - face.above;
    if (smooth !== 'off') { paintSmoothedGlyph(context, glyph, left, top, rim, zoom, smooth); return; }
    glyph.rows.forEach((bits, row) => {
      for (let x = 0; x < glyph.width; x += 1) {
        if (Math.floor(bits / 2 ** (glyph.width - 1 - x)) % 2 === 0) continue;
        const grow = rim ? 1 : 0;
        context.fillRect((left + x - grow) * zoom, (top + row - grow) * zoom, (1 + 2 * grow) * zoom, (1 + 2 * grow) * zoom);
      }
    });
  });
  if (sheets.size > 240) sheets.clear();
  const sheet = { image, zoom };
  sheets.set(key, sheet); sheetFaces.set(image, name);
  return sheet;
}

const places = new Map<HearthFace, ReadonlyMap<string, number>>();
function placeOf(name: HearthFace, character: string): number {
  let known = places.get(name);
  if (known === undefined) places.set(name, known = new Map([...faceOf(name).glyphs.keys()].map((glyph, index) => [glyph, index])));
  return known.get(letterOf(known, character))!;
}

/** Calls `draw` for each letter that shows: its place on the sheet, how wide it is with its rim, and where it starts. */
function drawLetters(text: string, name: HearthFace, pens: readonly number[], draw: (place: number, shown: number, left: number) => void): void {
  const face = faceOf(name);
  let index = 0;
  for (const character of text) {
    const glyph = glyphOf(face, character), pen = pens[index]!; index += 1;
    if (glyph.rows.length > 0) draw(placeOf(name, character), glyph.width + 2, pen + glyph.left - 1);
  }
}

/** Between two pixels each letter finds its own way, and one picture of the whole line would look a little different. */
function standsOnPixels(context: CanvasRenderingContext2D, x: number, y: number): boolean {
  if (typeof context.getTransform !== 'function') return false;
  const { a, b, c, d, e, f } = screenMatrix(context), left = x * a + e, top = y * d + f;
  return b === 0 && c === 0 && Math.abs(left - Math.round(left)) < .01 && Math.abs(top - Math.round(top)) < .01;
}

interface KeptLine { readonly image: HTMLCanvasElement; readonly left: number; readonly width: number }
const MOST_LINES = 600, LONGEST_LINE = 2048;
/** Whole lines as one picture each, per sheet: the interface says nearly the same words in every frame. */
const lines = new WeakMap<HearthSheet, Map<string, KeptLine | null>>();
/** The picture of a line, from the second time it is drawn: a number that runs is not worth keeping. */
function keptLine(text: string, name: HearthFace, pens: readonly number[], sheet: HearthSheet): KeptLine | null {
  let known = lines.get(sheet);
  if (known === undefined) lines.set(sheet, known = new Map());
  const before = known.get(text);
  if (before) return before;
  if (before === undefined) {
    if (known.size >= MOST_LINES) known.clear();
    known.set(text, null);
    return null;
  }
  const { width, height } = cell(faceOf(name)), { zoom } = sheet;
  let left = Infinity, right = -Infinity;
  drawLetters(text, name, pens, (_place, shown, at) => { left = Math.min(left, at); right = Math.max(right, at + shown); });
  if (!Number.isInteger(left) || !Number.isInteger(right) || (right - left) * zoom > LONGEST_LINE) return null;
  const image = document.createElement('canvas');
  image.width = (right - left) * zoom; image.height = height * zoom;
  const context = image.getContext('2d');
  if (context === null) return null;
  drawLetters(text, name, pens, (place, shown, at) => {
    context.drawImage(sheet.image, place % COLUMNS * width * zoom, Math.floor(place / COLUMNS) * height * zoom, shown * zoom, height * zoom,
      (at - left) * zoom, 0, shown * zoom, height * zoom);
  });
  sheetFaces.set(image, name);
  const line = { image, left, width: right - left };
  known.set(text, line);
  return line;
}

/** Draws one line. `x` is the pen's start, `y` the top of the capitals, `size` the length of a letter pixel, all in the
 * context's units. `screen` is how many real pixels a letter pixel covers: whole numbers stay sharp, others are smoothed. */
export function drawHearthLine(
  context: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, name: HearthFace, color: string,
  screen: number, rim = false, smooth: SmoothLetters = readSmoothLetters(),
): void {
  const whole = Math.abs(screen - Math.round(screen)) < .01 && screen > .99;
  const zoom = whole
    ? (smooth === 'off' ? 1 : Math.min(4, Math.max(1, Math.round(screen))))
    : Math.min(4, Math.max(2, Math.ceil(screen) * 2));
  const sheet = sheetOf(name, color, rim, zoom, smooth);
  if (sheet === null) return;
  const face = faceOf(name), { width, height } = cell(face), pens = hearthPens(text, name);
  const smoothing = context.imageSmoothingEnabled;
  context.imageSmoothingEnabled = !whole;
  // The line stands on the screen's pixels as one piece; letters moved one by one would stand unevenly.
  withFreePixels(context, () => {
    const kept = whole && standsOnPixels(context, x, y) ? keptLine(text, name, pens, sheet) : null;
    if (kept !== null) {
      context.drawImage(kept.image, x + kept.left * size, y + (face.above - 1) * size, kept.width * size, height * size);
      return;
    }
    drawLetters(text, name, pens, (place, shown, left) => {
      context.drawImage(sheet.image, place % COLUMNS * width * sheet.zoom, Math.floor(place / COLUMNS) * height * sheet.zoom,
        shown * sheet.zoom, height * sheet.zoom,
        x + left * size, y + (face.above - 1) * size, shown * size, height * size);
    });
  });
  context.imageSmoothingEnabled = smoothing;
}
