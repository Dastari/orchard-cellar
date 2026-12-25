/**
 * Draws the mailboxes: one for a home in four coats, and the post box of a place. Each with the flag down and up.
 *
 *   npx tsx scripts/mailbox-art.ts            writes the sprites and their pictures at twice the size
 *   npx tsx scripts/mailbox-art.ts sheet.png  draws all of them beside each other, by day and at night, for people
 *
 * The colours are ramps of the Art Bible. Nothing is random.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';

const RAMPS = (JSON.parse(readFileSync('packages/assets/art-bible/ramps.json', 'utf8')) as { ramps: Record<string, { steps: string[] }> }).ramps;
const ramp = (name: string): string[] => RAMPS[name]!.steps;
const SHADOW = '#00000064';
type Cells = (string | null)[][];

class Sheet {
  readonly cells: Cells;
  constructor(readonly width: number, readonly height: number) { this.cells = Array.from({ length: height }, () => Array.from({ length: width }, () => null)); }
  dot(x: number, y: number, colour: string): void { if (x >= 0 && y >= 0 && x < this.width && y < this.height) this.cells[y]![x] = colour; }
  /** Every point of a box, coloured by its place in it; null leaves it out. */
  fill(x: number, y: number, width: number, height: number, colour: string | ((u: number, v: number) => string | null)): void {
    for (let v = 0; v < height; v += 1) for (let u = 0; u < width; u += 1) { const now = typeof colour === 'string' ? colour : colour(u, v); if (now !== null) this.dot(x + u, y + v, now); }
  }
  /** A dark line round everything drawn so far, inside its own edge, in the darkest step of what is there. */
  outline(dark: (colour: string) => string): void {
    const edge: [number, number, string][] = [];
    for (let y = 0; y < this.height; y += 1) for (let x = 0; x < this.width; x += 1) {
      const colour = this.cells[y]![x]; if (colour === null || colour === undefined) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => (this.cells[y + dy!]?.[x + dx!] ?? null) === null)) edge.push([x, y, dark(colour)]);
    }
    for (const [x, y, colour] of edge) this.dot(x, y, colour);
  }
  shade(x: number, y: number, width: number, height: number): void { this.fill(x, y, width, height, (u, v) => (this.cells[y + v]?.[x + u] ?? null) !== null || (v === 0 && (u < 1 || u >= width - 2)) || (v === height - 1 && u >= width - 1) ? null : SHADOW); }
}
const darkest = (colour: string): string => { for (const { steps } of Object.values(RAMPS)) if (steps.includes(colour)) return steps[0]!; return colour; };

/** How far a rounded top is cut in at a row counted from the top. */
const ROUND = [6, 4, 3, 2, 1, 1];
/** A post of split timber: light from the left, a crack that is not straight. */
function post(sheet: Sheet, x: number, y: number, width: number, height: number): void {
  const wood = ramp('OLDWOOD');
  sheet.fill(x, y, width, height, (u, v) => u < 2 ? wood[5]! : u >= width - 2 ? wood[2]! : (u === (v % 11 < 6 ? 3 : 4) && v % 13 > 3) ? wood[2]! : u < width / 2 ? wood[4]! : wood[3]!);
}
function envelope(sheet: Sheet, x: number, y: number, width: number, height: number, seal: string): void {
  const paper = ramp('CANVAS');
  sheet.fill(x, y, width, height, (u, v) => { const fold = Math.min(u, width - 1 - u) * (height - 3) / (width / 2); return u === 0 || v === 0 || u === width - 1 || v === height - 1 ? paper[2]! : Math.abs(v - fold) < 0.6 ? paper[3]! : v < fold ? paper[6]! : paper[5]!; });
  sheet.fill(x + Math.floor(width / 2) - 1, y + Math.floor(height / 2) - 1, 3, 3, (u, v) => u === 0 && v === 0 ? ramp('OXBLOOD')[4]! : seal);
}
function flag(sheet: Sheet, x: number, foot: number, up: boolean, cloth: readonly string[], length: number): void {
  const iron = ramp('IRON');
  if (up) {
    sheet.fill(x, foot - length, 2, length, (u) => iron[u === 0 ? 5 : 3]!);
    sheet.fill(x + 1, foot - length, 9, 7, (u, v) => u > 6 && Math.abs(v - 3) < u - 6 ? null : v < 2 ? cloth[5]! : v > 4 || u > 6 ? cloth[2]! : cloth[3]!);
  } else {
    // Folded down it lies along the side, with the cloth low at its end.
    sheet.fill(x, foot - 3, 2, 10, (u) => iron[u === 0 ? 4 : 2]!); sheet.fill(x, foot + 5, 4, 7, (u, v) => v < 2 ? cloth[4]! : u > 2 ? cloth[1]! : cloth[2]!);
  }
  sheet.fill(x - 1, foot - 2, 3, 3, (u, v) => u + v === 0 ? iron[6]! : iron[3]!);
}

/** The box of a home, 40 by 60 points: a tin box with a round top on a post. */
export function homeBox(coat: string, cloth: string, up: boolean): Cells {
  const sheet = new Sheet(42, 60), tin = ramp(coat), brass = ramp('BRASS'), wood = ramp('OLDWOOD'), leaf = ramp('HEDGE');
  post(sheet, 15, 34, 8, 22);
  // The back shows above the front, for one looks down on it a little.
  sheet.fill(8, 8, 22, 26, (u, v) => { const cut = ROUND[v] ?? 0; if (u < cut || u >= 22 - cut) return null; return v < 8 ? (u < 6 ? tin[6]! : u < 14 ? tin[5]! : u < 18 ? tin[4]! : tin[3]!) : tin[3]!; });
  for (const seam of [14, 23]) sheet.fill(seam, 9, 1, 8, tin[4]!);
  sheet.fill(8, 15, 22, 19, (u, v) => { const cut = ROUND[v] ?? 0; if (u < cut || u >= 22 - cut) return null; const rim = u < cut + 2 || u >= 20 - cut || v < 2 || v > 16; return rim ? (u < 11 && v < 12 ? tin[5]! : tin[2]!) : u < 7 ? tin[4]! : u > 16 || v > 14 ? tin[2]! : tin[3]!; });
  sheet.fill(8, 14, 22, 1, (u) => u < 6 || u > 15 ? null : tin[1]!);
  envelope(sheet, 14, 21, 11, 8, ramp('OXBLOOD')[3]!);
  sheet.fill(18, 17, 3, 2, (u) => brass[u === 0 ? 5 : 3]!);
  // The board it stands on, and the two struts under it.
  sheet.fill(6, 34, 26, 4, (u, v) => v === 0 ? wood[5]! : v === 3 ? wood[1]! : u % 9 === 5 ? wood[2]! : wood[4]!);
  for (let step = 0; step < 5; step += 1) { sheet.fill(10 + step, 38 + step, 3, 2, wood[3]!); sheet.fill(25 - step, 38 + step, 3, 2, wood[2]!); }
  flag(sheet, 31, 25, up, ramp(cloth), 23);
  sheet.outline(darkest);
  sheet.fill(16, 38, 6, 2, (u) => wood[u < 4 ? 1 : 0]!);
  // Grass and a little plant over its foot, so it stands in the ground and not on it.
  for (const [x, high, tone] of [[11, 4, 3], [12, 7, 4], [13, 5, 2], [14, 8, 5], [15, 4, 3], [22, 6, 3], [23, 9, 4], [24, 5, 2], [25, 7, 3], [26, 3, 2]] as const) sheet.fill(x, 57 - high, 1, high, (_u, v) => leaf[v < 2 ? tone : Math.max(1, tone - 1)]!);
  sheet.dot(12, 49, ramp('CANVAS')[6]!); sheet.dot(23, 47, ramp('GOLDLEAF')[5]!); sheet.dot(23, 48, ramp('GOLDLEAF')[4]!);
  sheet.shade(20, 53, 17, 6);
  return sheet.cells;
}

/** The post box of a place, 56 by 84 points: boards painted harbour blue on a stone foot, under a small roof of shingles. */
export function postBox(up: boolean): Cells {
  const sheet = new Sheet(56, 84), blue = ramp('HARBOUR'), roof = ramp('RUSSET'), stone = ramp('GRANITE'), brass = ramp('BRASS'), wood = ramp('TIMBER'), moss = ramp('MOSSY');
  sheet.fill(7, 68, 34, 11, (u, v) => { const row = v < 6 ? 0 : 1, joint = (u + row * 7) % 14; return v === 0 ? stone[5]! : v === 5 || joint === 0 ? stone[1]! : u > 27 || v > 8 ? stone[2]! : joint < 5 ? stone[4]! : stone[3]!; });
  sheet.fill(9, 28, 30, 40, (u, v) => u < 2 ? blue[5]! : u > 26 ? blue[1]! : u % 7 === 1 ? blue[1]! : v < 5 ? blue[1]! : (u * 5 + v) % 23 === 0 ? blue[4]! : u < 15 ? blue[3]! : blue[2]!);
  for (const y of [30, 63]) sheet.fill(9, y, 30, 4, (u, v) => v === 0 ? wood[5]! : v === 3 ? wood[1]! : u > 25 ? wood[2]! : wood[3]!);
  // The slot, in worn brass.
  sheet.fill(13, 36, 22, 8, (u, v) => u === 0 || v === 0 ? brass[5]! : u === 21 || v === 7 ? brass[1]! : v > 2 && v < 5 && u > 2 && u < 19 ? blue[0]! : u < 12 ? brass[4]! : brass[3]!);
  envelope(sheet, 14, 48, 20, 12, ramp('OXBLOOD')[3]!);
  // Four rows of shingles that stand out over the box, each row shifted.
  for (let row = 0; row < 4; row += 1) {
    const inset = 9 - row * 3, width = 48 - inset * 2;
    sheet.fill(inset, 8 + row * 5, width, 6, (u, v) => { const tile = (u + row * 4) % 9; return v === 0 ? roof[5]! : v === 5 ? roof[1]! : tile === 0 ? roof[1]! : u > width - 9 ? roof[2]! : tile < 4 && (row + u) % 3 !== 2 ? roof[4]! : roof[3]!; });
  }
  sheet.fill(10, 5, 28, 4, (u, v) => v === 0 ? roof[6]! : v === 3 ? roof[2]! : u > 20 ? roof[3]! : roof[5]!);
  sheet.fill(3, 25, 9, 3, (u, v) => u + v > 9 ? null : moss[v === 0 ? 5 : 3]!); sheet.fill(24, 9, 7, 3, (u, v) => u < v ? null : moss[v === 0 ? 4 : 2]!);
  flag(sheet, 41, 45, up, ramp('OXBLOOD'), 34);
  sheet.outline(darkest);
  sheet.fill(9, 28, 30, 2, blue[0]!);
  const leaf = ramp('HEDGE'); for (const [x, high, tone] of [[5, 4, 3], [6, 7, 4], [7, 9, 3], [8, 5, 5], [36, 5, 3], [38, 8, 4], [39, 6, 2], [40, 9, 3], [41, 4, 4]] as const) sheet.fill(x, 80 - high, 1, high, (_u, v) => leaf[v < 2 ? tone : Math.max(1, tone - 1)]!);
  sheet.shade(12, 74, 38, 8);
  return sheet.cells;
}

const PIECES: readonly { readonly name: string; readonly draw: (up: boolean) => Cells; readonly anchor: readonly [number, number] }[] = [
  ...([['plain', 'REED', 'OXBLOOD'], ['red', 'OXBLOOD', 'GOLDLEAF'], ['blue', 'HARBOUR', 'OXBLOOD'], ['green', 'SAGECLOTH', 'OXBLOOD']] as const).map(([name, coat, cloth]) => ({
    name: `prop_mailbox_${name}`, draw: (up: boolean) => homeBox(coat, cloth, up), anchor: [9, 28] as const })),
  { name: 'prop_post_box', draw: postBox, anchor: [12, 40] },
];
function paint(context: ReturnType<ReturnType<typeof createCanvas>['getContext']>, cells: Cells, left: number, top: number, scale = 1): void {
  cells.forEach((row, y) => row.forEach((colour, x) => { if (colour !== null) { context.fillStyle = colour; context.fillRect(left + x * scale, top + y * scale, scale, scale); } }));
}
const [sheetFile] = process.argv.slice(2);
if (sheetFile !== undefined) {
  const canvas = createCanvas(1360, 900), context = canvas.getContext('2d'), scale = 4; context.fillStyle = '#4fae4a'; context.fillRect(0, 0, 1360, 900);
  for (const [row, up] of [[0, false], [1, true]] as const) { let left = 24; for (const { draw } of PIECES) { const cells = draw(up); paint(context, cells, left, 20 + row * 440 + (84 - cells.length) * scale, scale); left += cells[0]!.length * scale + 48; } }
  writeFileSync(sheetFile, canvas.toBuffer('image/png'));
} else for (const { name, draw, anchor } of PIECES) {
  const frames = [draw(false), draw(true)], width = frames[0]![0]!.length, height = frames[0]!.length;
  const strip = createCanvas(width * 2, height), context = strip.getContext('2d'); frames.forEach((cells, index) => { paint(context, cells, index * width, 0); });
  writeFileSync(`packages/assets/detail/village/${name}.hd2.png`, strip.toBuffer('image/png'));
  // The small picture takes the point of each four that is there most often, the darker one when they are level.
  const light = (colour: string) => Number.parseInt(colour.slice(1, 3), 16) + Number.parseInt(colour.slice(3, 5), 16) * 2 + Number.parseInt(colour.slice(5, 7), 16);
  const half = (cells: Cells): Cells => Array.from({ length: height / 2 }, (_row, y) => Array.from({ length: width / 2 }, (_cell, x) => {
    const four = [cells[y * 2]![x * 2]!, cells[y * 2]![x * 2 + 1]!, cells[y * 2 + 1]![x * 2]!, cells[y * 2 + 1]![x * 2 + 1]!], there = four.filter((colour) => colour !== null); if (there.length < 2) return null;
    const count = (colour: string) => there.filter((other) => other === colour).length; return [...there].sort((left, right) => count(right) - count(left) || light(left) - light(right))[0]!;
  }));
  const small = frames.map(half), colours = [...new Set(small.flat(2))].filter((colour) => colour !== null), SIGNS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', sign = (colour: string | null) => colour === null ? '.' : SIGNS[colours.indexOf(colour)]!;
  const text = (cells: Cells) => cells.map((row) => row.map(sign).join(''));
  writeFileSync(`packages/assets/props/village/${name}.sprite.json`, `${JSON.stringify({ name, category: 'props', size: [width / 2, height / 2], anchor, frames: { base: [text(small[0]!)], flag: [text(small[1]!)] }, frameKinds: { base: 'state', flag: 'state' },
    sourcePalette: Object.fromEntries(colours.map((colour) => [sign(colour), colour])), sourcePaletteMode: 'exact', bakedShadowColor: SHADOW, approved: true, importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/village/${name}.hd2.png`,
    tags: ['village', 'mail', 'source.orchard_original'], placement: { layer: 'object', footprint: [1, 1], blocksMovement: true, builderAvailable: false } }, null, 2)}\n`);
}
