/// <reference types="node" />
import { hearthKerning, hearthLetters, hearthMetrics, type HearthFace } from '../../hearth-font.js';
import { CanvasTextEditor } from '../runtime/text-editor.js';
import type { CampCanvas } from '../camp/brush.js';
import { button, field, glass, icon, main, notice, plank, type CampNote } from '../camp/parts.js';
import { cut, plate, type Colour } from '../camp/shapes.js';
import { BRASS, LOOK, TONES, type CampSays } from '../camp/tones.js';
import { CampUi, type CampLook, type CampPress } from '../camp/ui.js';

/** The look of the account server's forms, written by the kit itself: the kit's own painters draw every button, field and
 * strip, and the kit's own letters become a web font. `npm run sign-in:style` writes the stylesheet; a test fails when the
 * kit has changed since. Nothing here is drawn by hand a second time (wiki: Architecture/Auth). */

// ---------- pictures ----------
type At = (x: number, y: number) => Colour | null;
type Small = { readonly width: number; readonly height: number; readonly at: At };
const STILL: CampLook = { hovered: false, focused: false, pressed: false, disabled: false };

/** Takes what a painter draws as plain numbers, so the same kit gives the same bytes on every computer. */
export class Paper extends CampUi {
  readonly rgba: Uint8Array;
  constructor(width: number, height: number, private readonly dx = 0, private readonly dy = 0, look: Partial<CampLook> = {}, private readonly icons = true) {
    super({ globalAlpha: 1 } as CanvasRenderingContext2D, { width, height, density: 1, touch: false, frame: 0 },
      { press: () => ({ ...STILL, ...look }), write: () => ({ focused: look.focused ?? false, caret: false }), slot: () => undefined }, () => undefined);
    this.rgba = new Uint8Array(width * height * 4);
  }
  private dot(x: number, y: number, colour: Colour | null): void {
    const X = x + this.dx, Y = y + this.dy, see = this.context.globalAlpha;
    if (colour === null || X < 0 || Y < 0 || X >= this.width || Y >= this.height) return;
    const at = (Y * this.width + X) * 4, under = this.rgba[at + 3]! / 255, all = see + under * (1 - see);
    [1, 3, 5].forEach((from, n) => { this.rgba[at + n] = Math.round((parseInt(colour.slice(from, from + 2), 16) * see + this.rgba[at + n]! * under * (1 - see)) / all); });
    this.rgba[at + 3] = Math.round(all * 255);
  }
  override fill(x: number, y: number, width: number, height: number, colour: Colour): void { for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) this.dot(x + i, y + j, colour); }
  override pixels(key: string, x: number, y: number, width: number, height: number, at: At): void {
    if (!this.icons && key.startsWith('icon:')) return;
    for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) this.dot(x + i, y + j, at(i, j));
  }
  override made(_: string, width: number, height: number, at: At): CampCanvas { return { width, height, at } satisfies Small as unknown as CampCanvas; }
  override picture(image: CanvasImageSource, sx: number, sy: number, width: number, height: number, x: number, y: number): void { this.stretch(image, sx, sy, width, height, x, y, width, height); }
  override stretch(image: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, x: number, y: number, width: number, height: number): void {
    const { at } = image as unknown as Small;
    for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) this.dot(x + i, y + j, at(sx + Math.floor(i * sw / width), sy + Math.floor(j * sh / height)));
  }
  override text(): number { return 0; }
  override within(): void { /* what is written in a field is the browser's own */ }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
/** A picture with its own list of colours and no packing: small enough, and no zlib that packs differently elsewhere. */
export function plainPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const colours = new Map<number, number>(), lines = Buffer.alloc((width + 1) * height), view = new DataView(rgba.buffer, rgba.byteOffset);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const at = (y * width + x) * 4, colour = rgba[at + 3] === 0 ? 0 : view.getUint32(at);
    if (!colours.has(colour)) colours.set(colour, colours.size);
    lines[y * (width + 1) + x + 1] = colours.get(colour)!;
  }
  if (colours.size > 256) throw new Error('More than 256 colours in one small picture');
  const chunk = (name: string, data: Buffer): Buffer => {
    const all = Buffer.alloc(data.length + 12); all.writeUInt32BE(data.length, 0); all.write(name, 4, 'latin1'); data.copy(all, 8);
    let crc = 0xffffffff; for (const byte of all.subarray(4, data.length + 8)) crc = CRC[(crc ^ byte) & 255]! ^ (crc >>> 8);
    all.writeUInt32BE((crc ^ 0xffffffff) >>> 0, data.length + 8); return all;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 3, 0, 0, 0], 8);
  const list = [...colours.keys()], stored = Buffer.alloc(lines.length + 11); let a = 1, b = 0;
  if (lines.length > 65_535) throw new Error('This picture is too large for one plain block');
  for (const byte of lines) { a = (a + byte) % 65_521; b = (b + a) % 65_521; }
  stored.set([0x78, 0x01, 1], 0); stored.writeUInt16LE(lines.length, 3); stored.writeUInt16LE(lines.length ^ 0xffff, 5); lines.copy(stored, 7); stored.writeUInt32BE(b * 65_536 + a, lines.length + 7);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', Buffer.from(list.flatMap(c => [c >>> 24, c >>> 16 & 255, c >>> 8 & 255]))),
    chunk('tRNS', Buffer.from(list.map(c => c & 255))), chunk('IDAT', stored), chunk('IEND', Buffer.alloc(0))]);
}
const url = (paper: Paper): string => `url(data:image/png;base64,${plainPng(paper.width, paper.height, paper.rgba).toString('base64')})`;
function drawn(width: number, height: number, draw: (c: Paper) => void, look: Partial<CampLook> = {}, dx = 0, dy = 0, icons = true): string {
  const paper = new Paper(width, height, dx, dy, look, icons);
  draw(paper); return url(paper);
}

// ---------- letters ----------
/** Pixels to an em, and how many of them stand over the foot of the letters. */
const EM: Readonly<Record<'text' | 'bold' | 'title' | 'small', readonly [em: number, over: number]>> = { text: [16, 12], bold: [16, 12], title: [20, 15], small: [16, 12] };
type WebFace = keyof typeof EM;
const UNIT = 64;
class Bytes {
  private readonly all: number[] = [];
  get length(): number { return this.all.length; }
  u8(...values: number[]): this { this.all.push(...values.map(v => v & 255)); return this; }
  u16(...values: number[]): this { for (const v of values) this.all.push(v >> 8 & 255, v & 255); return this; }
  u32(...values: number[]): this { for (const v of values) this.all.push(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255); return this; }
  pad(): this { while (this.all.length % 4) this.all.push(0); return this; }
  done(): Buffer { return Buffer.from(this.all); }
}
/** The kit's letters as a TrueType font: every pixel run is a rectangle, so at whole sizes it looks exactly as in the game. */
export function hearthWebFont(name: WebFace): Buffer {
  const face: HearthFace = name, [em, over] = EM[name], { cap } = hearthMetrics(face), upem = em * UNIT;
  const letters = hearthLetters(face).filter(({ character }) => character.length === 1).toSorted((a, b) => a.character.charCodeAt(0) - b.character.charCodeAt(0));
  if (!letters.some(({ character }) => character === '\u2022')) throw new Error('A password needs its dot');
  const glyphs: Buffer[] = [new Bytes().done()], sides: [number, number][] = [[upem / 2, 0]]; let most = 0, points = 0;
  for (const { width, top, left, advance, rows } of letters) {
    const boxes: { x: number; w: number; y: number; h: number }[] = [];
    rows.forEach((bits, row) => {
      const y = top + row;
      for (let x = 0; x < width; x += 1) {
        if (Math.floor(bits / 2 ** (width - 1 - x)) % 2 === 0) continue;
        let w = 1; while (x + w < width && Math.floor(bits / 2 ** (width - 1 - x - w)) % 2 === 1) w += 1;
        const above = boxes.find(box => box.x === x && box.w === w && box.y + box.h === y);
        if (above) above.h += 1; else boxes.push({ x, w, y, h: 1 });
        x += w;
      }
    });
    sides.push([advance * UNIT, boxes.length === 0 ? 0 : (left + Math.min(...boxes.map(({ x }) => x))) * UNIT]);
    if (boxes.length === 0) { glyphs.push(Buffer.alloc(0)); continue; }
    const corners = boxes.map(({ x, w, y, h }) => ({ l: (left + x) * UNIT, r: (left + x + w) * UNIT, t: (cap - y) * UNIT, b: (cap - y - h) * UNIT })), out = new Bytes();
    out.u16(boxes.length, Math.min(...corners.map(c => c.l)), Math.min(...corners.map(c => c.b)), Math.max(...corners.map(c => c.r)), Math.max(...corners.map(c => c.t)));
    corners.forEach((_, n) => out.u16(n * 4 + 3)); out.u16(0); corners.forEach(() => out.u8(1, 1, 1, 1));
    const path = corners.flatMap(({ l, r, t, b }) => [[l, b], [l, t], [r, t], [r, b]] as const);
    for (const axis of [0, 1] as const) { let from = 0; for (const point of path) { out.u16(point[axis] - from); from = point[axis]; } }
    most = Math.max(most, boxes.length); points = Math.max(points, path.length); glyphs.push(out.pad().done());
  }
  const count = glyphs.length, loca = new Bytes(); let at = 0; for (const glyph of glyphs) { loca.u32(at); at += glyph.length; } loca.u32(at);
  const codes = letters.map(({ character }) => character.charCodeAt(0));
  const parts: [number, number, number][] = []; codes.forEach((code, n) => { const last = parts.at(-1); if (last && last[1] === code - 1) last[1] = code; else parts.push([code, code, n + 1]); }); parts.push([0xffff, 0xffff, 0]);
  const n = parts.length, power = 2 ** Math.floor(Math.log2(n)), table = new Bytes().u16(4, 16 + n * 8, 0, n * 2, power * 2, Math.log2(power), (n - power) * 2)
    .u16(...parts.map(p => p[1])).u16(0).u16(...parts.map(p => p[0])).u16(...parts.map(p => p[2] === 0 ? 1 : p[2] - p[0])).u16(...parts.map(() => 0)).done();
  const pairs: [number, number, number][] = [];
  letters.forEach((a, i) => letters.forEach((b, j) => { const k = hearthKerning(a.character, b.character, face); if (k !== 0) pairs.push([i + 1, j + 1, k * UNIT]); }));
  const reach = 2 ** Math.floor(Math.log2(pairs.length)), kern = new Bytes().u16(0, 1, 0, (14 + pairs.length * 6) & 0xffff, 1, pairs.length, reach * 6, Math.log2(reach), (pairs.length - reach) * 6);
  for (const pair of pairs) kern.u16(...pair);
  const names = [[1, `Hearth ${name}`], [2, 'Regular'], [4, `Hearth ${name}`], [6, `Hearth-${name}`]] as const, words = new Bytes(), records = new Bytes().u16(0, names.length, 6 + names.length * 12);
  for (const [id, text] of names) { records.u16(3, 1, 0x409, id, text.length * 2, words.length); for (const character of text) words.u16(character.charCodeAt(0)); }
  const under = em - over, widest = Math.max(...sides.map(side => side[0]));
  const tables: Record<string, Buffer> = {
    'OS/2': new Bytes().u16(4, upem / 2, 400, 5, 0, upem / 2, upem / 2, 0, 0, upem / 2, upem / 2, 0, 0, 40, 200, 0).u8(...new Array<number>(10).fill(0)).u32(1, 0, 0, 0).u8(79, 82, 67, 72).u16(0x40, codes[0]!, codes.at(-1)!, over * UNIT, -under * UNIT, 0, over * UNIT, under * UNIT).u32(1, 0).u16((cap - 3) * UNIT, cap * UNIT, 0, 32, 1).done(),
    cmap: new Bytes().u16(0, 1, 3, 1).u32(12).u8(...table).done(), glyf: Buffer.concat(glyphs),
    head: new Bytes().u32(0x10000, 0x10000, 0, 0x5f0f3cf5).u16(3, upem).u32(0, 0, 0, 0).u16(0, -under * UNIT, widest, over * UNIT, 0, 8, 2, 1, 0).done(),
    hhea: new Bytes().u32(0x10000).u16(over * UNIT, -under * UNIT, 0, widest, 0, 0, widest, 1, 0, 0, 0, 0, 0, 0, 0, count).done(),
    hmtx: new Bytes().u16(...sides.flat()).done(), kern: kern.done(), loca: loca.done(),
    maxp: new Bytes().u32(0x10000).u16(count, points, most, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0).done(),
    name: Buffer.concat([records.done(), words.done()]), post: new Bytes().u32(0x30000, 0).u16(-UNIT * 2, UNIT).u32(0, 0, 0, 0, 0).done(),
  };
  const all = Object.entries(tables), high = 2 ** Math.floor(Math.log2(all.length)), directory = new Bytes().u32(0x10000).u16(all.length, high * 16, Math.log2(high), (all.length - high) * 16), body: Buffer[] = [];
  const sum = (data: Buffer): number => { let s = 0; const whole = Buffer.concat([data, Buffer.alloc((4 - data.length % 4) % 4)]); for (let i = 0; i < whole.length; i += 4) s = (s + whole.readUInt32BE(i)) >>> 0; return s; };
  let offset = 12 + all.length * 16;
  for (const [tag, data] of all) {
    directory.u8(...Buffer.from(tag, 'latin1')).u32(sum(data), offset, data.length);
    const whole = Buffer.concat([data, Buffer.alloc((4 - data.length % 4) % 4)]); body.push(whole); offset += whole.length;
  }
  const font = Buffer.concat([directory.done(), ...body]), head = 12 + all.findIndex(([tag]) => tag === 'head') * 16;
  font.writeUInt32BE((0xb1b0afba - sum(font)) >>> 0, font.readUInt32BE(head + 8) + 8);
  return font;
}

// ---------- the stylesheet ----------
const RING = 2, FACE = 33, EDGE = 18;
const press = (label = ''): CampPress => ({ id: 'x', label, x: 0, y: 0, w: FACE, h: FACE });
/** How far the corners lie over the runs between them. */
const OVER = 2;
/** Where the nine pieces lie: corners on top, runs under them, the middle under everything. Pieces that only touched each
 * other let the ground through in thin lines wherever their edges fall between two screen pixels (BUG-185). */
export function piecesLie(x: number, y: number): string {
  const along = `calc(100% - ${(x - OVER) * 2}px)`, down = `calc(100% - ${(y - OVER) * 2}px)`, X = `${x}px`, Y = `${y}px`;
  return `background-origin:border-box;background-clip:border-box;background-repeat:no-repeat;background-position:0 0,100% 0,0 100%,100% 100%,50% 0,50% 100%,0 50%,100% 50%,50% 50%;background-size:${`${X} ${Y},`.repeat(4)}${along} ${Y},${along} ${Y},${X} ${down},${X} ${down},${along} ${down}`;
}
/** Cuts a drawing into nine: the corners are x wide and y high, and one line of each run is enough. */
export function pieces(drawing: Paper, x: number, y: number): readonly { readonly paper: Paper; readonly part: string }[] {
  const { width: W, height: H, rgba } = drawing, at = (i: number, j: number): string => rgba.subarray((j * W + i) * 4, (j * W + i) * 4 + 4).join();
  // under the corners lies the run, so there both have to look the same
  for (let j = 0; j < H; j += 1) for (let i = x - OVER; i < W - x + OVER; i += 1) if (at(i, j) !== at(x, j)) throw new Error(`The corner is still going on at ${i}, ${j}`);
  for (let i = 0; i < W; i += 1) for (let j = y - OVER; j < H - y + OVER; j += 1) if (at(i, j) !== at(i, y)) throw new Error(`The corner is still going on at ${i}, ${j}`);
  const cutOut = (part: string, left: number, top: number, w: number, h: number) => {
    const paper = new Paper(w, h);
    for (let j = 0; j < h; j += 1) paper.rgba.set(rgba.subarray(((top + j) * W + left) * 4, ((top + j) * W + left + w) * 4), j * w * 4);
    return { paper, part };
  };
  return [cutOut('left top', 0, 0, x, y), cutOut('right top', W - x, 0, x, y), cutOut('left foot', 0, H - y, x, y), cutOut('right foot', W - x, H - y, x, y),
    cutOut('top', x, 0, 1, y), cutOut('foot', x, H - y, 1, y), cutOut('left', 0, y, x, 1), cutOut('right', W - x, y, x, 1), cutOut('middle', x, y, 1, 1)];
}
const layers = (paper: Paper, x: number, y: number): string => pieces(paper, x, y).map(piece => url(piece.paper)).join(',');
/** A button of the kit with room for its ring, at any size that is not smaller than its corners. */
export function buttonDrawing(kind: 'main' | 'button', look: Partial<CampLook> = {}, w = FACE, h = FACE): Paper {
  const paper = new Paper(w + RING * 2, h + RING * 2, RING, RING, look);
  (kind === 'main' ? main : button)(paper, { ...press(), w, h }); return paper;
}
/** What is said, without its symbol. */
export function noticeDrawing(one: CampSays, w = 81): Paper { const paper = new Paper(w, 44, 0, 0, {}, false); notice(paper, 0, 0, w, { says: one, title: '' }); return paper; }
const PANE = { edge: 8, line: 2, see: .902 } as const;
/** The lit edge of a pane, without the see-through ground: two of those over each other would be darker. */
export function paneDrawing(w = 17, h = 17): Paper { const paper = new Paper(w, h); glass(paper, 0, 0, w, h, { see: 0 }); return paper; }
/** The well of a field in plain lines, under its drawn edge. Browsers take the background of a field they fill in
 * themselves, so its edge stays one drawing, and what would shine through between its pieces is this. */
const under = (edge: Colour, next: Colour = LOOK.well): string => `inset 0 0 0 1px ${LOOK.rim},inset 0 0 0 2px ${edge},inset 0 0 0 3px ${next},inset 0 0 0 60px ${LOOK.well}`;
const BEAM = { run: 118, end: 7, low: 36, high: 48 } as const;
const written = (look: Partial<CampLook> = {}, note?: CampNote): string => drawn(13, 13, c => { field(c, 0, 0, 13, { id: 'x', label: '', editor: new CanvasTextEditor({ value: '', maxLength: 1 }), bare: true, h: 13, ...(note && { note }) }); }, look);
/** The kit has no box to tick on the canvas, so this one is made of its brass, its well and its green. */
const box = (on: boolean, focused = false): string => drawn(24, 24, c => {
  const outside = plate(24, 24, cut(4)), G = TONES.green, rim = focused ? { l: '#ffffff', s: '#9fb0c4' } : BRASS;
  c.pixels('box', 0, 0, 24, 24, (i, j) => { const r = outside(i, j); return !r ? null : r.d === 0 ? LOOK.rim : r.d === 1 ? (r.l > 0 ? rim.l : rim.s) : r.d === 2 ? LOOK.rim : on ? (r.d === 3 && r.l > 0 ? G.l : G.f) : LOOK.well; });
  if (on) icon(c, 2, 2, 'check', LOOK.text);
});
const symbol = (name: Parameters<typeof icon>[3], colour: Colour, foot?: Colour): string => drawn(20, 20, c => { icon(c, 0, 0, name, colour, foot); });
const says = ['waiting', 'refused', 'working', 'trouble'] as const;

/** Which form of the markup this stylesheet is for. Raise it when class names or their meaning change; the file's address
 * carries it, so an account server that has not been renewed yet keeps the file it knows. */
export const SIGN_IN_STYLE = 1;
/** The whole stylesheet: letters and pictures lie in it, so nothing else is fetched. One CSS pixel is one design pixel. */
export function signInStyle(camp: string): string {
  const main_ = (look: Partial<CampLook> = {}) => layers(buttonDrawing('main', look), EDGE, EDGE), plain = (look: Partial<CampLook> = {}) => layers(buttonDrawing('button', look), EDGE, EDGE);
  const beam = (h: number, from: number, w: number) => drawn(w, h, c => { plank(c, 0, 0, BEAM.run + 14, h, { nails: false }); }, {}, -from);
  const pictures: Record<string, string> = {
    main: main_(), 'main-over': main_({ hovered: true }), 'main-focus': main_({ focused: true }), 'main-down': main_({ pressed: true }), 'main-off': main_({ disabled: true }),
    button: plain(), 'button-over': plain({ hovered: true }), 'button-focus': plain({ focused: true }), 'button-down': plain({ pressed: true }), 'button-off': plain({ disabled: true }),
    field: written(), 'field-focus': written({ focused: true }), 'field-bad': written({}, ['bad', '']),
    box: box(false), 'box-focus': box(false, true), 'box-on': box(true), 'box-on-focus': box(true, true),
    ...Object.fromEntries(says.map(one => [`says-${one}`, layers(noticeDrawing(one), 40, 10)])),
    cross: symbol('cross', LOOK.bad), 'cross-white': symbol('cross', '#ffffff'), 'check-white': symbol('check', '#ffffff'), 'hourglass-white': symbol('hourglass', '#ffffff'), left: symbol('left', LOOK.link),
    pane: layers(paneDrawing(), PANE.edge, PANE.edge),
    // the ends of the beam, and one length of its wood
    ...Object.fromEntries(([['', BEAM.low], ['-high', BEAM.high]] as const).flatMap(([name, h]) => [[`beam${name}`, `${beam(h, 0, BEAM.end)},${beam(h, BEAM.run + 14 - BEAM.end, BEAM.end)}`], [`beam-wood${name}`, beam(h, BEAM.end - 4, BEAM.run)]])),
  };
  const faces = (['text', 'bold', 'title'] as const).map(name => `@font-face{font-family:"Hearth ${name}";font-weight:normal;src:url(data:font/ttf;base64,${hearthWebFont(name).toString('base64')}) format("truetype")}`);
  const [r, g, b] = [1, 3, 5].map(from => parseInt(LOOK.glass.slice(from, from + 2), 16)), ground = `rgba(${r},${g},${b},${PANE.see})`;
  // the ground of the pane is one piece, inside its edge
  const withGround = piecesLie(PANE.edge, PANE.edge).replace(/(background-position:[^;]*)/u, '$1,50% 50%').replace(/(background-size:[^;]*)/u, `$1,calc(100% - ${PANE.line * 2}px) calc(100% - ${PANE.line * 2}px)`);
  const sheet = `
:root{${Object.entries(pictures).map(([name, value]) => `--${name}:${value}`).join(';\n')};
--text:${LOOK.text};--muted:${LOOK.muted};--gold:${LOOK.gold};--gold-dark:${LOOK.goldDark};--link:${LOOK.link};--bad:${LOOK.bad};--soft:${LOOK.soft};--rim:${LOOK.rim};--night:${LOOK.night};--title:${LOOK.title};--ink:${TONES.peach.ink}}
*{box-sizing:border-box}
html.kit{height:100%;background:transparent;color-scheme:dark;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.kit body{margin:0;min-height:100%;color:var(--text);font:16px/18px "Hearth text",sans-serif;font-synthesis:none;font-kerning:normal;image-rendering:pixelated;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;-webkit-tap-highlight-color:transparent;overflow-wrap:break-word}
.kit[data-smooth=off] body{-webkit-font-smoothing:none;-moz-osx-font-smoothing:auto}
.kit p,.kit h1,.kit h2,.kit ul{margin:0;padding:0;font:inherit;list-style:none}
.kit [hidden],.kit .required,.kit .subtitle,.kit footer:empty{display:none!important}
.kit #kc-content-wrapper,.kit #kc-form-wrapper{display:flex;flex-direction:column}
.kit form{margin:0}

/* words over fields, and fields */
.kit-row{margin:0 0 14px}
.kit-row:empty{display:none}
.kit-two{display:flex;gap:14px}
.kit-two>.kit-row{flex:1 1 0;min-width:0}
.kit-label{display:block;height:20px;font:16px/16px "Hearth bold",sans-serif;white-space:nowrap}
.kit-row:focus-within>.kit-label,.kit-row:focus-within>.kit-over>.kit-label{color:var(--gold)}
.kit-field{display:block;width:100%;height:44px;margin:0;padding:0 14px;border:0 solid transparent;border-radius:0;outline:0;appearance:none;background:none;border-image:var(--field) 6 fill/6px stretch;color:var(--text);caret-color:var(--gold);font:16px/18px "Hearth text",sans-serif;border-radius:6px;box-shadow:${under('#59628a')}}
.kit-field::placeholder{color:#a19bb0;opacity:1}
.kit-field[aria-invalid=true]{border-image-source:var(--field-bad);box-shadow:${under('#d63c40')}}
.kit-field:focus{border-image-source:var(--field-focus);box-shadow:${under(LOOK.gold, LOOK.goldDark)}}
.kit-field:autofill{-webkit-text-fill-color:var(--text);transition:background-color 99999s}
.kit-field::selection{background:#3d4a80}
.kit-pass{position:relative}
.kit-pass .kit-field{padding-right:64px}
.kit-eye{position:absolute;right:4px;top:0;width:58px;height:44px;padding:0;border:0;background:none;color:var(--link);font:inherit;cursor:pointer;outline:0}
.kit-eye:hover,.kit-eye:focus-visible{color:#fff}
.kit-eye i{font-style:normal;border-bottom:1px solid var(--gold-dark)}
.kit-eye .kit-show::before{content:"Show"}
.kit-eye .kit-hide::before{content:"Hide"}
.kit-note{display:block;margin:6px 0 0;padding:1px 0 1px 24px;min-height:20px;color:var(--bad);background:var(--cross) 0 0/20px 20px no-repeat}
.kit-help{margin:6px 0 0;color:var(--muted)}

/* one line under the fields: stay signed in, and the way out of a forgotten password */
.kit-line{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;column-gap:12px}
.kit-line>*:empty,.kit-line>:not(:has(*)){display:none}
.kit #kc-form-buttons{width:100%}
.kit .checkbox label{display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer}
.kit input[type=checkbox]{flex:none;appearance:none;width:24px;height:24px;margin:0;border:0;outline:0;background:var(--box);cursor:pointer}
.kit input[type=checkbox]:checked{background-image:var(--box-on)}
.kit input[type=checkbox]:focus-visible{background-image:var(--box-focus)}
.kit input[type=checkbox]:checked:focus-visible{background-image:var(--box-on-focus)}
.kit a{color:var(--link);text-decoration:none;border-bottom:1px solid var(--gold-dark);outline:0}
.kit a:hover{color:#fff0c8;border-color:currentColor}
.kit a:focus-visible{color:#fff;border-color:#fff}
.kit #kc-form-options a,.kit .kit-line a{position:relative}
.kit #kc-form-options a::after,.kit .kit-line a::after{content:"";position:absolute;inset:-13px -6px}

/* buttons */
/* the ring lies outside the button, on an edge that takes no room */
.kit-main,.kit-button,.kit #kc-registration a,.kit .kit-other a{display:block;margin:-${RING}px;border:${RING}px solid transparent;border-radius:0;outline:0;appearance:none;background-color:transparent;background-image:var(--button);${piecesLie(EDGE, EDGE)};text-align:center;white-space:nowrap;cursor:pointer;box-shadow:none}
.kit-main{width:calc(100% + ${RING * 2}px);height:56px;padding:0 16px 4px;background-image:var(--main);color:var(--text);font:20px/20px "Hearth title",sans-serif;text-shadow:0 1px 0 #0f3a26}
.kit a.kit-main{height:56px;margin-top:14px;padding:14px 16px 18px;border-bottom:${RING}px solid transparent;color:var(--text)}
.kit-main:hover{background-image:var(--main-over)}
.kit-main:focus-visible{background-image:var(--main-focus)}
.kit-main:active{background-image:var(--main-down);padding:0 16px 2px}
.kit-main:disabled,.kit-main[aria-disabled=true]{background-image:var(--main-off);color:#d3ccbd;text-shadow:none;padding:0 16px;cursor:default}
.kit-button,.kit #kc-registration a,.kit .kit-other a{height:48px;padding:11px 13px 15px;color:var(--ink);font:16px/18px "Hearth bold",sans-serif;background-image:var(--button)}
.kit-button:hover,.kit #kc-registration a:hover,.kit .kit-other a:hover{color:var(--ink);background-image:var(--button-over)}
.kit-button:focus-visible,.kit #kc-registration a:focus-visible,.kit .kit-other a:focus-visible{color:var(--ink);background-image:var(--button-focus)}
.kit-button:active,.kit #kc-registration a:active,.kit .kit-other a:active{background-image:var(--button-down);padding:12px 13px 14px}
.kit-button:disabled{background-image:var(--button-off);color:#fff2dc}
.kit-button+.kit-button,.kit-main+.kit-button{margin-top:8px}

/* what is going on */
.kit-says{display:block;position:relative;min-height:44px;margin:0 0 16px;padding:13px 12px 13px 44px;border:0;background-image:var(--says-refused);${piecesLie(40, 10)}}
.kit-says::before{content:"";position:absolute;left:8px;top:calc(50% - 10px);width:20px;height:20px;background:var(--cross-white)}
.kit-says.alert-success{background-image:var(--says-working)}.kit-says.alert-success::before{background-image:var(--check-white)}
.kit-says.alert-info,.kit-says.alert-warning{background-image:var(--says-waiting)}.kit-says.alert-info::before,.kit-says.alert-warning::before{background-image:var(--hourglass-white)}
.kit-says .pf-c-alert__icon{display:none}
.kit .instruction,.kit #kc-info-wrapper{color:var(--text)}
.kit .instruction+.instruction,.kit .instruction+p,.kit p+p{margin-top:14px}
.kit b,.kit strong{font:16px/18px "Hearth bold",sans-serif;color:var(--gold)}

/* the last line: another way */
.kit-foot{margin:16px 0 0;padding:14px 0 0;border-top:1px solid var(--soft);box-shadow:inset 0 1px 0 var(--rim);color:var(--muted)}
.kit #kc-registration>span,.kit .kit-other{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;color:var(--muted)}
.kit .kit-back{display:block;width:max-content;margin:14px auto 0}
.kit .kit-back a,.kit a.kit-back{padding-left:0}
.kit .kit-back::before{content:"";display:inline-block;width:20px;height:20px;margin:-4px 6px -6px 0;background:var(--left)}

/* on its own page: the same camp and the same card */
html.kit:not(.framed){background:var(--night) url(${camp}) 34% 50%/cover no-repeat fixed;image-rendering:pixelated}
html.kit:not(.framed) body{display:grid;place-items:center;min-height:100vh;min-height:100dvh;padding:16px}
html.kit:not(.framed) .kit-page{width:min(402px,100%)}
html.kit:not(.framed) #kc-header{display:none}
html.kit:not(.framed) .kit-card{padding:0 20px 20px;border:0;background-image:var(--pane),linear-gradient(${ground},${ground});${withGround}}
html.kit:not(.framed) .kit-beam{height:36px;margin:0 -23px 18px;padding:7px 23px 0;border:0;position:relative;isolation:isolate;background:var(--beam);background-position:0 0,100% 0;background-repeat:no-repeat}
html.kit:not(.framed) .kit-beam::before{content:"";position:absolute;z-index:-1;inset:0 ${BEAM.end - 4}px;background:var(--beam-wood)}
html.kit:not(.framed) .kit-beam h1{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text);font:20px/20px "Hearth title",sans-serif;text-shadow:0 1px 0 #2a1018}
@media (pointer:coarse){html.kit:not(.framed) .kit-beam{height:48px;padding-top:13px;background-image:var(--beam-high)}html.kit:not(.framed) .kit-beam::before{background-image:var(--beam-wood-high)}}

/* inside the game: the game draws scene, card and title, so only what is on the card is left */
html.framed,html.framed body{background:transparent;overflow-x:hidden}
html.framed body{padding:3px 3px 4px}
html.framed #kc-header{display:none}
html.framed .kit-beam{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
html.framed .kit-page{animation:kit-in .18s steps(3)}

/* a phone held sideways: everything still within reach, only closer together */
.framed.low .kit-row{margin-bottom:8px}
.framed.low .kit-label{height:18px}
.framed.low .kit-field,.framed.low .kit-eye{height:40px}
.framed.low .checkbox label{min-height:36px}
.framed.low .kit-main{height:50px}
.framed.low .kit-says{min-height:0;margin-bottom:8px;padding-top:5px;padding-bottom:5px}
.framed.low .kit-foot{margin-top:8px;padding-top:6px}
.framed.low .kit-back{margin-top:8px}
@keyframes kit-in{from{opacity:0}}
@media (prefers-reduced-motion:reduce){html.framed .kit-page{animation:none}}
`;
  return `/* Written by "npm run sign-in:style" from the UI kit; do not edit by hand (wiki: Architecture/Auth). */\n${faces.join('\n')}${sheet}`;
}
