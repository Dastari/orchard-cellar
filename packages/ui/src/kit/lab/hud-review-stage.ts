import type { UiRect } from '../../geometry.js';
import { fill, uiPixelGrid } from '../components/unit-frame-parts.js';

/** The land for the pictures of the round map, in the colours and with the fading of the game's own minimap. */
export const LAND = { sea: '#0095e9', lake: '#0789d1', sand: '#e4a672', grass: '#3e8948', dry: '#a8a34f', path: '#e4a672', roof: '#98694e', wall: '#c6a37b', cave: '#4e3a34', rock: '#120e12', floor: '#d8b38a', night: '#0d1421' } as const;
const faded = (colour: string): string => { const rgb = parseInt(colour.slice(1), 16); return `rgb(${[rgb >> 16, rgb >> 8 & 255, rgb & 255].map((value, index) => Math.round(value * .34 + [10, 19, 34][index]!)).join(',')})`; };
/** The game's sight: 24 tiles to every side. */
export const SIGHT = 24;
export interface LandDot { readonly x: number; readonly y: number; readonly colour: string; readonly size: number; readonly kind?: 'person' | 'player' | 'door' }
export interface LandView {
  readonly at: (x: number, y: number) => string; readonly x: number; readonly y: number; readonly pixels: number;
  /** Ground remembered beyond the sight; without a field map there is none. */ readonly known?: (x: number, y: number) => boolean;
  readonly dots?: readonly LandDot[]; readonly sight?: number;
}
export function paintLand(context: CanvasRenderingContext2D, glass: UiRect, view: LandView): void {
  const { pixels, x: px, y: py } = view, reach = Math.ceil(glass.width / 2 / pixels) + 1, { a: scale } = context.getTransform(), whole = (value: number) => Math.round(value * scale + .01) / scale, cx = whole(glass.x + glass.width / 2), cy = whole(glass.y + glass.height / 2), sight = view.sight ?? SIGHT;
  // Where the sight is as large as the glass, the rim of the glass is its edge.
  const slack = view.known && sight * pixels < glass.width / 2 - 1 ? 0 : 1.5;
  const cell = (x: number, y: number, colour: string) => fill(context, cx + (x - px) * pixels, cy + (y - py) * pixels, pixels, pixels, colour);
  uiPixelGrid(context);
  for (let y = py - reach; y <= py + reach; y++) for (let x = px - reach; x <= px + reach; x++) {
    const seen = (x + .5 - px) ** 2 + (y + .5 - py) ** 2 <= (sight + slack) ** 2; cell(x, y, seen ? view.at(x, y) : view.known?.(x, y) ? faded(view.at(x, y)) : LAND.night);
  }
  for (const dot of view.dots ?? []) {
    if ((dot.x - px) ** 2 + (dot.y - py) ** 2 > sight ** 2 && dot.kind !== 'door') continue;
    const x = Math.round((cx + (dot.x - px) * pixels) * 2) / 2, y = Math.round((cy + (dot.y - py) * pixels) * 2) / 2, half = dot.size / 2, put = (left: number, top: number, width: number, height: number, ink: string) => { context.fillStyle = ink; context.fillRect(x + left, y + top, width, height); };
    // People round, players pointed, ore and fish square: told apart without colour.
    if (dot.kind === 'person') { put(-half, -half - 1, dot.size, dot.size + 2, '#2b1914'); put(-half - 1, -half, dot.size + 2, dot.size, '#2b1914'); put(-half, -half, dot.size, dot.size, dot.colour); }
    else if (dot.kind === 'player') for (const [grow, ink] of [[1, '#2b1914'], [0, dot.colour]] as const) for (let row = -half - grow; row < half + grow; row += .5) { const wide = half + grow - Math.abs(row + .25); if (wide > 0) put(-wide, row, wide * 2, .5, ink); }
    else if (dot.kind === 'door') { put(-3, -2, 7, 6, '#2b1914'); put(-2, -3, 5, 1, '#2b1914'); put(-2, -1, 5, 4, dot.colour); put(-1, -2, 3, 1, dot.colour); put(0, 1, 1, 2, '#2b1914'); }
    else { put(-half - 1, -half - 1, dot.size + 2, dot.size + 2, '#2b1914'); put(-half, -half, dot.size, dot.size, dot.colour); }
  }
}
type Pixels = { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number };
const mean = ({ data, width }: Pixels, x: number, y: number, side: number): readonly [number, number, number] => { const sum = [0, 0, 0]; let count = 0; for (let j = 0; j < side; j += 2) for (let i = 0; i < side; i += 2) { const at = ((y + j) * width + x + i) * 4; for (let c = 0; c < 3; c++) sum[c]! += data[at + c]!; count++; } return [sum[0]! / count, sum[1]! / count, sum[2]! / count]; };
/** The main island from its overview (eight pixels to a tile, four quarters with a seam of sixteen) with the farm of
 * the scenes laid into it, whose picture has 32 pixels to a tile. */
export function islandWithFarm(overview: Pixels, farm: Pixels, left: number, top: number): (x: number, y: number) => string {
  const size = 640, land = new Array<string>(size * size), seam = (tile: number) => tile * 8 + (tile >= 320 ? 16 : 0);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const [r, g, b] = mean(overview, seam(x), seam(y), 8); land[y * size + x] = b > r + 60 && b > g ? LAND.sea : r > 150 ? LAND.sand : r > 85 && g > 95 && b < 90 ? LAND.dry : LAND.grass; }
  const box = (x: number, y: number, width: number, height: number, colour: string) => { for (let j = y; j < y + height; j++) for (let i = x; i < x + width; i++) land[(top + j) * size + left + i] = colour; };
  for (let y = 0; y < Math.floor(farm.height / 32); y++) for (let x = 0; x < Math.floor(farm.width / 32); x++) { const [r, g, b] = mean(farm, x * 32, y * 32, 32); land[(top + y) * size + left + x] = b > g + 20 ? LAND.lake : r > g + 22 && r > 125 ? LAND.path : LAND.grass; }
  for (const [x, y, width, height] of [[6, 11, 5, 4], [17, 12, 6, 4], [32, 15, 3, 2], [28, 25, 5, 3]] as const) { box(x, y, width, height, LAND.roof); box(x, y + height - 1, width, 1, LAND.wall); }
  return (x, y) => x < 0 || y < 0 || x >= size || y >= size ? LAND.sea : land[y * size + x]!;
}
/** The desert town of the phone pictures, 32 pixels to a tile, in the same colours. */
export function townLand(town: Pixels): (x: number, y: number) => string {
  const wide = Math.floor(town.width / 32), tall = Math.floor(town.height / 32), land = Array.from({ length: wide * tall }, (_, at) => { const [r, g, b] = mean(town, at % wide * 32, Math.floor(at / wide) * 32, 32); return b > r ? '#16bed0' : g > r - 8 && r < 190 ? '#7f8b42' : b > 165 ? LAND.wall : r < 205 && r - b > 55 ? '#8f583c' : '#e8a261'; });
  return (x, y) => x < 0 || y < 0 || x >= wide || y >= tall ? Math.hypot(x - 80, y - 20) < 14 ? '#16bed0' : '#e8a261' : land[y * wide + x]!;
}
/** A walk, and what one has seen along it. */
export const walked = (steps: readonly (readonly [number, number])[]) => (x: number, y: number): boolean => steps.some(([a, b], index) => {
  const [c, d] = steps[index + 1] ?? [a, b], long = (c - a) ** 2 + (d - b) ** 2, share = long ? Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / long)) : 0;
  return (x - a - (c - a) * share) ** 2 + (y - b - (d - b) * share) ** 2 <= SIGHT ** 2;
});
/** Rooms cut into rock: a small cave with a pool. */
export function caveAt(x: number, y: number): string {
  const wave = Math.sin(x * .7) * 1.4 + Math.cos(y * .9) * 1.2, near = (a: number, b: number, wide: number, tall: number) => ((x - a) / (wide + wave * .4)) ** 2 + ((y - b) / (tall + wave * .4)) ** 2 < 1;
  if (((x - 9) / 4) ** 2 + ((y - 4) / 2.5) ** 2 < 1) return LAND.lake;
  return near(0, 0, 9, 6) || near(9, 4, 8, 6) || near(-15, -7, 7, 5) || near(4, -17, 8, 5) || (Math.abs(y + 3 + x * .25) < 1.7 && x < 0 && x > -14) || (Math.abs(x - 2 - Math.sin(y * .5)) < 1.6 && y < 0 && y > -16) || (Math.abs(x - 12) < 1.7 && y > 5 && y < 20) || near(10, 20, 8, 4) ? LAND.cave : LAND.rock;
}
/** One house of three rooms. */
export function houseAt(x: number, y: number): string {
  if (x < -8 || x > 8 || y < -6 || y > 6) return LAND.night;
  const wall = x === -8 || x === 8 || y === -6 || y === 6 || (x === 1 && y !== 2 && y !== 3) || (y === -1 && x > 1 && x !== 5 && x !== 6);
  return wall && !(y === 6 && (x === -4 || x === -3)) ? '#6a4436' : LAND.floor;
}
