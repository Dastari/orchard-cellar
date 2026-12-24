import { chance, cloud, CREAM, DeedPixels, INK, PALE, PAPER, RULE, SEPIA } from './pixels.js';

/** The corner at the lower left that rolled up, in pixels. */
const CURL = 26;
export interface PaperOptions {
  /** Which worn edges it has. */
  readonly seed: number;
  /** The lower end is still rolled up. */
  readonly rolled?: boolean;
}

/** A bare sheet of old parchment. */
export function paper(width: number, height: number, { seed, rolled = false }: PaperOptions): DeedPixels {
  const sheet = new DeedPixels(width, height), curl = rolled ? 0 : CURL;
  // Every edge is uneven, and has a few nicks. Sides: left, right, top, bottom.
  const worn = (at: number, side: number): number => {
    let deep = 0;
    for (let k = 0; k < 4; k += 1) {
      const middle = chance(k + 3, side * 5 + seed * 7) * (side < 2 ? height : width), most = 2 + chance(k, side + 90) ** 2 * 8, wide = 3 + chance(k, side + 50) * 9, far = Math.abs(at - middle);
      if (far < wide) deep = Math.max(deep, Math.round(most * (1 - far / wide)));
    }
    return deep + Math.floor(cloud(at / 26, side + seed * 9) * 3.2 + cloud(at / 6, side + 40 + seed * 9) * 2.2);
  };
  const across = Array.from({ length: height }, (_, y) => [worn(y, 0), worn(y, 1)] as const), down = Array.from({ length: width }, (_, x) => [worn(x, 2), worn(x, 3)] as const);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    let deep = Math.min(x - across[y]![0], width - 1 - across[y]![1] - x, y - down[x]![0], rolled ? 99 : height - 1 - down[x]![1] - y);
    const cut = curl === 0 ? 99 : x - 3 + height - 4 - y - curl;
    if (deep < 0 || cut < 0) continue;
    if (cut < 2) deep = 0;
    const tone = cloud(x / 34, y / 30 + seed) * .7 + cloud(x / 8, y / 8 + seed) * .3, edge = deep - cloud(x / 9, y / 9 + 77) * 7;
    sheet.set(x, y, deep === 0 ? '#5f3a30' : deep === 1 ? '#a3724a' : edge < 1 ? '#cda269' : edge < 5 ? '#dfbd85' : edge < 10 ? '#ebd09d' : chance(x, y) < .0018 ? '#dcba84' : tone > .62 ? CREAM : tone < .36 ? '#eed6a6' : PAPER);
  }
  if (rolled) roll(sheet); else curled(sheet);
  return sheet;
}
/** The back of the corner, lit from the left, and its shade on the sheet. */
function curled(sheet: DeedPixels): void {
  const left = 3, top = sheet.height - 4 - CURL;
  for (let i = 0; i <= CURL; i += 1) for (let j = 0; j <= i; j += 1) {
    const far = i - j;
    sheet.set(left + i, top + j, far === 0 || j === 0 || i === CURL ? '#6d4434' : far < 4 ? '#b98a58' : far < 9 ? '#d4ab74' : far < 15 ? '#e6c792' : '#f1dbae');
  }
  for (let j = 0; j <= CURL; j += 1) for (let n = 1; n < 4; n += 1) sheet.tint(left + CURL + n, top + j, .88, .84, .8);
}
/** The part that is still rolled up, along the lower edge. */
function roll(sheet: DeedPixels): void {
  const tones = ['#5f3a30', '#c99d66', '#e9cd98', CREAM, PAPER, '#e2c08a', '#cba069', '#a97a4e', '#8a5a3c', '#5f3a30'], { width, height } = sheet, top = height - tones.length;
  tones.forEach((tone, j) => { for (let x = 0; x < width; x += 1) sheet.set(x, top + j, x < 1 || x > width - 2 ? '#5f3a30' : tone); });
  for (let j = 1; j < 5; j += 1) for (let x = 2; x < width - 2; x += 1) sheet.tint(x, top - j, 1 - .07 * (5 - j));
  // The turns of the roll, seen from its ends.
  for (let j = 1; j < 9; j += 1) for (let i = 1; i < 6; i += 1) for (const x of [i, width - 1 - i]) sheet.set(x, top + j, Math.floor(Math.hypot(i - 3, (j - 4.5) * .8) * 1.2) % 2 === 1 ? '#8a5a3c' : '#e2c08a');
}
/** Where it was folded for years: a worn line beside a light ridge, over everything that is drawn there. */
export function creases(sheet: DeedPixels, across: readonly number[], down: readonly number[]): void {
  const fold = (x: number, y: number, dx: number, dy: number, worn: number): void => { if (worn > .3) sheet.tint(x, y, .91, .88, .84); if (worn > .42) sheet.tint(x + dx, y + dy, 1.04, 1.05, 1.08); };
  for (const y of across) for (let x = 4; x < sheet.width - 4; x += 1) fold(x, y, 0, 1, cloud(x / 11, y));
  for (const x of down) for (let y = 4; y < sheet.height - 4; y += 1) fold(x, y, 1, 0, cloud(x, y / 11));
}

const ORNAMENT = ['XXXXXXXXXXX....', 'X..........XX..', 'X..XXX.......X.', 'X.X...X......X.', 'X.X.X..X...XX..', 'X.X..XX..XX....', 'X..X...XX......', 'X...XXX.X......', 'X......X.......', 'X.....X........', 'X....X.........', '.X...X.........', '.X...X.........', '..X.X..........', '...X...........'];
/** A double line with an ornament in every corner but the one that is rolled up. */
export function border(sheet: DeedPixels, inset: number): void {
  const { width, height } = sheet, right = width - 1 - inset, bottom = height - 1 - inset, long = ORNAMENT.length;
  const draw = (x: number, y: number, colour: string, part: number): void => { if (x - inset >= 19 || bottom - y >= 19) sheet.ink(x, y, colour, part); };
  for (let x = inset + long; x <= right - long; x += 1) for (const [y, colour] of [[inset, RULE], [bottom, RULE], [inset + 3, PALE], [bottom - 3, PALE]] as const) draw(x, y, colour, .9);
  for (let y = inset + long; y <= bottom - long; y += 1) for (const [x, colour] of [[inset, RULE], [right, RULE], [inset + 3, PALE], [right - 3, PALE]] as const) draw(x, y, colour, .9);
  ORNAMENT.forEach((row, j) => { for (let i = 0; i < long; i += 1) if (row[i] === 'X') for (const [x, y] of [[inset + i, inset + j], [right - i, inset + j], [inset + i, bottom - j], [right - i, bottom - j]] as const) draw(x, y, RULE, .95); });
}
/** The frame of the survey drawing: a fine line, a scale of ten fields, a fine line. Answers its side. */
export function plate(sheet: DeedPixels, x: number, y: number, land: number): number {
  const band = plateBand(land), side = land + 2 * band;
  sheet.fill(x, y, side, side, INK); sheet.fill(x + 1, y + 1, side - 2, side - 2, CREAM);
  for (let i = 0; i < land; i += 1) if (Math.floor(i * 10 / land) % 2 === 1) for (let k = 2; k < band - 2; k += 1) for (const [a, b] of [[band + i, k], [band + i, side - 1 - k], [k, band + i], [side - 1 - k, band + i]] as const) sheet.set(x + a, y + b, SEPIA);
  sheet.fill(x + band - 1, y + band - 1, land + 2, land + 2, INK); sheet.fill(x + band, y + band, land, land, CREAM);
  return side;
}
export const plateBand = (land: number): number => land > 200 ? 8 : 5;
const BULLET = [[2, 0], [1, 1], [2, 1], [3, 1], [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [1, 3], [2, 3], [3, 3], [2, 4]] as const;
export function bullet(sheet: DeedPixels, x: number, y: number, colour: string): void { for (const [i, j] of BULLET) sheet.set(x + i, y + j, colour); }
/** A line across with a small star in its middle. */
export function rule(sheet: DeedPixels, x: number, y: number, width: number): void {
  const middle = x + (width >> 1);
  for (let i = 0; i < width; i += 1) if (Math.abs(x + i - middle) < 5 || Math.abs(x + i - middle) > 8) sheet.ink(x + i, y, RULE, i < 6 || i > width - 7 ? .5 : .9);
  bullet(sheet, middle - 2, y - 2, SEPIA);
}
