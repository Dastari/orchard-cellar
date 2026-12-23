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
/** A ring of flames that runs outwards over the ground. */
export function flameRing(id: string, reach: number, half: Half, tones: Tones, frames = 11): SpellArt {
  const w = Math.ceil(reach + 10) * 2, h = Math.ceil(reach + 26), foot = half === 'back' ? h - 4 : Math.ceil(24);
  return art(id, w, h, frames, foot, (x, y, p, frame) => {
    const r = 7 + (reach - 7) * ease(p), n = 22; let tone = -1, near = -99;
    for (let k = 0; k < n; k += 1) {
      const a = (k + .5) / n * TAU + spellChance(3, k) * .18, cy = Math.sin(a) * r * .52; if ((half === 'front') !== (cy >= 0)) continue;
      const cx = Math.cos(a) * r, tall = (11 + spellChance(5, k) * 7) * (p < .75 ? 1 : 1 - (p - .75) * 3.2), up = (cy - y) / tall; if (up > 1 || up < -.14 || cy < near) continue;
      const sway = Math.sin(frame * 1.7 + k * 2.1 - up * 3) * up * 2.6 - Math.cos(a) * up * 5, wide = (3.6 + spellChance(6, k) * 1.4) * (up < .2 ? .8 + up : (1 - up) ** .8 * 1.05), d = Math.abs(x - cx - sway) / Math.max(.3, wide); if (d > 1) continue;
      near = cy; tone = clamp(tones[0] + ((1 - d) * .6 + (1 - up) * .55) * (tones[1] - tones[0]) * (1.1 - p * .75), tones[0], tones[1]);
    }
    return tone;
  });
}
/** A burning stone that falls from the upper right and is gone when it lands. */
export function meteorArt(id: string, height: number, lean: number, tones: Tones, frames = 9): SpellArt {
  return { ...art(id, (lean + 14) * 2, height + 16, frames, height + 8, (x, y, p, frame) => {
    const q = 1 - (p + .5 / frames), hx = lean * q, hy = -height * q, dx = x - hx, dy = y - hy, long = Math.hypot(lean, height), ux = lean / long, uy = -height / long, along = dx * ux + dy * uy, side = -dx * uy + dy * ux;
    const d = Math.hypot(dx, dy); if (d < 5.2 + rimNoise(Math.atan2(dy, dx), 5, 9) * .8) return d < 3 ? tones[1] : tones[1] - 1 - (dx + dy < -1 ? 0 : 2);
    if (along < 0 || along > 38) return -1;
    const wide = 5.2 * (1 - along / 38) + (spellNoise(along * .35 - frame * 2, side * .4, 4) - .5) * 2.4; return Math.abs(side) > wide ? -1 : clamp(tones[1] - 1 - along / 38 * 4 - Math.abs(side) / wide * 1.6, tones[0], tones[1]);
  }) };
}
/** A shell of flat panes round someone: rim, pane edges and a sheen that travels. `state` p: it closes, holds or shatters. */
export function shellArt(id: string, wide: number, tall: number, part: 'pane' | 'edge', tones: Tones, state: 'close' | 'hold' | 'break', frames = 8): SpellArt {
  const foot = wide * .34;
  return art(id, Math.ceil(wide + 7) * 2, Math.ceil(tall + foot + 8), frames, Math.ceil(tall + 5), (x, y, p) => {
    const r = Math.hypot(x / wide, y < 0 ? y / tall : y / foot); if (r > 1) return -1; // While it closes, its edge is a ring that climbs: nearer to us in the middle, so lower there.
    const up = clamp((foot - y) / (tall + foot)), shut = state === 'close' ? (p + 1 / frames) * 1.28 - .2 * Math.sqrt(Math.max(0, 1 - (x / wide) ** 2)) : 2; if (up > shut) return -1;
    // Six-sided panes, bent over the dome: they crowd together towards the rim.
    const bulge = Math.sqrt(Math.max(.04, 1 - r * r)), u = x / wide / (.45 + bulge * .55) * 2.35, v = (y + tall * .42) / tall / (.5 + bulge * .5) * 3.1; let best = 9, next = 9, cell = 0;
    for (let j = Math.floor(v) - 1; j <= v + 2; j += 1) for (let i = Math.floor(u) - 1; i <= u + 2; i += 1) { const d = Math.hypot(u - i - (j & 1) * .5, (v - j) * .87); if (d < best) { next = best; best = d; cell = (i * 13 + j * 7 + 400) | 0; } else if (d < next) next = d; }
    const edge = next - best < .13, rim = Math.hypot((Math.abs(x) + 1.1) / wide, y < 0 ? (Math.abs(y) + 1.1) / tall : (y + .8) / foot) > 1, sheen = Math.abs(x / wide * .7 + y / tall + .45 - (p * 3.4 - 1.5)) < .2, own = spellChance(cell, 5);
    if (state === 'break') return own < p * 1.15 || !edge && !rim && own < p * 2.4 ? -1 : part === 'pane' ? tones[0] + 2 : edge || rim ? tones[1] - p * 2.5 : -1;
    if (part === 'pane') return sheen ? tones[1] : own > .7 ? tones[0] + 3 : r > .8 ? tones[0] + 2 : tones[0] + 1;
    if (state === 'close' && shut - up < .09) return tones[1]; if (rim) return y < -tall * .55 && x < wide * .3 || sheen ? tones[1] : y > 0 ? tones[1] - 1 : tones[1] - 2; return edge && (sheen || r > .72 && own > .4) ? tones[1] - (sheen ? 0 : 2.4) : -1;
  });
}
/** A blow on the shell: rings that run over it from the point that was struck. */
export function dentArt(id: string, reach: number, tones: Tones, frames = 7): SpellArt {
  return art(id, reach * 2 + 6, reach * 2 + 6, frames, reach + 3, (x, y, p) => { const d = Math.hypot(x * 1.8, y); if (p < .2) return d < reach * .4 ? tones[1] : -1; for (const [at, thick] of [[ease(p), 1.5], [ease(p) * .55, .9]] as const) if (Math.abs(d - at * reach) < thick * (1.2 - p)) return clamp(tones[1] - p * 4, tones[0], tones[1]); return -1; });
}
/** An even shade on the ground. */
export const shadeArt = (id: string, reach: number): SpellArt => art(id, reach * 2 + 2, reach + 2, 1, reach / 2 + 1, (x, y) => Math.hypot(x, y * 2) < reach ? 0 : -1);
/** Roots that break out round someone, bend over them and hold. `state` p: they grow, sway or sink back. */
export function rootArt(id: string, tall: number, half: Half, tones: Tones, state: 'grow' | 'hold' | 'sink', frames = 8): SpellArt {
  const count = 7;
  return art(id, 48, Math.ceil(tall + 14), frames, Math.ceil(tall + 5), (x, y, p) => {
    let tone = -1, near = -99;
    for (let k = 0; k < count; k += 1) {
      const a = (k + .3) / count * TAU + spellChance(7, k) * .4, cx = Math.cos(a) * (6 + tall * .33), cy = Math.sin(a) * (2.6 + tall * .16); if ((half === 'front') !== (cy > 0) || cy < near) continue;
      const own = clamp((p + 1 / frames) * 1.5 - spellChance(8, k) * .5), grown = state === 'grow' ? ease(own) : state === 'sink' ? 1 - own : 1, h = tall * (.7 + spellChance(9, k) * .3) * grown; if (h < 1.5) continue;
      const up = (cy - y) / h; if (up < 0 || up > 1) continue;
      const shut = up ** 1.7, bow = Math.sin(up * 7 + k * 2) * 1.6 * up, sway = state === 'hold' ? Math.sin(p * TAU + k) * .5 * up : 0, mid = cx * (1 - shut * .82) + bow + sway, thick = (.9 + tall * .055) * (1 - up) ** .6 + .5, d = (x - mid) / thick; if (Math.abs(d) > 1) {
        // A leaf here and there.
        if (k % 2 === 0 && Math.abs(up - .58) < .11 && Math.abs(d - 1.9) < 1) { near = cy; tone = d > 1.9 ? tones[1] : tones[1] - 1; } continue;
      }
      near = cy; tone = d < -.3 ? tones[0] + 3 : d > .45 ? tones[0] : tones[0] + 1 + (spellChance(k, Math.floor(y / 2)) > .75 ? 1 : 0);
    }
    return tone;
  });
}
/** The moon: it fills from a sliver to a full disc, hangs with its seas, or thins again. */
export function moonArt(id: string, reach: number, tones: Tones, state: 'wax' | 'hang' | 'wane', frames = 8): SpellArt {
  const seas = [[-.35, -.3, .3], [.2, -.05, .24], [-.15, .42, .2], [.48, .38, .14], [.4, -.52, .12]] as const, side = Math.ceil(reach + 3) * 2;
  return art(id, side, side, state === 'hang' ? 1 : frames, side / 2, (x, y, p) => {
    const u = x / reach, v = y / reach, r = Math.hypot(u, v); if (r > 1) return -1;
    const full = state === 'hang' ? 1 : state === 'wax' ? ease(p + 1 / frames) : 1 - p; if (u < Math.sqrt(Math.max(0, 1 - v * v)) * (1 - full * 2)) return -1;
    for (const [cx, cy, size] of seas) if (Math.hypot(u - cx, v - cy) < size) return tones[1] - (Math.hypot(u - cx + .07, v - cy + .07) < size ? 2 : 1);
    const lee = Math.hypot(u + .3, v + .3); return lee > 1.22 ? tones[1] - 2 : lee > 1.02 ? tones[1] - 1 : tones[1];
  });
}
/** Moonlight on a square field: even in the middle, with a broken edge. */
export function fieldArt(id: string, reach: number, state: 'open' | 'hold', frames = 6): SpellArt {
  const side = Math.ceil(reach + 2) * 2;
  return art(id, side, side, state === 'hold' ? 1 : frames, side / 2, (x, y, p) => {
    const d = (Math.abs(x) ** 6 + Math.abs(y) ** 6) ** (1 / 6), edge = reach * (state === 'hold' ? 1 : ease(p + 1 / frames)); return d < edge - 7 || d < edge && spellNoise(x * .5, y * .5, 21) > (d - edge + 7) / 7 ? 0 : -1;
  });
}
/** One tile of ice on water: a white plate with a blue rim and its own cracks. It grows from the middle, lies, or breaks up. */
export function plateArt(id: string, tones: Tones, state: 'grow' | 'hold' | 'crack', seed = 5, frames = 7): SpellArt {
  return art(id, 22, 22, state === 'hold' ? 1 : frames, 11, (x, y, p) => {
    const d = Math.max(Math.abs(x), Math.abs(y)) + Math.min(Math.abs(x), Math.abs(y)) * .12, reach = 9.4 + (spellNoise(x * .5, y * .5, seed) - .5) * 1.6; if (d > reach * (state === 'grow' ? .25 + ease(p + 1 / frames) * .75 : 1)) return -1;
    // Floes: the plate comes apart along the same lines that show as veins while it lies.
    let best = 99, next = 99, cell = 0; for (let k = 0; k < 7; k += 1) { const away = Math.hypot(x - (spellChance(seed, k, 1) - .5) * 17, y - (spellChance(seed, k, 2) - .5) * 17); if (away < best) { next = best; best = away; cell = k; } else if (away < next) next = away; }
    const gap = next - best, open = p * p * 6;
    if (state === 'crack') { if (gap < open || p > .7 && spellChance(seed, cell, 3) < (p - .65) * 2.9) return -1; return gap < open + .9 ? tones[0] + 1 : d > reach - 1.2 ? tones[0] + 1 : tones[1] - 1; }
    if (d > reach - 1.1) return y > 6 ? tones[0] : tones[0] + 1; if (gap < .55) return tones[0] + 2;
    return Math.abs(x + y * .8 + (spellChance(seed, 9) - .5) * 12) < 1.5 ? tones[1] : spellNoise(x * .22, y * .22, seed + 3) > .55 ? tones[1] - 1 : tones[1] - 2;
  });
}
