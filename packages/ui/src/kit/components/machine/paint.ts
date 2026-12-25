import { artSurfaceDensity, drawArt } from '../../../art-density.js';
import type { UiRect } from '../../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText, wrapPixelText } from '../../../pixel-ui.js';
import { atlasFrames } from '../../../sprite.js';
import { paintUiSkin, uiSkinFrame, type UiKitArt } from '../art.js';
import { paintUiItemPicture } from '../inventory.js';
import type { UiSlotArt } from '../slot-art.js';
import { paintUiKitIcon, type UiKitIconName } from '../parts.js';
import { uiMixInk, type UiGroundInks } from '../../skin/grounds.js';
import type { UiMachineHero, UiMachineHeroArt, UiMachineLinkState } from './model.js';

/** What every painter of a machine window needs. `step` is the picture of the moving parts, 0 when nothing may move. */
export interface UiMachinePaint {
  readonly context: CanvasRenderingContext2D; readonly art: UiKitArt; readonly ground: UiGroundInks; readonly groundName: string;
  readonly now: number; readonly still: boolean; readonly items?: UiSlotArt;
}
export type UiMachineFont = 'body' | 'bold' | 'title';
/** `y` of a painter is always the top of its capitals; lines stand this far apart. */
export const UI_MACHINE_LINE = 9;
export function text(p: UiMachinePaint, x: number, y: number, value: string, options: { readonly font?: UiMachineFont; readonly ink?: string; readonly align?: 'left' | 'right' | 'center'; readonly width?: number } = {}): number {
  const font = options.font ?? 'body', line = options.width === undefined ? value : fitPixelText(value, Math.max(0, options.width), 1, font);
  if (!line) return 0; const width = measurePixelText(line, 1, font);
  const left = options.align === 'right' ? x - width : options.align === 'center' ? Math.round(x - width / 2) : x;
  drawPixelText(p.context, p.art.pixel, line, left, y, { font, color: options.ink ?? p.ground.text }); return width;
}
/** Where the line under the picture of a machine begins: below its middle while there is room, and never over the edge of the window. */
export const captionLeft = (value: string, middle: number, left: number, wide: number): number => {
  const width = Math.min(wide, measurePixelText(value, 1, 'body')); return Math.max(left, Math.min(left + wide - width, Math.round(middle - width / 2)));
};
export function captionLine(p: UiMachinePaint, value: string | undefined, middle: number, y: number, left: number, wide: number): void {
  if (value) text(p, captionLeft(value, middle, left, wide), y, value, { ink: p.ground.muted, width: wide });
}
/** At most `most` lines; the last one ends in dots when words are left over. */
export function wrap(value: string, width: number, bold = false, most = 3): readonly string[] {
  if (!value) return []; const font = bold ? 'bold' : 'body', lines = wrapPixelText(value, Math.max(8, width), 1, font);
  return lines.length <= most ? lines : [...lines.slice(0, most - 1), fitPixelText(lines.slice(most - 1).join(' '), width, 1, font)];
}
export function icon(p: UiMachinePaint, name: UiKitIconName, x: number, y: number, ink: string): void { paintUiKitIcon(p.context, p.art, name, x, y, ink); }

/** An item's picture in a square of `size`, drawn by the slot module, which alone knows item art. */
export function itemPicture(p: UiMachinePaint, itemKind: string, x: number, y: number, size = 16, options: { readonly dim?: number; readonly from?: number } = {}): void {
  if (p.items) paintUiItemPicture(p.context, p.items, itemKind, x, y, size, options);
}

// ---------- the well a machine stands in ----------
const ROOMS = {
  shop: { wall: ['#8f5c34', '#b77f47', '#d6a05c', '#ecc07a'], joint: '#a56e3c', floor: ['#5e3626', '#7c4a2f', '#9a6239'] },
  fire: { wall: ['#3b2024', '#5a2c26', '#843f28', '#b45f2e'], joint: '#2d181f', floor: ['#2b2028', '#443039', '#6b4038'] },
  vault: { wall: ['#5b4a52', '#7d6660', '#a68b72', '#cdb089'], joint: '#4c3c47', floor: ['#3f3038', '#5a464a', '#786058'] },
  moon: { wall: ['#231c50', '#302970', '#43409a', '#5a6cc0'], joint: '#1c1742', floor: ['#191436', '#2a2456', '#3d3a7c'] },
  field: { wall: ['#2f5a3a', '#44753f', '#64924a', '#8db35c'], joint: '#2a5236', floor: ['#2c5533', '#3f7038', '#568a42'] },
  dusk: { wall: ['#33272f', '#43343a', '#574543', '#6d594d'], joint: '#2b2029', floor: ['#241b21', '#332830', '#463839'] },
  dark: { wall: ['#2a1d22', '#2f2126', '#35262a', '#3a2a2d'], joint: '#251a1f', floor: ['#1f1519', '#281c20', '#2f2226'] },
} as const;
type Room = keyof typeof ROOMS;
type Surface = HTMLCanvasElement | OffscreenCanvas;
const rooms = new Map<string, Surface>();
const mod = (a: number, b: number) => (a % b + b) % b;
function paintRoom(context: CanvasRenderingContext2D, room: Room, width: number, height: number, unit: number): void {
  // Drawn in art pixels: `unit` is one art pixel in the caller's units.
  const w = Math.round(width / unit), h = Math.round(height / unit), skin = ROOMS[room], floor = Math.round(h * .24), top = h - floor, bricks = room !== 'shop' && room !== 'moon' && room !== 'field';
  const dot = (x: number, y: number, dx: number, dy: number, ink: string) => { if (dx > 0 && dy > 0) { context.fillStyle = ink; context.fillRect(x * unit, y * unit, dx * unit, dy * unit); } };
  const steps = [[1.12, 1], [.82, 2], [.52, 3]] as const;
  dot(0, 0, w, top, skin.wall[0]);
  for (let y = 0; y < top; y++) for (const [reach, at] of steps) {
    const v = (y - top * .72) / (top * .86), half = reach * reach - v * v; if (half <= 0) continue;
    const span = Math.min(w / 2, Math.sqrt(half) * w * .5), x0 = Math.ceil(w / 2 - span), x1 = Math.floor(w / 2 + span); dot(x0, y, x1 - x0, 1, skin.wall[at]);
  }
  context.globalAlpha = .55;
  if (bricks) for (let y = 0; y < top; y++) { if (y % 14 === 0) dot(0, y, w, 1, skin.joint); else for (let x = mod(Math.floor(y / 14) % 2 * -14, 28); x < w; x += 28) dot(x, y, 1, 1, skin.joint); }
  else if (room === 'shop') for (let x = 0; x < w; x += 26) dot(x, 0, 1, top, skin.joint);
  else if (room === 'field') for (let k = 0; k < 26; k++) { const x = mod(k * 47 + 9, w), y = mod(k * 29 + 5, Math.max(1, top - 4)); dot(x, y, 1, 3, skin.joint); dot(x + 2, y + 1, 1, 2, skin.joint); }
  else for (let k = 0; k < 14; k++) dot(mod(k * 61 + 17, w), mod(k * 37 + 11, Math.max(1, top - 20)), 1, 1, '#e8f4ff');
  context.globalAlpha = 1;
  dot(0, top, w, floor, skin.floor[1]);
  for (let y = 1; y < floor; y++) { const v = (y - floor * .45) / (floor * .62), half = 1 - v * v; if (half > 0) { const span = Math.sqrt(half) * w * .44; dot(Math.ceil(w / 2 - span), top + y, Math.floor(span * 2), 1, skin.floor[2]); }
    if (room !== 'field') for (let x = mod(Math.round(w / 2), 24); x < w; x += 24) { const at = Math.round(w / 2 + (x - w / 2) * (1 + y * .012)); if (at >= 0 && at < w) dot(at, top + y, 1, 1, skin.floor[0]); } }
  dot(0, top, w, 1, skin.floor[0]); dot(0, 0, w, 1, uiMixInk(skin.wall[0], '#0a0408', .35));
}
/** The lit room, kept per size and density: a window that is open draws it once. */
function drawRoom(p: UiMachinePaint, room: Room, r: UiRect): void {
  const sample = p.art.skin.kit['well.iron']; if (!sample) return;
  const density = artSurfaceDensity(p.context, sample.asset.image), key = `${room}:${r.width}:${r.height}:${density}`;
  let made = rooms.get(key);
  if (!made) {
    const width = Math.ceil(r.width * density), height = Math.ceil(r.height * density);
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : null;
    const target = canvas?.getContext('2d') as CanvasRenderingContext2D | null;
    if (!canvas || !target) { p.context.fillStyle = ROOMS[room].wall[1]; p.context.fillRect(r.x, r.y, r.width, r.height); return; }
    target.scale(density, density); paintRoom(target, room, r.width, r.height, density > 1 ? .5 : 1);
    if (rooms.size > 40) rooms.clear(); rooms.set(key, made = canvas);
  }
  p.context.drawImage(made, r.x, r.y, r.width, r.height);
}
const RIMS: Readonly<Record<string, string>> = { smoked: 'iron', soot: 'stone', oak: 'oak', rune: 'rune', glass: 'iron' };
/** How large a machine's picture is, where it is in it (left, top, right, bottom) and how many pictures each state has. */
interface HeroArt { readonly width: number; readonly height: number; readonly box: readonly [number, number, number, number]; readonly states: Readonly<Record<string, number>>; readonly pace?: number }
export const UI_MACHINE_HEROES: Readonly<Record<Exclude<UiMachineHeroArt, 'steam_engine'> | 'campfire_spit' | 'boiler' | 'engine', HeroArt>> = {
  furnace: { width: 40, height: 80, box: [0, 5, 40, 79], states: { off: 1, ember: 1, burn: 5 } },
  crucible: { width: 80, height: 100, box: [12, 19, 68, 95], states: { idle: 1, run: 8, done: 1 } },
  campfire: { width: 40, height: 80, box: [0, 28, 37, 79], states: { off: 1, ember: 1, burn: 8 } },
  campfire_spit: { width: 80, height: 80, box: [3, 14, 77, 80], states: { base: 1 } },
  cooking_fire: { width: 64, height: 88, box: [1, 3, 63, 86], states: { off: 1, burn: 8 } },
  press: { width: 64, height: 64, box: [4, 0, 56, 62], states: { idle: 1, loaded: 1, run: 4, ready: 1, blocked: 1 }, pace: 260 },
  cask: { width: 40, height: 64, box: [2, 8, 30, 60], states: { idle: 1, loaded: 1, rest: 4, ready: 1 }, pace: 320 },
  barrel: { width: 40, height: 64, box: [2, 19, 30, 60], states: { idle: 1, loaded: 1, rest: 1, ready: 1 } },
  workbench: { width: 64, height: 64, box: [0, 12, 64, 62], states: { base: 1 } },
  sawmill: { width: 96, height: 88, box: [0, 4, 96, 88], states: { idle: 1, run: 4, done: 1, blocked: 2 }, pace: 90 },
  engine: { width: 32, height: 64, box: [0, 3, 32, 64], states: { idle: 1, run: 4 }, pace: 160 },
  // The hammer reaches past the box on the right.
  forging: { width: 100, height: 100, box: [5, 10, 83, 99], states: { empty: 1, dark: 1, red: 1, bright: 1, strike_red: 6, strike_bright: 6, done: 1 } },
  boiler: { width: 32, height: 64, box: [0, 3, 32, 64], states: { idle: 1, run: 4 }, pace: 160 },
};
function standHero(p: UiMachinePaint, name: keyof typeof UI_MACHINE_HEROES, state: string, middle: number, floor: number, room: UiRect, dim: boolean, still?: number): void {
  const hero = UI_MACHINE_HEROES[name], count = hero.states[state] ?? 0, group = count ? state : Object.keys(hero.states)[0]!, frames = hero.states[group]!;
  const key = `hero.${name === 'engine' ? 'steam_engine' : name}.${group}.${still !== undefined ? Math.min(frames - 1, still) : p.still || frames < 2 ? 0 : Math.floor(p.now / (hero.pace ?? 130)) % frames}`;
  const entry = p.art.skin.kit[key], source = entry && uiSkinFrame(entry); if (!entry || !source) return;
  const [x0, y0, x1, y1] = hero.box, wide = x1 - x0, tall = y1 - y0;
  // Half steps only, so a machine's pixels keep one size: small machines stand up to twice as large where there is room.
  const scale = Math.max(1, Math.min(2, Math.floor(Math.min((room.width - 6) / wide, (floor - room.y - 3) / tall) * 2) / 2));
  const left = Math.round(middle - (x0 + wide / 2) * scale), top = Math.round(floor - y1 * scale);
  p.context.save(); p.context.beginPath(); p.context.rect(room.x, room.y, room.width, room.height); p.context.clip();
  if (dim) p.context.globalAlpha *= .45;
  drawArt(p.context, entry.asset.image, source.x, source.y, source.width, source.height, left, top, hero.width * scale, hero.height * scale); p.context.restore();
}
/** A machine drawn from its picture in the world. Its foot stands on the floor; belts and shafts lie there in a row. */
export function standWorld(p: UiMachinePaint, hero: UiMachineHero, middle: number, floor: number, room: UiRect, dim: boolean): void {
  const world = hero.world; if (!world) return;
  const { asset: { metadata, image, anchor }, animation, run } = world, frames = atlasFrames(metadata, animation), pace = 1000 / (metadata.animationMeta?.[animation]?.fps ?? 8);
  const source = frames[p.still ? 0 : Math.floor(p.now / pace) % frames.length]; if (!source) return;
  const across = run === 'level' ? 3 : 1, down = run === 'upright' ? 3 : 1, wide = source.width * across, tall = source.height * down;
  const scale = Math.max(1, Math.min(3, Math.floor(Math.min((room.width - 6) / wide, (floor - room.y - 3) / tall) * 2) / 2)), foot = run ? 1 : source.height - (anchor[1] || source.height - 1) - 1;
  const left = Math.round(middle - wide * scale / 2), top = Math.round(floor - (tall - foot) * scale) + (run ? 4 : 0);
  p.context.save(); p.context.beginPath(); p.context.rect(room.x, room.y, room.width, room.height); p.context.clip(); if (dim) p.context.globalAlpha *= .45;
  for (let k = 0; k < across * down; k++) drawArt(p.context, image, source.x, source.y, source.width, source.height, left + (across > 1 ? k * source.width * scale : 0), top + (down > 1 ? k * source.height * scale : 0), source.width * scale, source.height * scale);
  p.context.restore();
  if (hero.load !== undefined) itemPicture(p, hero.load, Math.round(middle - 12), Math.round(top + tall * scale / 2 - 14), 24);
}
function shadow(p: UiMachinePaint, middle: number, floor: number, half: number, lit: boolean): void {
  p.context.fillStyle = lit ? '#3a2220' : '#170f13';
  for (const [dy, share] of [[-3, .55], [-2, .8], [-1, .94], [0, 1], [1, .9], [2, .7]] as const) p.context.fillRect(Math.round(middle - half * share), floor + dy, Math.round(half * share * 2), 1);
}
/** The work cloth: what is being made lies on it, or a few things to begin with. */
function workCloth(p: UiMachinePaint, inner: UiRect, middle: number, over: UiMachineHero['over']): void {
  const wide = Math.min(inner.width - 14, 84), tall = Math.min(inner.height - 16, 60), left = Math.round(middle - wide / 2), top = Math.round(inner.y + (inner.height - tall) / 2 + 3);
  const rect = (x: number, y: number, w: number, h: number, ink: string) => { p.context.fillStyle = ink; p.context.fillRect(x, y, w, h); };
  rect(left + 1, top + 3, wide, tall, 'rgba(16,30,20,.45)'); rect(left, top + 1, wide, tall - 2, '#5a3c28'); rect(left + 1, top, wide - 2, tall, '#5a3c28');
  rect(left + 1, top + 1, wide - 2, tall - 2, '#d9bd8a'); rect(left + 2, top + 2, wide - 4, tall - 5, '#ecd9ac'); rect(left + 5, top + 5, wide - 10, 1, '#c79a62'); rect(left + 5, top + tall - 7, wide - 10, 1, '#c79a62');
  for (let x = left + 7; x < left + wide - 7; x += 5) { rect(x, top + 5, 2, 1, '#b4552f'); rect(x, top + tall - 7, 2, 1, '#b4552f'); }
  const y = Math.round(top + tall / 2);
  if (!over) { itemPicture(p, 'wood', Math.round(middle - 34), y - 10, 20); itemPicture(p, 'stone', Math.round(middle + 14), y - 8, 20); itemPicture(p, 'axe', Math.round(middle - 12), y - 13, 24); return; }
  const part = Math.max(0, Math.min(1, over.part)), at = Math.round(middle - 16);
  itemPicture(p, over.itemKind, at, y - 17, 32, { dim: .28 }); if (part > 0) itemPicture(p, over.itemKind, at, y - 17, 32, { from: 1 - part });
}
export function paintWell(p: UiMachinePaint, r: UiRect, hero: UiMachineHero): void {
  const inner = { x: r.x + 4, y: r.y + 4, width: r.width - 7, height: r.height - 9 }, lit = hero.lit !== false;
  const burning = hero.state === 'burn' || hero.state === 'run' || hero.room !== 'fire' || hero.frame !== undefined;
  drawRoom(p, lit ? hero.room === 'fire' && !burning ? 'dusk' : hero.room ?? 'shop' : 'dark', inner);
  paintUiSkin(p.context, p.art.skin.kit, `well.${RIMS[p.groundName] ?? 'wood'}`, r);
  const floor = inner.y + inner.height - Math.round(inner.height * .24 * .32), middle = inner.x + inner.width / 2;
  if (hero.art === 'steam_engine') {
    shadow(p, middle, floor, 34, lit); standHero(p, 'boiler', hero.state, middle - 17, floor, { ...inner, width: 38 * 1.5 }, !lit); standHero(p, 'engine', hero.state, middle + 17, floor, { ...inner, width: 60, x: middle }, !lit); return;
  }
  if (hero.art === 'hands') { workCloth(p, inner, middle, hero.over); return; }
  if (hero.art === 'world') { if (!hero.world?.run) shadow(p, middle, floor, 26, lit); standWorld(p, hero, middle, floor, inner, !lit); return; }
  const box = UI_MACHINE_HEROES[hero.art].box; shadow(p, middle, floor, Math.min(inner.width / 2, (box[2] - box[0]) * .56 + 1), lit);
  standHero(p, hero.art, hero.state, middle, floor, inner, !lit, hero.frame);
  if (hero.food !== undefined) {
    standHero(p, 'campfire_spit', 'base', middle, floor, { ...inner, width: Math.max(inner.width, 80) }, !lit);
    itemPicture(p, hero.food, Math.round(middle - 12), floor - 66, 24);
  }
  if (hero.over) {
    const at = { x: Math.round(middle - 16), y: inner.y + 3 }, part = Math.max(0, Math.min(1, hero.over.part));
    itemPicture(p, hero.over.itemKind, at.x, at.y, 32, { dim: .28 });
    if (part > 0) itemPicture(p, hero.over.itemKind, at.x, at.y, 32, { from: 1 - part });
  }
}

// ---------- links ----------
const LINK_PACE = 220;
const step = (p: UiMachinePaint, state: UiMachineLinkState) => p.still || state !== 'run' ? 0 : Math.floor(p.now / LINK_PACE) % 4;
function piece(p: UiMachinePaint, key: string, x: number, y: number): void {
  const entry = p.art.skin.kit[key], source = entry && uiSkinFrame(entry); if (!entry || !source) return;
  drawArt(p.context, entry.asset.image, source.x, source.y, source.width, source.height, x, y, source.width, source.height);
}
/** Chevrons, a belt, a pipe or a shaft on the level from x0 to x1, its middle at y. */
export function paintLevelLink(p: UiMachinePaint, kind: 'arrow' | 'belt' | 'pipe' | 'shaft', state: UiMachineLinkState, x0: number, x1: number, y: number): void {
  const width = x1 - x0, frame = step(p, state);
  if (kind === 'arrow') { const pitch = width < 16 ? 6 : 8, n = Math.max(1, Math.floor(width / pitch)), left = Math.round(x0 + (width - (n - 1) * pitch - 8) / 2); for (let k = 0; k < n; k++) piece(p, `link.arrow.${state}.${(frame - k + 8) % 4}`, left + k * pitch, y - 10); return; }
  const unit = kind === 'pipe' ? 24 : 8, height = kind === 'shaft' ? 13 : 20, key = kind === 'shaft' ? state === 'run' ? `shaft.run.${frame}` : 'shaft.stopped.0' : `link.${kind}.${state}.${frame}`;
  p.context.save(); p.context.beginPath(); p.context.rect(x0, y - 12, width, 24); p.context.clip();
  for (let x = x0; x < x1; x += unit) piece(p, key, x, y - Math.floor(height / 2)); p.context.restore();
  const end = kind === 'belt' ? 'belt' : 'pipe'; piece(p, `port.${end}.right`, x0 - 8, y - 8); piece(p, `port.${end}.left`, x1 - 9, y - 8);
}
/** A belt with two bends from (x0, y0) to (x1, y1); level when the ends are near one height. */
export function paintBeltLink(p: UiMachinePaint, kind: 'arrow' | 'belt' | 'pipe' | 'shaft', state: UiMachineLinkState, x0: number, y0: number, x1: number, y1: number): void {
  if (Math.abs(y1 - y0) < 20 || kind !== 'belt') { paintLevelLink(p, kind, state, x0, x1, kind === 'belt' ? y1 : y0); return; }
  const down = y1 > y0, frame = step(p, state), left = Math.floor((x0 + x1) / 2) - 10, top = Math.min(y0, y1) + 10, bottom = Math.max(y0, y1) - 10;
  p.context.save(); p.context.beginPath(); p.context.rect(left, top, 20, bottom - top); p.context.clip();
  for (let y = top; y < bottom; y += 8) piece(p, `link.belt.${state}.${down ? 's' : 'n'}.${frame}`, left, y); p.context.restore();
  piece(p, `link.belt.${state}.${down ? 'es' : 'en'}.${frame}`, left, y0 - 10); piece(p, `link.belt.${state}.${down ? 'se' : 'ne'}.${frame}`, left, y1 - 10);
  piece(p, 'port.belt.right', x0 - 8, y0 - 8); piece(p, 'port.belt.left', x1 - 9, y1 - 8);
}

// ---------- the burning piece ----------
/** Step of the flame: 0 just lit, 7 nearly gone; null is cold ash. */
export function paintFlame(p: UiMachinePaint, x: number, y: number, left: number | null): void {
  piece(p, left === null ? 'flame.cold' : `flame.${Math.max(0, Math.min(7, Math.floor((1 - left) * 8)))}.${p.still ? 1 : Math.floor(p.now / 110) % 4}`, x, y);
}
