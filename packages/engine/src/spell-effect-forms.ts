/** More drawings of spells: wind, lamp, woven roots, mist, slabs, a spirit animal, broken ground and stars. The rules are those of `spell-effect-art.ts`. */
import { rimNoise, spellNoise } from './spell-effect-art.js';
import { spellChance, type SpellArt } from './spell-effects.js';
const TAU = Math.PI * 2, clamp = (v: number, low = 0, high = 1): number => v < low ? low : v > high ? high : v, ease = (p: number): number => 1 - (1 - p) ** 2.2;
type Tones = readonly [number, number];
type Half = 'back' | 'front';
const art = (id: string, width: number, height: number, frames: number, anchorY: number, shade: NonNullable<SpellArt['shade']>): SpellArt => ({ id, width, height, anchorX: width / 2, anchorY, frames, shade });

/** Ribbons of wind that run round someone, each with a bright head and a thin tail. Loops. */
export function gustArt(id: string, reach: number, tall: number, half: Half, tones: Tones, strands = 3, frames = 10): SpellArt {
  const flat = .34, foot = Math.ceil(reach * flat + 4);
  return art(id, Math.ceil(reach + 3) * 2, Math.ceil(tall + foot * 2), frames, Math.ceil(tall + foot), (x, y, p) => {
    let tone = -1;
    for (let k = 0; k < strands; k += 1) {
      const lie = strands === 1 ? .5 : k / (strands - 1), r = reach * (1 - lie * .34), v = (y + tall * lie + 1) / flat; if (v < 0 !== (half === 'back')) continue;
      const a = Math.atan2(v, x), along = ((p * TAU + k * 2.3 - a) % TAU + TAU) % TAU, long = 3.3 - lie * .5; if (along > long) continue;
      const taper = 1 - along / long, off = Math.abs(Math.hypot(x, v) - r - (1 - taper) * 3) * (.36 + .64 * Math.abs(Math.cos(a))), thick = .35 + 1.25 * taper * (along < .18 ? along / .18 : 1); if (off > thick) continue;
      tone = Math.max(tone, clamp(tones[0] + (taper * 1.1 - off * .25) * (tones[1] - tones[0]), tones[0], tones[1]));
    }
    return tone;
  });
}
const BRASS = [0x3a2210, 0x7a4c18, 0xb9802a, 0xe8b84a, 0xffe08a], GLASS = [0xd8741c, 0xffa72e, 0xffcf55, 0xffeb9c, 0xffffff];
/** A brass lamp that hangs in the air, with a living flame behind its panes. Loops. */
export function lampArt(id: string, frames = 8): SpellArt {
  return { id, width: 20, height: 32, anchorX: 10, anchorY: 17, frames, colour: (x, py, p) => {
    const y = py + Math.sin(p * TAU) * .5, ax = Math.abs(x), metal = (deep: number): number => BRASS[Math.round(clamp(deep, 0, 4))]!;
    const hoop = Math.abs(Math.hypot(x, y + 12.4) - 2.1); if (hoop < .6) return metal(x < 0 ? 3.4 : 1.6);
    if (y > -10.6 && y < -9.4 && ax < 1.1) return metal(2);
    // The roof, two steps wide, lit from the left.
    if (y >= -9.4 && y < -5.4) { const wide = 1.6 + (y + 9.4) * 1.15; if (ax > wide) return -1; return ax > wide - .55 || y > -6 ? metal(.4) : metal(x < -wide * .25 ? 4 : x < wide * .35 ? 3 : 1.6); }
    if (y >= 5.4 && y < 8) { const wide = y < 6.6 ? 5.2 : 3.4; if (ax > wide) return -1; return y > 7.4 || ax > wide - .55 ? metal(.4) : metal(x < 0 ? 3.4 : 2); }
    if (y >= 8 && y < 9.6 && ax < 1) return metal(2.4);
    if (y < -5.4 || y >= 5.4 || ax > 4.9) return -1;
    if (ax > 4 || ax < .4 && y < -3.6) return metal(x < 0 ? 2.6 : 1.1);
    const up = clamp((4.6 - y) / 8.6), sway = Math.sin(p * TAU - up * 3) * up * 1.1, wide = 2.5 * (up < .3 ? .7 + up : (1 - up) ** .8 * 1.35), heat = Math.abs(x - sway) / Math.max(.2, wide);
    if (y < 4.6 && heat < 1 && up < 1) return GLASS[heat < .45 && up < .55 ? 4 : heat < .75 ? 3 : 2]!;
    return Math.abs(x + y * .5 - 1.5) < .5 ? GLASS[2]! : GLASS[y > 2 || ax < 2.6 ? 1 : 0]!;
  } };
}
/** One tile of a bridge of roots: three strands each way, over and under each other. Neighbours join; `odd` for every other tile. */
export function wovenArt(id: string, tones: Tones, state: 'grow' | 'hold' | 'sink', odd: 0 | 1, frames = 7): SpellArt {
  const gap = 16 / 3, seed = 31 + odd * 7;
  return art(id, 24, 24, state === 'hold' ? 1 : frames, 12, (x, y, p) => {
    const wave = (v: number, k: number): number => Math.sin(v * TAU / 16 + k * 2.1) * .8, iy = Math.round((y - wave(x, 1)) / gap), ix = Math.round((x - wave(y, 4)) / gap);
    const grown = state === 'grow' ? ease(p + 1 / frames) : 1, end = (k: number, side: number): number => (9 + spellChance(seed, k, side) * 2) * grown, gone = state === 'sink' ? p : 0;
    const dy = y - wave(x, 1) - iy * gap, dx = x - wave(y, 4) - ix * gap, lying = Math.abs(iy) < 2 && Math.abs(dy) < 2.1 && Math.abs(x) < end(iy + 9, x < 0 ? 1 : 2), upright = Math.abs(ix) < 2 && Math.abs(dx) < 1.9 && Math.abs(y) < end(ix + 19, y < 0 ? 1 : 2);
    if (gone > 0 && spellNoise(x * .55, y * .55, seed) < gone * 1.25 - .1) return -1;
    if (!lying && !upright) return state !== 'sink' && Math.max(Math.abs(x), Math.abs(y)) < 7.6 * grown ? tones[0] : -1;
    const over = lying && (!upright || (ix + iy + odd + 8) % 2 === 0), d = over ? dy / 2.1 : dx / 1.9, along = over ? x : y;
    // Where a strand goes under another it lies in its shade.
    const dip = lying && upright ? 0 : over ? Math.abs(dx) < 2.8 ? 1 : 0 : Math.abs(dy) < 3 ? 1 : 0;
    // Young leaves on the edge.
    if (spellChance(seed, ix * 5 + iy + 40, over ? 3 : 4) > .9 && Math.hypot(along - (over ? ix : iy) * gap - 1.4, (over ? dy : dx) - 1) < 1.5) return d < .4 ? tones[1] : tones[1] - 1;
    return clamp((d < -.35 ? tones[0] + 3 : d > .55 ? tones[0] + 1 : tones[0] + 2) - dip - (gone > .4 ? 1 : 0), tones[0], tones[0] + 3);
  });
}
/** A low bank of mist that turns over in itself. Loops. */
export function mistArt(id: string, reach: number, tones: Tones, seed: number, frames = 8, flat = .5): SpellArt {
  const high = Math.ceil(reach * flat + 6);
  return art(id, Math.ceil(reach + 2) * 2, high * 2, frames, high, (x, y, p) => {
    const d = Math.hypot(x / reach, y / (reach * flat + 4)); if (d > 1) return -1;
    const turn = p * TAU, u = x * .075 + Math.cos(turn) * .5, v = y * .17 + Math.sin(turn) * .4, body = spellNoise(u + 20, v + 20, seed) * .62 + spellNoise(u * 2.3 + 9, v * 2.3 + Math.cos(turn) * .3 + 9, seed + 1) * .38, deep = body + .52 - d * d * .82;
    if (deep < .5) return -1;
    // Each fold is lit on its upper side and dark below.
    const above = spellNoise(u + 20, v + 19.68, seed), lit = (body - above * .62 - .19) * 2.4; return clamp(tones[0] + (deep - .5) * 3.4 + lit * 2.2 + (y < 0 ? .5 : 0), tones[0], tones[1]);
  });
}
/** Slabs round someone. `stone`: rough plates that hang close to the body. `glass`: polished panes that circle. */
export function slabArt(id: string, look: 'stone' | 'glass', half: Half, tones: Tones, state: 'grow' | 'hold' | 'break', frames = 8): SpellArt {
  const stone = look === 'stone', plates = stone ? half === 'front' ? [[-9.5, -11.5, 4.2, 5.6], [9.5, -10, 4.4, 5.2], [-4.6, -3.6, 4.6, 3.4], [4.8, -3, 4.4, 3.2]] : [[-11, -22, 3.8, 4.8], [0, -30, 4.8, 3.6], [11, -21, 3.8, 4.8]] : [];
  return art(id, 48, 50, frames, 42, (x, y, p, frame) => {
    let tone = -1, near = -99;
    const count = stone ? plates.length : 3;
    for (let k = 0; k < count; k += 1) {
      let cx: number, cy: number, w: number, h: number, bright = 0;
      if (stone) { [cx, cy, w, h] = plates[k] as [number, number, number, number]; cy += state === 'hold' ? Math.sin(p * TAU + k * 1.9) * .6 : 0; }
      else { const a = (k + (state === 'hold' ? p : 0)) / 3 * TAU + .5, deep = Math.sin(a); if ((half === 'front') !== (deep >= 0)) continue; cx = Math.cos(a) * 17; cy = -17 + deep * 4.5; w = 1.3 + Math.abs(deep) * 4.2; h = 8.2; bright = deep; }
      const own = clamp((p + 1 / frames) * 1.6 - k * .15);
      if (state === 'grow') { cy = cy * ease(own) + (1 - ease(own)) * 2; w *= .5 + own * .5; h *= .5 + own * .5; }
      if (state === 'break') { cy += p * p * 26 * (stone ? 1 : .5); cx *= 1 + p * .7; if (cy > 1) cy = 1; }
      const u = (x - cx) / w, v = (y - cy) / h, slant = stone ? .74 + spellChance(k, 51) * .1 : .66, d = Math.max(Math.abs(u), Math.abs(v), (Math.abs(u) + Math.abs(v)) * slant) + (stone ? (spellNoise(x * .5 + k * 9, y * .5, 52) - .5) * .22 : 0);
      if (d > 1 || cy < near) continue; if (state === 'break' && spellNoise(x * .8 + k * 5, y * .8 + frame, 53) < p * 1.15 - .15) continue;
      near = cy;
      if (stone) { const crack = Math.abs(spellNoise(x * .32 + k * 7, y * .32, 54) - .5) < .035; tone = d > .84 ? v < -.3 || u < -.55 ? tones[1] - 1 : tones[0] : crack ? tones[0] + 1 : v < -.45 ? tones[1] : clamp(tones[0] + 3.4 - u * .9 - v * 1.1, tones[0] + 1, tones[1] - 1); }
      else { const sheen = Math.abs(u * .8 + v * .9 + .25) < .2 || Math.abs(u * .8 + v * .9 - .42) < .08; tone = d > .82 ? v < 0 || u < 0 ? tones[1] : tones[0] + 1 : sheen ? tones[1] : clamp(tones[0] + 2 + bright - v * .8, tones[0] + 1, tones[1] - 1); }
    }
    return tone;
  });
}
type Gait = 'stand' | 'walk' | 'bite';
const limb = (x: number, y: number, ax: number, ay: number, bx: number, by: number, ra: number, rb: number): number => { const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)); return Math.hypot(x - ax - dx * t, y - ay - dy * t) - ra - (rb - ra) * t; };
/** A fox made of light, seen from the side: the first half of the frames looks right, the second left. Loops, but for the bite. */
export function foxArt(id: string, gait: Gait, tones: Tones, steps = 8): SpellArt {
  return art(id, 54, 36, steps * 2, 32, (px, y, _p, frame) => {
    const p = frame % steps / steps, x = (frame < steps ? px : -px) - 1, run = gait === 'walk', jump = gait === 'bite' ? Math.sin(Math.min(1, p * 1.25) * Math.PI) : 0, beat = p * TAU;
    const lift = run ? Math.abs(Math.sin(beat)) * 1.3 : gait === 'stand' ? 0 : jump * 3.6, go = jump * 5, breath = gait === 'stand' ? Math.sin(beat) * .3 : 0, back = -9 - lift, wag = Math.sin(beat + .6) * (run ? 1.5 : 1);
    const headX = 8.4 + go * 1.3, headY = back - (run ? 4.6 + Math.sin(beat + 1) * .6 : 6.2) + jump * 2 - breath;
    const step = (turn: number): number => run ? Math.sin(beat + turn) * 3.8 : gait === 'bite' ? jump * (turn < 2 ? 5 : -5) : 0, raise = (turn: number): number => run ? Math.max(0, Math.cos(beat + turn)) * 2 : jump * 2.4;
    const leg = (hip: number, turn: number, hind: boolean): number => { const s = step(turn), up = raise(turn), knee = hip + s * .4 - (hind ? 1.5 : -.2);
      return Math.min(limb(x, y, hip, back + 2, knee, -4.4 - up * .5, hind ? 2.7 : 2, 1.15), limb(x, y, knee, -4.4 - up * .5, hip + s, -1 - up, 1.1, .95), limb(x, y, hip + s, -.9 - up, hip + s + 1.4, -.7 - up, .85, .7)); };
    // The far legs lie in the shade of the body.
    const far = Math.min(leg(5.8 + go * .8, Math.PI * 1.1, false), leg(-4, Math.PI * .1, true));
    const trunk = Math.min(limb(x, y, -4.6 + go * .2, back, 4 + go * .8, back - .4 + breath, 4, 4.3), limb(x, y, 4.6 + go * .8, back - 1.6, headX - .6, headY + 1, 4, 2.7)), body = Math.min(trunk, leg(4 + go * .8, 0, false), leg(-5.4, Math.PI, true));
    const drop = gait === 'bite' ? jump : 0, skull = Math.min(Math.hypot((x - headX) * .95, y - headY) - 3.7, limb(x, y, headX + 1.4, headY + .9, headX + 6.4, headY + 2.3 - drop * 1.3, 2, .8), drop ? limb(x, y, headX + 1, headY + 2.6, headX + 4.8, headY + 3.4 + drop * 1.8, 1.1, .6) : 9);
    const ear = (ex: number, tall: number): number => { const up = (headY - 2 - y) / tall; return up < -.1 || up > 1 ? 9 : Math.abs(x - headX - ex + up * 1.3) - 2.3 * (1 - up) ** .8; }, near = ear(1, 6), ears = Math.min(near, ear(-2.6, 5.6));
    // A brush of a tail, thicker than a leg is long.
    const tx = -14.6, ty = back - 3.6 + wag * .5, tail = Math.min(limb(x, y, -7.4, back - .4, tx + 1.6, ty + 1.2, 1.9, 4), limb(x, y, tx + 1.6, ty + 1.2, tx - 2.2, ty - 5 + wag, 4, 2.6), limb(x, y, tx - 2.2, ty - 5 + wag, tx - 1.4, ty - 9.6 + wag * 1.4, 2.6, .5));
    const d = Math.min(body, skull, ears, tail); if (d > 0 && far > 0) return -1;
    // Its feet and the tip of the tail come apart into sparks.
    const loose = Math.max(clamp((y + 2.2) / 2.2) * .7, clamp((ty - 5.5 - y) / 4) * (x < -9 ? 1 : 0)); if (loose > 0 && spellNoise(x * 1.1 - frame % steps, y * 1.1 + frame % steps * .7, 61) < loose * .7) return -1;
    if (d > 0) return tones[0] + 1;
    if (Math.hypot(x - headX - 1.5, y - headY + .2) < .95) return tones[1]; if (Math.hypot(x - headX - 6.4, y - headY - 1.8 + drop * 1.3) < .95) return tones[0];
    if (near < -.7 && y < headY - 3) return tones[0] + 2;
    // White at the tip of the tail, on the cheek and on the breast.
    if (tail < trunk && tail < skull && y < ty - 4.4 + wag + Math.sin(x * 1.7) * .8) return tones[1];
    if (skull < 0 && y > headY + 1.2 && x > headX - 1.4 || trunk < 0 && Math.hypot(x - 7.6 - go, (y - back + .6) * .75) < 2.9) return tones[1] - 1;
    const top = tail < trunk ? y - ty + (x - tx) * .25 : y - back; return d > -.9 && top < 0 ? tones[1] - 1 : top > 2 || body < trunk && y > -5 ? tones[0] + 2 : clamp(tones[0] + 3 - (spellNoise(x * .45 + 9, y * .8, 62) > .6 && top > -1 ? 1 : 0), tones[0] + 1, tones[1]);
  });
}
/** The ground breaks into plates: the cracks between them run outwards from the middle and close again. Lies flat. */
export function crackArt(id: string, reach: number, plates: number, tones: Tones, state: 'open' | 'close', frames = 8, squash = .56): SpellArt {
  const middles: [number, number][] = [[1.5, -1]], size = (reach / 72) ** .8;
  // Rings of plates, small in the middle and broad at the rim, none in line with the next.
  for (let ring = 1; ring <= 4; ring += 1) { const count = plates + (ring - 1) * 2, far = reach * (ring * .2 + ring * ring * .018); for (let k = 0; k < count; k += 1) {
    const turn = (k + ring * .5 + (spellChance(71, ring, k) - .5) * .7) / count * TAU, own = far * (.86 + spellChance(72, ring, k) * .28); middles.push([Math.cos(turn) * own, Math.sin(turn) * own]);
  } }
  return art(id, Math.ceil(reach + 3) * 2, Math.ceil(reach * squash + 3) * 2, frames, Math.ceil(reach * squash + 3), (x, y, p) => {
    const v = y / squash, r = Math.hypot(x, v), rough = (spellNoise(x * .22 + 30, v * .22 + 30, 73) - .5) * 5 * size, run = state === 'open' ? reach * ease(p + 1 / frames) : reach, end = run * (.78 + spellNoise(Math.atan2(v, x) * 2.2 + 9, 3, 74) * .3); if (r > end) return -1;
    let near = 1e9, next = 1e9, nearY = 0, nextY = 0;
    for (const [mx, my] of middles) { const d = Math.hypot(x + rough - mx, v + rough * .7 - my); if (d < near) { next = near; nextY = nearY; near = d; nearY = my; } else if (d < next) { next = d; nextY = my; } }
    const wide = (2.7 * size * (1 - r / end) ** .7 + .28) * (state === 'open' ? 1 : 1 - p * .8), gap = (next - near) * .5; if (gap < wide) return tones[0] + (gap > wide * .6 && nearY < nextY ? 1 : 0);
    // The lip on the far side of a crack catches the light, the near one lies in shade.
    return gap < wide + .55 + .5 * size && r < end * .92 ? nearY > nextY ? tones[1] : tones[1] - 2 : -1;
  });
}
/** Plates of ground that are thrown up on edge round the middle and sink back. */
export function heaveArt(id: string, reach: number, half: Half, tones: Tones, frames = 13, squash = .56): SpellArt {
  const slabs = Array.from({ length: 11 }, (_, k) => { const turn = (k + spellChance(75, k) * .5) / 11 * TAU, far = reach * (.55 + spellChance(76, k) * .4); return { x: Math.cos(turn) * far, y: Math.sin(turn) * far * squash, lean: Math.cos(turn) * .55, wide: 5 + spellChance(77, k) * 5, high: 12 + spellChance(78, k) * 11, at: far / reach * .16, k }; })
    .filter(slab => (half === 'front') === (slab.y >= 0)).sort((a, b) => b.y - a.y), high = Math.ceil(reach * squash + 30);
  return art(id, Math.ceil(reach + 16) * 2, high + Math.ceil(reach * squash + 4), frames, high, (x, y, p) => {
    for (const slab of slabs) {
      const t = (p - slab.at) / (1 - slab.at); if (t < 0) continue;
      const up = t < .16 ? ease(t / .16) : 1 - ((t - .16) / .84) ** 1.7, tall = slab.high * up, rise = slab.y - y; if (tall < 1.5 || rise < -.6 || rise > tall) continue;
      const u = x - slab.x - slab.lean * rise, side = u / (slab.wide * (1 - rise / slab.high * .42)), top = tall - rise + side * 2.6; if (Math.abs(side) > 1 || top < 0) continue;
      const rough = spellNoise(x * .4 + slab.k * 7, rise * .4, 79);
      if (Math.abs(side) > .86 || rise < .5 || top < 1) return side < 0 || top < 1 ? tones[1] : tones[0];
      return clamp(tones[0] + (side < .15 ? 2.7 : 1.3) + rise / slab.high * .9 + (rough - .5) * 1.5, tones[0], tones[1]);
    }
    return -1;
  });
}
/** A star that falls from the upper left with a long thin tail, and is gone when it lands. */
export function fallingStarArt(id: string, height: number, lean: number, tones: Tones, frames = 9): SpellArt {
  const long = Math.hypot(lean, height), ux = -lean / long, uy = -height / long;
  return art(id, (lean + 16) * 2, height + 18, frames, height + 9, (x, y, p, frame) => {
    const q = 1 - (p + .5 / frames), dx = x + lean * q, dy = y + height * q, along = dx * ux + dy * uy, side = Math.abs(-dx * uy + dy * ux), turn = frame * .5, c = Math.cos(turn), s = Math.sin(turn), u = Math.abs(dx * c - dy * s), v = Math.abs(dx * s + dy * c);
    const blade = Math.min(u * 4.4 + v, v * 4.4 + u) / 8.4, heart = Math.hypot(dx, dy) / 3.4, d = Math.min(blade, heart); if (d < 1) return clamp(tones[1] + .9 - d * 2.4, tones[0], tones[1]);
    const tail = 46; if (along < 0 || along > tail) return -1;
    const fade = along / tail, wide = 2.7 * (1 - fade) ** 1.3 + .2; if (side < wide) return clamp(tones[1] - fade * 4.2 - side / wide, tones[0], tones[1]);
    // Sparks beside the tail.
    return side < 6 && spellChance(Math.floor(dx * 1.4 + 200), Math.floor(dy * 1.4 + 200), 81 + frame) > .965 ? clamp(tones[1] - 1 - fade * 3, tones[0], tones[1]) : -1;
  });
}
/** A flower of light that opens on the ground, lies and lets its petals go. */
export function bloomArt(id: string, reach: number, petals: number, tones: Tones, frames = 14, squash = .52): SpellArt {
  return art(id, Math.ceil(reach + 3) * 2, Math.ceil(reach * squash + 3) * 2, frames, Math.ceil(reach * squash + 3), (x, y, p) => {
    const v = y / squash, r = Math.hypot(x, v) / reach, open = ease(clamp((p + .06) / .4)), gone = clamp((p - .66) / .34), a = Math.atan2(v, x) + (1 - open) * .9; if (r > 1) return -1;
    if (gone > 0 && spellNoise(x * .7, v * .7, 91) < gone * 1.15) return -1;
    if (r < .13 * open + .03) return tones[1];
    for (const [turn, size, shade] of [[0, .62, 1], [.5, 1, 0]] as const) {
      const k = a / TAU * petals + turn, off = Math.abs(k - Math.round(k)) * 2, edge = size * open * (1 - off ** 2.6 * .55); if (r > edge || off > .86) continue;
      return edge - r < .07 || off > .74 ? tones[1] - 1 : off < .1 ? tones[0] : clamp(tones[0] + shade * .8 + (r / edge) * 1.7 - gone, tones[0], tones[1] - 2);
    }
    return -1;
  });
}
/** A round mirror that turns once and catches the light. */
export function mirrorArt(id: string, reach: number, tones: Tones, frames = 9): SpellArt {
  const side = Math.ceil(reach + 3) * 2;
  return art(id, side, side, frames, side / 2, (x, y, p) => {
    const wide = Math.max(.12, Math.abs(Math.cos(p * Math.PI * 1.5))), d = Math.hypot(x / wide, y) / reach; if (d > 1) return -1; if (d > .84) return y < 0 ? tones[1] : tones[1] - 2;
    const sheen = x / wide * .7 + y * .8 - (p * 5 - 2) * reach * .55; return Math.abs(sheen) < 2.2 ? tones[1] : Math.abs(sheen - 4) < .7 ? tones[1] - 1 : clamp(tones[0] + 2 - y / reach + rimNoise(y, 3, 95) * .3, tones[0], tones[1] - 1);
  });
}
/** What a fallen star leaves: a glowing point in a broken circle, with a few splinters of light round it. It cools. */
export function glintArt(id: string, reach: number, tones: Tones, frames = 8, squash = .52): SpellArt {
  return art(id, Math.ceil(reach + 2) * 2, Math.ceil(reach * squash + 2) * 2, frames, Math.ceil(reach * squash + 2), (x, y, p) => {
    const v = y / squash, r = Math.hypot(x, v), a = Math.atan2(v, x), left = 1 - p; if (r < 2.4 * left + .5) return clamp(tones[0] + (tones[1] - tones[0]) * (1.15 - p), tones[0], tones[1]);
    for (let k = 0; k < 5; k += 1) {
      const at = (k + .3 + spellChance(97, k) * .4) / 5 * TAU, u = x * Math.cos(at) + v * Math.sin(at), w = Math.abs(-x * Math.sin(at) + v * Math.cos(at)), from = reach * .34, to = reach * (.62 + spellChance(98, k) * .3);
      if (u > from && u < to && w < 1.7 * (1 - (u - from) / (to - from)) + .25) return clamp(tones[0] + (tones[1] - tones[0]) * (left * 1.1 - (u - from) / reach), tones[0], tones[1]);
    }
    return Math.abs(r - reach * .94) < .8 && spellNoise(a * 3 + 9, 2, 99) > .3 + p * .5 ? clamp(tones[0] + left * 2.4, tones[0], tones[1]) : -1;
  });
}
