import type { UiRect } from '../../geometry.js';
import { BASALT, BERRY, BRASS, CANVAS, CREAM, INK, IRON, LookPlace, MOSSY, NIGHT, TIMBER, type LookPen } from './look-pen.js';
import type { UiButtonFace } from './button.js';
import { paintUiKitIcon, type UiKitIconName } from './parts.js';
import { LOOK_MARKS, LOOK_MATERIALS, LOOK_SHADOW } from './slot-look.js';

/** The buttons of the slot family (owner's choice of 26 December 2026, wiki Roadmap/Slots and Bar New Look): round ones
 * of dark glass in a bronze ring, the purse with its bag, the switch between bars, the plate for a word. */

// ---------------------------------------------------------------------------------------------- pictures of the buttons
type Shape = (x: number, y: number) => boolean;
const line = (ax: number, ay: number, bx: number, by: number, half: number): Shape => (x, y) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - ax - dx * t, y - ay - dy * t) <= half; };
const slab = (cx: number, cy: number, turn: number, long: number, wide: number): Shape => (x, y) => { const c = Math.cos(turn), s = Math.sin(turn), u = (x - cx) * c + (y - cy) * s, v = -(x - cx) * s + (y - cy) * c; return Math.abs(u) <= long && Math.abs(v) <= wide; };
const box = (x0: number, y0: number, x1: number, y1: number, cut = 0): Shape => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && Math.min(x - x0, x1 - x) + Math.min(y - y0, y1 - y) >= cut;
const round = (cx: number, cy: number, r: number): Shape => (x, y) => Math.hypot(x - cx, y - cy) <= r;
const less = (a: Shape, b: Shape): Shape => (x, y) => a(x, y) && !b(x, y), more = (...all: Shape[]): Shape => (x, y) => all.some(one => one(x, y));
type Part = readonly [shape: Shape, stuff: 'metal' | 'wood' | 'gold' | 'hide' | 'strap'];
const Q = Math.PI / 4;
const PICTURES: Readonly<Record<'gear' | 'hammer' | 'wrench' | 'bag', { readonly size: number; readonly parts: readonly Part[] }>> = {
  gear: { size: 30, parts: [[less((x, y) => { const a = Math.atan2(y - 15, x - 15), q = Math.hypot(x - 15, y - 15); return q <= (Math.cos(a * 8) > .05 ? 13 : 9.6); }, round(15, 15, 4.2)), 'metal']] },
  hammer: { size: 30, parts: [[line(6.5, 24.5, 18, 12, 2.1), 'wood'], [more(slab(18.6, 10.6, Q, 8.2, 4.2), slab(24.2, 16.2, Q, 1.8, 5.2)), 'metal']] },
  wrench: { size: 30, parts: [[less(more(line(8.5, 21.5, 20, 10, 2.6), round(20.5, 9.5, 6.9), round(8, 22, 4.9)), more(slab(24.5, 5.5, -Q, 6.6, 2.5), round(8, 22, 1.7))), 'metal']] },
  bag: { size: 34, parts: [[less(round(17, 7.5, 5.4), round(17, 7.5, 3)), 'strap'], [box(2.5, 17, 9, 28.5, 1.5), 'strap'], [box(25, 17, 31.5, 28.5, 1.5), 'strap'], [box(6, 7, 28, 31, 4), 'hide'], [box(8.5, 20, 25.5, 29, 1.5), 'strap'], [more(box(5.5, 9, 28.5, 18.5, 3)), 'hide'], [box(14.5, 16, 19.5, 22.5, 1), 'gold']] },
};
export type LookPicture = keyof typeof PICTURES;
type Stuff = readonly [edge: string, shade: string, face: string, light: string, shine: string];
/** Tools are cast in brass; the bag is light leather. */
const STUFFS: Readonly<Record<Part[1], Stuff>> = {
  metal: [INK, BRASS[2]!, BRASS[3]!, BRASS[4]!, BRASS[5]!], wood: [INK, BRASS[1]!, BRASS[2]!, TIMBER[5]!, TIMBER[6]!], gold: [INK, BRASS[2]!, BRASS[3]!, BRASS[4]!, BRASS[5]!],
  hide: [INK, TIMBER[4]!, TIMBER[5]!, TIMBER[6]!, CANVAS[5]!], strap: [INK, TIMBER[3]!, TIMBER[4]!, TIMBER[5]!, TIMBER[6]!],
};
const drawn = new Map<LookPicture, readonly (readonly (string | null)[])[]>();
/** One light, one edge and one thickness for every picture: that is what makes them a family. */
function picture(name: LookPicture): readonly (readonly (string | null)[])[] {
  const known = drawn.get(name); if (known) return known; const { size, parts } = PICTURES[name];
  const rows: (string | null)[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => null));
  for (const [shape, stuff] of parts) { const [edge, shade, face, light, shine] = STUFFS[stuff], is = (x: number, y: number) => shape(x + .5, y + .5);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { if (!is(x, y)) continue;
      const rim = !is(x - 1, y) || !is(x + 1, y) || !is(x, y - 1) || !is(x, y + 1); if (rim) { rows[y]![x] = edge; continue; }
      const up = !is(x - 2, y) || !is(x, y - 2), down = !is(x + 2, y) || !is(x, y + 2), far = !is(x - 3, y - 1) || !is(x - 1, y - 3);
      rows[y]![x] = up && !down ? (is(x - 1, y - 2) ? light : shine) : down && !up ? shade : far && !down ? light : face; } }
  drawn.set(name, rows); return rows;
}

// ---------------------------------------------------------------------------------------------- round buttons
/** The colour of the glass: what an action is for. Its symbol says the same. */
export type LookGlass = 'plain' | 'go' | 'move' | 'hold';
const GLASS: Readonly<Record<LookGlass, readonly [ground: string, lit: string]>> = { plain: [BASALT[1]!, BASALT[2]!], go: [MOSSY[1]!, MOSSY[2]!], move: [NIGHT[1]!, NIGHT[2]!], hold: [BERRY[0]!, BERRY[1]!] };
export interface LookDisc {
  readonly picture?: LookPicture; readonly glass?: LookGlass; readonly pressed?: boolean; readonly hover?: boolean; readonly lit?: boolean; readonly off?: boolean;
  /** Logical pixels kept free below the disc for its shadow, when the box is as high as it is wide. */ readonly foot?: number;
}
const radiusOf = (r: UiRect, foot: number): number => Math.min(r.width, r.height - foot) / 2;
/** The centre of the glass, in logical pixels: a kept icon or item is laid there. */
export const lookDiscCentre = (r: UiRect, pressed = false, foot = 0): { readonly x: number; readonly y: number } => ({ x: r.x + r.width / 2, y: r.y + radiusOf(r, foot) + .5 + (pressed ? 1 : 0) });
function ring(pen: LookPen, cx: number, cy: number, radius: number, metal: readonly string[], glass: readonly [string, string], outline?: string): void {
  if (outline) pen.disc(cx, cy, radius + 1, outline); pen.disc(cx, cy, radius, INK);
  pen.bevelRing(cx, cy, radius - 4, radius - 1, metal[0]!, metal[1]!, metal[2]!); pen.disc(cx, cy, radius - 4, INK); pen.disc(cx, cy, radius - 5, glass[0]); pen.disc(cx, cy + 1, radius - 8, glass[1]);
}
export function paintLookDisc(context: CanvasRenderingContext2D, r: UiRect, disc: LookDisc): void {
  const foot = disc.foot ?? 0, glass = disc.glass ?? 'plain';
  new LookPlace(context, r).draw(`disc${disc.picture ?? ''}/${glass}/${disc.pressed ? 'p' : ''}${disc.hover ? 'h' : ''}${disc.lit ? 'l' : ''}${disc.off ? 'o' : ''}${foot}`, pen => {
    const { w } = pen, radius = radiusOf(r, foot) * 2, cx = w / 2, cy = radius + 1 + (disc.pressed ? 2 : 0), below = foot ? radius + foot * 2 : pen.h - radius + 1;
    if (!disc.off) pen.disc(cx, below, radius - 1, LOOK_SHADOW);
    const metal = disc.off ? LOOK_MATERIALS.grey.rim : disc.lit ? LOOK_MARKS.selected : LOOK_MATERIALS.plain.rim;
    ring(pen, cx, cy, radius, metal, disc.off ? [IRON[1]!, IRON[2]!] : GLASS[glass], disc.lit ? BRASS[5]! : disc.hover ? CREAM : undefined);
    if (disc.picture) { const rows = picture(disc.picture), size = rows.length; pen.bitmap(rows, cx - size / 2, cy - size / 2); }
  });
}
/** The part of a round button that still rests: the same sinking line as in a slot. */
export function paintLookDiscRest(context: CanvasRenderingContext2D, r: UiRect, fraction: number, foot = 0): void {
  const radius = radiusOf(r, foot) * 2, inner = radius - 5, steps = Math.round(inner * 2 * Math.min(1, Math.max(0, fraction))); if (steps <= 0) return;
  new LookPlace(context, r).draw(`discrest${steps}/${foot}`, pen => { const from = 1 - steps / inner; pen.disc(pen.w / 2, radius + 1, inner, 'rgba(16, 17, 30, 0.72)', from); pen.disc(pen.w / 2, radius + 1, inner, CREAM, from, from + 1.5 / inner); });
}
/** The movement pad: a wide ring with a dark see-through glass and four marks. */
export function paintLookPad(context: CanvasRenderingContext2D, r: UiRect): void {
  new LookPlace(context, r).draw('pad', pen => {
    const { w, h } = pen, size = Math.min(w, h), radius = size / 2 - 3, cx = w / 2, cy = h / 2 - 1, reach = radius - 13, rim = LOOK_MATERIALS.plain.rim;
    pen.ringShade(cx, cy + 3, radius - 6, radius, LOOK_SHADOW); pen.disc(cx, cy, radius - 5, 'rgba(16, 17, 30, 0.6)');
    pen.bevelRing(cx, cy, radius - 6, radius, INK, INK, INK); pen.bevelRing(cx, cy, radius - 5, radius - 1, rim[0], rim[1], rim[2]);
    for (const [ox, oy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) for (let step = 0; step < 4; step++) {
      const along = reach + 3 - step * 1; const x = cx + ox * along, y = cy + oy * along;
      if (ox === 0) pen.box(x - step - 1, y - .5, x + step + 1, y + .5, TIMBER[6]!); else pen.box(x - .5, y - step - 1, x + .5, y + step + 1, TIMBER[6]!);
    }
  });
}
/** The thumb stick: a domed cap of bronze, `radius` logical pixels round (x, y). */
export function paintLookKnob(context: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  const r = { x: Math.round(x) - radius, y: Math.round(y) - radius - 2, width: radius * 2, height: radius * 2 + 4 };
  new LookPlace(context, r).draw('knob', pen => {
    const { w, h } = pen, R = w / 2, cx = w / 2, cy = R; pen.disc(cx, h - R, R - 1, LOOK_SHADOW); pen.disc(cx, cy + 2, R, INK); pen.disc(cx, cy + 2, R - 1, BRASS[0]!);
    pen.disc(cx, cy, R, INK); pen.bevelRing(cx, cy, 0, R - 1, TIMBER[6]!, BRASS[2]!, BRASS[1]!); pen.disc(cx, cy, R - 4, BRASS[2]!); pen.bevelRing(cx, cy, R - 9, R - 7, BRASS[1]!, BRASS[1]!, TIMBER[5]!); pen.disc(cx - R / 2.6, cy - R / 2.6, 1.5, CREAM);
  });
}

// ---------------------------------------------------------------------------------------------- purse, plates and switch
/** The plate of the purse with the bag at its right end, a button of its own. */
export function paintLookPurse(context: CanvasRenderingContext2D, r: UiRect, state: { readonly hover?: boolean; readonly pressed?: boolean }): void {
  new LookPlace(context, r).draw(`purse${state.hover ? 'h' : ''}${state.pressed ? 'p' : ''}`, pen => {
    const { w, h } = pen, down = state.pressed ? 1 : 0, radius = h / 2, cx = w - radius, top = 7, foot = h - 7;
    pen.plate(1, top + 3, w - radius, foot + 3, [0], LOOK_SHADOW, [4, 2, 1]);
    pen.plate(0, top, w - radius, foot, [5, 3, 2, 1, 1], INK); pen.plate(1, top + 1, w - radius, foot - 1, [4, 3, 1, 1], BRASS[2]!); pen.box(5, top + 1, w - radius, top + 2, TIMBER[6]!); pen.box(5, foot - 2, w - radius, foot - 1, BRASS[1]!); pen.plate(3, top + 3, w - radius, foot - 3, [3, 1], INK); pen.plate(4, top + 4, w - radius, foot - 4, [2, 1], BASALT[1]!); pen.box(6, top + 4, w - radius, top + 6, BASALT[0]!);
    ring(pen, cx, radius + down, radius, LOOK_MATERIALS.plain.rim, GLASS.plain, state.hover ? CREAM : undefined);
    pen.bitmap(picture('bag'), cx - 17, radius - 18 + down);
  });
}
/** A plate for a word or a wide thing: glass in a bronze rim, any size. */
export function paintLookPlate(context: CanvasRenderingContext2D, r: UiRect, state: { readonly pressed?: boolean; readonly lit?: boolean; readonly off?: boolean }): void {
  new LookPlace(context, r).draw(`plate${state.pressed ? 'p' : ''}${state.lit ? 'l' : ''}${state.off ? 'o' : ''}`, pen => {
    const { w, h } = pen, rim = state.off ? LOOK_MATERIALS.grey.rim : state.lit ? LOOK_MARKS.selected : LOOK_MATERIALS.plain.rim, foot = h - 2, well = state.off ? LOOK_MATERIALS.grey.well : LOOK_MATERIALS.plain.well;
    pen.plate(1, 3, w - 1, h, [0], LOOK_SHADOW, [4, 2, 1]); pen.plate(0, 0, w, foot, [4, 2, 1, 1], INK); pen.plate(1, 1, w - 1, foot - 1, [3, 1, 1], rim[1]!); pen.box(4, 1, w - 4, 2, rim[0]!); pen.box(1, 4, 2, foot - 4, rim[0]!); pen.box(4, foot - 2, w - 4, foot - 1, rim[2]!); pen.box(w - 2, 4, w - 1, foot - 4, rim[2]!);
    pen.plate(3, 3, w - 3, foot - 3, [2, 1], INK); pen.plate(4, 4, w - 4, foot - 4, [1], state.pressed ? well[0] : well[1]); if (!state.pressed) pen.box(6, 4, w - 6, 6, well[0]);
  });
}
/** A field to write or choose in, sunk into glass. */
export function paintLookField(context: CanvasRenderingContext2D, r: UiRect, state: { readonly focused?: boolean; readonly hover?: boolean; readonly off?: boolean } = {}): void {
  new LookPlace(context, r).draw(`field${state.focused ? 'f' : ''}${state.hover ? 'h' : ''}${state.off ? 'o' : ''}`, pen => {
    const { w, h } = pen, line = state.focused ? LOOK_MARKS.selected[1] : state.hover ? BASALT[5]! : BASALT[3]!;
    pen.plate(0, 0, w, h, [2, 1], line); pen.plate(1, 1, w - 1, h - 1, [1], state.off ? BASALT[1]! : INK); pen.plate(1, 2, w - 1, h - 1, [1], state.off ? BASALT[1]! : BASALT[0]!);
  });
}
/** Ink of the numbers in the purse and on a plate. */
export const LOOK_INK = CREAM;
export const LOOK_OUTLINE = INK;
const inksOf = (material: 'plain' | 'spell') => { const { rim, well } = LOOK_MATERIALS[material]; return { rim: INK, light: rim[0], face: BASALT[2]!, shade: rim[2], well: well[1], arrow: rim[0], number: CREAM }; };
/** The switch between bars, in the material of its bar. */
export const LOOK_SWITCH_INKS = { item: inksOf('plain'), spell: inksOf('spell') } as const;
/** The ring of a round button stands half a pixel outside it. */
export const UI_LOOK_BUTTON_SPILL = Object.freeze({ left: 1, top: 1, right: 1, bottom: 0 });
const ROUND_GLASS: Readonly<Record<string, LookGlass>> = { success: 'go', danger: 'hold' };
/** A round button beside slots that shows its symbol: 18 on a desktop, 22 under a thumb. */
export const uiLookRoundFace: UiButtonFace = (element, { context, art, hovered, focused, pressed, disabled }) => {
  const r = element.rect, size = Math.min(r.width, r.height) >= 22 ? 22 : 18, box = { x: r.x + Math.floor((r.width - size) / 2), y: r.y + Math.floor((r.height - size - 2) / 2), width: size, height: size + 2 };
  paintLookDisc(context, box, { glass: ROUND_GLASS[String(element.props['tone'])] ?? 'plain', pressed, hover: hovered || focused, off: disabled, foot: 2 });
  const name = element.props['icon'] as UiKitIconName | undefined; if (name) paintUiKitIcon(context, art, name, box.x + (size - 10) / 2, box.y + (size - 10) / 2 + Number(pressed), disabled ? IRON[4]! : CREAM);
};
