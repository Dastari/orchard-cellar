/** Drawings of spells that are only proposed. Same rules as `spell-effect-art.ts`: hard tones, native pixels, one function per drawing. */
import { rimNoise, spellNoise } from '@orchard/engine/spell-effect-art';
import { spellChance, type SpellArt } from '@orchard/engine/spell-effects';
const TAU = Math.PI * 2, clamp = (v: number, low = 0, high = 1): number => v < low ? low : v > high ? high : v, ease = (p: number): number => 1 - (1 - p) ** 2.2;
type Tones = readonly [number, number];
type Half = 'back' | 'front';
const art = (id: string, width: number, height: number, frames: number, anchorY: number, shade: NonNullable<SpellArt['shade']>): SpellArt => ({ id, width, height, anchorX: width / 2, anchorY, frames, shade });
const segment = (x: number, y: number, ax: number, ay: number, bx: number, by: number): number => { const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)); return Math.hypot(x - ax - dx * t, y - ay - dy * t); };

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
/** A shell of flat panes round someone: rim, pane edges and a sheen that travels. `state` p: it closes, holds or shatters. */
export function shellArt(id: string, wide: number, tall: number, part: 'pane' | 'edge', tones: Tones, state: 'close' | 'hold' | 'break', frames = 8): SpellArt {
  const foot = wide * .34;
  return art(id, Math.ceil(wide + 7) * 2, Math.ceil(tall + foot + 8), frames, Math.ceil(tall + 5), (x, y, p) => {
    const r = Math.hypot(x / wide, y < 0 ? y / tall : y / foot); if (r > 1) return -1; const up = clamp((foot - y) / (tall + foot)), shut = state === 'close' ? (p + 1 / frames) * 1.1 : 2; if (up > shut) return -1;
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
/** A shaft of light: bright edges, streaks that rise in it. */
export function shaftArt(id: string, wide: number, tall: number, half: Half, tones: Tones, mode: 'grow' | 'hold' | 'thin', frames = 8): SpellArt {
  return art(id, Math.ceil(wide + 2) * 2, tall + 10, frames, tall + 2, (x, y, p) => {
    const reach = mode === 'grow' ? tall * ease(p + .1) : tall, w = mode === 'thin' ? wide * (1 - ease(p)) : wide, up = -y / reach; if (up > 1 || w < .4 || Math.abs(x) > w) return -1;
    const bow = Math.sqrt(1 - (x / w) ** 2) * 5 * (w / wide); if (half === 'back' ? y > -bow * .2 : y > bow) return -1;
    const edge = Math.abs(x) > w - 1.1, streak = spellNoise(x * .85 + 30, y * .07 + p * 5.2, 5), top = up > .78 ? (up - .78) / .22 : 0; if (top > 0 && spellNoise(x * .9, y * .2 + p * 3, 8) < top * 1.15) return -1;
    if (half === 'back') return edge ? tones[0] + 2 : streak > .62 ? tones[0] + 1 : streak > .42 ? tones[0] : -1;
    return edge ? tones[1] - (streak > .5 ? 0 : 1) : streak > .74 ? tones[1] : mode === 'thin' && Math.abs(x) < w * .5 ? tones[1] : -1;
  });
}
/** Someone taken apart into standing slivers of light. `p` 0: whole, 1: gone. */
export function sliverArt(id: string, tones: Tones, frames = 7, back = false): SpellArt {
  return art(id, 34, 50, frames, 42, (x, y, q) => {
    const p = .14 + (back ? 1 - q - 1 / frames : q) * .86, column = Math.floor(x / 1.5), cx = (column + .5) * 1.5, slide = (spellChance(column + 40, 2) - .35) * p * 26, up = -y - slide, thin = Math.abs(x - cx) > .8 * (1 - p * .55); if (thin) return -1;
    // The outline of a small figure with a large head.
    const half = up < 0 || up > 27 ? 0 : up < 3 ? 3.6 : up < 10 ? 5.6 - (up - 3) * .15 : Math.sqrt(Math.max(0, 1 - ((up - 17.5) / 9.6) ** 4)) * 8; if (Math.abs(cx) > half || spellChance(column, Math.floor(up / 3), 3) < p * .85) return -1;
    return clamp(tones[1] - p * 3.2 - (Math.abs(cx) > half - 1.6 ? 1.6 : 0) - (up < 10 ? 1.4 : cx > 1 && up < 18 ? 0 : up > 12 ? .7 : 0), tones[0], tones[1]);
  });
}
/** Ichor on the ground: one flat black, ragged, with thin arms. It draws itself in again at the end. */
export function blotArt(id: string, reach: number, frames = 18, seed = 3, grow = .2, shrink = .7): SpellArt {
  return art(id, Math.ceil(reach * 1.5 + 2) * 2, Math.ceil(reach * .85 + 2) * 2, frames, Math.ceil(reach * .85 + 2), (x, y, p) => {
    const v = y / .52, a = Math.atan2(v, x), size = p < grow ? ease((p + .05) / (grow + .05)) : p > shrink ? 1 - ((p - shrink) / (1 - shrink)) ** 1.6 : 1, arm = Math.max(0, rimNoise(a, 15, seed)) ** 1.5 * 1.1, d = Math.hypot(x, v) / (reach * size); return d < .52 + rimNoise(a, 6, seed + 1) * .13 + arm ? 0 : -1;
  });
}
/** Black strands that stand up from the ground and close round someone. */
export function strandArt(id: string, tall: number, half: Half, frames = 14, strands = 5): SpellArt {
  return art(id, 52, tall + 8, frames, tall + 1, (x, y, p) => {
    const rise = clamp(p / .35), hold = clamp((p - .35) / .25), sink = clamp((p - .84) / .16);
    for (let k = 0; k < strands; k += 1) {
      if ((half === 'front') !== (k % 2 === 0)) continue; const side = k / (strands - 1) * 2 - 1, h = tall * (.62 + spellChance(4, k) * .38) * ease(rise) * (1 - sink), up = -y / h; if (up < -.06 || up > 1) continue;
      const open = side * (9 + spellChance(5, k) * 5), shut = Math.sin(up * 6 + k * 1.9) * 7.5, cx = open * (1 - hold * .55) + (shut - open * .5) * hold * Math.min(1, up * 2.2) + Math.sin(up * 4 + p * 9 + k) * 1.8 * up; if (Math.abs(x - cx) < 1.7 * (1 - up) ** .7 + .45) return 0;
    }
    return -1;
  });
}
/** Ground from which the colour has been taken: ash, ragged, with paler flecks. It spreads, stays and fills up again. */
export function ashArt(id: string, reach: number, frames = 18, seed = 5, grow = .2, shrink = .65): SpellArt {
  return art(id, Math.ceil(reach * 1.2 + 2) * 2, Math.ceil(reach * .68 + 2) * 2, frames, Math.ceil(reach * .68 + 2), (x, y, p) => {
    const v = y / .56, a = Math.atan2(v, x), size = p < grow ? ease((p + .05) / (grow + .05)) : p > shrink ? 1 - (p - shrink) / (1 - shrink) * .85 : 1, d = Math.hypot(x, v) / (reach * size * (1 + rimNoise(a, 8, seed) * .16)); if (d > 1 || d > .7 && spellNoise(x * .6, v * .6, seed + 1) < (d - .7) * 2.6) return -1;
    if (spellChance(Math.floor(x), Math.floor(y), seed) > .985) return 4; const n = spellNoise(x * .16, v * .16, seed + 2) * .7 + spellNoise(x * .5, v * .5, seed + 3) * .3; return n > .6 ? 2 : n > .38 ? 1 : 0;
  });
}
/** An even shade on the ground. */
export const shadeArt = (id: string, reach: number): SpellArt => art(id, reach * 2 + 2, reach + 2, 1, reach / 2 + 1, (x, y) => Math.hypot(x, y * 2) < reach ? 0 : -1);
/** Turned ground round a black hole. It opens, stays while something climbs out, and closes to a low mound. */
export function graveArt(id: string, tones: Tones, half: Half, frames = 16): SpellArt {
  return art(id, 52, 30, frames, 15, (x, y, p) => {
    const open = p < .3 ? ease(p / .3) : p > .8 ? 1 - (p - .8) / .2 * .85 : 1, w = 12.5 * open, h = 5.6 * open, d = Math.hypot(x / Math.max(1, w), y / Math.max(1, h)); if (half === 'back' && d < 1) return tones[1] + 1;
    let tone = -1, near = -99; for (let k = 0; k < 17; k += 1) { const a = k / 17 * TAU + spellChance(2, k) * .3, cy = Math.sin(a) * (h + 2.4); if ((half === 'front') !== (cy > 0)) continue; const cx = Math.cos(a) * (w + 3.4), r = (2.2 + spellChance(3, k) * 1.9) * (.35 + open * .65), q = Math.hypot(x - cx, (y - cy) * 1.25); if (q > r || cy < near) continue; near = cy; const light = -(x - cx) * .4 - (y - cy); tone = light > r * .4 ? tones[1] : light > -r * .3 ? tones[1] - 1 : tones[0]; }
    return tone;
  });
}
/** Bones that circle someone and close in. `p` 0: far, 1: on the body. */
export function boneRing(id: string, half: Half, tones: Tones, frames = 14): SpellArt {
  return art(id, 72, 58, frames, 46, (x, y, p) => {
    let tone = -1, near = -99;
    for (let k = 0; k < 8; k += 1) {
      const a = k / 8 * TAU + ease(p) * 5.4, r = 26 - ease(clamp((p - .25) / .7)) * 16.5, rise = ease(clamp(p / .4)) * (9 + k % 3 * 6), cx = Math.cos(a) * r, cy = Math.sin(a) * r * .42 - rise; if ((half === 'front') !== (Math.sin(a) > 0) || cy < near) continue;
      const tilt = a * 1.3 + k, long = 3.6 + k % 2 * 1.2, ax = cx - Math.cos(tilt) * long, ay = cy - Math.sin(tilt) * long, bx = cx + Math.cos(tilt) * long, by = cy + Math.sin(tilt) * long, shaft = segment(x, y, ax, ay, bx, by), knob = Math.min(Math.hypot(x - ax, y - ay), Math.hypot(x - bx, y - by)); if (shaft > 1.8 && knob > 2.5) continue;
      near = cy; tone = shaft < .9 || knob < 1.6 ? y < cy ? tones[1] : tones[1] - 1 : tones[0];
    }
    return tone;
  });
}
/** Ribs, a spine plate and shoulder bones over a standing figure. */
export function ribsArt(id: string, tones: Tones, frames = 6): SpellArt {
  return art(id, 28, 24, frames, 19, (x, y, p) => {
    const breath = Math.sin(p * TAU) * .25; let d = 9, lit = false;
    for (let k = 0; k < 3; k += 1) { const cy = -6.4 + k * 2, wide = 5 - k * .6, bow = Math.abs(x) / wide; if (bow > 1) continue; const at = cy - bow * bow * 1.3, q = Math.abs(y - at + breath) * 1.5; if (q < d) { d = q; lit = y < at; } }
    if (Math.abs(x) < .9 && y > -7.5 && y < -1) { d = .4; lit = x < 0; }
    for (const s of [-1, 1]) { const q = Math.hypot(x - s * 6, (y + 7) * 1.1 + breath) - 1.2; if (q < d) { d = q; lit = y < -7.2; } }
    return d < .6 ? lit ? tones[1] : tones[1] - 1 : d < 1.3 ? tones[0] : -1;
  });
}
/** A tall ragged shape without a face. `p` 0: it has just risen; 1: it has run away into strips. */
export function shroudArt(id: string, frames = 9, back = false, rim = 0): SpellArt {
  return art(id, 40, 48, frames, 42, (x, y, q) => {
    const p = back ? 1 - q - 1 / frames : q, tall = 33 * (1 - p * .72), up = -y / tall; if (up > 1 + rim / 33 || y > 3) return -1; const wide = (up > .74 ? Math.sqrt(Math.max(0, 1 - ((up - .8) / (.2 + rim / 33)) ** 2)) * 4.8 : 7.6 - up * 2.6 + Math.max(0, .35 - up) * 7) * (1 + p * .9) + rim, sway = Math.sin(up * 3 + p * 5) * (1 + p * 3); if (Math.abs(x - sway) > wide) return -1;
    const strip = spellNoise(x * .75 + 12, 2, 7); return up < .45 * strip + p * .8 * strip || p > .15 && spellNoise(x * .8, y * .13 + p * 2, 9) < p * .85 ? -1 : 0;
  });
}
/** Dead wind: thin pale lines that drift over the ground. */
export function mistArt(id: string, reach: number, tones: Tones, frames = 12, seed = 5): SpellArt {
  return art(id, reach * 2 + 4, reach + 6, frames, reach / 2 + 3, (x, y, p) => { const d = Math.hypot(x / reach, y / (reach * .46)); if (d > 1) return -1; const n = spellNoise(x * .11 + p * 2.4, y * .34, seed) * .75 + spellNoise(x * .3 - p * 2, y * .6, seed + 1) * .25, level = n * (1.15 - d * .5) * Math.sin(Math.PI * clamp(p * 1.04 + .02)) ** .5; return level > .66 ? tones[1] : level > .56 ? tones[1] - 1 : level > .49 ? tones[0] : -1; });
}
/** Finished pictures, two pixels for each native one, as frames of a drawing. `swap` may answer another colour for a pixel. */
export function pictureArt(id: string, from: { readonly data: Uint8ClampedArray; readonly width: number }, width: number, height: number, anchorX: number, anchorY: number, first: number, count: number, swap?: (rgb: number, x: number, y: number, frame: number) => number): SpellArt {
  return { id, width, height, anchorX, anchorY, frames: count, colour: (x, y, _p, frame) => { const u = Math.floor((x + anchorX) * 2), v = Math.floor((y + anchorY) * 2), at = (v * from.width + (first + frame) * width * 2 + u) * 4; if (from.data[at + 3]! < 128) return -1; const rgb = from.data[at]! << 16 | from.data[at + 1]! << 8 | from.data[at + 2]!; return swap ? swap(rgb, x, y, frame) : rgb; } };
}
