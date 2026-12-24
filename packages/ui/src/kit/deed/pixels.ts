import { bringHearthDisplay, hearthLetters, hearthMetrics, hearthPens, hearthWidth, type HearthFace, type HearthLetter } from '../../hearth-font.js';
import { HEARTH_DISPLAY_FACE } from '../delve/title-face.js';
import type { Colour } from '../camp/shapes.js';

bringHearthDisplay(HEARTH_DISPLAY_FACE);

/** A picture in memory. The whole deed is painted pixel by pixel without a canvas, so tests and review pictures show exactly the game's sheet. */
export class DeedPixels {
  readonly data: Uint8ClampedArray;
  constructor(readonly width: number, readonly height: number, data?: Uint8ClampedArray) { this.data = data ?? new Uint8ClampedArray(width * height * 4); }
  copy(): DeedPixels { return new DeedPixels(this.width, this.height, this.data.slice()); }
  /** Where a pixel starts, or -1 beyond the picture. */
  at(x: number, y: number): number { return x < 0 || y < 0 || x >= this.width || y >= this.height ? -1 : (y * this.width + x) * 4; }
  filled(x: number, y: number): boolean { const o = this.at(x, y); return o >= 0 && this.data[o + 3] === 255; }
  set(x: number, y: number, colour: Colour): void {
    const o = this.at(x, y);
    if (o < 0) return;
    const value = colourValue(colour);
    this.data[o] = value >> 16; this.data[o + 1] = value >> 8 & 255; this.data[o + 2] = value & 255; this.data[o + 3] = 255;
  }
  fill(x: number, y: number, width: number, height: number, colour: Colour): void { for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) this.set(x + i, y + j, colour); }
  /** Lays a colour over what is there, as thin ink does. Nothing sticks where there is no paper. */
  ink(x: number, y: number, colour: Colour, part = 1): void {
    if (!this.filled(x, y)) return;
    const o = this.at(x, y), value = colourValue(colour);
    for (let c = 0; c < 3; c += 1) this.data[o + c]! += ((value >> (16 - 8 * c) & 255) - this.data[o + c]!) * part;
  }
  /** Shade or light: every colour times a number. */
  tint(x: number, y: number, red: number, green = red, blue = red): void {
    if (!this.filled(x, y)) return;
    const o = this.at(x, y);
    this.data[o]! *= red; this.data[o + 1]! *= green; this.data[o + 2]! *= blue;
  }
  lay(picture: Pick<DeedPixels, 'width' | 'height' | 'data'>, x: number, y: number): void {
    for (let j = 0; j < picture.height; j += 1) for (let i = 0; i < picture.width; i += 1) {
      const from = (j * picture.width + i) * 4, o = this.at(x + i, y + j);
      if (o >= 0 && picture.data[from + 3] === 255) for (let c = 0; c < 4; c += 1) this.data[o + c] = picture.data[from + c]!;
    }
  }
  /** One line; `y` is the top of the capitals. `pixel` may put every letter pixel elsewhere, or leave it out. */
  text(x: number, y: number, text: string, { face = 'text', colour = INK, align = 'left', pixel }: DeedTextOptions = {}): number {
    const width = deedWidth(text, face), left = Math.round(align === 'center' ? x - width / 2 : align === 'right' ? x - width : x), pens = hearthPens(text, face);
    let n = 0;
    for (const character of text) {
      const glyph = letter(face, character), pen = pens[n]!;
      n += 1;
      glyph?.rows.forEach((bits, row) => { for (let i = 0; i < glyph.width; i += 1) if (Math.floor(bits / 2 ** (glyph.width - 1 - i)) % 2 === 1) {
        const u = Math.round(pen) + glyph.left + i, v = glyph.top + row;
        if (pixel === undefined) this.set(left + u, Math.round(y) + v, colour); else pixel(u, v);
      } });
    }
    return width;
  }
}
export interface DeedTextOptions { readonly face?: HearthFace; readonly colour?: Colour; readonly align?: 'left' | 'center' | 'right'; readonly pixel?: (x: number, y: number) => void }

export const INK = '#3f2832', SEPIA = '#7a4632', RULE = '#a8714a', PALE = '#c9a070', RED = '#a01c2c', PEN = '#2b2a52', PAPER = '#f4e0b6', CREAM = '#f8e9c6';

const values = new Map<Colour, number>();
function colourValue(colour: Colour): number {
  let value = values.get(colour);
  if (value === undefined) values.set(colour, value = parseInt(colour.slice(1), 16));
  return value;
}
const faces = new Map<HearthFace, ReadonlyMap<string, HearthLetter>>();
/** The letter itself, without its accent when Hearth lacks that, or a question mark: a player's name may hold anything. */
function letter(face: HearthFace, character: string): HearthLetter | undefined {
  let known = faces.get(face);
  if (known === undefined) faces.set(face, known = new Map(hearthLetters(face).map(each => [each.character, each])));
  return known.get(character) ?? known.get(character.normalize('NFD').charAt(0)) ?? known.get('?');
}
export const deedWidth = (text: string, face: HearthFace = 'text'): number => Math.ceil(hearthWidth(text, face));
export const deedCap = (face: HearthFace): number => hearthMetrics(face).cap;
export function deedWrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line === '' ? word : `${line} ${word}`;
    if (line !== '' && deedWidth(longer) > width) { lines.push(line); line = word; } else line = longer;
  }
  lines.push(line);
  return lines;
}

/** Always the same number from 0 to 1 for the same place, and a soft field of them. */
export const chance = (x: number, y: number): number => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export function cloud(x: number, y: number): number {
  const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  return (chance(a, b) * (1 - s) + chance(a + 1, b) * s) * (1 - t) + (chance(a, b + 1) * (1 - s) + chance(a + 1, b + 1) * s) * t;
}
