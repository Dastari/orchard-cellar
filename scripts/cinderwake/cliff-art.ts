/**
 * Draws the ground of Cinderwake: its cliffs, its stairs and its ash. Rims, walls and corners reach right up to the borders of their tiles, so they close by
 * themselves wherever a cliff turns.
 *   npx tsx scripts/cinderwake/cliff-art.ts      writes packages/assets/tiles/tile_cf_cinder_escarpment.tile.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ash } from '../cinderwake-geology-art.js';

type Picture = string[][];
const SIZE = 16, blank = (): Picture => Array.from({ length: SIZE }, () => Array<string>(SIZE).fill('.'));
const rows = (picture: Picture): string[] => picture.map(row => row.join(''));
const noise = (x: number, y: number): number => { let n = Math.imul(x + 471, 374761393) + Math.imul(y + 113, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

/** Basalt columns, lit from the left: where each begins, and its tones from left to right. The same on every tile, so a column runs down the whole wall. */
const COLUMNS = [[0, 'cfedb'], [5, 'dfeddb'], [11, 'cfedb']] as const;
const columnAt = (x: number) => { const [from, tones] = COLUMNS.findLast(([start]) => start <= x)!; return { from, tone: tones[x - from]! }; };
const DARKER: Readonly<Record<string, string>> = { i: 'h', h: 'f', f: 'e', e: 'd', d: 'c', c: 'b', b: 'a', a: 'a' };
function rock(x: number, y: number, course: number): string {
  const { from, tone } = columnAt(x), crack = 3 + Math.floor(noise(from, course) * 11);
  if (tone === 'b') return 'a';
  return y === crack ? DARKER[tone]! : y === crack + 1 && tone !== 'c' ? 'f' : tone;
}
type Join = 'left' | 'middle' | 'right';
const JOINS: readonly Join[] = ['left', 'middle', 'right'];
/** The end of a wall stands clear against the ground behind it. */
const ended = (tone: string, x: number, join: Join): string => join === 'left' && x === 0 || join === 'right' && x === 15 ? 'a' : join === 'right' && x > 12 ? DARKER[tone]! : tone;

/** Broken stones along the rim: how far each pixel of it reaches in. A nought is the crack between two of them. */
const REACH = [3, 4, 4, 5, 4, 0, 3, 4, 3, 0, 4, 5, 5, 5, 4, 2] as const;
/** One pixel of the rim, `along` it and `into` the land; '.' leaves the ash as it is. The light comes from the north-west. */
function rim(along: number, into: number, lit: boolean): string {
  const reach = REACH[along]!, first = (REACH[along - 1] ?? 0) < 3, last = (REACH[along + 1] ?? 0) < 3;
  if (into === 0) return 'a'; if (reach === 0) return into < 3 ? 'b' : '.'; if (into > reach) return '.'; if (into === reach) return 'b';
  if (last && reach > 2) return lit ? 'c' : 'd'; if (into === 1) return first && lit ? 'i' : 'h';
  return into === 2 && !first && lit ? 'h' : 'f';
}
const LIP = [4, 4, 3, 3, 4, 4, 5, 5, 4, 3, 3, 4, 5, 5, 4, 4] as const;

type Side = 'north' | 'east' | 'west';
function lay(picture: Picture, side: Side, from = 0, to = 15): void {
  for (let along = from; along <= to; along += 1) for (let into = 0; into < 6; into += 1) {
    const tone = rim(along, into, side !== 'east'); if (tone === '.') continue;
    const [x, y] = side === 'north' ? [along, into] : side === 'west' ? [into, along] : [15 - into, along]; picture[y]![x] = tone;
  }
}
/** The block at a corner, where two rims meet. */
function block(picture: Picture, east: boolean, top = 0): void {
  const shape = ['aaaaa.', 'aaihhb', 'aihhfb', 'ahhffb', 'ahffeb', '.bbbb.'];
  shape.forEach((line, y) => [...line].forEach((tone, x) => { if (tone !== '.') picture[top + y]![east ? 15 - x : x] = east && tone === 'i' ? 'h' : tone; }));
}
/** The front rim: ash runs up to a broken lip, and the columns begin under it. */
function front(join: Join): Picture {
  const picture = blank(); if (join === 'left') lay(picture, 'west'); if (join === 'right') lay(picture, 'east');
  for (let x = 0; x < SIZE; x += 1) { const lip = LIP[x]!; for (let y = lip; y < SIZE; y += 1) picture[y]![x] = ended(y === lip ? 'h' : y === lip + 1 ? 'i' : y === lip + 2 ? 'b' : rock(x, y, 0), x, join); }
  return picture;
}
const shaft = (join: Join, course = 1): Picture => blank().map((row, y) => row.map((_, x) => ended(rock(x, y, course), x, join)));
/** The foot stands on the ash with rubble, or in the sea with a wet line. */
function foot(join: Join, wet: boolean): Picture {
  const picture = shaft(join, 2);
  for (let x = 0; x < SIZE; x += 1) { const end = 12 + [1, 0, 0, 1, 2, 1, 1, 0, 0, 1, 2, 1, 0, 0, 1, 2][x]!; for (let y = end; y < SIZE; y += 1) picture[y]![x] = wet ? y === end ? 'b' : 'a' : y === end ? 'a' : y === end + 1 ? 'b' : noise(x, y) < 0.3 ? 'f' : 'e'; }
  return picture;
}
function piece(paint: (picture: Picture) => void): Picture { const picture = blank(); paint(picture); return picture; }
/** An inner corner below: the rim of the next tile south goes on up to the lip of the tile beside it. */
const inner = (east: boolean): Picture => piece(picture => { lay(picture, east ? 'east' : 'west', 4); const x = (into: number) => east ? 15 - into : into; for (let into = 0; into < 5; into += 1) { picture[4]![x(into)] = into === 4 ? 'b' : 'h'; picture[5]![x(into)] = into === 0 ? 'i' : into === 4 ? 'b' : 'h'; } });
/** Frame by frame, in the order that the volcanic tile set of @orchard/sim gives them; 19-21 are the foot of a wall in the sea. */
export function cliffFrames(): string[][] {
  const whole = piece(() => undefined).map((row, y) => row.map((_, x) => noise(x, y) < 0.1 ? 'e' : 'f'));
  return [
    piece(picture => { lay(picture, 'north'); lay(picture, 'west'); block(picture, false); }), piece(picture => lay(picture, 'north')), piece(picture => { lay(picture, 'north'); lay(picture, 'east'); block(picture, true); }),
    piece(picture => lay(picture, 'west')), whole, piece(picture => lay(picture, 'east')),
    ...JOINS.map(front), ...JOINS.map(join => shaft(join)), ...JOINS.map(join => foot(join, false)),
    inner(true), inner(false), piece(picture => block(picture, true)), piece(picture => block(picture, false)),
    ...JOINS.map(join => foot(join, true)),
  ].map(rows);
}

/** Steps as wide as the road, of the stone it is paved with, between two kerbs. Three courses: the top, the flight and the last step on the ground. */
export function stairFrames(): string[][] {
  const TREADS = [[0, 'l'], [1, 'H'], [2, 'm'], [3, 'm'], [4, 'J'], [5, 'J'], [6, 'j'], [7, 's']] as const, joints = [7, 3, 11, 5];
  const course = (row: number, join: Join): Picture => blank().map((line, y) => line.map((_, x) => {
    const step = Math.floor(y / 8) + row * 2, tone = TREADS[y % 8]![1], out = join === 'left' ? x : join === 'right' ? 15 - x : 9;
    if (row === 0 && y < 8) return out === 0 ? 'j' : out === 1 ? 'l' : out === 2 ? 'J' : y === 7 ? 'j' : (x === joints[0] ? 'J' : y === 0 ? 'H' : 'm');
    if (out < 4) return out === 0 ? 'k' : out === 3 ? 'j' : y % 8 === 7 ? 'j' : out === 1 ? join === 'left' ? 'l' : 'm' : join === 'left' ? 'm' : 'J';
    if (row === 2 && y >= 12) return y === 12 ? 'k' : y === 13 ? 's' : '.';
    return y % 8 > 1 && y % 8 < 6 && (x + step * 5) % 16 === joints[step % 4] ? 'j' : tone;
  }));
  return [0, 1, 2].flatMap(row => JOINS.map(join => rows(course(row, join))));
}

/** The ash floor, eight by eight tiles without a visible repeat. */
export const ashFrames = (): string[][] => Array.from({ length: 64 }, (_, i) => rows(blank().map((row, y) => row.map((_, x) => ash((i % 8) * 16 + x, Math.floor(i / 8) * 16 + y, false)))));
/** Everything on the sheet, in the order that packages/engine/src/cinderwake-terrain.ts counts by: 22 cliff tiles, 9 of stairs, 64 of ash. */
export const sheetFrames = (): string[][] => [...cliffFrames(), ...stairFrames(), ...ashFrames()];
/** What the old palette of the cliffs lacks: the tones of the ash and of the paving. */
export const MORE_TONES: Readonly<Record<string, string>> = { g: '#706070ff', R: '#645464ff', s: '#2b2733ff', k: '#1d1828ff', j: '#484453ff', J: '#525462ff', m: '#78828cff', H: '#96a4abff', l: '#b6b8b9ff' };

const PATH = new URL('../../packages/assets/tiles/tile_cf_cinder_escarpment.tile.json', import.meta.url);
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sheet = JSON.parse(readFileSync(PATH, 'utf8')) as { frames: { base: string[][] }; sourcePalette: Record<string, string> };
  sheet.frames.base = sheetFrames(); const drawn = new Set(sheet.frames.base.flat().join(''));
  if (sheet.frames.base.some(frame => frame.length !== SIZE || frame.some(row => row.length !== SIZE))) throw new Error('a tile is not 16 by 16');
  sheet.sourcePalette = Object.fromEntries(Object.entries({ ...sheet.sourcePalette, ...MORE_TONES }).filter(([tone]) => drawn.has(tone)));
  writeFileSync(PATH, `${JSON.stringify(sheet, null, 2)}\n`); console.log(`${sheet.frames.base.length} tiles`);
}
