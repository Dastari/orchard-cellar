import { campCanvas, type CampCanvas } from '../camp/brush.js';
import { hash, mix, type Colour } from '../camp/shapes.js';
import { noise, wrapped } from './brush.js';
import type { DelveAct, DoorKind } from './pieces.js';

export type DoorwaySide = 'north' | 'east' | 'west';
/** A gap in the wall of a room, two pixels to a pixel of the world. `x` and `y` say where the middle of the door's
 * tile lies in it. The light on the floor is a picture of its own, for under everybody's feet. */
export interface DoorwayPart { readonly canvas: CampCanvas; readonly x: number; readonly y: number }
export interface DoorwayPicture { readonly gap: DoorwayPart; readonly light: DoorwayPart }

const LIGHT: Readonly<Record<DoorKind, Colour>> = { combat: '#9aa6d8', elite: '#ff5a1a', shop: '#ffb040', recovery: '#5ce0b0', treasure: '#ffe05a', boss: '#ff3a1a', trap: '#ff7a4a', puzzle: '#ffcf78', vein: '#58b8ff', vault: '#a868ff', stair: '#a878ff', home: '#ffc070' };
const WALL: Readonly<Record<DelveAct, readonly Colour[]>> = {
  cavern: ['#05070d', '#0a0f18', '#111a26', '#1b2836', '#293b4a', '#3b5262', '#567280'],
  caldera: ['#080408', '#12080e', '#201018', '#321a22', '#482628', '#63352c', '#875036'],
  crypt: ['#050606', '#0b0d0b', '#141713', '#20241e', '#30362d', '#464e41', '#666f5c'],
};
const DARK = '#08050a', DEEP = '#0a0610';
const stone = (act: DelveAct, value: number): Colour => { const ramp = WALL[act]; return ramp[Math.min(ramp.length - 1, Math.floor(Math.max(0, Math.min(.98, value)) * ramp.length))]!; };

function part(width: number, height: number, x: number, y: number, at: (i: number, j: number) => { readonly colour: Colour; readonly see: number } | null): DoorwayPart {
  const { canvas, context } = campCanvas(width, height), data = context.createImageData(width, height);
  for (let j = 0, o = 0; j < height; j += 1) for (let i = 0; i < width; i += 1, o += 4) {
    const dot = at(i - x, j - y);
    if (dot === null) continue;
    for (let k = 0; k < 3; k += 1) data.data[o + k] = parseInt(dot.colour.slice(1 + k * 2, 3 + k * 2), 16);
    data.data[o + 3] = Math.round(dot.see * 255);
  }
  context.putImageData(data, 0, 0);
  return { canvas, x, y };
}
const solid = (colour: Colour): { readonly colour: Colour; readonly see: number } => ({ colour, see: 1 });

/** Stone arch to the north: its foot stands on the upper edge of the door's tile. */
function arch(act: DelveAct, glow: Colour): DoorwayPicture {
  const UP = 14;
  return {
    gap: part(69, 74, 34, 72 + UP, (a, y) => {
      const j = y + 72 + UP, b = j - 30, d = b < 0 ? Math.hypot(a, b) : Math.abs(a);
      if (d > 32) return null;
      if (d > 21) {
        const s = b < 0 ? Math.atan2(b, a) * 27 : b, k = Math.floor((s + 200) / 12);
        return solid(d > 31 || d < 22 || wrapped(s + 200, 12) < 1 ? DARK : stone(act, .72 + (hash(k, a > 0 ? 2 : 1, 5) - .5) * .3 + (d > 28 ? .1 : -.06) - (a > 0 ? .1 : 0)));
      }
      const q = j / 74 + (noise((a + 34) / 6, j / 6, 3) - .5) * .2;
      return solid(q > .86 ? glow : q > .68 ? mix(glow, DEEP, .34) : q > .48 ? mix(glow, DEEP, .62) : q > .3 ? mix(glow, DEEP, .82) : DARK);
    }),
    light: part(121, 74, 60, UP - 2, (i, y) => { const j = y + UP - 2, e = j / 74; return Math.abs(i) - 20 - j * .4 >= 0 ? null : { colour: glow, see: e < .3 ? .34 : e < .64 ? .2 : .1 }; }),
  };
}
/** Broken wall to the sides. */
function breach(act: DelveAct, glow: Colour, east: boolean): DoorwayPicture {
  const s = east ? 1 : -1, OUT = 6;
  const along = (x: number): number => x * s - OUT;
  return {
    gap: part(48, 69, east ? -OUT + 4 : 43 + OUT, 34, (x, j) => {
      const i = along(x);
      if (i < -4 || i >= 44) return null;
      if (Math.abs(j) > 25) {
        if (i >= 34) return null;
        const k = Math.floor((i + 50) / 11);
        return solid(Math.abs(j) > 33 || Math.abs(j) < 27 || wrapped(i + 50, 11) < 1 ? DARK : stone(act, .74 + (hash(k, j > 0 ? 1 : 2, 6) - .5) * .3 - (j > 0 ? .14 : 0)));
      }
      const q = i / 44 + (noise((x + 60) / 6, (j + 60) / 6, 3) - .5) * .16;
      return solid(q < .16 ? glow : q < .36 ? mix(glow, DEEP, .34) : q < .58 ? mix(glow, DEEP, .62) : q < .8 ? mix(glow, DEEP, .84) : DARK);
    }),
    light: part(80, 121, east ? 83 - OUT : -4 + OUT, 60, (x, j) => { const i = -along(x); return i < 4 || Math.abs(j) - 24 - i * .4 >= 0 ? null : { colour: glow, see: i < 26 ? .34 : i < 54 ? .2 : .1 }; }),
  };
}
const kept = new Map<string, DoorwayPicture>();
/** The gap behind which a room of this kind waits. Made once and kept: three acts, six kinds, three sides. */
export function doorwayPicture(act: DelveAct, kind: DoorKind, side: DoorwaySide): DoorwayPicture {
  const key = `${act}:${kind}:${side}`;
  let known = kept.get(key);
  if (known === undefined) kept.set(key, known = side === 'north' ? arch(act, LIGHT[kind]) : breach(act, LIGHT[kind], side === 'east'));
  return known;
}

const RING: Readonly<Record<DelveAct, Colour>> = { cavern: '#2fd8c8', caldera: '#ff6a1c', crypt: '#c9d79a' };
const rings = new Map<DelveAct, DoorwayPart>();
/** The ground a guardian stands on glows. `x` and `y` are its middle. */
export function guardianGround(act: DelveAct): DoorwayPart {
  let known = rings.get(act);
  if (known === undefined) rings.set(act, known = part(140, 80, 70, 40, (i, j) => {
    const d = Math.hypot(i / 1.7, j) + (noise((i + 90) / 8, (j + 90) / 8, 4) - .5) * 7, see = d > 38 ? 0 : d > 34 ? .8 : d > 24 ? .24 : .38;
    return see === 0 ? null : { colour: RING[act], see };
  }));
  return known;
}
