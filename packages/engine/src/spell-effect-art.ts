import { spellChance, type SpellArt } from './spell-effects.js';

/**
 * The drawing vocabulary of the spells: each function returns one drawing with its frames. Shapes are cut into a few hard
 * tones, as the world art is; there is no blur and no half transparent edge. `heat` below means a place in the ramp.
 */
const TAU = Math.PI * 2;
const clamp = (value: number, low = 0, high = 1): number => value < low ? low : value > high ? high : value;
const smooth = (t: number): number => t * t * (3 - 2 * t);
/** Soft noise 0..1 on a lattice of whole numbers. */
export function spellNoise(x: number, y: number, seed = 0): number {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
  const a = spellChance(i, j, seed), b = spellChance(i + 1, j, seed), c = spellChance(i, j + 1, seed), d = spellChance(i + 1, j + 1, seed);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
/** Noise round a circle that closes on itself, -1..1. */
export function rimNoise(angle: number, bumps: number, seed: number, turn = 0): number {
  return spellNoise(Math.cos(angle) * bumps * .5 + 40 + turn, Math.sin(angle) * bumps * .5 + 40, seed) * 2 - 1;
}
const centred = (id: string, width: number, height: number, frames: number, shade: NonNullable<SpellArt['shade']>, anchorY = height / 2): SpellArt =>
  ({ id, width, height, anchorX: width / 2, anchorY, frames, shade });

/** A ball that burns: bands from a hot heart to a dark rim, with licks along the edge. */
export function orbArt(id: string, radius: number, tones: readonly [number, number], licks: number, frames = 4, seed = 1): SpellArt {
  const side = Math.ceil(radius + licks + 1) * 2;
  return centred(id, side, side, frames, (x, y, _p, frame) => {
    const d = Math.hypot(x, y), rim = radius + rimNoise(Math.atan2(y, x), 6, seed + frame * 3) * licks;
    if (d > rim) return -1;
    const heat = clamp(1 - d / rim) * 1.35 + (spellNoise(x * .45 + frame * 1.7, y * .45 - frame, seed + 9) - .5) * .3;
    return clamp(tones[0] + heat * (tones[1] - tones[0]), tones[0], tones[1] + .99);
  });
}
/** A lump of fire or vapour that cools, breaks up and goes. Once from birth to end. */
export function puffArt(id: string, radius: number, tones: readonly [number, number], frames = 7, seed = 3, shrink = .75): SpellArt {
  const side = Math.ceil(radius + 2) * 2;
  return centred(id, side, side, frames, (x, y, p) => {
    const r = radius * (1 - p * shrink), d = Math.hypot(x, y) + (spellNoise(x * .5 + 9, y * .5 + p * 5, seed) - .5) * radius * (.35 + p * .9);
    if (d > r) return -1;
    if (p > .45 && spellNoise(x * .8, y * .8 + p * 3, seed + 5) < (p - .45) * 1.1) return -1;
    const heat = (1 - d / r) * .75 + .25 - (y / radius) * -.05;
    return clamp(tones[0] + heat * (tones[1] - tones[0]) * (1 - p * .95), tones[0], tones[1]);
  });
}
/** A blast: lumps fly outwards from a white heart, cool down and tear. */
export function burstArt(id: string, reach: number, tones: readonly [number, number], lumps: number, frames = 10, seed = 5, squash = .82): SpellArt {
  const side = Math.ceil(reach * 1.5 + 3) * 2;
  return centred(id, side, side, frames, (x, y, p, frame) => {
    const grow = 1 - (1 - Math.min(1, p * 1.25)) ** 2.4;
    if (frame === 0) { const a = Math.atan2(y, x), d = Math.hypot(x, y) / (1 + Math.max(0, rimNoise(a, 13, seed)) * .9); return d < reach * .36 ? tones[1] : d < reach * .46 ? tones[1] - 1.5 : -1; }
    let best = -1, front = -9;
    for (let k = 0; k < lumps + 3; k += 1) {
      const inner = k >= lumps, a = k / lumps * TAU + spellChance(seed, k, 1) * .55, far = inner ? reach * .28 : reach * (.72 + spellChance(seed, k, 2) * .4);
      const cx = Math.cos(a) * far * grow, cy = Math.sin(a) * far * grow * squash - p * p * reach * .3, r = reach * (inner ? .5 : .3 + spellChance(seed, k, 3) * .16) * (inner ? 1 - p * 1.3 : 1.15 - p * 1.12);
      if (r <= .3) continue;
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) + (spellNoise(x * .55 + k, y * .55, seed + 2) - .5) * r * .5; if (d > r) continue;
      if (p > .35 && spellNoise(x * .7 + k * 3, y * .7 + p * 2, seed + 8) < (p - .35) * 1.5) continue;
      // It burns out from the heart: what is left are torn edges, not balls.
      if (p > .4 && Math.hypot(dx - Math.cos(a) * r * .3, dy + r * .25) < r * (p - .4) * 1.5) continue;
      const depth = cy + (inner ? -2 : 0); if (depth < front) continue;
      front = depth; best = (1 - d / r) * .8 + .2 - (dx * -.35 + dy * -.55) / r * -.08;
    }
    if (best < 0) return -1;
    return clamp(tones[0] + best * (tones[1] - tones[0]) * (1.12 - p * 1.05), tones[0], tones[1]);
  });
}
/** A thin ring on the ground that runs outwards and breaks. */
export function ringArt(id: string, reach: number, tones: readonly [number, number], frames = 7, width = 2, squash = .5, seed = 7): SpellArt {
  const w = Math.ceil(reach + 3) * 2, h = Math.ceil(reach * squash + 3) * 2;
  return centred(id, w, h, frames, (x, y, p) => {
    const r = reach * (1 - (1 - p) ** 2) + 2, a = Math.atan2(y / squash, x), d = Math.hypot(x, y / squash) - r - rimNoise(a, 9, seed) * 1.2, thick = width * (1 - p * .7);
    if (Math.abs(d) > thick) return -1;
    if (p > .35 && spellNoise(a * 5 + 20, 3, seed) < (p - .35) * 1.4) return -1;
    return clamp(tones[1] - (Math.abs(d) / thick * .6 + p) * (tones[1] - tones[0]), tones[0], tones[1]);
  });
}
/** Two crossed blades of light with a small heart: a release, a glint. */
export function starArt(id: string, reach: number, tones: readonly [number, number], frames = 4, slant = 0): SpellArt {
  const side = Math.ceil(reach + 1) * 2;
  return centred(id, side, side, frames, (px, py, p) => {
    const x = px * Math.cos(slant) - py * Math.sin(slant), y = px * Math.sin(slant) + py * Math.cos(slant), r = reach * (p < .3 ? .55 + p * 1.5 : 1 - (p - .3) * 1.1), ax = Math.abs(x), ay = Math.abs(y);
    const blade = Math.min(ax * 5.2 + ay, ay * 5.2 + ax) / r, heart = Math.hypot(x, y) / (r * .42), d = Math.min(blade, heart);
    return d > 1 ? -1 : clamp(tones[1] - d * 1.15 * (tones[1] - tones[0]) * (.7 + p * .5), tones[0], tones[1]);
  });
}
/** A flame that stands on its foot. Loops. */
export function flameArt(id: string, height: number, width: number, tones: readonly [number, number], frames = 8, seed = 11, tongues = 3): SpellArt {
  const w = Math.ceil(width + 3) * 2, h = Math.ceil(height * 1.2 + 3);
  return centred(id, w, h, frames, (x, py, p) => {
    const y = -py; if (y < -1.5) return -1;
    let edge = 9;
    for (let k = 0; k < tongues; k += 1) {
      const mid = tongues === 1 ? 0 : (k / (tongues - 1) - .5) * width * 1.05, beat = Math.sin((p + spellChance(seed, k)) * TAU), tall = height * (k === (tongues >> 1) ? 1 : .58 + spellChance(seed, k, 2) * .2) * (1 + beat * .16);
      const up = y / tall; if (up > 1) continue;
      const sway = Math.sin((p + spellChance(seed, k, 4)) * TAU - up * 3.2) * up * width * .32, half = width * (tongues === 1 ? .9 : .62) * (up < .2 ? .74 + up * 1.3 : (1 - (up - .2) / .8) ** .85);
      edge = Math.min(edge, Math.abs(x - mid - sway) / Math.max(.2, half) + Math.max(0, up - .75) * .5);
    }
    let best = edge > 1 ? -1 : clamp((1 - edge) * .55 + (1 - Math.abs(x) / width) * .5 * (1 - y / height) + (1 - y / height) * .25 - .05);
    // A loose tongue tears off and climbs.
    const loose = (p + .3) % 1, ly = height * (.75 + loose * .55), lx = Math.sin(loose * 5 + seed) * width * .3, lr = 1.9 * (1 - loose);
    if (Math.hypot(x - lx, (y - ly) * .7) < lr) best = Math.max(best, .35);
    return best < 0 ? -1 : clamp(tones[0] + best * (tones[1] - tones[0] + .9), tones[0], tones[1]);
  }, h - 2);
}
/** Burnt or frozen ground: a ragged patch whose cracks cool from tone `tones[1]` to `tones[0]`. Lies flat. */
export function scorchArt(id: string, reach: number, tones: readonly [number, number], frames = 8, seed = 13, squash = .56): SpellArt {
  const w = Math.ceil(reach * 1.25 + 2) * 2, h = Math.ceil(reach * 1.25 * squash + 2) * 2;
  return centred(id, w, h, frames, (x, y, p) => {
    const v = y / squash, a = Math.atan2(v, x), d = Math.hypot(x, v) / (reach * (1 + rimNoise(a, 7, seed) * .24)); if (d > 1) return -1;
    if (d > .72 && spellNoise(x * .9, v * .9, seed + 1) < (d - .72) * 2.4) return -1;
    const crack = Math.abs(spellNoise(x * .2 + 3, v * .2 + 8, seed + 2) - .5);
    const glow = crack < .075 * (1.3 - d) ? (1 - p * 1.35) * (1.1 - d * .5) : 0;
    return glow > .08 ? clamp(tones[0] + 1 + glow * (tones[1] - tones[0]), 1, tones[1]) : d < .55 && spellNoise(x * .5, v * .5, seed + 6) > .55 ? tones[0] + 1 : tones[0];
  });
}
/** A bank of cloud with a lit top and a heavy belly. `mode`: it gathers, hangs or comes apart. */
export function cloudArt(id: string, reach: number, tones: readonly [number, number], mode: 'gather' | 'hang' | 'part', frames: number, seed = 17): SpellArt {
  const tall = 11 + reach * .16, w = Math.ceil(reach + 6) * 2, h = Math.ceil(tall * 2 + 4), lumps = Math.round(reach / 3.4);
  return centred(id, w, h, frames, (x, y, p) => {
    const size = mode === 'gather' ? .25 + smooth((p * frames + 1) / frames) * .75 : mode === 'part' ? 1 - p * .55 : 1, roll = mode === 'hang' ? Math.sin(p * TAU) * .6 : 0;
    let tone = -1, near = -99;
    for (let k = 0; k < lumps; k += 1) {
      const q = lumps === 1 ? 0 : k / (lumps - 1) * 2 - 1, row = k % 3, spread = mode === 'gather' ? 1.35 - size * .35 : mode === 'part' ? 1 + p * .22 : 1;
      const cx = q * (reach - 6) * spread + (spellChance(seed, k, 1) - .5) * 4, cy = (row === 0 ? -tall * .34 : row === 1 ? 0 : tall * .16) * (1 - Math.abs(q) * .6) + (row === 0 ? roll : -roll * .5) + (mode === 'part' ? -p * 3 : 0);
      const r = (6.2 + spellChance(seed, k, 2) * 2.6) * (1.12 - Math.abs(q) * .42) * size, dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy * 1.12); if (d > r) continue;
      if (mode === 'part' && spellNoise(x * .45 + k, y * .45, seed + 4) < p * 1.05) continue;
      const front = row * 10 + k * .01; if (front < near) continue; near = front;
      // Lit from above, a hard step to the belly.
      const light = clamp(.5 - (dy / r) * .3 - y / tall * .34 - dx / r * .08 - (d / r > .84 ? .14 : 0) + (spellNoise(x * .35, y * .5, seed + 6) - .5) * .16);
      tone = tones[0] + light * (tones[1] - tones[0] + .9);
    }
    return tone < 0 ? -1 : clamp(tone, tones[0], tones[1]);
  });
}
/** A drop that falls from `height` and throws up a small crown. */
export function dropArt(id: string, height: number, tones: readonly [number, number], frames = 9): SpellArt {
  return centred(id, 12, height + 4, frames, (x, y, p) => {
    if (p < .6) { const head = -height * (1 - p / .56), tail = 5; if (head > .5) return -1; return Math.abs(x) < .5 && y < head + .5 && y > head - tail ? y > head - 1.6 ? tones[1] : tones[0] + 1 : -1; }
    const q = (p - .6) / .4, r = 1.2 + q * 3.6, d = Math.abs(Math.hypot(x, y / .45) - r);
    if (d < .75) return q > .55 ? tones[0] : tones[0] + 1;
    const hop = 1 - (q * 2 - 1) ** 2; for (const s of [-1, 1]) if (Math.abs(x - s * (1 + q * 3)) < .55 && Math.abs(y + 1 + hop * 3.4) < .55 && q < .8) return tones[1];
    return -1;
  }, height + 1);
}
/** A lamp spirit: a pale flame round a bright seed, its tip swaying, a paler hollow at its heart. Loops. */
export function spiritArt(id: string, tones: readonly [number, number], frames = 8, size = 1): SpellArt {
  const top = tones[1];
  return centred(id, 22 * size, 30 * size, frames, (px, py, p) => {
    const x = px / size, y = py / size, up = clamp((-y + 2) / 15), sway = Math.sin(p * TAU - up * 3.4) * up * 3.1;
    const half = y > 0 ? Math.sqrt(Math.max(0, 1 - (y / 6.4) ** 2)) * 6.4 : 6.4 * (1 - up) ** 1.15 * (1 + Math.sin(p * TAU + up * 5) * .07);
    const d = Math.abs(x - sway) / Math.max(.3, half); if (y > 6.4 || up >= 1 || d > 1) return -1;
    const seed = Math.hypot(x, y - .4); if (seed < 1.5) return top; if (seed < 2.5) return top - 1;
    const deep = Math.max(d, y > 0 ? seed / 6.6 : 0, up * .9);
    return deep > .88 ? top - 4 : deep > .7 ? top - 3 : deep > .5 ? top - 2 : seed < 3.9 ? top - 2 : top - 1;
  }, 19 * size);
}
