import { cut, mix, plate, type Colour } from '../camp/shapes.js';
import { BRASS, capOf, noise, PAPER, widthOf, wrapWords, type DelveBrush, type DelveTextOptions } from './brush.js';
import { body, darker, DELVE_RARITIES, HOT, RIM, STUFF, type DelveRarity, type StuffName } from './stuff.js';
import type { DelveUi } from './ui.js';

export type DelveAct = 'cavern' | 'caldera' | 'crypt';
export const actOfTheme = (theme: string): DelveAct => theme === 'volcanic' ? 'caldera' : theme === 'dungeon' || theme === 'ice' || theme === 'drowned' || theme === 'caps' || theme === 'sands' ? 'crypt' : 'cavern';
/** The act of a room, counted from one. */
export const actOfRoom = (room: number): DelveAct => room <= 4 ? 'cavern' : room <= 8 ? 'caldera' : 'crypt';
/** What a ground is called. */
export const placeOfTheme = (theme: string): string => ({ volcanic: 'Caldera', dungeon: 'Crypt', roots: 'Root Hollow', ice: 'Ice Cave', drowned: 'Flooded Ruin', caps: 'Glowcap Hollow', sands: 'Stepped Tomb' })[theme] ?? 'Cavern';
export const ACT_NAMES: Readonly<Record<DelveAct, string>> = { cavern: 'Cavern', caldera: 'Caldera', crypt: 'Crypt' };
export const STONES: Readonly<Record<DelveAct, readonly [Colour, Colour, Colour, Colour]>> = {
  cavern: ['#0b1622', '#1f4a58', '#2f8f8c', '#8af0d4'], caldera: ['#1c0a0e', '#6a2418', '#d8541c', '#ffc864'], crypt: ['#0a0d09', '#3a4434', '#8a967a', '#eef4cc'],
};
export type BeadState = 'done' | 'here' | 'ahead';
export const isGuardianRoom = (room: number): boolean => room % 4 === 0;
/** The bead of one room. Guardians are larger and have eyes. */
export function bead(c: DelveBrush, x: number, y: number, room: number, state: BeadState): void {
  const [, d, f, h] = STONES[actOfRoom(room)], boss = isGuardianRoom(room), R = boss ? 9 : 6;
  if (state === 'here') c.pixels(`delve-ring:${R}`, x - R - 5, y - R - 5, R * 2 + 11, R * 2 + 11, (i, j) => { const q = Math.hypot(i - R - 5, j - R - 5); return q > R + 4.6 ? null : q > R + 3.4 ? '#1a0a08' : q > R + 1.6 ? '#ffe08a' : '#1a0a08'; });
  c.pixels(`delve-bead:${actOfRoom(room)}:${boss}:${state}`, x - R, y - R, R * 2 + 1, R * 2 + 1, (i, j) => {
    const a = i - R, b = j - R, q = boss ? Math.max(Math.abs(a), Math.abs(b), (Math.abs(a) + Math.abs(b)) * .72) : Math.hypot(a, b), ahead = state === 'ahead';
    if (q > R + .3) return null;
    if (q > R - 1) return ahead ? mix(d, f, .2) : '#07050a';
    const light = a + b < -R * .3;
    if (boss && b >= -2 && b <= 0 && Math.abs(Math.abs(a) - 3) <= 1) return state === 'done' ? '#0a0608' : h;
    if (boss && b >= 3 && b <= 5 && Math.abs(a) < 5) return a % 2 ? '#07050a' : ahead ? d : f;
    return ahead ? (light ? mix(d, f, .35) : d) : light ? h : a + b > R * .7 ? d : f;
  });
}
export interface TrackOptions { readonly done?: number; readonly here?: boolean; readonly words?: boolean }
/** The rope has twelve beads. Below the twelfth room it begins anew. */
export const onRope = (room: number): number => room < 1 ? room : (room - 1) % 12 + 1;
/** The twelve rooms as beads on a rope. */
export function track(c: DelveBrush, x: number, y: number, w: number, room: number, { done = room, here = false, words = false }: TrackOptions = {}): void {
  const step = (w - 18) / 11;
  c.fill(x + 6, y + 8, w - 12, 5, '#07050a'); c.fill(x + 7, y + 9, w - 14, 2, '#8a6a4a'); c.fill(x + 7, y + 11, w - 14, 1, '#4a3226');
  for (let r = 1; r <= 12; r += 1) bead(c, Math.round(x + 9 + (r - 1) * step), y + 10, r, here && r === room ? 'here' : r <= (here ? room - 1 : done) ? 'done' : 'ahead');
  if (words) c.say(x + w / 2, y + 30, room >= 12 ? 'The last room' : room === 11 ? 'One room below' : `${12 - room} rooms below`, { colour: '#d8c4b4', align: 'center' });
}
/** An ember, the money of the Delve: a live coal. */
export function ember(c: DelveBrush, x: number, y: number, s = 18, dim = false): void {
  const r = s / 2;
  c.pixels(`delve-ember:${dim}`, x, y, s, s, (i, j) => {
    const a = Math.atan2(j + .5 - r, i + .5 - r), q = Math.hypot(i + .5 - r, j + .5 - r) / (r * (.86 + noise(Math.cos(a) * 1.6 + 5, Math.sin(a) * 1.6 + 5, 2) * .2));
    if (q > 1) return null;
    if (q > .84) return '#2a0c10';
    const n = noise(i / s * 6, j / s * 6, 8) + (.5 - q) * .5, colour = n > .62 ? HOT[4]! : n > .5 ? HOT[3]! : n > .4 ? HOT[2]! : n > .3 ? HOT[1]! : '#4c1a1c';
    return dim ? darker(colour) : colour;
  });
}
export const embersWord = (count: number): string => count === 1 ? 'ember' : 'embers';
export function purse(c: DelveBrush, x: number, y: number, count: number, { s = 26, words = true }: { readonly s?: number; readonly words?: boolean } = {}): number {
  ember(c, x, y, s);
  const w = c.say(x + s + 8, y + Math.round((s - 14) / 2), String(count), { face: 'title', colour: BRASS });
  return s + 8 + w + (words ? 6 + c.say(x + s + 14 + w, y + Math.round((s - 11) / 2) + 1, embersWord(count), { colour: '#e8b88a' }) : 0);
}
export type DelveHealth = readonly [now: number, full: number];
export function healthBar(c: DelveBrush, x: number, y: number, w: number, [now, full]: DelveHealth, h = 20): void {
  c.pixels('delve-health', x, y, w, h, (i, j) => {
    const side = i === 0 || i === w - 1, end = j === 0 || j === h - 1;
    if (side && end) return null;
    if (side || end) return '#07050a';
    return i === 1 || j === 1 || i === w - 2 || j === h - 2 ? (j === 1 ? '#e8b86a' : '#8a5a30') : '#240c18';
  });
  const long = Math.round((w - 4) * Math.max(0, Math.min(1, now / Math.max(1, full))));
  for (const [from, to, colour] of [[2, .3, '#f46a54'], [.3, .66, '#d03038'], [.66, 1, '#981c36']] as const) {
    const top = from === 2 ? 2 : Math.ceil(h * from), bottom = Math.min(h - 2, Math.ceil(h * to));
    c.fill(x + 2, y + top, long, bottom - top, colour);
  }
  c.say(x + w / 2, y + Math.round((h - 11) / 2), `Health ${now} of ${full}`, { colour: '#ffffff', align: 'center', outline: '#3a0a14' });
}
/** Dark plate with a thin brass line, for the few words that lie on the game. */
export function slab(c: DelveBrush, x: number, y: number, w: number, h: number, { see = .86, line = '#8a5a30', lit = '#d8a05a' }: { readonly see?: number; readonly line?: Colour; readonly lit?: Colour } = {}): void {
  const edge = plate(w, h, cut(5));
  c.pixels('delve-slab-ground', x, y, w, h, (i, j) => { const r = edge(i, j); return r && r.d > 1 ? '#140c10' : null; }, see);
  c.pixels(`delve-slab-edge:${line}:${lit}`, x, y, w, h, (i, j) => { const r = edge(i, j); return !r || r.d > 1 ? null : r.d === 0 ? '#0a0508' : r.l > 0 ? lit : line; });
}
/** Warm light round something that can be used now. */
function heat(c: DelveBrush, x: number, y: number, w: number, h: number, reach: number): void {
  c.glow('delve-heat', x - 10, y - 10, w + 20, h + 20, '#ff7a24', (a, b) => {
    const i = a - 10, j = b - 10, d = Math.hypot(Math.max(-i, 0, i - w + 1), Math.max(-j, 0, j - h + 1)) + (reach > 8 ? (noise(a / 9, b / 9, 2) - .5) * 5 : 0);
    return d <= 0 || d > reach || (i >= 0 && j >= 0 && i < w && j < h) ? 0 : d < 4 ? .5 : .22;
  });
}
export interface NamePlateOptions { readonly dim?: boolean; readonly h?: number; readonly lit?: boolean }
/** Plate with a name, in the card's own stuff. */
export function namePlate(c: DelveBrush, x: number, y: number, w: number, words: string, stuff: StuffName, { dim = false, h = 32, lit = false }: NamePlateOptions = {}): void {
  const S = STUFF[stuff], edge = plate(w, h, cut(5)), D = dim ? darker : (v: Colour) => v;
  c.pixels(`delve-plate:${stuff}:${dim}:${lit}`, x, y, w, h, (i, j) => {
    const r = edge(i, j);
    if (!r) return null;
    if (r.d === 0) return lit ? '#fffbe0' : S.o;
    if (r.d === 1) return D(r.l > 0 ? S.h : S.k);
    if (r.d === 2) return D(r.l > 0 ? S.l : S.d);
    if (r.d === 4 && stuff !== 'common') return D(mix(S.plate[0], S.k, .5));
    return D(j < h * .5 ? S.plate[1] : S.plate[0]);
  });
  for (const s of [8, w - 13]) c.pixels(`delve-stud:${stuff}:${dim}`, x + s, y + Math.floor(h / 2) - 3, 5, 5, (i, j) => Math.hypot(i - 2, j - 2) > 2.6 ? null : i + j < 4 ? D(S.h) : S.k);
  if (words === '') return;
  const face = widthOf(words, 'title') > w - 36 ? 'bold' : 'title';
  c.write(x + w / 2, y + Math.round((h - capOf(face)) / 2), words, { face, colour: dim ? mix('#efe6e6', S.plate[0], .28) : S.name, align: 'center' });
}
export interface DeedOptions { readonly hot?: boolean; readonly h?: number; readonly key?: string; readonly off?: boolean; readonly label?: string }
/** A deed: forged plate, red hot when it is the main one, oak when it is the other. */
export function deed(c: DelveUi, id: string, x: number, y: number, w: number, words: string, run: () => void, { hot = false, h = 44, key, off = false, label }: DeedOptions = {}): void {
  const look = c.press({ id, label: label ?? words, x, y, w, h, run, disabled: off }), stuff = hot ? 'coal' : 'common';
  if (hot && !off) heat(c, x, y, w, h, 9);
  const down = look.pressed ? 1 : 0;
  namePlate(c, x, y + down, w, '', stuff, { h, dim: off, lit: look.hovered || look.focused });
  const shown = key !== undefined && !c.touch, face = widthOf(words, 'title') > w - (shown ? 66 : 36) ? 'bold' : 'title';
  c.write(x + (w - (shown ? 26 : 0)) / 2, y + down + ((h - capOf(face)) >> 1), words, { face, colour: off ? '#b4a9b0' : STUFF[stuff].name, align: 'center' });
  if (shown) { c.fill(x + w - 38, y + down + ((h - 18) >> 1), 24, 18, '#120a0c'); c.write(x + w - 26, y + down + ((h - 9) >> 1), key, { face: 'small', colour: BRASS, align: 'center' }); }
}
/** One to five stones: rarity without colour. */
export function stones(c: DelveBrush, x: number, y: number, rarity: DelveRarity, dim = false): void {
  const n = DELVE_RARITIES.indexOf(rarity) + 1, S = STUFF[rarity];
  for (let k = 0; k < 5; k += 1) c.pixels(`delve-stone:${rarity}:${dim}:${k < n}`, x + k * 12, y, 11, 11, (i, j) => {
    const d = Math.abs(i - 5) + Math.abs(j - 5);
    return d > 5 ? null : d === 5 ? S.o : k < n ? (dim ? darker(S.f) : d < 2 ? S.h : i + j < 10 ? S.l : S.f) : '#0c0810';
  });
}
/** The crest on the upper edge: the key to press, or a bare stud where there are no keys. */
export function crest(c: DelveBrush, cx: number, y: number, rarity: DelveRarity, key: string | undefined, dim = false): void {
  const S = STUFF[rarity], r = 16, D = dim ? darker : (v: Colour) => v;
  c.pixels(`delve-crest:${rarity}:${dim}:${key !== undefined}`, cx - r, y - r, r * 2 + 1, r * 2 + 1, (i, j) => {
    const d = Math.hypot(i - r, j - r), light = i + j < r * 2;
    if (d > r + .3) return null;
    if (d > r - .9) return S.o;
    if (d > r - 2.4) return D(light ? S.h : S.d);
    if (d > r - 4.4) return D(light ? S.l : S.s);
    if (d > r - 5.6) return S.o;
    return key !== undefined ? '#17101a' : d < 4 ? D(S.h) : D(light ? S.l : S.f);
  });
  if (key !== undefined) c.write(cx + 1, y - 5, key, { face: 'bold', colour: dim ? '#9d929c' : S.word, align: 'center' });
}
/** The sizes a boon's emblem was painted for. */
export const EMBLEM_SIZES = [32, 34, 40, 44, 46, 48, 54, 60] as const;
export type EmblemSize = typeof EMBLEM_SIZES[number];
export const emblemSizeFor = (width: number): EmblemSize => EMBLEM_SIZES.findLast(size => size <= width) ?? EMBLEM_SIZES[0];
export interface EmblemOptions { readonly count?: number; readonly dim?: boolean; readonly glow?: boolean; readonly value?: string; readonly valueColour?: Colour }
function rim(c: DelveBrush, x: number, y: number, s: number, rarity: DelveRarity, glow: boolean): void {
  const S = STUFF[rarity], edge = plate(s, s, cut(4));
  c.pixels(`delve-rim:${rarity}:${glow}`, x, y, s, s, (i, j) => {
    const r = edge(i, j);
    return !r ? null : r.d === 0 ? (glow ? '#fffbe0' : S.o) : r.d === 1 ? (r.l > 0 ? S.h : S.s) : r.d === 2 ? (r.l > 0 ? S.l : S.d) : r.d === 3 ? S.o : null;
  });
}
/** A boon you own: its small picture in a rim. */
export function emblem(c: DelveUi, x: number, y: number, picture: string | null, s: EmblemSize, { count = 1, dim = false, glow = false, value, valueColour }: EmblemOptions = {}): void {
  c.fill(x + 3, y + 3, s - 6, s - 6, '#17101a');
  if (picture !== null) c.painting('emblems', `${picture}:${s - 8}`, x + 4, y + 4);
  if (dim) c.chill(x + 4, y + 4, s - 8, s - 8);
  rim(c, x, y, s, glow ? 'legendary' : 'common', glow);
  if (count > 1) { const words = `×${count}`, w = widthOf(words, 'small') + 6; c.fill(x + s - w - 1, y + s - 14, w, 13, '#120b14'); c.write(x + s - w + 2, y + s - 11, words, { face: 'small', colour: '#ffffff' }); }
  if (value !== undefined) c.say(x + s / 2, y + s + 6, value, { face: 'small', colour: valueColour ?? '#f4e6cc', align: 'center', outline: '#0c0810' });
}
/** A painting of a room, a deed or the planter in the same rim. */
export function plaque(c: DelveUi, x: number, y: number, s: number, sheet: 'signs' | 'planter', layer: string): void {
  c.fill(x + 3, y + 3, s - 6, s - 6, '#17101a'); c.painting(sheet, layer, x + 4, y + 4); rim(c, x, y, s, 'common', false);
}
/** A painting in a plain edge. */
export function framed(c: DelveUi, x: number, y: number, s: number, edge: Colour = '#b25c14'): void {
  c.painting('planter', `planter:${s}`, x, y);
  c.fill(x, y, s, 1, edge); c.fill(x, y + s - 1, s, 1, edge); c.fill(x, y, 1, s, edge); c.fill(x + s - 1, y, 1, s, edge);
}
export interface Inside { readonly x: number; readonly y: number; readonly w: number }
/** A board of the old cellar for words. Answers where its inside begins. */
export function board(c: DelveBrush, x: number, y: number, w: number, h: number, title: string | null, rarity: DelveRarity = 'common'): Inside {
  body(c, x, y, w, h, rarity, { face: '#1c1216' });
  if (title !== null) { const wide = widthOf(title, 'title') + 48; namePlate(c, x + Math.round((w - wide) / 2), y - 9, wide, title, rarity, { h: 30 }); }
  return { x: x + RIM + 10, y: y + (title === null ? RIM + 8 : 32), w: w - RIM * 2 - 20 };
}
/** Price in live coals, let into the card. Short of embers: how many are missing. */
export function priceTag(c: DelveBrush, cx: number, y: number, price: number, embers: number, w: number): void {
  const short = price > embers, x = Math.round(cx - w / 2), h = 32, edge = plate(w, h, cut(4));
  c.pixels(`delve-price:${short}`, x, y, w, h, (i, j) => { const r = edge(i, j); return !r ? null : r.d === 0 ? '#0a0508' : r.d === 1 ? (short ? '#6c2a2e' : r.l > 0 ? '#ffd77a' : '#8a3a10') : short ? '#2a1218' : j < h / 2 ? '#7a2f12' : '#642410'; });
  const missing = `${price - embers} short`, whole = `${price} ${embersWord(price)}, ${missing}`; // the coal beside it says what the price is in
  const words = !short ? `${price} ${embersWord(price)}` : widthOf(whole, 'bold') + 24 > w - 16 ? `${price}, ${missing}` : whole, left = Math.round(cx - (widthOf(words, 'bold') + 24) / 2);
  ember(c, left, y + 7, 18, short); c.write(left + 24, y + 11, words, { face: 'bold', colour: short ? '#ffa092' : '#fff0c0' });
}
/** Two short chains from the beam to a card. */
export function chains(c: DelveBrush, x: number, w: number, from: number, to: number): void {
  for (const a of [x + 40, x + w - 41]) {
    for (let y = from, k = 0; y < to; y += 7, k += 1) c.pixels(`delve-link:${k % 2}`, a - 4, y, 9, 10, (i, j) => {
      const q = Math.hypot((i - 4) * 1.3, j - 4.5), there = k % 2 ? Math.abs(i - 4) <= 1 : q < 5.4 && q > 2.4;
      return there ? (i + j < 8 ? '#a4b0c4' : i + j < 11 ? '#6a748c' : '#2c3244') : null;
    });
    c.pixels('delve-staple', a - 6, from - 4, 13, 9, (i, j) => i === 0 || j === 0 || i === 12 || j === 8 ? '#08080f' : j < 3 ? '#a4b0c4' : '#565e7c');
  }
}
/** A flag of ours on the shaft: how deep you came. */
export function mark(c: DelveBrush, x: number, y: number, words: string, { left = false, dead = false }: { readonly left?: boolean; readonly dead?: boolean } = {}): void {
  const X = Math.round(x), Y = Math.round(y), w = widthOf(words, 'bold') + 20, at = left ? X - w - 12 : X + 12, tone = dead ? '#8a7a80' : BRASS;
  slab(c, at, Y - 12, w, 25, { see: .94, lit: tone, line: dead ? '#4a3e46' : '#a86c2a' });
  c.write(at + w / 2, Y - 5, words, { face: 'bold', colour: BRASS, align: 'center' });
  c.pixels(`delve-pointer:${left}:${dead}`, left ? X - 13 : X, Y - 6, 13, 13, (i, j) => { const a = left ? 12 - i : i, d = Math.abs(j - 6) * 1.6; return d > a ? null : d > a - 2 ? '#0a0508' : tone; });
}
export type Row = readonly [label: string, value: string, colour?: Colour];
export function rows(c: DelveBrush, x: number, y: number, w: number, list: readonly Row[], step = 24): void {
  list.forEach(([label, value, colour], n) => { c.write(x, y + n * step, label, { colour: '#cfa988' }); c.write(x + w, y + n * step, value, { colour: colour ?? '#fff0d8', align: 'right', face: 'bold' }); });
}
export function lines(c: DelveBrush, x: number, y: number, w: number, words: string, options: DelveTextOptions = {}): number {
  const all = wrapWords(words, w);
  all.forEach((line, n) => c.write(x, y + n * 18, line, { colour: '#f0e0c8', ...options }));
  return y + all.length * 18;
}
/** A thing from the bag or the body in a dark hollow. */
export function thing(c: DelveUi, x: number, y: number, itemKind: string, s = 44): void {
  const edge = plate(s, s, cut(4));
  c.pixels('delve-hollow', x, y, s, s, (i, j) => { const r = edge(i, j); return !r ? null : r.d === 0 || r.d === 2 ? '#0a0508' : r.d === 1 ? (r.l > 0 ? '#a86c46' : '#4a2822') : '#1b1014'; });
  c.figures.item(c, itemKind, x + ((s - 32) >> 1), y + ((s - 32) >> 1), 32);
}
/** Waves as torches: burnt out, burning, still to come. */
export function torches(c: DelveBrush, x: number, y: number, wave: number, all: number, words: boolean): number {
  if (words) c.say(x, y + 4, 'Wave');
  let at = x + (words ? 44 : 0);
  for (let k = 1; k <= all; k += 1, at += 15) c.pixels(`delve-torch:${Math.sign(k - wave)}`, at, y, 11, 20, (i, j) => {
    const u = Math.abs(i - 5);
    if (j > 9) return u < 2 ? (i < 5 ? '#a86c46' : '#663a2a') : u === 2 ? '#0a0508' : null;
    if (k !== wave) return j > 5 && u < 3 ? (k < wave ? '#2a2228' : '#6a5a4a') : null;
    const r = 4.4 * Math.sin((j + 1) / 11 * Math.PI) + .6;
    return u < r - 2.4 ? '#fff8c8' : u < r - 1 ? '#ffe070' : u < r ? '#f0661a' : null;
  });
  return at;
}
export type DoorKind = 'combat' | 'elite' | 'shop' | 'recovery' | 'treasure' | 'boss' | 'trap' | 'puzzle' | 'vein' | 'vault' | 'stair' | 'home';
export const DOORS: Readonly<Record<DoorKind, { readonly name: string; readonly words: string; readonly short: string }>> = {
  combat: { name: 'Battle', words: 'Fight, then a boon', short: 'One fight' }, elite: { name: 'Elite', words: 'Hard fight, better boon', short: 'Hard fight' },
  shop: { name: 'Trader', words: 'Boons for embers', short: 'For embers' }, recovery: { name: 'Sanctuary', words: 'Rest: 35% Health', short: 'Rest' },
  treasure: { name: 'Treasure', words: 'One keeper, better boon', short: 'One keeper' }, boss: { name: 'Guardian', words: 'It gets up twice', short: 'Rises twice' },
  trap: { name: 'Traps', words: 'Watch the floor. Embers', short: 'Watch out' }, puzzle: { name: 'Riddle', words: 'A gate with a trick', short: 'A gate' },
  vein: { name: 'Ore', words: 'Dig under a loose roof', short: 'Bring a pick' }, vault: { name: 'Locked vault', words: 'For a key or embers', short: 'Key or embers' },
  stair: { name: 'Deeper', words: 'Finds are safe. It gets harder', short: 'Finds are safe' }, home: { name: 'Way home', words: 'With all you found', short: 'With your finds' },
};
export const doorKindOf = (kind: string): DoorKind => kind in DOORS ? kind as DoorKind : 'combat';
/** The pictures of the rooms that came later lie on a sheet of their own. */
const DEEP_SIGNS: ReadonlySet<DoorKind> = new Set(['trap', 'puzzle', 'vein', 'vault', 'stair', 'home']);
export type Pointing = 'north' | 'east' | 'west' | 'down';
/** Sign over a door: what waits there, painted, with the way to it. `near`: you can go in now. */
export function sign(c: DelveUi, x: number, y: number, kind: DoorKind, pointing: Pointing, { near = false, w = 214, small = false }: { readonly near?: boolean; readonly w?: number; readonly small?: boolean } = {}): void {
  const door = DOORS[kind], h = small ? 62 : 86, s = h - 14, S = STUFF[near ? 'coal' : 'common'], edge = plate(w, h, cut(5));
  if (near) heat(c, x, y, w, h, 8);
  c.pixels(`delve-sign:${near}`, x, y, w, h, (i, j) => { const r = edge(i, j); return !r ? null : r.d === 0 || r.d === 6 ? S.o : r.d === 1 ? (r.l > 0 ? S.h : S.k) : r.d === 2 ? (r.l > 0 ? S.l : S.d) : r.d < 6 ? S.f : '#1a1014'; });
  c.painting(DEEP_SIGNS.has(kind) ? 'signs-deep' : 'signs', `${kind}:${s}`, x + 7, y + 7); c.fill(x + 7 + s, y + 7, 2, s, S.o);
  const left = x + s + 18;
  c.write(left, y + (small ? 13 : 16), door.name, { face: widthOf(door.name, 'title') > w - (left - x) - 10 ? 'bold' : 'title', colour: S.word });
  (small ? [door.short] : wrapWords(door.words, w - s - 28)).forEach((line, n) => c.write(left, y + (small ? 35 : 40) + n * 17, line, { colour: '#ecd9c0' }));
  const ax = pointing === 'east' ? x + w + 3 : pointing === 'west' ? x - 19 : x + (w >> 1) - 8, ay = pointing === 'north' ? y - 19 : pointing === 'down' ? y + h + 3 : y + (h >> 1) - 8;
  c.pixels(`delve-arrow:${pointing}:${near}`, ax, ay, 17, 17, (i, j) => {
    const [a, b] = pointing === 'north' ? [j, Math.abs(i - 8)] : pointing === 'down' ? [16 - j, Math.abs(i - 8)] : pointing === 'east' ? [16 - i, Math.abs(j - 8)] : [i, Math.abs(j - 8)];
    return a < b - .5 || a > 12 ? null : a < b + 1.5 || a > 10 ? '#0a0508' : near ? BRASS : '#e6b67e';
  });
}
export interface BossBar { readonly name: string; readonly now: number; readonly full: number; readonly rises: number; readonly act: DelveAct }
/** A guardian: its name, its health, and how often it still gets up. `face` paints its head, `s` wide. */
export function bossBar(c: DelveUi, x: number, y: number, w: number, boss: BossBar, small: boolean, face: (x: number, y: number, s: number) => void): void {
  const h = small ? 20 : 26, tones = STONES[boss.act], s = small ? 44 : 64, bx = x + (small ? 34 : 50), W = w - (small ? 34 : 50) + 8, top = y + (small ? 16 : 22);
  const tip = (j: number): number => W - (h / 2 - Math.abs(j - h / 2 + .5));
  c.pixels('delve-boss-bar', bx - 8, top, W, h, (i, j) => {
    if (i > tip(j) - 1) return i === Math.floor(tip(j)) ? '#0a0508' : null;
    const e = Math.min(j, h - 1 - j);
    return e === 0 || e === 2 ? '#0a0508' : e === 1 ? (j === 1 ? STUFF.common.h : STUFF.common.d) : '#1c0c12';
  });
  const long = Math.round((W - 14) * Math.max(0, Math.min(1, boss.now / Math.max(1, boss.full))));
  c.within(bx, top, Math.max(0, long), h, () => c.pixels(`delve-boss-life:${boss.act}`, bx, top, W - 14, h, (i, j) => Math.min(j, h - 1 - j) < 3 || i + 8 > tip(j) - 3 ? null : j < h * .36 ? tones[3] : j < h * .66 ? tones[2] : mix(tones[2], '#000000', .3)));
  c.fill(x + 3, y + 3, s - 6, s - 6, '#1a0e16'); c.within(x + 4, y + 4, s - 8, s - 8, () => face(x + 4, y + 4, s - 8));
  const edge = plate(s, s, cut(6));
  c.pixels('delve-boss-head', x, y, s, s, (i, j) => { const r = edge(i, j); return !r ? null : r.d === 0 || r.d === 3 ? '#0a0508' : r.d === 1 ? STUFF.common.h : r.d === 2 ? STUFF.common.f : null; });
  c.say(bx + 18, y + (small ? 0 : 3), boss.name, { face: small ? 'bold' : 'title', colour: '#ffe9c4' });
  c.say(x + w - 10, y + (small ? 1 : 5), boss.rises > 0 ? `Gets up ${boss.rises === 1 ? 'once' : 'twice'} more` : 'Stays down this time', { align: 'right', colour: '#ffc890' });
  c.say(bx + (w - (small ? 34 : 50)) / 2, y + (small ? 21 : 29), `${boss.now} of ${boss.full}`, { align: 'center', colour: PAPER });
}
