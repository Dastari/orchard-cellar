import { artDetailVersion } from '../../art-density.js';
import { withWholePixels } from '../../device-pixels.js';
import type { UiRect } from '../../geometry.js';
import { measurePixelText, pixelTextKey } from '../../pixel-ui.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import { uiMixInk } from '../skin/grounds.js';
import type { UiKitArt } from './art.js';
import { uiTooltip } from './tooltip.js';
import { clipDisc, fill, paintUiUnitBar, paintUiUnitNumber, paintUiUnitSign, paintUiUnitWords, uiPixelGrid, uiUnitBreath, uiUnitLow, uiUnitShare, uiUnitSignOf,
  type UiUnitAmount, type UiUnitKind, type UiUnitLook, type UiUnitModel } from './unit-frame-parts.js';

export * from './unit-frame-parts.js';
/** The medallion: a round portrait with bars that lie on the world. `full` stands beside another one over a hotbar of
 * one row, `small` is for phones and narrow windows. */
export type UiUnitSize = 'full' | 'small';
export const UI_UNIT_HEIGHT: Readonly<Record<UiUnitSize, number>> = { full: 50, small: 37 };
const UI_MEDAL: Readonly<Record<UiUnitSize, number>> = { full: 24.5, small: 18 };
const FULL_WIDTH = 146, SMALL_PLAYER = 86, SMALL_WIDTH = { min: 100, max: 127 };
/** A name still reads on this much. */
export const UI_UNIT_MIN_WIDTH = 84;
export type UiUnitPortrait = (context: CanvasRenderingContext2D, bounds: UiRect) => void;

/** How wide a frame wants to be. Without a bar it is only as wide as its words. */
export function uiUnitWidth(size: UiUnitSize, model: UiUnitModel): number {
  const small = size === 'small', height = UI_UNIT_HEIGHT[size];
  if (!model.health) {
    const words = Math.max(measurePixelText(model.name, 1, small ? 'body' : 'bold') + (small ? 0 : 9), measurePixelText(model.doing ?? ''));
    return Math.min(small ? SMALL_WIDTH.max : FULL_WIDTH, height + 8 + words);
  }
  return !small ? FULL_WIDTH : model.kind === 'player' ? SMALL_PLAYER : Math.max(SMALL_WIDTH.min, Math.min(SMALL_WIDTH.max, height + 6 + measurePixelText(model.name)));
}
/** Rim, light of the rim, and the ground behind the portrait. The shape of the rim says the same as its colour. */
const KINDS: Readonly<Record<UiUnitKind, { readonly rim: string; readonly light: string; readonly sky: readonly [string, string, string]; readonly name: string }>> = {
  player: { rim: '#9a6434', light: '#f0bd70', sky: ['#5b7f86', '#87a583', '#4e6a4c'], name: '#fff0d2' },
  enemy: { rim: '#7c4038', light: '#c8745c', sky: ['#5a3038', '#7c4640', '#40222c'], name: '#ffd9c4' },
  guardian: { rim: '#c88a1e', light: '#ffe27a', sky: ['#3c1c40', '#6c2c48', '#28122c'], name: '#ffe08a' },
  person: { rim: '#4c8054', light: '#a8d88c', sky: ['#6e98a4', '#a8bc8c', '#5c7c54'], name: '#d8f6bc' },
  animal: { rim: '#80684a', light: '#d4b684', sky: ['#7ca2a0', '#a4b67c', '#647c48'], name: '#f4e2bc' },
  thing: { rim: '#646c78', light: '#b4bcc8', sky: ['#4c525e', '#6c727c', '#363a44'], name: '#e4e6ee' },
};
const INK = '#120810';

function paintSky(context: CanvasRenderingContext2D, r: UiRect, sky: readonly [string, string, string], low: number): void {
  const bands = [[0, .42, sky[0]], [.42, .7, sky[1]], [.7, 1, sky[2]]] as const;
  for (const [from, to, ink] of bands) fill(context, r.x, r.y + Math.round(r.height * from), r.width, Math.round(r.height * to) - Math.round(r.height * from), ink);
  // A checked half step between two bands, as the ground of the world has.
  for (const at of [.42, .7]) for (let i = 0; i < r.width; i += 2) fill(context, r.x + i, r.y + Math.round(r.height * at) - 1, 1, 1, at < .5 ? sky[1] : sky[2]);
  if (low > 0) { context.save(); context.globalAlpha *= .35 + .3 * low; fill(context, r.x, r.y, r.width, r.height, '#8a1030'); context.restore(); }
}
/** A disc drawn in rows of half a pixel. */
export function disc(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number, ink: string): void {
  for (let y = -radius; y < radius; y += .5) { const half = Math.round(Math.sqrt(Math.max(0, radius * radius - (y + .25) ** 2)) * 2) / 2; fill(context, cx - half, cy + y, half * 2, .5, ink); }
}
/** Dots of a ring between two radii, coloured by their turn (0 at the foot, clockwise to 1). Dots of one ink that touch are one stroke. */
export function ring(context: CanvasRenderingContext2D, cx: number, cy: number, inner: number, outer: number, ink: (turn: number, x: number, y: number) => string): void {
  for (let y = -outer; y < outer; y += .5) {
    let from = 0, held: string | null = null;
    for (let x = -outer; x <= outer; x += .5) {
      const q = Math.hypot(x + .25, y + .25);
      const colour = x >= outer || q > outer || q <= inner ? null : ink((Math.atan2(-(x + .25), y + .25) / (Math.PI * 2) + 1) % 1, x, y);
      if (colour === held) continue;
      if (held) fill(context, cx + from, cy + y, x - from, .5, held);
      from = x; held = colour;
    }
  }
}
interface Medal { readonly cx: number; readonly cy: number; readonly radius: number; readonly hole: UiRect }
/** The round part without its portrait. The rim tells the kind: thorns for a guardian, a wreath for a friend, rope, rivets. */
function paintMedal(context: CanvasRenderingContext2D, { cx, cy, radius, hole }: Medal, model: UiUnitModel, low: number): void {
  const colours = KINDS[model.kind];
  if (model.kind === 'guardian') for (let index = 0; index < 12; index++) {
    const angle = Math.PI * 2 * (index + .5) / 12, long = index % 3 === 1 ? 5 : 3.5, dx = Math.cos(angle), dy = Math.sin(angle);
    for (let step = 0; step < long; step += .5) disc(context, cx + dx * (radius - .5 + step), cy + dy * (radius - .5 + step), 2.75 - step / long * 1.6, INK);
    for (let step = 0; step < long - .5; step += .5) disc(context, cx + dx * (radius - .5 + step), cy + dy * (radius - .5 + step), Math.max(.5, 1.6 - step / long * 1.4), dx + dy < 0 ? colours.light : colours.rim);
  }
  if (model.kind === 'person') for (let index = 0; index < 14; index++) {
    const angle = Math.PI * 2 * (index + .5) / 14, x = cx + Math.cos(angle) * radius, y = cy + Math.sin(angle) * radius;
    // A leaf leans along the ring, one outside, the next inside.
    const way = angle + (index % 2 ? .75 : 2.4);
    for (const wide of [.75, 0]) for (let step = -1; step <= 5; step += .5) {
      const half = Math.sin((step + 1.5) / 7 * Math.PI) * 1.75;
      if (half > 0) disc(context, x + Math.cos(way) * step, y + Math.sin(way) * step, half + wide, wide ? INK : step > 3 ? '#b8e88c' : index % 2 ? '#4f9450' : '#72b85c');
    }
  }
  disc(context, cx, cy, radius, INK);
  const vigour = uiUnitShare(model.vigour);
  if (model.kind !== 'player') ring(context, cx, cy, radius - 3.5, radius - 1, (turn, x, y) => model.kind === 'animal' && Math.floor(turn * 28) % 2 ? '#a88458' : x + y < -radius * .5 ? colours.light : x + y > radius * .7 ? uiMixInk(colours.rim, INK, .4) : colours.rim);
  // Vigour runs round the player's portrait: ten pieces, from the foot and back to it.
  else ring(context, cx, cy, radius - 4, radius - 1, (turn, x, y) => turn * 10 % 1 < .1 ? INK
    : turn < vigour ? Math.hypot(x, y) > radius - 2 ? '#c4f07c' : '#58b446' : model.vigourDenied ? '#8a2a34' : '#1c3424');
  if (model.kind === 'thing') for (let index = 0; index < 8; index++) {
    const angle = Math.PI * 2 * index / 8, x = cx + Math.cos(angle) * (radius - 2.25), y = cy + Math.sin(angle) * (radius - 2.25);
    disc(context, x, y, 1.5, INK); disc(context, x - .25, y - .25, .75, '#e8ecf4');
  }
  disc(context, cx, cy, hole.width / 2 + .75, INK);
  context.save(); clipDisc(context, cx, cy, hole.width / 2); paintSky(context, hole, colours.sky, low); context.restore();
}
/** Hunger is a small bowl at the foot of the portrait: it empties from the top. */
function paintBowl(context: CanvasRenderingContext2D, { x, y, width }: UiRect, share: number): void {
  const radius = width / 2, cx = x + radius, cy = y + radius, inner = radius - 1.5;
  disc(context, cx, cy, radius, INK); disc(context, cx, cy, radius - .5, KINDS.player.light); disc(context, cx, cy, radius - 1.25, INK);
  for (let row = -inner; row < inner; row += .5) {
    const half = Math.round(Math.sqrt(Math.max(0, inner * inner - (row + .25) ** 2)) * 2) / 2, at = (row + inner) / (inner * 2);
    fill(context, cx - half, cy + row, half * 2, .5, at < 1 - share ? '#1c0e0c' : at < 1 - share + .1 ? '#f0b45c' : '#8c3f1a');
  }
  paintUiUnitSign(context, 'meat', cx - 3, cy - 3);
}

interface Places { readonly medal: Medal; readonly bowl: UiRect; readonly name: UiRect; readonly health: UiRect; readonly mana: UiRect; readonly edge: number }
/** Where each part lies in a frame of this size: the painter, the tips and the focus all read it here. */
function places(r: UiRect, mirrored: boolean): Places {
  const small = r.height < UI_UNIT_HEIGHT.full, radius = small ? UI_MEDAL.small : UI_MEDAL.full, cx = mirrored ? r.x + r.width - radius - .5 : r.x + radius + .5, cy = r.y + r.height - radius - .5, hole = radius - 5;
  const left = radius * 2 - 2, room = r.width - left, at = (from: number, width: number) => mirrored ? r.x + r.width - from - width : r.x + from;
  const barY = r.y + (small ? 10.5 : 14), tall = small ? 10 : 12, short = small ? 14 : 20, bowl = small ? 11 : 14;
  return { medal: { cx, cy, radius, hole: { x: cx - hole, y: cy - hole, width: hole * 2, height: hole * 2 } },
    bowl: { x: cx + (mirrored ? -1 : 1) * radius * .74 - bowl / 2, y: cy + radius * .74 - bowl / 2, width: bowl, height: bowl },
    name: { x: at(left, room), y: r.y, width: room, height: barY - r.y }, health: { x: at(left, room), y: barY, width: room, height: tall },
    mana: { x: at(left, room - short), y: barY + tall, width: room - short, height: small ? 5 : 7 }, edge: at(left + 5, 0) };
}
const words = (value: UiUnitAmount, long: boolean): string => long ? `${Math.ceil(value.now)} / ${Math.round(value.full)}` : String(Math.ceil(value.now));
/** The name of a person in one row, or first name and family name below each other where a narrow frame has no room for both. */
export function uiUnitNameRows({ name, kind }: Pick<UiUnitModel, 'name' | 'kind'>, room: number): readonly [name: string, below?: string] {
  const at = name.lastIndexOf(' ');
  return kind !== 'person' || at < 0 || measurePixelText(name) <= room ? [name] : [name.slice(0, at), name.slice(at + 1)];
}
/** How much of a name one row of a frame holds. */
export const uiUnitNameRoom = (width: number, small: boolean, signs = 8): number => width - (small ? UI_MEDAL.small * 2 + 3 : UI_MEDAL.full * 2 + 4 + signs);
/** Everything below the portrait: name, bars, the medal and its ground. */
function paintUnder(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, model: UiUnitModel, mirrored: boolean, low: number, lost: number): void {
  uiPixelGrid(context); const at = places(r, mirrored), small = r.height < UI_UNIT_HEIGHT.full, sign = small ? null : uiUnitSignOf(model), signs = sign ? 8 : 0, nameY = r.y + (small ? 1 : 4);
  if (sign) paintUiUnitSign(context, sign, mirrored ? at.edge - 6 : at.edge, nameY);
  const nameRoom = uiUnitNameRoom(r.width, small, signs), [name, below] = uiUnitNameRows(model, nameRoom);
  paintUiUnitWords(context, art, name, mirrored ? at.edge - signs : at.edge + signs, nameY, nameRoom, { right: mirrored, font: small ? 'body' : 'bold', color: KINDS[model.kind].name });
  if (model.health) {
    paintUiUnitBar(context, at.health, uiUnitShare(model.health), 'health', { mirrored, lost, lit: low, point: small ? 4 : 5 });
    if (model.health.wordless !== true) paintUiUnitNumber(context, art, at.health, words(model.health, !small), { font: low ? 'bold' : 'body', color: low ? '#ffe9a8' : '#fffaf0' });
  }
  if (model.mana) paintUiUnitBar(context, at.mana, uiUnitShare(model.mana), 'mana', { mirrored, point: 3 });
  // The family name takes the line of what somebody is. Without a bar there is room for that one more.
  const line = model.health ? at.health.y + at.health.height + (small ? 3 : 4) : at.health.y + 1;
  if (below) paintUiUnitWords(context, art, below, at.edge, line, at.name.width - 5, { right: mirrored, color: KINDS[model.kind].name });
  if (model.doing && !(below && model.health)) paintUiUnitWords(context, art, model.doing, at.edge, below ? line + 10 : line, at.name.width - 6, { right: mirrored, color: '#ffe8c4' });
  paintMedal(context, at.medal, model, low);
}
/** What lies over the portrait: the bowl of hunger and, at low health, a red breath and a cracked heart. */
function paintOver(context: CanvasRenderingContext2D, r: UiRect, model: UiUnitModel, mirrored: boolean, low: number): void {
  uiPixelGrid(context); const { medal, bowl } = places(r, mirrored), { cx, cy, radius, hole } = medal;
  if (low > 0) { context.save(); clipDisc(context, cx, cy, hole.width / 2); context.globalAlpha *= .16 * low; fill(context, hole.x, hole.y, hole.width, hole.height, '#ff2840'); context.restore(); }
  if (model.hunger) paintBowl(context, bowl, uiUnitShare(model.hunger));
  if (low > 0 && r.height >= UI_UNIT_HEIGHT.full) paintUiUnitSign(context, 'cracked', mirrored ? cx + radius * .5 : cx - radius * .5 - 13, r.y + 1 + (1 - low) * .5, 1);
}

/** Thousands of small strokes, kept as a picture at the screen's own pixels until something in it changes. */
export class KeptPicture {
  private key = ''; private canvas: HTMLCanvasElement | null = null;
  draw(context: CanvasRenderingContext2D, r: UiRect, look: string, paint: (context: CanvasRenderingContext2D) => void): void {
    const t = typeof document === 'undefined' ? null : context.getTransform();
    if (!t || t.b !== 0 || t.c !== 0 || t.a <= 0 || t.d <= 0) { paint(context); return; }
    const reach = UI_UNIT_REACH + 1, left = Math.floor((r.x - reach) * t.a + t.e), top = Math.floor((r.y - reach) * t.d + t.f);
    const width = Math.ceil((r.x + r.width + reach) * t.a + t.e) - left, height = Math.ceil((r.y + r.height + reach) * t.d + t.f) - top;
    const key = [look, t.a, t.d, r.x * t.a + t.e - left, r.y * t.d + t.f - top, width, height, artDetailVersion(), pixelTextKey()].join(';');
    if (this.key !== key || !this.canvas) {
      const canvas = this.canvas ??= document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const target = canvas.getContext('2d'); if (!target) { this.canvas = null; paint(context); return; }
      target.imageSmoothingEnabled = false; target.setTransform(t.a, 0, 0, t.d, t.e - left, t.f - top); withWholePixels(target, () => paint(target)); this.key = key;
    }
    context.save(); context.setTransform(1, 0, 0, 1, 0, 0); context.drawImage(this.canvas, left, top); context.restore();
  }
  dispose(): void { if (this.canvas) this.canvas.width = this.canvas.height = 0; this.canvas = null; this.key = ''; }
}

export const UI_UNIT_PARTS = ['name', 'health', 'mana', 'vigour', 'hunger'] as const;
export type UiUnitPart = typeof UI_UNIT_PARTS[number];
export interface UiUnitFrameOptions {
  readonly id: string; readonly label: string; readonly mirrored?: boolean;
  /** Room kept free on every side for a wreath or thorns, which reach past the frame. */ readonly reach?: number;
  readonly model: () => UiUnitModel | null; readonly portrait: UiUnitPortrait;
  /** What a part says when somebody points at it or reaches it with the keyboard. Empty: it cannot be reached. */ readonly tooltip: (part: UiUnitPart) => string;
}
export interface UiUnitFrameElement extends UiElement {
  /** Puts the frame here, and the parts that can be pointed at where a frame of this size draws them. */ fit(rect: UiRect): void;
  /** Where the frame itself lies, without its reach. */ readonly frame: UiRect;
}
/** Leaves and thorns are this long. */
export const UI_UNIT_REACH = 6;
/** Shown for this long: what the last blow took. */
const LOST_MS = 700;
/** One frame. Its height says which size it is drawn in. */
export function uiUnitFrame(options: UiUnitFrameOptions): UiUnitFrameElement {
  const mirrored = options.mirrored === true, reach = options.reach ?? 0, under = new KeptPicture(), over = new KeptPicture();
  const bare = ({ x, y, width, height }: UiRect): UiRect => ({ x: x + reach, y: y + reach, width: width - reach * 2, height: height - reach * 2 });
  const shown = (part: UiUnitPart): boolean => { const model = options.model(); return Boolean(model?.[part]) && options.tooltip(part) !== ''; };
  // The bowl stands on the medal, so it comes after it.
  const parts = UI_UNIT_PARTS.map(part => ({ part, node: uiTooltip(() => options.tooltip(part), new UiElement({ id: `${options.id}:${part}`, kind: part === 'name' ? 'badge' : 'meter', label: part, focusable: true, props: { resource: part }, style: { width: 'grow', height: 'grow' },
    paint(element, { context, focused }) { if (!focused) return; const r = element.rect; context.fillStyle = '#fff6e0'; context.fillRect(r.x, r.y + r.height - 1, r.width, 1); } })) }));
  let last: { readonly name: string; readonly now: number } | null = null, blow = { from: 0, at: -Infinity };
  const frame = new UiElement({ id: options.id, kind: 'unit-frame', label: options.label, style: { display: 'stack' }, children: parts.map(({ node }) => node), onDispose: () => { under.dispose(); over.dispose(); },
    paint(element, { context, art, now, reducedMotion }) {
      const model = options.model(); if (!art || !model) return; const r = bare(element.rect), time = now ?? 0, health = model.health;
      if (health && last?.name === model.name && health.now < last.now) blow = { from: time - blow.at < LOST_MS ? Math.max(blow.from, last.now) : last.now, at: time };
      else if (last?.name !== model.name) blow = { from: 0, at: -Infinity };
      last = health ? { name: model.name, now: health.now } : null;
      const lost = health && time - blow.at < LOST_MS ? Math.max(0, blow.from - health.now) / health.full : 0;
      const low = uiUnitLow(model) ? Math.round(uiUnitBreath({ time: time / 1000, still: reducedMotion } satisfies UiUnitLook) * 8) / 8 : 0;
      // Steps as fine as the drawing: half a pixel of a bar, a dot of the ring.
      const share = (value: UiUnitAmount | undefined, steps: number) => value ? Math.round(uiUnitShare(value) * steps) : '';
      const steps = { ...model, health: health && [share(health, 250), words(health, true)], mana: share(model.mana, 250), vigour: share(model.vigour, 200), hunger: share(model.hunger, 40) };
      const look = JSON.stringify([steps, low, uiUnitLow(model), Math.round(lost * 250)]), hole = places(r, mirrored).medal;
      const rounded: UiUnitModel = { ...model, ...(model.vigour ? { vigour: { now: Number(steps.vigour), full: 200 } } : {}) };
      under.draw(context, r, look, target => paintUnder(target, art, r, rounded, mirrored, low, lost));
      context.save(); uiPixelGrid(context); clipDisc(context, hole.cx, hole.cy, hole.hole.width / 2); options.portrait(context, hole.hole); context.restore();
      if (model.hunger || low > 0) over.draw(context, r, look, target => paintOver(target, r, rounded, mirrored, low));
    } });
  return Object.defineProperty(Object.assign(frame, { fit(rect: UiRect): void {
    frame.setStyle({ position: 'absolute', inset: { left: uiFixed(rect.x - reach), top: uiFixed(rect.y - reach) }, width: uiFixed(rect.width + reach * 2), height: uiFixed(rect.height + reach * 2) });
    const at = places({ x: reach, y: reach, width: rect.width, height: rect.height }, mirrored), { cx, cy, radius } = at.medal;
    const rects: Record<UiUnitPart, UiRect> = { name: at.name, health: at.health, mana: at.mana, vigour: { x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2 }, hunger: at.bowl };
    for (const { part, node } of parts) {
      const r = rects[part], x = Math.round(r.x), y = Math.round(r.y);
      node.setStyle({ position: 'absolute', visible: shown(part), inset: { left: uiFixed(x), top: uiFixed(y) }, width: uiFixed(Math.round(r.x + r.width) - x), height: uiFixed(Math.round(r.y + r.height) - y) });
    }
  } }), 'frame', { get: () => bare(frame.rect) }) as UiUnitFrameElement;
}
