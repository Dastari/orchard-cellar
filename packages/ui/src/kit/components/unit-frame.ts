import type { UiRect } from '../../geometry.js';
import { measurePixelText } from '../../pixel-ui.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import { uiMixInk } from '../skin/grounds.js';
import type { UiKitArt } from './art.js';
import { clipDisc, fill, paintUiUnitBar, paintUiUnitEffects, paintUiUnitNumber, paintUiUnitSign, paintUiUnitStrength, paintUiUnitWords, uiUnitBreath, uiUnitLow, uiUnitShare, uiUnitSignOf, uiPixelGrid,
  UI_EFFECT_TILE, type UiUnitKind, type UiUnitLook, type UiUnitModel } from './unit-frame-parts.js';

export * from './unit-frame-parts.js';
/** `plate`: everything on one dark board with a brass line. `medallion`: a round portrait with bars that lie on the
 * world. The owner chooses one; the other goes. */
export type UiUnitDesign = 'plate' | 'medallion';
/** `full` beside the hotbar, `small` on a phone, `party` for a member of the group, `guardian` across the top. */
export type UiUnitSize = 'full' | 'small' | 'party' | 'guardian';
export const UI_UNIT_SIZES: Readonly<Record<UiUnitDesign, Readonly<Record<UiUnitSize, { readonly width: number; readonly height: number }>>>> = {
  plate: { full: { width: 146, height: 47 }, small: { width: 106, height: 34 }, party: { width: 88, height: 20 }, guardian: { width: 260, height: 42 } },
  medallion: { full: { width: 146, height: 50 }, small: { width: 106, height: 37 }, party: { width: 82, height: 22 }, guardian: { width: 300, height: 58 } },
};
export type UiUnitPortrait = (context: CanvasRenderingContext2D, bounds: UiRect) => void;

/** Side by side on a phone the two small frames share this width: a phone's letters are larger, so the target takes what its name needs. */
export const UI_UNIT_PHONE_LANE = 214;
/** Without bars a frame is only as wide as its words. */
export function uiUnitSize(design: UiUnitDesign, size: UiUnitSize, model: UiUnitModel): { readonly width: number; readonly height: number } {
  const box = UI_UNIT_SIZES[design][size];
  if (size === 'small' && model.health) return { width: model.kind === 'player' ? 86 : Math.max(box.width - 6, Math.min(UI_UNIT_PHONE_LANE - 87, box.height + 6 + measurePixelText(model.name))), height: box.height };
  if (model.health || size === 'guardian' || size === 'party') return box;
  const small = size === 'small', words = Math.max(measurePixelText(model.name, 1, small ? 'body' : 'bold') + (small ? 0 : 9), measurePixelText(model.doing ?? ''), model.offer ? measurePixelText(model.offer.words) + measurePixelText(model.offer.key, 1, 'bold') + 9 : 0);
  return { width: Math.min(box.width, box.height + 8 + words), height: box.height };
}
/** Rim, light of the rim, face and the ground behind the portrait. The shape of the rim says the same as its colour. */
const KINDS: Readonly<Record<UiUnitKind, { readonly rim: string; readonly light: string; readonly face: string; readonly sky: readonly [string, string, string]; readonly name: string }>> = {
  player: { rim: '#9a6434', light: '#f0bd70', face: '#2a191c', sky: ['#5b7f86', '#87a583', '#4e6a4c'], name: '#fff0d2' },
  normal: { rim: '#7c4038', light: '#c8745c', face: '#2a161b', sky: ['#5a3038', '#7c4640', '#40222c'], name: '#ffd9c4' },
  elite: { rim: '#c88a1e', light: '#ffe27a', face: '#2c1a16', sky: ['#6c3a20', '#a86428', '#4a2418'], name: '#ffe08a' },
  guardian: { rim: '#c88a1e', light: '#ffe27a', face: '#241018', sky: ['#3c1c40', '#6c2c48', '#28122c'], name: '#ffe08a' },
  person: { rim: '#4c8054', light: '#a8d88c', face: '#1c2420', sky: ['#6e98a4', '#a8bc8c', '#5c7c54'], name: '#d8f6bc' },
  animal: { rim: '#80684a', light: '#d4b684', face: '#251d18', sky: ['#7ca2a0', '#a4b67c', '#647c48'], name: '#f4e2bc' },
  thing: { rim: '#646c78', light: '#b4bcc8', face: '#1e2026', sky: ['#4c525e', '#6c727c', '#363a44'], name: '#e4e6ee' },
};
const INK = '#120810';

function paintSky(context: CanvasRenderingContext2D, r: UiRect, sky: readonly [string, string, string], low: number): void {
  const bands = [[0, .42, sky[0]], [.42, .7, sky[1]], [.7, 1, sky[2]]] as const;
  for (const [from, to, ink] of bands) fill(context, r.x, r.y + Math.round(r.height * from), r.width, Math.round(r.height * to) - Math.round(r.height * from), ink);
  // A checked half step between two bands, as the ground of the world has.
  for (const at of [.42, .7]) for (let i = 0; i < r.width; i += 2) fill(context, r.x + i, r.y + Math.round(r.height * at) - 1, 1, 1, at < .5 ? sky[1] : sky[2]);
  if (low > 0) { context.save(); context.globalAlpha *= .35 + .3 * low; fill(context, r.x, r.y, r.width, r.height, '#8a1030'); context.restore(); }
}
/** A board with cut corners: ink, a lit rim, a face with a little grain. */
export function paintBoard(context: CanvasRenderingContext2D, r: UiRect, kind: UiUnitKind, heavy: boolean): void {
  const look = KINDS[kind], { x, y, width: w, height: h } = r;
  fill(context, x + 2, y, w - 4, h, INK); fill(context, x + 1, y + 1, w - 2, h - 2, INK); fill(context, x, y + 2, w, h - 4, INK);
  fill(context, x + 2, y + 1, w - 4, h - 2, look.rim); fill(context, x + 1, y + 2, w - 2, h - 4, look.rim);
  fill(context, x + 2, y + 1, w - 4, .5, look.light); fill(context, x + 1, y + 2, .5, h - 4, look.light);
  fill(context, x + 2.5, y + 2, w - 5, h - 4, INK); fill(context, x + 2, y + 2.5, w - 4, h - 5, INK);
  fill(context, x + 2.5, y + 2.5, w - 5, h - 5, look.face);
  context.save(); context.globalAlpha *= .5;
  for (let line = 0; line < h - 7; line += 5) { const start = (line * 37) % 23; fill(context, x + 5 + start, y + 5 + line, w * .34, .5, '#0c0609'); fill(context, x + w * .5 + start, y + 7 + line, w * .3, .5, '#4a3030'); }
  context.restore();
  if (heavy) for (const [cx, cy] of [[x + .5, y + .5], [x + w - 5.5, y + .5], [x + .5, y + h - 5.5], [x + w - 5.5, y + h - 5.5]] as const) {
    fill(context, cx + .5, cy, 4, 5, INK); fill(context, cx, cy + .5, 5, 4, INK); fill(context, cx + .5, cy + .5, 4, 4, look.rim); fill(context, cx + 1, cy + 1, 2, 1.5, look.light);
  }
}
/** The portrait's window: the figure fills it from edge to edge. */
function paintWindow(context: CanvasRenderingContext2D, r: UiRect, model: UiUnitModel, portrait: UiUnitPortrait, low: number): void {
  const look = KINDS[model.kind]; fill(context, r.x - 1, r.y - 1, r.width + 2, r.height + 2, INK);
  context.save(); context.beginPath(); context.rect(r.x, r.y, r.width, r.height); context.clip();
  paintSky(context, r, look.sky, low); portrait(context, r);
  if (low > 0) { context.globalAlpha *= .16 * low; fill(context, r.x, r.y, r.width, r.height, '#ff2840'); }
  context.restore();
  fill(context, r.x, r.y, r.width, .5, '#00000066'); fill(context, r.x, r.y, .5, r.height, '#00000066');
}
const amount = (value: { readonly now: number; readonly full: number } | undefined, long = true): string => !value ? '' : long ? `${Math.ceil(value.now)} / ${Math.round(value.full)}` : String(Math.ceil(value.now));
/** The little shield with a level. */
function paintLevel(context: CanvasRenderingContext2D, art: UiKitArt, x: number, y: number, level: number, kind: UiUnitKind): number {
  const look = KINDS[kind], width = Math.max(11, measurePixelText(String(level), 1, 'bold') + 5);
  fill(context, x + .5, y, width - 1, 10, INK); fill(context, x, y + .5, width, 9, INK); fill(context, x + 1, y + .5, width - 2, .5, look.light); fill(context, x + .5, y + 1, width - 1, 8, look.rim); fill(context, x + 1.5, y + 1.5, width - 3, 7, '#1c1016');
  paintUiUnitWords(context, art, String(level), x + width / 2 - measurePixelText(String(level), 1, 'bold') / 2, y + 1.5, width, { font: 'bold', color: '#ffe6b0' }); return width;
}

/** What one can do with it: the key and the word. */
function paintOffer(context: CanvasRenderingContext2D, art: UiKitArt, edge: number, y: number, offer: { readonly key: string; readonly words: string }, right: boolean, rim?: string): void {
  const key = Math.max(9, measurePixelText(offer.key, 1, 'bold') + 4), words = measurePixelText(offer.words), x = right ? edge - words - key - 3 : edge;
  fill(context, x + .5, y, key - 1, 10, INK); fill(context, x, y + .5, key, 9, INK); fill(context, x + .5, y + .5, key - 1, 8, '#f4dcb0'); fill(context, x + .5, y + 8, key - 1, 1, '#a87444');
  paintUiUnitWords(context, art, offer.key, x + key / 2 - measurePixelText(offer.key, 1, 'bold') / 2, y + 1, key, { font: 'bold', color: '#3a2028' });
  paintUiUnitWords(context, art, offer.words, x + key + 3, y + 1, 80, { color: '#ffe8c4', ...(rim ? { rim } : {}) });
}

interface Pen { readonly context: CanvasRenderingContext2D; readonly art: UiKitArt; readonly r: UiRect; readonly model: UiUnitModel; readonly portrait: UiUnitPortrait; readonly look: UiUnitLook; readonly size: UiUnitSize }

function paintPlate({ context, art, r, model, portrait, look, size }: Pen): void {
  const m = look.mirrored === true, small = size === 'small', low = uiUnitLow(model) ? uiUnitBreath(look) : 0, colours = KINDS[model.kind], heavy = model.kind === 'elite' || model.kind === 'guardian';
  const at = (left: number, width: number) => m ? r.x + r.width - left - width : r.x + left;
  paintBoard(context, r, model.kind, heavy);
  const side = r.height - 8, face = { x: at(4, side), y: r.y + 4, width: side, height: side };
  paintWindow(context, face, model, portrait, low);
  const left = side + 7, room = r.width - left - 5, edge = (indent = 0) => m ? r.x + r.width - left - indent : r.x + left + indent, sign = uiUnitSignOf(model);
  if (size === 'party') {
    paintUiUnitWords(context, art, model.name, edge(), r.y + 3, room, { right: m, color: colours.name });
    paintUiUnitBar(context, { x: at(left, room), y: r.y + 11.5, width: room, height: 5 }, uiUnitShare(model.health), 'health', { mirrored: m, lit: low }); return;
  }
  // The name, with its sign in front and the level at the far end.
  const nameY = r.y + (small ? 3 : 4), signs = sign && !small ? 8 : 0;
  if (sign && !small) paintUiUnitSign(context, sign, m ? edge() - 6 : edge(), nameY);
  const levelWidth = model.level === undefined || small ? 0 : paintLevel(context, art, m ? r.x + 4 : r.x + r.width - 4 - Math.max(11, measurePixelText(String(model.level), 1, 'bold') + 5), r.y + 3.5, model.level, model.kind);
  paintUiUnitWords(context, art, model.name, edge(signs), nameY, room - signs - (levelWidth ? levelWidth + 2 : 0), { right: m, font: small ? 'body' : 'bold', color: colours.name });
  const icons = small ? 0 : 8, barX = at(left + icons, room - icons), barWidth = room - icons;
  if (model.health) {
    const bar = { x: barX, y: r.y + (small ? 11.5 : 14.5), width: barWidth, height: small ? 9 : 11 };
    if (icons) paintUiUnitSign(context, low ? 'cracked' : 'heart', at(left, 6.5), bar.y + 2.5 - (low ? low * .5 : 0));
    paintUiUnitBar(context, bar, uiUnitShare(model.health), 'health', { mirrored: m, lost: (model.health.lost ?? 0) / model.health.full, lit: low });
    if (model.numbers !== false) paintUiUnitNumber(context, art, bar, amount(model.health, !small), { font: low ? 'bold' : 'body', color: low ? '#ffe9a8' : '#fffaf0' });
  }
  if (model.kind === 'player') {
    const manaY = r.y + (small ? 21.5 : 27), third = r.y + (small ? 27 : 36), manaHeight = small ? 4.5 : 7;
    if (icons) paintUiUnitSign(context, 'drop', at(left, 6), manaY + .5);
    paintUiUnitBar(context, { x: barX, y: manaY, width: barWidth, height: manaHeight }, uiUnitShare(model.mana), 'mana', { mirrored: m });
    const half = Math.round((barWidth - (icons ? 11 : 3)) * .56 * 2) / 2, rest = barWidth - half - (icons ? 11 : 3), low3 = small ? 4 : 6;
    if (icons) { paintUiUnitSign(context, 'boot', at(left, 6), third - .5); paintUiUnitSign(context, 'meat', at(left + icons + half + 3, 6), third - .5); }
    paintUiUnitBar(context, { x: at(left + icons, half), y: third, width: half, height: low3 }, uiUnitShare(model.vigour), 'vigour', { mirrored: m, denied: model.vigourDenied === true });
    paintUiUnitBar(context, { x: at(left + icons + half + (icons ? 11 : 3), rest), y: third, width: rest, height: low3 }, uiUnitShare(model.hunger), 'hunger', { mirrored: m });
    return;
  }
  const lineY = r.y + (model.health ? small ? 22.5 : 29.5 : small ? 13 : 16);
  if (model.cast) {
    const bar = { x: at(left, room), y: lineY - (small ? 1 : 1.5), width: room, height: small ? 9 : 11 };
    paintUiUnitBar(context, bar, model.cast.share, 'cast', { mirrored: m }); paintUiUnitNumber(context, art, bar, model.cast.name);
  } else {
    const words = model.doing ?? ''; paintUiUnitWords(context, art, words, edge(), lineY, model.strength !== undefined && !small ? room - 32 : room, { right: m, color: '#d8b592' });
    if (model.strength !== undefined && !small) paintUiUnitStrength(context, at(room + left - 28, 28), lineY + 1, model.strength);
    if (model.offer && !small) paintOffer(context, art, edge(), r.y + 30.5, model.offer, m);
  }
}

/** A disc drawn in rows of half a pixel. */
export function disc(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number, ink: string): void {
  for (let y = -radius; y < radius; y += .5) { const half = Math.round(Math.sqrt(Math.max(0, radius * radius - (y + .25) ** 2)) * 2) / 2; fill(context, cx - half, cy + y, half * 2, .5, ink); }
}
/** Dots of a ring between two radii whose turn (0 at the foot, clockwise to 1) the test allows. */
export function ring(context: CanvasRenderingContext2D, cx: number, cy: number, inner: number, outer: number, ink: (turn: number, x: number, y: number) => string | null): void {
  for (let y = -outer; y < outer; y += .5) for (let x = -outer; x < outer; x += .5) {
    const q = Math.hypot(x + .25, y + .25); if (q > outer || q <= inner) continue;
    const turn = (Math.atan2(-(x + .25), y + .25) / (Math.PI * 2) + 1) % 1, colour = ink(turn, x, y); if (colour) fill(context, cx + x, cy + y, .5, .5, colour);
  }
}
/** The round portrait. Its rim tells the kind: plain, thorns for an elite, a wreath for a friend, rope, rivets. */
function paintMedal(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number, model: UiUnitModel, portrait: UiUnitPortrait, low: number, vigour?: number, denied = false): void {
  const colours = KINDS[model.kind], heavy = model.kind === 'elite' || model.kind === 'guardian';
  if (heavy) for (let index = 0; index < 12; index++) {
    const angle = Math.PI * 2 * (index + .5) / 12, long = index % 3 === 1 ? 5 : 3.5;
    for (let step = 0; step < long; step += .5) { const half = 2 - step / long * 1.6, x = cx + Math.cos(angle) * (radius - .5 + step), y = cy + Math.sin(angle) * (radius - .5 + step); disc(context, x, y, half + .75, INK); }
    for (let step = 0; step < long - .5; step += .5) { const half = 1.6 - step / long * 1.4; disc(context, cx + Math.cos(angle) * (radius - .5 + step), cy + Math.sin(angle) * (radius - .5 + step), Math.max(.5, half), Math.sin(angle) + Math.cos(angle) < 0 ? colours.light : colours.rim); }
  }
  if (model.kind === 'person') for (let index = 0; index < 14; index++) {
    const angle = Math.PI * 2 * (index + .5) / 14, x = cx + Math.cos(angle) * radius, y = cy + Math.sin(angle) * radius;
    // A leaf leans along the ring, one outside, the next inside.
    const way = angle + (index % 2 ? .75 : 2.4);
    for (const wide of [.75, 0]) for (let step = -1; step <= 5; step += .5) { const half = Math.sin((step + 1.5) / 7 * Math.PI) * 1.75; if (half > 0) disc(context, x + Math.cos(way) * step, y + Math.sin(way) * step, half + wide, wide ? INK : step > 3 ? '#b8e88c' : index % 2 ? '#4f9450' : '#72b85c'); }
  }
  disc(context, cx, cy, radius, INK);
  if (vigour === undefined) ring(context, cx, cy, radius - 3.5, radius - 1, (turn, x, y) => model.kind === 'animal' && Math.floor(turn * 28) % 2 ? '#a88458' : x + y < -radius * .5 ? colours.light : x + y > radius * .7 ? uiMixInk(colours.rim, INK, .4) : colours.rim);
  else ring(context, cx, cy, radius - 4, radius - 1, (turn, x, y) => {
    // Vigour runs round the portrait: ten pieces, from the foot and back to it.
    const piece = turn * 10; if (piece % 1 < .1) return INK;
    return turn < vigour ? Math.hypot(x, y) > radius - 2 ? '#c4f07c' : '#58b446' : denied ? '#8a2a34' : '#1c3424';
  });
  if (model.kind === 'thing') for (let index = 0; index < 8; index++) { const angle = Math.PI * 2 * index / 8; disc(context, cx + Math.cos(angle) * (radius - 2.25), cy + Math.sin(angle) * (radius - 2.25), 1.5, INK); disc(context, cx + Math.cos(angle) * (radius - 2.25) - .25, cy + Math.sin(angle) * (radius - 2.25) - .25, .75, '#e8ecf4'); }
  const hole = radius - 5; disc(context, cx, cy, hole + .75, INK);
  context.save(); clipDisc(context, cx, cy, hole); const box = { x: cx - hole, y: cy - hole, width: hole * 2, height: hole * 2 };
  paintSky(context, box, colours.sky, low); portrait(context, box);
  if (low > 0) { context.globalAlpha *= .16 * low; fill(context, box.x, box.y, box.width, box.height, '#ff2840'); }
  context.restore();
}
function paintBadge(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number, share: number, model: UiUnitModel): void {
  const colours = KINDS[model.kind]; disc(context, cx, cy, radius, INK); disc(context, cx, cy, radius - .5, colours.light); disc(context, cx, cy, radius - 1.25, INK);
  const inner = radius - 1.5; for (let y = -inner; y < inner; y += .5) { const half = Math.round(Math.sqrt(Math.max(0, inner * inner - (y + .25) ** 2)) * 2) / 2; fill(context, cx - half, cy + y, half * 2, .5, (y + inner) / (inner * 2) >= 1 - share ? (y + inner) / (inner * 2) < 1 - share + .1 ? '#f0b45c' : '#8c3f1a' : '#1c0e0c'); }
}
function paintMedallion({ context, art, r, model, portrait, look, size }: Pen): void {
  const m = look.mirrored === true, small = size === 'small', party = size === 'party', low = uiUnitLow(model) ? uiUnitBreath(look) : 0, colours = KINDS[model.kind];
  const at = (left: number, width: number) => m ? r.x + r.width - left - width : r.x + left;
  const radius = party ? 10.5 : small ? 18 : 24.5, cx = m ? r.x + r.width - radius - .5 : r.x + radius + .5, cy = r.y + r.height - radius - .5;
  const left = radius * 2 - 2, room = r.width - left, words = left + 5, edge = m ? r.x + r.width - words : r.x + words, sign = uiUnitSignOf(model), rim = '#1a0c14';
  if (party) {
    paintUiUnitWords(context, art, model.name, edge, r.y + 2, room - 6, { right: m, color: colours.name, rim });
    paintUiUnitBar(context, { x: at(left, room), y: r.y + 11, width: room, height: 6 }, uiUnitShare(model.health), 'health', { mirrored: m, lit: low, point: 2 });
    paintMedal(context, cx, cy, radius, model, portrait, low); return;
  }
  const signs = sign && !small ? 8 : 0, nameY = r.y + (small ? 1 : 4);
  if (signs) paintUiUnitSign(context, sign!, m ? edge - 6 : edge, nameY);
  paintUiUnitWords(context, art, model.name, m ? edge - signs : edge + signs, nameY, room - (small ? 2 : 6) - signs, { right: m, font: small ? 'body' : 'bold', color: colours.name, rim });
  const barY = r.y + (small ? 10.5 : 14), barHeight = small ? 10 : 12;
  if (model.health) {
    const bar = { x: at(left, room), y: barY, width: room, height: barHeight };
    paintUiUnitBar(context, bar, uiUnitShare(model.health), 'health', { mirrored: m, lost: (model.health.lost ?? 0) / model.health.full, lit: low, point: small ? 4 : 5 });
    if (model.numbers !== false) paintUiUnitNumber(context, art, bar, amount(model.health, !small), { font: low ? 'bold' : 'body', color: low ? '#ffe9a8' : '#fffaf0' });
  }
  if (model.mana) paintUiUnitBar(context, { x: at(left, room - (small ? 14 : 20)), y: barY + barHeight, width: room - (small ? 14 : 20), height: small ? 5 : 7 }, uiUnitShare(model.mana), 'mana', { mirrored: m, point: 3 });
  const below = barY + barHeight + (small ? 3 : 4);
  if (model.kind !== 'player') {
    const y = model.health ? below : barY + 1;
    if (model.cast) { const bar = { x: at(left, room - 12), y: barY + barHeight, width: room - 12, height: small ? 9 : 11 }; paintUiUnitBar(context, bar, model.cast.share, 'cast', { mirrored: m, point: 4 }); paintUiUnitNumber(context, art, bar, model.cast.name); }
    else if (model.strength !== undefined) { paintUiUnitStrength(context, at(words, 28), y + .5, model.strength); if (model.doing && !small) paintUiUnitWords(context, art, model.doing, m ? edge - 32 : edge + 32, y - 1, room - 38, { right: m, color: '#ffe8c4', rim }); }
    else if (model.doing) { paintUiUnitWords(context, art, model.doing, edge, y, room - 6, { right: m, color: '#ffe8c4', rim }); if (model.offer && !small) paintOffer(context, art, edge, y + 11, model.offer, m, rim); }
  }
  paintMedal(context, cx, cy, radius, model, portrait, low, model.kind === 'player' ? uiUnitShare(model.vigour) : undefined, model.vigourDenied === true);
  if (model.hunger) { const badge = small ? 5.5 : 7, bx = m ? cx - radius * .74 : cx + radius * .74, by = cy + radius * .74; paintBadge(context, bx, by, badge, uiUnitShare(model.hunger), model); paintUiUnitSign(context, 'meat', bx - 3, by - 3); }
  if (low > 0 && !small) paintUiUnitSign(context, 'cracked', m ? cx + radius * .5 : cx - radius * .5 - 13, r.y + 1 + (1 - low) * .5, 1);
  else if (model.level !== undefined && !small) paintLevel(context, art, m ? cx + radius - 11 : cx - radius, cy + radius - 10, model.level, model.kind);
}

function paintGuardian(pen: Pen, design: UiUnitDesign): void {
  const { context, art, r, model, portrait } = pen, colours = KINDS.guardian, share = uiUnitShare(model.health), lost = (model.health?.lost ?? 0) / (model.health?.full || 1), rim = '#1a0c14';
  if (design === 'plate') {
    paintBoard(context, r, 'guardian', true); const side = r.height - 8, face = { x: r.x + 4, y: r.y + 4, width: side, height: side }; paintWindow(context, face, model, portrait, 0);
    const x = r.x + side + 9, room = r.width - side - 15; paintUiUnitSign(context, 'crown', x, r.y + 4.5);
    paintUiUnitWords(context, art, model.name, x + 9, r.y + 4, room - 80, { font: 'bold', color: colours.name });
    if (model.doing) paintUiUnitWords(context, art, model.doing, x + room, r.y + 4, 90, { right: true, color: '#d8b592' });
    const bar = { x, y: r.y + 14, width: room, height: 12 }; paintUiUnitBar(context, bar, share, 'health', { lost }); marks(context, bar, false);
    paintUiUnitNumber(context, art, bar, amount(model.health), { font: 'bold' });
    if (model.cast) { const cast = { x, y: r.y + 27.5, width: room, height: 10 }; paintUiUnitBar(context, cast, model.cast.share, 'cast'); paintUiUnitNumber(context, art, cast, model.cast.name); }
    return;
  }
  // Both halves run towards the face in the middle.
  const cx = r.x + r.width / 2, radius = 26, half = r.width / 2 - radius + 3, bar = { y: r.y + 15, width: half, height: 13 };
  paintUiUnitBar(context, { x: r.x, ...bar }, share, 'health', { mirrored: true, lost, point: 6 }); paintUiUnitBar(context, { x: r.x + r.width - half, ...bar }, share, 'health', { lost, point: 6 });
  paintUiUnitWords(context, art, model.name, cx - radius - 6, r.y + 5, half, { right: true, font: 'bold', color: colours.name, rim });
  if (model.doing) paintUiUnitWords(context, art, model.doing, cx + radius + 6, r.y + 5, half, { color: '#ffe8c4', rim });
  paintUiUnitNumber(context, art, { x: r.x, ...bar }, amount(model.health), { font: 'bold' });
  if (model.cast) { const cast = { x: r.x + r.width - half, y: r.y + 28.5, width: half - 14, height: 10 }; paintUiUnitBar(context, cast, model.cast.share, 'cast', { point: 4 }); paintUiUnitNumber(context, art, cast, model.cast.name); }
  paintMedal(context, cx, r.y + 30, radius, model, portrait, 0); paintUiUnitSign(context, 'crown', cx - 6, r.y - 1, 1);
}
/** Small marks at a third and two thirds, where a guardian changes. */
function marks(context: CanvasRenderingContext2D, r: UiRect, mirrored: boolean): void {
  for (const share of [1 / 3, 2 / 3]) { const x = Math.round((mirrored ? r.x + r.width - 1 - (r.width - 2) * share : r.x + 1 + (r.width - 2) * share) * 2) / 2; fill(context, x - .5, r.y + 1, 1.5, r.height - 2, INK); fill(context, x - 1, r.y - 1, 2.5, 2, '#ffe27a'); }
}
export function paintUiUnitFrame(context: CanvasRenderingContext2D, art: UiKitArt, design: UiUnitDesign, size: UiUnitSize, r: UiRect, model: UiUnitModel, portrait: UiUnitPortrait, look: UiUnitLook = {}): void {
  const pen: Pen = { context, art, r, model, portrait, look, size };
  context.save(); context.imageSmoothingEnabled = false; uiPixelGrid(context);
  if (size === 'guardian') paintGuardian(pen, design); else if (design === 'plate') paintPlate(pen); else paintMedallion(pen);
  context.restore();
}
export interface UiUnitFrameOptions {
  readonly id?: string; readonly design: UiUnitDesign; readonly size?: UiUnitSize; readonly mirrored?: boolean;
  readonly model: () => UiUnitModel | null; readonly portrait: UiUnitPortrait;
}
/** A frame with its effects above it. */
export function uiUnitFrame(options: UiUnitFrameOptions): UiElement {
  const size = options.size ?? 'full', box = UI_UNIT_SIZES[options.design][size], above = size === 'party' ? 0 : UI_EFFECT_TILE.height + 3, below = size === 'guardian';
  return new UiElement({ id: options.id, kind: 'unit-frame', label: options.mirrored ? 'Target' : 'You', style: { width: uiFixed(box.width), height: uiFixed(box.height + above), shrink: 0 },
    paint(element, { context, art, now, reducedMotion }) {
      const model = options.model(); if (!art || !model) return; const r = element.rect, frame = { x: r.x, y: below ? r.y : r.y + above, width: r.width, height: box.height };
      paintUiUnitFrame(context, art, options.design, size, frame, model, options.portrait, { mirrored: options.mirrored, time: (now ?? 0) / 1000, still: reducedMotion });
      if (above > 0 && model.effects?.length) paintUiUnitEffects(context, art, options.mirrored ? r.x + r.width - 2 : r.x + 2, below ? frame.y + frame.height + 4 : r.y, model.effects, options.mirrored);
    } });
}
