/** Drawings of spells with a shape of their own. Same rules as `spell-effect-art.ts`: hard tones, native pixels, one function per drawing. */
import { rimNoise, spellNoise } from './spell-effect-art.js';
import { spellChance, type SpellArt } from './spell-effects.js';
const TAU = Math.PI * 2, clamp = (v: number, low = 0, high = 1): number => v < low ? low : v > high ? high : v, ease = (p: number): number => 1 - (1 - p) ** 2.2;
type Tones = readonly [number, number];
type Half = 'back' | 'front';
const art = (id: string, width: number, height: number, frames: number, anchorY: number, shade: NonNullable<SpellArt['shade']>): SpellArt => ({ id, width, height, anchorX: width / 2, anchorY, frames, shade });
const segment = (x: number, y: number, ax: number, ay: number, bx: number, by: number): number => { const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)); return Math.hypot(x - ax - dx * t, y - ay - dy * t); };

/** A long crystal, seen from sixteen directions. */
export function shardArt(id: string, long: number, tones: Tones): SpellArt {
  const side = Math.ceil(long + 2) * 2;
  return art(id, side, side, 16, side / 2, (x, y, p) => {
    const a = p * TAU, u = x * Math.cos(a) + y * Math.sin(a), v = -x * Math.sin(a) + y * Math.cos(a), t = u / long; if (t > 1 || t < -1) return -1;
    const wide = t > .25 ? (1 - t) / .75 * 3 : 3 * (1 + t) ** .6 * .82; if (Math.abs(v) > wide) return -1;
    const lit = v * Math.cos(a) < 0; return Math.abs(v) < .55 && t > -.6 ? tones[1] : lit ? tones[1] - 1 : Math.abs(v) > wide - .8 ? tones[0] : tones[0] + 2;
  });
}
/** Crystals that shoot up from the ground, stand, and break. */
export function iceArt(id: string, tall: number, tones: Tones, half: Half, frames = 14): SpellArt {
  const spikes = (half === 'front' ? [[-10, 1, .52, -.5], [-3.5, 4, .42, -.16], [5, 4, .5, .22], [11, 1, .44, .55]] : [[-8, -3, .8, -.32], [0, -5, 1, .04], [8, -3, .74, .36]]) as [number, number, number, number][];
  return art(id, 54, Math.ceil(tall + 16), frames, Math.ceil(tall + 5), (x, y, p) => {
    let tone = -1, near = -99;
    for (const [cx, cy, size, lean] of spikes) {
      const rise = clamp(p / .16 - spellChance(8, cx + 20) * .35), fall = clamp((p - .72) / .28), h = tall * size * (1 - (1 - rise) ** 3) * (1 - fall * .55); if (h < 1 || cy < near) continue;
      const up = (cy - y) / h; if (up < 0 || up > 1) continue; const wide = (up < .7 ? 3.5 - up : (1 - up) / .3 * 2.8) * (.7 + size * .5), dx = x - cx - lean * (cy - y); if (Math.abs(dx) > wide) continue;
      if (fall > 0 && spellNoise(x * .7, y * .7 + fall * 3, 6) < fall * 1.1) continue;
      near = cy; tone = Math.abs(dx + wide * .2) < .55 ? tones[1] : dx < -wide * .2 ? tones[1] - 1 - (up < .2 ? 1 : 0) : Math.abs(dx) > wide - .8 ? tones[0] : tones[0] + 2 - (up < .25 ? 1 : 0);
    }
    return tone;
  });
}
/** Threads of light that wind up round someone. Loops. */
export function helixArt(id: string, wide: number, tall: number, half: Half, tones: Tones, strands = 2, frames = 8): SpellArt {
  return art(id, Math.ceil(wide + 3) * 2, tall + 8, frames, tall + 4, (x, y, p) => {
    const up = -y / tall; if (up < 0 || up > 1) return -1; let tone = -1;
    for (let k = 0; k < strands; k += 1) {
      const a = up * 5.6 - p * TAU + k / strands * TAU; if (Math.sin(a) > 0 !== (half === 'front')) continue; const body = Math.sin(Math.PI * up) ** .6, r = wide * (1 - up * .45), d = Math.abs(x - Math.cos(a) * r), thick = (.35 + Math.abs(Math.sin(a)) * 1.1) * body + Math.abs(Math.cos(a)) * .25; if (d > thick || body < .3 && spellNoise(x, y * .9 + p * 9, 5) > body * 2.4) continue;
      const run = Math.sin(up * 9 - p * TAU * 2 + k * 2.2) * .5 + .5; tone = Math.max(tone, clamp(tones[0] + (body * .5 + run * .55) * (tones[1] - tones[0]) - d * .8, tones[0], tones[1]));
    }
    return tone;
  });
}
/** A sign on the ground that is drawn stroke by stroke, holds and goes. */
export function sigilArt(id: string, reach: number, tones: Tones, strokes: number, frames = 16, squash = .5, pace = .45): SpellArt {
  return art(id, Math.ceil(reach + 3) * 2, Math.ceil(reach * squash + 3) * 2, frames, Math.ceil(reach * squash + 3), (x, y, p) => {
    const v = y / squash, d = Math.hypot(x, v), a = (Math.atan2(v, x) / TAU + 1.25) % 1, drawn = clamp((p + .5 / frames) / pace), gone = clamp((p - .8) / .2); if (gone > 0 && spellNoise(x * .8, v * .8, 3) < gone * 1.1) return -1;
    const pen = Math.abs(a - drawn) < .035 && drawn < 1, tone = pen ? tones[1] : p < .5 ? tones[1] - 1 : tones[1] - 1.6;
    if (a <= drawn && Math.abs(d - reach) < .95) return tone; if (a <= drawn && Math.abs(d - reach * .68) < .6) return tone - 1;
    for (let k = 0; k < strokes; k += 1) { const at = (k + .5) / strokes; if (at > drawn) break; const c = (at - .25) * TAU, bend = k % 2 ? .16 : -.16; if (segment(x, v, Math.cos(c) * reach * .73, Math.sin(c) * reach * .73, Math.cos(c + bend) * reach * .93, Math.sin(c + bend) * reach * .93) < .75) return tone; }
    return -1;
  });
}
/** A shoot that climbs out of the ground, unrolls its leaves, stands and scatters. */
export function sproutArt(id: string, tall: number, tones: Tones, frames = 14, seed = 3): SpellArt {
  const wide = Math.ceil(tall * .7) + 2;
  return art(id, wide * 2, Math.ceil(tall + 6), frames, Math.ceil(tall + 3), (x, y, p) => {
    const grow = ease(clamp((p + .04) / .55)), h = tall * grow, up = -y / h, gone = clamp((p - .76) / .24);
    if (gone > 0 && spellNoise(x * .8, y * .8 - gone * 4, seed) < gone * 1.15) return -1;
    const bend = (v: number) => Math.sin(v * 2.6 + seed) * 1.6 * v;
    for (let k = 0; k < 4; k += 1) {
      // Leaves in pairs, the lower ones older. Each turns from upright to flat while it opens.
      const at = .34 + (k >> 1) * .36, side = k & 1 ? 1 : -1, open = clamp((grow - at * .75) / .4); if (open <= 0) continue;
      const lean = side * (.35 + open * .8), long = tall * (.36 - (k >> 1) * .07) * (.3 + open * .7), dx = x - bend(at), dy = y + h * at;
      const u = (dx * Math.sin(lean) - dy * Math.cos(lean)) / long, v = dx * Math.cos(lean) + dy * Math.sin(lean); if (u < 0 || u > 1) continue;
      const half = Math.sin(Math.PI * u ** .8) * long * .24 + .35; if (Math.abs(v) > half) continue;
      return Math.abs(v) < .4 ? tones[1] - 1 : v * side < 0 ? tones[1] - (u > .6 ? 0 : 1) : tones[0] + 2;
    }
    return up >= 0 && up <= 1 && Math.abs(x - bend(up)) < .85 ? tones[0] + 1 : -1;
  });
}
