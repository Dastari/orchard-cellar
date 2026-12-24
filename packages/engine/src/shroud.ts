/**
 * The shroud: how somebody looks who walks low and is well hidden (wiki: Roadmap/Stealth and Thievery/How Hiding Looks).
 * The colours sink into five night blues, the lit edge stays as a thin cold line, and flat smoke lies round the feet. It is
 * worked out from the finished figure, so it fits every garment and tool. Only a look: who is seen is decided by the world.
 */
import { FIGURE_FOOT, FIGURE_SIZE, type FigureFinish } from '@orchard/ui/wardrobe';

type Rgb = readonly [number, number, number];
const NIGHT: readonly Rgb[] = [[11, 12, 28], [20, 21, 48], [31, 33, 70], [45, 49, 95], [65, 74, 128]];
const COLD_LINE: Rgb = [143, 168, 220], SMOKE: Rgb = [40, 42, 92];
/** The last row of the shoes in the 64x64 cell; the anchor of the figure lies below it. */
const SOLE = FIGURE_FOOT[1] - 8;
/** How deep each step of the world goes: hardly hidden, fairly well, very well. */
const DEPTH = [0, .35, .65, 1] as const;
/** How solid a stranger is, close by and further off than `STRANGER_TILES`. */
const NEAR = [1, .85, .7, .55] as const, FAR = [1, .65, .4, .22] as const;
export const STRANGER_TILES = 6;
export type ShroudStep = 0 | 1 | 2 | 3;
/** A step of the world, whatever an older or newer world may send. */
export const shroudStepOf = (value: number | undefined): ShroudStep => Math.max(0, Math.min(3, Math.trunc(value ?? 0) || 0)) as ShroudStep;
/** How solid somebody is on the screen. Oneself and friends are always whole. */
export const shroudSolid = (step: ShroudStep, whole: boolean, tilesAway: number): number => whole ? 1 : (tilesAway > STRANGER_TILES ? FAR : NEAR)[step];

export function applyShroud(rgba: Uint8ClampedArray, width: number, height: number, depth: number): void {
  const unit = width / FIGURE_SIZE, sole = SOLE * unit, plain = rgba.slice();
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && plain[(y * width + x) * 4 + 3] !== 0;
  const mix = (at: number, to: Rgb, share: number): void => { for (let part = 0; part < 3; part += 1) rgba[at + part]! += (to[part]! - rgba[at + part]!) * share; };
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const at = (y * width + x) * 4; if (plain[at + 3] === 0) continue;
    const light = (plain[at]! * .299 + plain[at + 1]! * .587 + plain[at + 2]! * .114) / 255;
    mix(at, NIGHT[Math.min(4, Math.floor(light * 5.6))]!, depth * .86);
    // The light comes from the upper left: just inside the outline there runs the cold line.
    const outline = !solid(x - 1, y) || !solid(x, y - 1);
    if (!outline && (!solid(x - 2, y) || !solid(x, y - 2))) mix(at, COLD_LINE, depth * .62);
    const column = Math.floor(x / unit), up = (sole - y) / unit, wave = 2.5 + 1.5 * Math.sin(column * .9) + Math.sin(column * 2.1);
    if (up < wave) rgba[at + 3] = Math.round(plain[at + 3]! * (1 - depth * .75 * Math.min(1, 1 - up / wave)));
  }
  if (depth <= .4) return;
  // Flat smoke on the ground, thinner towards the outside.
  for (let row = SOLE - 6; row < SOLE + 3; row += 1) for (let column = 12; column < 52; column += 1) {
    const across = (column + .5 - FIGURE_FOOT[0]) / 15, along = (row - SOLE + .5) / 3.25;
    const out = across * across + along * along + .55 * Math.sin(column * .38 + row * .44) * Math.abs(across); if (out > 1) continue;
    const alpha = Math.round((out < .45 ? 120 : out < .75 ? 80 : 40) * depth);
    for (let y = row * unit; y < (row + 1) * unit; y += 1) for (let x = column * unit; x < (column + 1) * unit; x += 1) {
      const at = (y * width + x) * 4; if (rgba[at + 3]! >= alpha) continue;
      rgba.set([...SMOKE, alpha], at);
    }
  }
}
const FINISHES: readonly (FigureFinish | undefined)[] = DEPTH.map((depth, step) =>
  step === 0 ? undefined : { key: `shroud:${step}`, apply: (rgba, width, height) => applyShroud(rgba, width, height, depth) });
export const shroudFinish = (step: ShroudStep): FigureFinish | undefined => FINISHES[step];
