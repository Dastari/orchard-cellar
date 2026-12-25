/**
 * Draws the fish that can be caught: icons at 32 and 64 pixels, and the 16 pixel sprite of the same drawing.
 *
 *   npx tsx scripts/fish-kinds-art.ts            writes them
 *   npx tsx scripts/fish-kinds-art.ts sheet.png  draws all of them beside each other for people
 *
 * Every fish is the same body with other numbers: how long and how high, where the fins stand and what the skin looks
 * like. The colours are ramps of the Art Bible. Nothing is random.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';

const RAMPS = (JSON.parse(readFileSync('packages/assets/art-bible/ramps.json', 'utf8')) as { ramps: Record<string, { steps: string[] }> }).ramps;
const ramp = (name: string): string[] => RAMPS[name]!.steps;

interface Skin { readonly back: string; readonly side: string; readonly belly: string; readonly light: string; readonly dark: string; readonly line: string; readonly fin: string; readonly finDark: string; readonly eye: string }
interface Fin { readonly from: number; readonly to: number; readonly high: number; readonly under?: boolean; readonly lean?: number }
interface Fish {
  readonly name: string; readonly skin: Skin;
  /** Half the height of the body from the nose (0) to the tail (1), in shares of its length. */
  readonly body: readonly (readonly [number, number])[];
  readonly length: number; readonly tilt: number; readonly bend?: number;
  readonly fins: readonly Fin[]; readonly tail: 'fork' | 'round' | 'long' | 'none';
  /** A mark on the skin at `u` along the body and `v` across it (-1 back, 1 belly); `x` and `y` are the same in shares of the picture. */
  readonly mark?: (u: number, v: number, x: number, y: number) => string | null;
}
const at = (points: Fish['body'], u: number): number => {
  for (let index = 1; index < points.length; index += 1) {
    const [u0, h0] = points[index - 1]!, [u1, h1] = points[index]!;
    if (u <= u1) { const share = (u - u0) / (u1 - u0), soft = share * share * (3 - 2 * share); return h0 + (h1 - h0) * soft; }
  }
  return 0;
};
const steps = (name: string, ...of: readonly number[]): string[] => of.map((index) => ramp(name)[index]!);
const skin = ([line, dark, back, side, light, belly]: readonly string[], [finDark, fin]: readonly string[], eye = ramp('BRASS')[4]!): Skin => ({ line: line!, dark: dark!, back: back!, side: side!, light: light!, belly: belly!, finDark: finDark!, fin: fin!, eye });
/** Dots on a net, every second row moved by half. Measured in shares of the picture, so they stay round. */
const dots = (x: number, y: number, net: number, size: number): boolean => {
  const row = Math.floor(y / (net * 0.8)), across = x / net + (Math.abs(row) % 2) / 2;
  return Math.hypot((across - Math.floor(across) - 0.5) * net, y - (row + 0.5) * net * 0.8) < size;
};

export const FISH: readonly Fish[] = [
  { name: 'bream', length: 0.8, tilt: -0.42, tail: 'fork', body: [[0, 0.03], [0.12, 0.12], [0.42, 0.25], [0.75, 0.12], [0.9, 0.045], [1, 0.05]],
    skin: skin([...steps('BASALT', 1, 3), ...steps('BRASS', 1), ...steps('REED', 3, 5, 6)], steps('BASALT', 3, 5)),
    fins: [{ from: 0.4, to: 0.62, high: 0.15, lean: 0.12 }, { from: 0.58, to: 0.86, high: 0.1, under: true, lean: 0.08 }, { from: 0.3, to: 0.4, high: 0.09, under: true, lean: 0.12 }],
    mark: (u, v, x, y) => u > 0.27 && u < 0.85 && v > -0.75 && v < 0.2 && dots(x, y, 0.075, 0.018) ? 'light' : null },
  { name: 'perch', length: 0.84, tilt: -0.42, tail: 'fork', body: [[0, 0.03], [0.14, 0.12], [0.36, 0.19], [0.7, 0.1], [0.88, 0.045], [1, 0.05]],
    skin: skin([...steps('HEDGE', 0, 1, 3), ...steps('MOSSY', 4, 5, 6)], steps('EMBER', 1, 2)),
    fins: [{ from: 0.28, to: 0.55, high: 0.13 }, { from: 0.58, to: 0.74, high: 0.09 }, { from: 0.6, to: 0.76, high: 0.09, under: true, lean: 0.06 }, { from: 0.3, to: 0.42, high: 0.1, under: true, lean: 0.12 }],
    mark: (u, v) => u > 0.24 && u < 0.86 && v < 0.5 - Math.abs(u - 0.55) * 0.5 && ((u - 0.24) / 0.125) % 1 < 0.4 ? 'dark' : null },
  { name: 'trout', length: 0.88, tilt: -0.42, tail: 'fork', body: [[0, 0.03], [0.14, 0.1], [0.4, 0.15], [0.74, 0.085], [0.9, 0.05], [1, 0.055]],
    skin: skin([...steps('TIMBER', 0, 2), ...steps('BOGWOOD', 3), ...steps('REED', 3, 5, 6)], steps('TIMBER', 3, 4)),
    fins: [{ from: 0.4, to: 0.54, high: 0.1, lean: 0.08 }, { from: 0.76, to: 0.82, high: 0.05, lean: 0.05 }, { from: 0.66, to: 0.76, high: 0.08, under: true, lean: 0.06 }, { from: 0.42, to: 0.52, high: 0.07, under: true, lean: 0.08 }],
    mark: (u, v, x, y) => u > 0.24 && v < 0.5 && dots(x, y, 0.075, 0.021) ? (v > -0.35 ? 'red' : 'dark') : null },
  { name: 'carp', length: 0.86, tilt: -0.42, tail: 'fork', body: [[0, 0.045], [0.12, 0.13], [0.4, 0.215], [0.74, 0.12], [0.9, 0.065], [1, 0.07]],
    skin: skin([...steps('RUSSET', 0, 1), ...steps('TIMBER', 3), ...steps('REED', 3, 4, 5)], steps('RUSSET', 2, 4)),
    fins: [{ from: 0.36, to: 0.74, high: 0.1, lean: 0.05 }, { from: 0.68, to: 0.78, high: 0.09, under: true, lean: 0.07 }, { from: 0.4, to: 0.52, high: 0.08, under: true, lean: 0.08 }],
    mark: (u, v, x, y) => u > 0.26 && u < 0.92 && v > -0.62 && v < 0.6 && !dots(x, y, 0.08, 0.034) ? 'back' : null },
  { name: 'eel', length: 1.12, tilt: -0.42, bend: 0.17, tail: 'none', body: [[0, 0.02], [0.08, 0.048], [0.3, 0.055], [0.8, 0.045], [1, 0.006]],
    skin: skin([...steps('BOGLEAF', 0, 1, 2), ...steps('BOGLEAF', 4), ...steps('REEDGRASS', 5), ...steps('REED', 6)], steps('BOGLEAF', 1, 3)),
    fins: [{ from: 0.3, to: 0.98, high: 0.022 }, { from: 0.42, to: 0.98, high: 0.02, under: true }] },
  { name: 'pike', length: 1, tilt: -0.5, tail: 'fork', body: [[0, 0.018], [0.13, 0.05], [0.26, 0.09], [0.6, 0.095], [0.84, 0.05], [0.92, 0.04], [1, 0.045]],
    skin: skin([...steps('HEDGE', 0, 1, 3), ...steps('HEDGE', 4), ...steps('REEDGRASS', 5), ...steps('REED', 6)], steps('RUSSET', 2, 4)),
    fins: [{ from: 0.7, to: 0.84, high: 0.09, lean: 0.05 }, { from: 0.72, to: 0.84, high: 0.08, under: true, lean: 0.05 }, { from: 0.48, to: 0.56, high: 0.06, under: true, lean: 0.06 }],
    mark: (u, v, x, y) => u > 0.27 && u < 0.92 && v < 0.35 && dots(x, y, 0.075, 0.021) ? 'belly' : null },
  { name: 'burbot', length: 0.96, tilt: -0.42, bend: 0.06, tail: 'round', body: [[0, 0.04], [0.1, 0.095], [0.3, 0.115], [0.7, 0.06], [0.95, 0.035], [1, 0.03]],
    skin: skin([...steps('CAVE', 0, 1), ...steps('OLDWOOD', 2), ...steps('OLDWOOD', 4, 5, 6)], steps('CAVE', 2, 4)),
    fins: [{ from: 0.36, to: 0.44, high: 0.05 }, { from: 0.48, to: 0.94, high: 0.05 }, { from: 0.54, to: 0.94, high: 0.045, under: true }, { from: 0.2, to: 0.28, high: 0.07, under: true, lean: 0.08 }],
    mark: (u, v, x, y) => u > 0.24 && v < 0.5 && dots(x, y, 0.1, 0.034) ? 'dark' : null },
  { name: 'sturgeon', length: 1.08, tilt: -0.5, tail: 'long', body: [[0, 0.008], [0.1, 0.035], [0.22, 0.08], [0.42, 0.092], [0.76, 0.045], [0.92, 0.026], [1, 0.02]],
    skin: skin([...steps('NIGHT', 0, 1), ...steps('SLATE', 2), ...steps('SLATE', 4, 5, 6)], steps('NIGHT', 2, 3)),
    fins: [{ from: 0.68, to: 0.78, high: 0.08, lean: 0.06 }, { from: 0.72, to: 0.8, high: 0.05, under: true, lean: 0.06 }, { from: 0.22, to: 0.32, high: 0.07, under: true, lean: 0.12 }],
    mark: (u, v) => u > 0.2 && u < 0.9 && (Math.abs(v + 0.85) < 0.3 || Math.abs(v - 0.05) < 0.17) && ((u - 0.2) / 0.075) % 1 < 0.5 ? 'belly' : null },
];

/** One fish on a square of `size` pixels, the head at the lower left like the old raw fish. */
export function drawFish(fish: Fish, size: number): (string | null)[][] {
  const cos = Math.cos(fish.tilt), sin = Math.sin(fish.tilt), step = 1 / size, cells: (string | null)[][] = [];
  const wide = fish.length * 0.86, red = ramp('EMBER')[2]!;
  const part = (x: number, y: number): 'body' | 'fin' | 'fin-dark' | null => {
    const [u, w] = [x, y]; if (u < 0) return null;
    const half = at(fish.body, Math.min(1, u)) * fish.length;
    if (u <= 1 && Math.abs(w) <= half) return 'body';
    for (const { from, to, high, under = false, lean = 0 } of fish.fins) {
      const edge = under ? w - half : -w - half, back = u - (lean * edge) / (high * fish.length);
      const share = (back - from) / (to - from);
      if (edge > 0 && share >= 0 && share <= 1 && edge < high * fish.length * Math.min(1, 1.35 - share * 0.8, share * 6 + 0.35)) return Math.floor(share * (to - from) * size / 3) % 2 === 0 ? 'fin' : 'fin-dark';
    }
    const past = u - 0.96; if (past < 0 || fish.tail === 'none') return null;
    const long = 0.2 / fish.length, share = past / long; if (share > 1) return null;
    const spread = fish.tail === 'round' ? 0.05 * Math.sqrt(1 - share * share) + 0.012 : 0.04 + share * 0.1;
    if (fish.tail === 'long') return w > (share > 0.55 ? -0.02 : 0.05 * share + 0.03) || w < -0.03 - share * 0.13 || (share > 0.4 && w > -share * 0.1) ? null : 'fin';
    if (Math.abs(w) > spread || (fish.tail === 'fork' && share > 0.45 && Math.abs(w) < (share - 0.45) * 0.13)) return null;
    return Math.abs(w) < spread * 0.5 ? 'fin-dark' : 'fin';
  };
  // Where a pixel lies on the fish. A bent fish is a straight one on a wave.
  const place = (column: number, row: number): readonly [number, number] => {
    const px = (column + 0.5) * step - 0.5, py = (row + 0.5) * step - 0.5, along = px * cos + py * sin, across = -px * sin + py * cos;
    const whole = wide + (fish.tail === 'none' ? 0 : 0.17), u = (along + whole / 2) / wide;
    return [u, across - (fish.bend ?? 0) * Math.sin(u * Math.PI * 2) * 0.62];
  };
  for (let row = 0; row < size; row += 1) cells.push(Array.from({ length: size }, (_none, column) => {
    const [u, w] = place(column, row), what = part(u, w);
    if (what === null) return null;
    const edge = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => part(...place(column + dx, row + dy)) === null);
    if (edge) return fish.skin.line;
    if (what !== 'body') return what === 'fin' ? fish.skin.fin : fish.skin.finDark;
    const half = at(fish.body, Math.min(1, u)) * fish.length, v = w / half, { skin: colours } = fish;
    // The eye, the edge of the gill, then the marks, then light from the upper left.
    const eye = Math.hypot((u - 0.1 - 0.02 / fish.length) * wide, w + half * 0.25), big = Math.max(0.026, 0.9 * step);
    if (eye < big * 0.5 + step * 0.25) return colours.line;
    if (eye < big * 1.35 && size > 16) return colours.eye;
    if (size > 16 && Math.abs(u - 0.215 - v * v * -0.03) * wide < step * 0.6 && Math.abs(v) < 0.8) return colours.dark;
    const mark = fish.mark?.(u, v, u * wide, w); if (mark === 'red') return red;
    if (mark !== null && mark !== undefined) return colours[mark as keyof Skin];
    if (v < -0.62) return colours.back; if (v < 0.05) return v < -0.3 && v > -0.48 && u > 0.24 && u < 0.7 ? colours.light : colours.side;
    return v < 0.5 ? colours.light : colours.belly;
  }));
  return cells;
}
/** The Angler's Notebook: a leather book with a strap and a fish pressed into the cover. */
export function drawNotebook(size: number): (string | null)[][] {
  const leather = ramp('TIMBER'), paper = ramp('CANVAS'), brass = ramp('BRASS'), unit = size / 32, small = drawFish(FISH[0]!, Math.round(size * 0.56)), left = 6 * unit, top = 3 * unit, right = 26 * unit, foot = 29 * unit;
  const fish = (x: number, y: number) => small[Math.floor(y - 9 * unit)]?.[Math.floor(x - 7.6 * unit)] ?? null;
  return Array.from({ length: size }, (_row, y) => Array.from({ length: size }, (_cell, x) => {
    if (x < left || x >= right || y < top || y >= foot) return null;
    const edge = x < left + 1 || x >= right - 1 || y < top + 1 || y >= foot - 1, corner = (x < left + unit || x >= right - unit) && (y < top + unit || y >= foot - unit);
    if (corner) return null; if (edge) return leather[0]!;
    if (y >= foot - 3 * unit) return Math.floor((y - foot) / Math.max(1, unit / 2)) % 2 === 0 ? paper[5]! : paper[3]!;
    if (x < left + 3 * unit) return leather[1]!; if (x >= right - 4.5 * unit && x < right - 3 * unit) return y > 14 * unit && y < 17 * unit ? brass[4]! : leather[1]!;
    if (size > 16) { const mark = fish(x, y); if (mark !== null) return mark === FISH[0]!.skin.line ? leather[1]! : brass[mark === FISH[0]!.skin.back || mark === FISH[0]!.skin.finDark ? 2 : 4]!; }
    else if (y >= 6 && y <= 9 && x >= 6 && x <= 10 && Math.abs(x - 8) + Math.abs(y - 7.5) < 2.6) return brass[4]!;
    return y < top + 2 * unit || x < left + 4 * unit ? leather[4]! : y > foot - 5 * unit ? leather[2]! : leather[3]!;
  }));
}
export function paintFish(cells: readonly (readonly (string | null)[])[]) {
  const canvas = createCanvas(cells.length, cells.length), context = canvas.getContext('2d');
  cells.forEach((row, y) => row.forEach((colour, x) => { if (colour !== null) { context.fillStyle = colour; context.fillRect(x, y, 1, 1); } }));
  return canvas;
}
function sprite(name: string, cells: readonly (readonly (string | null)[])[]): string {
  const colours = [...new Set(cells.flat())].filter((colour) => colour !== null), sign = (colour: string | null) => colour === null ? '.' : colours.indexOf(colour).toString(36);
  return `${JSON.stringify({ name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [cells.map((row) => row.map(sign).join(''))] }, frameKinds: { base: 'state' },
    sourcePalette: Object.fromEntries(colours.map((colour) => [sign(colour), colour])), sourcePaletteMode: 'exact', approved: true, importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
    tags: ['ui.icon', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false } }, null, 2)}\n`;
}
const [sheet] = process.argv.slice(2);
const pictures = [...FISH.map((fish) => [`icon_fish_${fish.name}`, (size: number) => drawFish(fish, size)] as const), ['icon_anglers_notebook', drawNotebook] as const];
if (sheet === undefined) for (const [name, draw] of pictures) {
  for (const [size, end] of [[32, 'hd2'], [64, 'hd4']] as const) writeFileSync(`packages/assets/detail/icons/${name}.${end}.png`, paintFish(draw(size)).toBuffer('image/png'));
  writeFileSync(`packages/assets/ui/${name}.sprite.json`, sprite(name, draw(16)));
} else {
  const canvas = createCanvas(pictures.length * 170, 470), context = canvas.getContext('2d'); context.imageSmoothingEnabled = false; context.fillStyle = '#c9b48f'; context.fillRect(0, 0, canvas.width, canvas.height);
  pictures.forEach(([, draw], index) => { const left = index * 170; context.drawImage(paintFish(draw(64)), left - 11, 4, 192, 192); context.drawImage(paintFish(draw(32)), left + 21, 210, 128, 128); context.drawImage(paintFish(draw(16)), left + 53, 360, 64, 64); });
  writeFileSync(sheet, canvas.toBuffer('image/png'));
}
