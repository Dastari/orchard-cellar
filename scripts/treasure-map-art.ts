/**
 * Draws the Treasure Map: an old sheet with a coast, a tree, a dotted way and a red cross. Icons at 32 and 64 pixels, and the 16 pixel sprite.
 *
 *   npx tsx scripts/treasure-map-art.ts            writes them
 *   npx tsx scripts/treasure-map-art.ts sheet.png  draws all three beside each other for people
 *
 * The colours are ramps of the Art Bible. Nothing is random.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';

const RAMPS = (JSON.parse(readFileSync('packages/assets/art-bible/ramps.json', 'utf8')) as { ramps: Record<string, { steps: string[] }> }).ramps;
const ramp = (name: string): string[] => RAMPS[name]!.steps;
type Cells = (string | null)[][];

/** The sheet lies a little askew: its edges in shares of the picture, rolled at the top and the bottom. */
export function drawMap(size: number): Cells {
  const paper = ramp('CANVAS'), wood = ramp('TIMBER'), leaf = ramp('HEDGE'), water = ramp('FROSTSEA'), red = ramp('OXBLOOD'), px = 1 / size, turn = -0.14, cos = Math.cos(turn), sin = Math.sin(turn);
  const sheet = (x: number, y: number): readonly [number, number] => [(x - 0.5) * cos + (y - 0.5) * sin, -(x - 0.5) * sin + (y - 0.5) * cos];
  // Torn a little at the sides, so the edge is a slow wave and not a line.
  const half = (v: number): number => 0.335 + 0.014 * Math.sin(v * 19) + 0.008 * Math.sin(v * 41 + 1);
  const on = (x: number, y: number): boolean => { const [u, v] = sheet(x, y); return Math.abs(v) <= 0.39 && Math.abs(u) <= (Math.abs(v) > 0.31 ? 0.38 : half(v)); };
  const near = (u: number, v: number, a: readonly [number, number], b: readonly [number, number]): number => {
    const dx = b[0] - a[0], dy = b[1] - a[1], share = Math.max(0, Math.min(1, ((u - a[0]) * dx + (v - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(u - a[0] - dx * share, v - a[1] - dy * share);
  };
  const stroke = Math.max(0.024, 0.62 * px), cross: readonly [number, number] = [0.15, 0.1], arm = size > 16 ? 0.085 : 0.1;
  const colour = (x: number, y: number): string => {
    const [u, v] = sheet(x, y);
    if (Math.abs(v) > 0.31) return Math.abs(v) > 0.365 ? wood[3]! : v < 0 ? (v > -0.335 ? paper[2]! : paper[5]!) : (v < 0.335 ? paper[3]! : paper[4]!);
    if (Math.min(near(u, v, [cross[0] - arm, cross[1] - arm], [cross[0] + arm, cross[1] + arm]), near(u, v, [cross[0] + arm, cross[1] - arm], [cross[0] - arm, cross[1] + arm])) < stroke) return u + v < cross[0] + cross[1] ? red[3]! : red[2]!;
    // The tree the cross lies under.
    const crown = Math.hypot(u - 0.15, (v + 0.12) * 1.1);
    if (crown < 0.095) return crown > 0.095 - px ? leaf[1]! : u - 0.15 + v + 0.12 < -0.03 ? leaf[4]! : leaf[3]!;
    if (Math.abs(u - 0.15) < Math.max(0.014, px * 0.5) && v > -0.05 && v < 0) return wood[2]!;
    // The sea in the lower left corner, with a darker shore.
    const shore = -0.12 - 0.05 * Math.sin(v * 14) + (0.22 - v) * -0.42;
    if (u < shore) return u > shore - Math.max(px, 0.02) ? water[3]! : size > 16 && Math.floor((v + 0.4) * 16) % 3 === 0 && Math.floor((u + 0.4) * 22) % 3 !== 0 ? water[5]! : water[4]!;
    // The way, in dots.
    const along = (u + 0.2) / 0.27, way = -0.17 + 0.24 * along * along;
    if (size > 16 && along > 0.1 && along < 1 && Math.abs(v - way) < Math.max(px, 0.014) && Math.floor(along * 11) % 2 === 0) return wood[1]!;
    return u < -half(v) + 0.05 ? paper[5]! : u > half(v) - 0.05 || v > 0.27 ? paper[3]! : paper[4]!;
  };
  return Array.from({ length: size }, (_row, row) => Array.from({ length: size }, (_cell, column) => {
    const x = (column + 0.5) * px, y = (row + 0.5) * px; if (!on(x, y)) return null;
    return [[px, 0], [-px, 0], [0, px], [0, -px]].some(([dx, dy]) => !on(x + dx!, y + dy!)) ? wood[0]! : colour(x, y);
  }));
}
function picture(cells: Cells) {
  const canvas = createCanvas(cells.length, cells.length), context = canvas.getContext('2d');
  cells.forEach((row, y) => row.forEach((colour, x) => { if (colour !== null) { context.fillStyle = colour; context.fillRect(x, y, 1, 1); } }));
  return canvas;
}
const name = 'icon_treasure_map', [sheet] = process.argv.slice(2);
if (sheet === undefined) {
  for (const [size, end] of [[32, 'hd2'], [64, 'hd4']] as const) writeFileSync(`packages/assets/detail/icons/${name}.${end}.png`, picture(drawMap(size)).toBuffer('image/png'));
  const cells = drawMap(16), colours = [...new Set(cells.flat())].filter((colour) => colour !== null), sign = (colour: string | null) => colour === null ? '.' : colours.indexOf(colour).toString(36);
  writeFileSync(`packages/assets/ui/${name}.sprite.json`, `${JSON.stringify({ name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [cells.map((row) => row.map(sign).join(''))] }, frameKinds: { base: 'state' },
    sourcePalette: Object.fromEntries(colours.map((colour) => [sign(colour), colour])), sourcePaletteMode: 'exact', approved: true, importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
    tags: ['ui.icon', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false } }, null, 2)}\n`);
} else {
  const canvas = createCanvas(620, 400), context = canvas.getContext('2d'); context.imageSmoothingEnabled = false; context.fillStyle = '#4a3a34'; context.fillRect(0, 0, 620, 400);
  context.drawImage(picture(drawMap(64)), 10, 10, 384, 384); context.drawImage(picture(drawMap(32)), 420, 10, 192, 192); context.drawImage(picture(drawMap(16)), 460, 240, 128, 128);
  writeFileSync(sheet, canvas.toBuffer('image/png'));
}
