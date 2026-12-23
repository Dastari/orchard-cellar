import { cut, grain, hash, mix, plate, type Colour } from '../camp/shapes.js';
import { noise, wrapped, type DelveBrush } from './brush.js';

/** What a card is made of. Rarity is the material and its light: oak and iron, green copper, blue steel, amethyst,
 * burning gold. `coal` is the hot plate of the main button. */
export type DelveRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const DELVE_RARITIES: readonly DelveRarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export const rarityOf = (rarity: string): DelveRarity => DELVE_RARITIES.find(known => known === rarity) ?? 'common';
export const rarityWord = (rarity: DelveRarity): string => rarity.charAt(0).toUpperCase() + rarity.slice(1);
export type StuffName = DelveRarity | 'coal';
/** o outline, k deep, d, s, f face, m, l, h lit edge; glow is its light; face, sub, word and name are for the letters. */
export interface Stuff {
  readonly o: Colour; readonly k: Colour; readonly d: Colour; readonly s: Colour; readonly f: Colour; readonly m: Colour; readonly l: Colour; readonly h: Colour;
  readonly glow: Colour; readonly line: Colour; readonly face: Colour; readonly sub: Colour; readonly word: Colour; readonly name: Colour; readonly plate: readonly [Colour, Colour];
}
export const STUFF: Readonly<Record<StuffName, Stuff>> = {
  common: { o: '#160b10', k: '#2c1619', d: '#472621', s: '#5e3529', f: '#7a4a34', m: '#935f41', l: '#bd8557', h: '#e6b67e', glow: '#b98a5a', line: '#3a1e1c', face: '#261819', sub: '#cfa988', word: '#e2bf94', name: '#ffeccb', plate: ['#5e3529', '#7a4a34'] },
  uncommon: { o: '#08140f', k: '#102c25', d: '#1b463a', s: '#286553', f: '#3c8a6c', m: '#58a783', l: '#8cd0a4', h: '#d0f6cc', glow: '#5fd08a', line: '#0f3a2c', face: '#10211d', sub: '#9fcbb0', word: '#8ee6a4', name: '#f2fff0', plate: ['#1b463a', '#286553'] },
  rare: { o: '#080c1c', k: '#141f40', d: '#223560', s: '#335086', f: '#4d73ae', m: '#6c96cc', l: '#a5c9ee', h: '#eefaff', glow: '#56a8ff', line: '#58b4ff', face: '#101830', sub: '#a9c0e6', word: '#8cc8ff', name: '#ffffff', plate: ['#223560', '#335086'] },
  epic: { o: '#0c0618', k: '#1d0f34', d: '#331a58', s: '#4c2a7c', f: '#6a3ea2', m: '#8a58c4', l: '#c08cf0', h: '#f4dcff', glow: '#b060ff', line: '#d27cff', face: '#190e2a', sub: '#c6aee6', word: '#dba4ff', name: '#ffffff', plate: ['#331a58', '#4c2a7c'] },
  legendary: { o: '#1c0808', k: '#4a1810', d: '#7e3410', s: '#b25c14', f: '#e08e20', m: '#f6b43a', l: '#ffdc6e', h: '#fffbd0', glow: '#ff9a2a', line: '#ff7a1c', face: '#2a120e', sub: '#e8b88a', word: '#ffd35a', name: '#3a1408', plate: ['#e08e20', '#f6b43a'] },
  coal: { o: '#14060a', k: '#2e0c12', d: '#5a1614', s: '#84261a', f: '#a83a1c', m: '#cc5a22', l: '#ff9c3c', h: '#ffe39a', glow: '#ff7a24', line: '#ff8a2c', face: '#2a1012', sub: '#ffc890', word: '#ffd98a', name: '#fff4d6', plate: ['#74201a', '#942f1c'] },
};
/** Width of the rim. */
export const RIM = 13;
export const darker = (colour: Colour): Colour => mix(colour, '#06040a', .5);

type RimAt = (u: number, v: number, light: number, S: Stuff) => Colour;
/** Colour of the rim at depth `u`, `v` along the side. */
const RIMS: Readonly<Record<DelveRarity, RimAt>> = {
  common: (u, v, _, S) => { if (wrapped(v, 96) < 1) return S.k; const g = grain(v, u, 5, 96); return g < 0 ? S.s : g > 0 ? S.m : S.f; },
  uncommon: (u, v, _, S) => {
    const n = noise(v / 9, u / 5, 3), q = wrapped(v, 26);
    if (u > 3 && u < 8 && q < 4) return q + u < 6 ? '#ffd0a0' : q + u > 9 ? '#5a2a1c' : '#c9764a';
    return n > .66 ? '#c47a4c' : n > .57 ? '#8f6c50' : n < .3 ? S.s : S.f;
  },
  rare: (u, v, _, S) => {
    const q = wrapped(v, 44), d = Math.abs(q - 22) + Math.abs(u - 5.5) * 1.1;
    if (d < 5) return d < 2 ? '#d8f4ff' : d < 3.6 ? '#2f8cf0' : S.k;
    return u === 5 || u === 6 ? (Math.abs(q - 22) < 12 ? S.d : S.l) : u < 5 ? S.m : S.s;
  },
  epic: (u, v, light, S) => { const t = hash(Math.floor(v / 11), light * 10, 4), q = wrapped(v, 11) + (t - .5) * 6 * (u / 6 - 1); return q < 1 ? S.k : q < 5 ? (t > .5 ? S.l : S.m) : q < 9 ? S.f : S.s; },
  legendary: (u, v, light, S) => { const q = wrapped(v + (light > 0 ? u : -u) * 1.6, 15); return q < 1.4 ? S.d : q < 5 ? S.l : q < 9 ? S.m : q < 12.5 ? S.f : S.s; },
};
interface CornerPiece { readonly size: number; readonly at: (i: number, j: number, light: number, S: Stuff) => Colour | null }
/** What holds the corners: iron, copper leaf, a stone in silver, grown crystals, gold with a live coal. */
const CORNERS: Readonly<Record<DelveRarity, CornerPiece>> = {
  common: { size: 27, at: (i, j, light) => {
    const a = i - 3, b = j - 3, low = Math.min(a, b), high = Math.max(a, b);
    if (low < 0 || low > 14 || high > 22 || low + high > 30) return null;
    if (low === 0 || (low === 14 && high >= 14) || high === 22 || low + high === 30) return '#0e0b14';
    const nail = Math.hypot(a - 7, b - 7);
    if (nail < 3.2) return nail < 1.6 && light > 0 ? '#e6eef6' : nail > 2.4 ? '#1c1c2a' : '#8b96ab';
    return low === 1 && light > 0 ? '#8b96ab' : low + high > 27 || low > 11 ? '#2b2c3e' : '#4c5268';
  } },
  uncommon: { size: 30, at: (i, j, _, S) => {
    const q = Math.hypot(i - 11, j - 11), a = Math.atan2(j - 11, i - 11);
    if (q < 5) return q > 4 ? '#3a1812' : i + j < 20 ? '#ffd8b0' : q < 3 ? '#d98a58' : '#a5583a';
    const reach = 13 - Math.abs(Math.sin(a * 2)) * 7.4;
    return q > reach ? null : q > reach - 1.3 ? S.o : Math.abs(Math.sin(a * 2)) < .12 ? S.l : Math.sin(a * 4) > 0 ? S.m : S.f;
  } },
  rare: { size: 30, at: (i, j, _, S) => {
    const q = Math.min((Math.abs(i - 12) + Math.abs(j - 12)) / 1.35, Math.max(Math.abs(i - 12), Math.abs(j - 12)) * 1.12);
    if (q > 10.6) return null;
    if (q > 9.4) return S.o;
    if (q > 6.6) return i + j < 24 ? S.h : S.s;
    if (q > 5.6) return S.k;
    return i + j < 21 ? '#d8f4ff' : i < 12 ? '#4aa6ff' : j < 12 ? '#2f7ce0' : '#1a4ea8';
  } },
  epic: { size: 40, at: (i, j, _, S) => {
    for (const [ax, ay, a, length, width] of [[17, 17, -2.36, 23, 5.4], [20, 13, -1.9, 15, 3.8], [13, 20, -2.82, 15, 3.8], [25, 12, -1.45, 10, 3], [12, 25, 3.0, 10, 3]] as const) {
      const u = (i - ax) * Math.cos(a) + (j - ay) * Math.sin(a), v = (j - ay) * Math.cos(a) - (i - ax) * Math.sin(a);
      const half = u < 0 ? width : u > length - width * 1.6 ? (length - u) / 1.6 : width;
      if (u < -5 || u > length || Math.abs(v) > half) continue;
      return Math.abs(v) > half - 1.2 ? S.o : v < -half * .25 ? S.m : v < half * .3 ? S.h : S.l;
    }
    return null;
  } },
  legendary: { size: 36, at: (i, j, _, S) => {
    const q = Math.hypot(i - 13, j - 13), a = Math.atan2(j - 13, i - 13), reach = 12.6 + Math.cos(a * 8) * 1.3;
    if (q > reach) return null;
    if (q > reach - 1.3) return S.o;
    if (q > 8) return Math.cos(a * 8) > .2 ? (i + j < 27 ? S.h : S.m) : S.s;
    if (q > 6.8) return S.k;
    return i + j < 22 ? '#fff0a0' : q < 3.4 ? '#ffb02a' : i + j > 31 ? '#a8201a' : '#f0561c';
  } },
};
export interface BodyLook { readonly dim?: boolean; readonly lit?: boolean; readonly face?: Colour }
/** Rim, corners and ground of a card or a board. */
export function body(c: DelveBrush, x: number, y: number, w: number, h: number, rarity: DelveRarity, { dim = false, lit = false, face }: BodyLook = {}): Stuff {
  const S = STUFF[rarity], edge = plate(w, h, cut(6)), D = dim ? darker : (v: Colour) => v, ground = D(face ?? S.face), foot = D(mix(face ?? S.face, '#000000', .4));
  const key = `${rarity}:${dim ? 'dim' : lit ? 'lit' : ''}`;
  c.pixels(`delve-body:${key}:${ground}`, x, y, w, h, (i, j) => {
    const left = i, right = w - 1 - i, top = j, bottom = h - 1 - j, u = Math.min(left, right, top, bottom);
    if (u > RIM) return ground;
    const r = edge(i, j);
    if (!r) return null;
    const [v, light] = u === top ? [i, 1] : u === left ? [j, .6] : u === bottom ? [i, -1] : [j, -.6];
    if (r.d === 0) return lit ? '#fffbe0' : S.o;
    if (r.d === 1) return D(lit || light > .8 ? S.h : light > 0 ? S.l : light < -.8 ? S.k : S.d);
    if (u === RIM) return foot;
    if (u === RIM - 1) return S.o;
    if (u === RIM - 2) return D(rarity === 'common' ? S.k : S.line);
    if (u === RIM - 3) return D(light > 0 ? S.k : S.l);
    return D(RIMS[rarity](u, v, light, S));
  });
  const { size, at } = CORNERS[rarity];
  for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) c.pixels(`delve-corner:${key}:${a}${b}`, a ? x + w - size + 5 : x - 5, b ? y + h - size + 5 : y - 5, size, size, (i, j) => {
    const colour = at(a ? size - 1 - i : i, b ? size - 1 - j : j, (a ? -.6 : .6) + (b ? -1 : 1), S);
    return colour === null ? null : D(colour);
  });
  return S;
}
const REACH = { common: [0, 0, 0], uncommon: [14, 24, 0], rare: [18, 34, 0], epic: [22, 42, 64], legendary: [26, 50, 74] } as const;
/** Light behind a card in flat steps; from epic on it breaks into rays. */
export function aura(c: DelveBrush, x: number, y: number, w: number, h: number, rarity: DelveRarity, power: number): void {
  const n = DELVE_RARITIES.indexOf(rarity) + 1, [near, mid, far] = REACH[rarity].map(value => value * power) as [number, number, number];
  if (n === 1 || power <= 0) return;
  const pad = Math.ceil(Math.max(mid + 5, far * 1.2 + 5)), W = w + pad * 2, H = h + pad * 2;
  c.glow(`delve-aura:${rarity}:${power}:${w}x${h}`, x - pad, y - pad, W, H, STUFF[rarity].glow, (i, j) => {
    const X = i - pad, Y = j - pad, dx = Math.max(8 - X, 0, X - w + 9), dy = Math.max(8 - Y, 0, Y - h + 9);
    if (dx === 0 && dy === 0) return 0;
    const d = Math.hypot(dx, dy) - (noise(i / 17, j / 17, 3) - .5) * 9;
    if (d <= 0) return 0;
    if (d < near) return .42;
    if (d < mid) return .24;
    if (far === 0 || d >= far * 1.2) return 0;
    const ray = Math.sin(Math.atan2(Y - h / 2, X - w / 2) * 34 + n) > (n === 5 ? .1 : .45);
    return d < far * (ray ? 1.2 : .7) ? (ray ? .15 : .07) : 0;
  });
}
export const HOT: readonly Colour[] = ['#8e1f14', '#dc4414', '#ff8a1c', '#ffc43c', '#fff0a0'];
const FLAME_HIGH = 40;
export const FLAME_PICTURES = 8;
/** A low fire along the top edge of a golden card. */
export function flames(c: DelveBrush, x: number, y: number, w: number, power: number, picture: number): void {
  const t = picture % FLAME_PICTURES * .4;
  c.pixels(`delve-flames:${power}:${picture % FLAME_PICTURES}`, x, y - FLAME_HIGH + 1, w, FLAME_HIGH, (i, j) => {
    const up = FLAME_HIGH - 1 - j, high = (8 + noise(i / 7 + t, 1, 3) * 20 + noise(i / 3 + t * 2, 4, 5) * 7) * power * Math.min(1, Math.min(i, w - i) / 26);
    if (up >= high) return null;
    const q = 1 - up / high;
    return HOT[q > .78 ? 4 : q > .55 ? 3 : q > .3 ? 2 : q > .1 ? 1 : 0]!;
  });
}
