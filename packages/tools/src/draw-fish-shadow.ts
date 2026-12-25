/**
 * Draws the fish shadow of the fishing places: one larger and one smaller fish that swim round each other under the surface.
 *
 *   npx tsx packages/tools/src/draw-fish-shadow.ts [folder]
 *
 * A shadow in the water takes its colour from the water, so the fish are nothing but shade: they fit the lake, the sea, a swamp and the night. Now and then
 * the larger one comes near the surface and leaves two short lights on it. The same words draw the same picture.
 */
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './assets/png.js';

/** Frames of one turn and pixels of one frame, as `nature_cf_fish_shadow_01.sprite.json` has them, twice as fine. */
export const FISH_FRAMES = 16, FISH_FRAME = 32;
const SHADE = [0, 0, 0, 0x64] as const, GLINT = [0xa8, 0xcd, 0xc0, 0xff] as const;
interface Fish { readonly phase: number; readonly length: number; readonly breadth: number; readonly rx: number; readonly ry: number; readonly beats: number }
const FISH: readonly Fish[] = [{ phase: 0, length: 19, breadth: 2.6, rx: 10.4, ry: 9, beats: 3 }, { phase: .52, length: 12, breadth: 1.7, rx: 8, ry: 6.6, beats: 4 }];
const CENTRE = [15.5, 16.5] as const;

/** Half the breadth of a fish at a part of its length: a round head, the belly, the narrow stem and the fin of the tail. */
const halfBreadth = (at: number): number => at < .32 ? Math.sqrt(1 - ((.32 - at) / .32) ** 2) : at < .8 ? 1 - .84 * ((at - .32) / .48) ** 1.15 : .16 + (at - .8) / .2 * .8;

/** The point of the back of a fish at a part of its length. It follows the bend of its way, and the tail beats. */
function spine(fish: Fish, turn: number, at: number): readonly [x: number, y: number, nx: number, ny: number] {
  // It swims against the clock, as it always did: the tail lies where the head was.
  const angle = -Math.PI / 3 - (turn + fish.phase) * 2 * Math.PI + at * fish.length / fish.rx, sway = Math.sin((turn * fish.beats - at * .7) * 2 * Math.PI) * 1.8 * at ** 2;
  const nx = Math.cos(angle), ny = Math.sin(angle);
  return [CENTRE[0] + nx * (fish.rx + sway), CENTRE[1] + ny * (fish.ry + sway), nx, ny];
}

/** The colour of one pixel of one frame, or null where only the water shows. */
export function fishShadowAt(frame: number, px: number, py: number): readonly [number, number, number, number] | null {
  const turn = frame / FISH_FRAMES, x = px + .5, y = py + .5;
  for (const fish of FISH) for (let step = 0; step <= 60; step += 1) {
    const at = step / 60, [sx, sy, nx, ny] = spine(fish, turn, at), dx = x - sx, dy = (y - sy) / .86, across = Math.abs(dx * nx + dy * ny);
    // The fins at the breast stand out a little behind the head; the tail is forked.
    const fin = at > .3 && at < .38 ? 1.3 : 0, reach = Math.max(.75, halfBreadth(at) * fish.breadth) + fin;
    if (at > .92 && across < .8 && fish.breadth > 2) continue;
    if (dx * dx + dy * dy <= reach * reach && Math.abs(dx * -ny + dy * nx) <= .55) return SHADE;
  }
  const rise = frame - 4;
  if (rise >= 0 && rise < 3) {
    const [hx, hy] = spine(FISH[0]!, turn, 0), left = Math.round(hx) - 2 + rise, row = Math.round(hy);
    if (py === row - 2 && px >= left + 1 && px < left + 4 - rise || py === row + 2 + rise && px >= left + 2 && px < left + 6 - rise) return GLINT;
  }
  return null;
}

export function fishShadowSheet(): Uint8Array {
  const width = FISH_FRAMES * FISH_FRAME, rgba = new Uint8Array(width * FISH_FRAME * 4);
  for (let frame = 0; frame < FISH_FRAMES; frame += 1) for (let y = 0; y < FISH_FRAME; y += 1) for (let x = 0; x < FISH_FRAME; x += 1) {
    const colour = fishShadowAt(frame, x, y);
    if (colour !== null) rgba.set(colour, (y * width + frame * FISH_FRAME + x) * 4);
  }
  return rgba;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = resolve(process.argv[2] ?? fileURLToPath(new URL('../../assets/detail/nature', import.meta.url)));
  await writeFile(join(folder, 'nature_cf_fish_shadow_01.hd2.png'), encodePng(FISH_FRAMES * FISH_FRAME, FISH_FRAME, fishShadowSheet()));
}
