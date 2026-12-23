import type { UiRect } from '../../geometry.js';
import { drawOutlinedPixelText, drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import type { UiKitArt } from './art.js';

/** What both unit frames are made of: small symbols, the four bars, effect tiles. All measures are logical pixels in
 * steps of a half, so everything stays sharp at every interface size. */
export type UiUnitKind = 'player' | 'normal' | 'elite' | 'guardian' | 'person' | 'animal' | 'thing';
export type UiUnitBar = 'health' | 'mana' | 'vigour' | 'hunger' | 'cast';
export interface UiUnitAmount { readonly now: number; readonly full: number; /** What the last blow took, still shown pale. */ readonly lost?: number }
export interface UiUnitEffect {
  readonly id: string; readonly name: string; readonly good: boolean; readonly seconds?: number; readonly share?: number; readonly stacks?: number;
  readonly icon: (context: CanvasRenderingContext2D, bounds: UiRect) => void;
}
export interface UiUnitCast { readonly name: string; readonly share: number }
export interface UiUnitModel {
  readonly name: string; readonly kind: UiUnitKind;
  readonly level?: number;
  /** One to five: how hard an enemy is for this player. */ readonly strength?: number;
  readonly health?: UiUnitAmount; readonly mana?: UiUnitAmount; readonly vigour?: UiUnitAmount; readonly hunger?: UiUnitAmount;
  /** What a person does, or what an animal or a thing is. */ readonly doing?: string; /** What a press would do with it. */ readonly offer?: { readonly key: string; readonly words: string };
  readonly cast?: UiUnitCast; readonly effects?: readonly UiUnitEffect[];
  readonly numbers?: boolean; readonly vigourDenied?: boolean;
}
export interface UiUnitLook { readonly mirrored?: boolean; /** Seconds, for the slow breath at low health. */ readonly time?: number; readonly still?: boolean }

export const UI_LOW_HEALTH = .3;
export const uiUnitShare = (amount: UiUnitAmount | undefined): number => !amount || !(amount.full > 0) ? 0 : Math.max(0, Math.min(1, amount.now / amount.full));
export const uiUnitLow = (model: UiUnitModel): boolean => model.kind === 'player' && model.health !== undefined && uiUnitShare(model.health) <= UI_LOW_HEALTH;
/** A breath of two and a half seconds; still for players who asked for less motion. */
export const uiUnitBreath = ({ time = 0, still = false }: UiUnitLook): number => still ? .75 : .5 + .5 * Math.cos(time * Math.PI * 2 / 2.5);

const MAPS = {
  heart: ['..ooo...ooo..', '.owlro.olrdo.', 'owwlrrorrrrdo', 'olllrrrrrrrdo', 'olrrrrrrrrrdo', 'orrrrrrrrrddo', '.orrrrrrrddo.', '..orrrrrddo..', '...orrrddo...', '....orddo....', '.....odo.....', '......o......'],
  cracked: ['..ooo...ooo..', '.owlro.olrdo.', 'owwlrkorrrrdo', 'olllrrkrrrrdo', 'olrrrkrrrrrdo', 'orrrkkrrrrddo', '.orrrkkrrddo.', '..orrrkrddo..', '...orkrddo...', '....okddo....', '.....odo.....', '......o......'],
  drop: ['.....oo.....', '.....oo.....', '....orlo....', '....olro....', '...olrrdo...', '...owrrdo...', '..owlrrrdo..', '..owrrrrdo..', '..olrrrrdo..', '..orrrrddo..', '...orrddo...', '....oooo....'],
  boot: ['...oooooo...', '...owlrdo...', '...oooooo...', '...olrrdo...', '...olrrdo...', '...olrrdoo..', '...olrrrrdo.', '..olrrrrrrdo', '..olrrrrrrdo', '..oooooooooo', '..oddodddddo', '..oooo.ooooo'],
  meat: ['......oooo..', '.....owllro.', '....owlrrrdo', '....olrrrrdo', '....orrrrddo', '....orrrddo.', '...oorrddo..', '..obooooo...', '.obbo.......', 'obbbo.......', 'obobo.......', '.o.o........'],
  star: ['.....oo.....', '....owlo....', '....owlo....', '.oooolroooo.', 'owwlllrrrrdo', '.owllrrrrdo.', '..olrrrrdo..', '..olrrrrdo..', '.olrrddrrdo.', '.orrdoodrdo.', '.odoo..oodo.', '..o......o..'],
  crown: ['.o....o....o', 'olo..olo..ol', '.ooo.olo.ooo', '.olrolrrolro', '.olrrlrrrrdo', '.owlrrrrrrdo', '.olrrrrrrrdo', '.oooooooooo.', '.owlrrrrrdo.', '.oooooooooo.'],
  skull: ['...oooooo...', '..owwllrro..', '.owwlllrrdo.', '.owllllrrdo.', '.olkkllkkdo.', '.olkkllkkdo.', '.olllkklrdo.', '..ollllrdo..', '...olollo...', '...ododdo...', '...oooooo...'],
  bubble: ['..oooooooo..', '.owwwwllllo.', 'owwwwwllllro', 'owkwkwkllrro', 'owwwwwlllrro', 'owwwwllllrro', '.olllllrrro.', '..oollooooo.', '...olro.....', '...oro......', '...oo.......'],
  paw: ['...oo..oo...', '..olroorlo..', '..olroorlo..', '.oorroorroo.', 'olroo..oorlo', 'olro.oo.orlo', '.oo.olro.oo.', '...olrrro...', '..olrrrrdo..', '..orrrrrdo..', '..oddooddo..', '...oo..oo...'],
  crate: ['oooooooooooo', 'owllllllllro', 'olooooooooro', 'olorroorroro', 'oloroddorodo', 'oloodrrdoodo', 'olodrrrrdodo', 'oloorddroodo', 'oloroorooodo', 'orooooooooro', 'orddddddddro', 'oooooooooooo'],
} as const;
export type UiUnitSign = keyof typeof MAPS;
const SIGN_INKS: Readonly<Record<UiUnitSign, Readonly<Record<string, string>>>> = {
  heart: { o: '#2a0812', w: '#ffe9e0', l: '#ff8b7e', r: '#e5384a', d: '#9a1838' }, cracked: { o: '#2a0812', w: '#ffffff', l: '#ffb4a4', r: '#ff5058', d: '#b41c3c', k: '#2a0812' },
  drop: { o: '#0a1436', w: '#e6fbff', l: '#8fdcff', r: '#3a9cf0', d: '#1e56b8' }, boot: { o: '#0c2416', w: '#f0ffd0', l: '#bdf07c', r: '#5fc048', d: '#2c7a3c' },
  meat: { o: '#2e1408', w: '#fff0c4', l: '#ffcf6a', r: '#e8962c', d: '#a85a1a', b: '#fff2dc' },
  star: { o: '#3a1c04', w: '#fffbe0', l: '#ffe888', r: '#f6b62e', d: '#b06a10' }, crown: { o: '#3a1c04', w: '#fffbe0', l: '#ffe888', r: '#f6b62e', d: '#b06a10' },
  skull: { o: '#1a0c14', w: '#ffffff', l: '#efe4d0', r: '#cdb99e', d: '#8f7762', k: '#1a0c14' }, bubble: { o: '#1c1026', w: '#ffffff', l: '#f2ead8', r: '#c9b99e', k: '#5a3a4a' },
  paw: { o: '#24140c', l: '#f4d4a0', r: '#cf9a5e', d: '#8e5a34' }, crate: { o: '#2a140c', w: '#ffdca0', l: '#e2a860', r: '#b87a40', d: '#7c4a28' },
};
/** A symbol of twelve half pixels. */
export function paintUiUnitSign(context: CanvasRenderingContext2D, sign: UiUnitSign, x: number, y: number, step = .5): void {
  uiPixelGrid(context); const inks = SIGN_INKS[sign];
  MAPS[sign].forEach((row, j) => { for (let i = 0; i < row.length; i++) { const ink = inks[row[i]!]; if (ink) fill(context, x + i * step, y + j * step, step, step, ink); } });
}
export const uiUnitSignOf = (model: UiUnitModel): UiUnitSign | null => ({ player: null, normal: null, elite: 'star', guardian: 'crown', person: 'bubble', animal: 'paw', thing: 'crate' } as const)[model.kind];

/** Where the canvas' own pixels lie. Half units fall between them at an interface size of 3 or 5, so every edge is moved
 * to the nearest one: two pieces that touch never show a seam. */
let grid = { sx: 1, sy: 1, x: 0, y: 0 };
export function uiPixelGrid(context: CanvasRenderingContext2D): void {
  const t = typeof context.getTransform === 'function' ? context.getTransform() : null;
  grid = t && t.a > 0 && t.d > 0 && t.b === 0 && t.c === 0 ? { sx: t.a, sy: t.d, x: t.e, y: t.f } : { sx: 1, sy: 1, x: 0, y: 0 };
}
export function fill(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, ink: string): void {
  if (!(width > 0 && height > 0)) return;
  const { sx, sy } = grid, left = Math.round(x * sx + grid.x), top = Math.round(y * sy + grid.y), right = Math.round((x + width) * sx + grid.x), bottom = Math.round((y + height) * sy + grid.y);
  if (sx < 2) { context.fillStyle = ink; context.fillRect(x, y, width, height); return; }
  if (right <= left || bottom <= top) return;
  context.fillStyle = ink; context.fillRect((left - grid.x) / sx, (top - grid.y) / sy, (right - left) / sx, (bottom - top) / sy);
}

/** Clips to a disc of whole canvas pixels, row by row: no row falls between two of them. */
export function clipDisc(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number): void {
  const { sx, sy } = grid, step = Math.max(1, Math.round(sy / 2)), left = cx * sx + grid.x, middle = cy * sy + grid.y, tall = radius * sy; context.beginPath();
  for (let row = Math.round(middle - tall); row < Math.round(middle + tall); row += step) {
    const half = Math.sqrt(Math.max(0, radius ** 2 - ((row + step / 2 - middle) / sy) ** 2)) * sx, from = Math.round(left - half), to = Math.round(left + half), end = Math.min(row + step, Math.round(middle + tall));
    if (to > from) context.rect((from - grid.x) / sx, (row - grid.y) / sy, (to - from) / sx, (end - row) / sy);
  }
  context.clip();
}

/** Light, face, shade and depth of each liquid, and the ground of its empty glass. */
const LIQUIDS: Readonly<Record<UiUnitBar, readonly [string, string, string, string, string]>> = {
  health: ['#ff9a86', '#e8404a', '#c02444', '#8a1638', '#32101c'], mana: ['#a4ecff', '#3f9ff2', '#2a70d4', '#1c4496', '#101a3a'],
  vigour: ['#d6f88c', '#6cc84a', '#409a44', '#24683c', '#12281c'], hunger: ['#ffe28a', '#eda234', '#c87420', '#8a4818', '#301c0e'], cast: ['#ffdc84', '#d8902c', '#b46a1c', '#7c4216', '#2e1a12'],
};
export interface UiUnitBarOptions { readonly mirrored?: boolean; readonly lost?: number; readonly lit?: number; readonly denied?: boolean; readonly point?: number }
/** One bar. Health is the tall smooth one, Vigour is cut into ten pieces, Hunger into five: with the place and the
 * symbol each can be told without its colour. `point` slants the far end. */
export function paintUiUnitBar(context: CanvasRenderingContext2D, r: UiRect, share: number, kind: UiUnitBar, options: UiUnitBarOptions = {}): void {
  uiPixelGrid(context); const [light, face, shade, deep, empty] = LIQUIDS[kind], { mirrored = false, lost = 0, lit = 0, point = 0 } = options, inner = r.width - 2, rows = r.height - 2;
  const cut = (row: number) => point <= 0 ? 0 : Math.round(point * (row + .5) / rows * 2) / 2;
  const put = (from: number, width: number, y: number, height: number, ink: string) => fill(context, mirrored ? r.x + r.width - from - width : r.x + from, y, width, height, ink);
  const rim = options.denied ? '#ff6a5c' : lit > 0 ? '#ffd9a8' : '#120810';
  // The rim, one row at a time, so that a slanted end keeps its line.
  const lines = Math.round(rows * 2);
  put(.5, r.width - 1, r.y, 1, rim); put(.5, r.width - 1 - point, r.y + r.height - 1, 1, rim); put(0, 1, r.y + .5, r.height - 1, rim);
  for (let line = 0; line < lines; line++) put(r.width - 1 - cut(line / 2), 1, r.y + 1 + line / 2, .5, rim);
  const long = Math.round(inner * Math.max(0, Math.min(1, share)) * 2) / 2, pale = Math.round(inner * Math.max(0, Math.min(1, share + lost)) * 2) / 2;
  for (let line = 0; line < lines; line++) {
    const y = r.y + 1 + line / 2, room = inner - cut(line / 2), at = (line + .5) / lines;
    const ink = at < .16 ? light : at < .52 ? face : at < .84 ? shade : deep;
    put(1, room, y, .5, line === 0 ? '#0c060c' : empty);
    if (pale > long) put(1 + Math.min(room, long), Math.min(room, pale) - Math.min(room, long), y, .5, at < .5 ? '#f4c0a0' : '#dc9c84');
    put(1, Math.min(room, long), y, .5, ink);
    if (long > 1 && long < room) put(1 + long - .5, .5, y, .5, '#fff4dc');
  }
  if (long > 3) put(2, Math.min(long, inner - point) - 2, r.y + 1.5, .5, light);
  const pieces = kind === 'vigour' ? 10 : kind === 'hunger' ? 5 : 0;
  for (let index = 1; index < pieces; index++) put(1 + Math.round(inner * index / pieces * 2) / 2, .5, r.y + 1, rows, '#120810');
}
export function paintUiUnitNumber(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, words: string, options: { readonly font?: 'body' | 'bold'; readonly color?: string } = {}): void {
  drawOutlinedPixelText(context, art.pixel, words, r.x + r.width / 2, r.y + (r.height - 7) / 2, { font: options.font ?? 'body', align: 'center', color: options.color ?? '#fffaf0', outlineColor: '#1a0812' });
}
export const uiUnitTime = (seconds: number): string => seconds >= 5400 ? `${Math.round(seconds / 3600)}h` : seconds >= 90 ? `${Math.round(seconds / 60)}m` : `${Math.max(0, Math.ceil(seconds))}s`;

/** An effect with its time. A good one has a golden rim and stands up; a bad one has a red rim with a barb below. */
export const UI_EFFECT_TILE = { width: 18, height: 28, pitch: 20 } as const;
export function paintUiUnitEffect(context: CanvasRenderingContext2D, art: UiKitArt, x: number, y: number, effect: UiUnitEffect): void {
  uiPixelGrid(context); const rim = effect.good ? ['#ffe08a', '#c98a2c'] : ['#ff9a86', '#c02c40'];
  fill(context, x + 1, y, 16, 18, '#120810'); fill(context, x, y + 1, 18, 16, '#120810');
  fill(context, x + 1, y + .5, 16, 1, rim[0]!); fill(context, x + .5, y + 1, 1, 16, rim[0]!); fill(context, x + 16.5, y + 1, 1, 16, rim[1]!); fill(context, x + 1, y + 16.5, 16, 1, rim[1]!);
  fill(context, x + 1.5, y + 1.5, 15, 15, '#241420');
  context.save(); context.beginPath(); context.rect(x + 1.5, y + 1.5, 15, 15); context.clip(); effect.icon(context, { x: x + 1, y: y + 1, width: 16, height: 16 }); context.restore();
  if (effect.good) { for (let step = 0; step < 4; step++) fill(context, x + 9 - step / 2 - .5, y - 2 + step / 2, step + 1, .5, step === 3 ? rim[1]! : rim[0]!); }
  else for (let step = 0; step < 6; step++) fill(context, x + 9 - (2.5 - step / 2) - .5, y + 17.5 + step / 2, (2.5 - step / 2) * 2 + 1, .5, rim[1]!);
  if ((effect.stacks ?? 1) > 1) drawOutlinedPixelText(context, art.pixel, String(effect.stacks), x + 17.5, y + 9.5, { font: 'bold', align: 'right', color: '#ffffff', outlineColor: '#1a0812' });
  if (effect.seconds !== undefined) drawOutlinedPixelText(context, art.pixel, uiUnitTime(effect.seconds), x + 9, y + 21, { align: 'center', color: effect.seconds < 10 ? '#ffd35c' : '#fff0cf', outlineColor: '#1a0c14' });
}
/** Effects in a row, from the frame's portrait side on. */
export function paintUiUnitEffects(context: CanvasRenderingContext2D, art: UiKitArt, x: number, y: number, effects: readonly UiUnitEffect[], mirrored = false): void {
  effects.forEach((effect, index) => paintUiUnitEffect(context, art, mirrored ? x - UI_EFFECT_TILE.width - index * UI_EFFECT_TILE.pitch : x + index * UI_EFFECT_TILE.pitch, y, effect));
}
/** One to five diamonds: the filled ones say how hard the enemy is. Returns the width. */
export function paintUiUnitStrength(context: CanvasRenderingContext2D, x: number, y: number, strength: number): number {
  for (let index = 0; index < 5; index++) {
    const cx = x + index * 5.5 + 2.5, on = index < strength;
    for (let row = -5; row <= 5; row++) { const half = 2.5 - Math.abs(row) / 2; fill(context, cx - half, y + 2.5 + row / 2, half * 2 + .5, .5, '#140a10'); }
    for (let row = -3; row <= 3; row++) { const half = 1.5 - Math.abs(row) / 2; fill(context, cx - half, y + 2.5 + row / 2, half * 2 + .5, .5, on ? row < 0 ? '#ffb08a' : '#e4502c' : '#4a343a'); }
  }
  return 5 * 5.5;
}
export function paintUiUnitWords(context: CanvasRenderingContext2D, art: UiKitArt, words: string, x: number, y: number, width: number, options: { readonly right?: boolean; readonly font?: 'body' | 'bold'; readonly color: string; readonly rim?: string }): number {
  // A name too long for the heavy letters is set in the light ones before it is cut.
  const font: 'body' | 'bold' = options.font === 'bold' && measurePixelText(words, 1, 'bold') <= width ? 'bold' : 'body', text = fitPixelText(words, Math.max(0, width), 1, font), style = { font, color: options.color, align: options.right ? 'right' as const : 'left' as const };
  if (options.rim) drawOutlinedPixelText(context, art.pixel, text, x, y, { ...style, outlineColor: options.rim }); else drawPixelText(context, art.pixel, text, x, y, style);
  return measurePixelText(text, 1, font);
}
