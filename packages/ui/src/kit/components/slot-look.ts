import { readSmoothLetters } from '../../smooth-letters-setting.js';
import type { UiRect } from '../../geometry.js';
import { BASALT, BERRY, BRASS, CHALK, CREAM, INK, IRIS, IRON, LookPlace, MOSSY, NIGHT, SEA, TIMBER, WAL, type LookPen } from './look-pen.js';

/** The look of every slot (owner's choice of 26 December 2026, wiki Roadmap/Slots and Bar New Look): dark glass in a
 * bronze rim, the key on a seal in the upper rim, large light numbers with a dark edge. Every state also has a sign or a
 * shape, so nothing is said by colour alone. A slot costs one picture below its item and at most one above it; only what
 * rests adds two fills and a number. */
export type LookQuality = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'quest';
export type LookMark = 'selected' | 'hover' | 'accept' | 'refuse' | null;
export interface LookRest { readonly fraction: number; readonly seconds?: number }
export interface LookSlot {
  readonly quality: LookQuality; readonly mark?: LookMark; readonly grey?: boolean; readonly locked?: boolean; readonly readOnly?: boolean; readonly spell?: boolean;
  readonly hasItem: boolean; readonly key?: string; readonly count?: number | null; readonly stars?: number; readonly wear?: number | null;
  /** How full a vessel is, instead of its wear. */ readonly fill?: number | null;
  readonly rest?: LookRest | null; readonly lack?: 'mana' | 'tool' | 'item' | 'book' | null;
  /** An empty slot in a light window: its glass is lighter and calm, so that a bag is no dark block. */ readonly calm?: boolean;
}

/** Up to 999 a slot writes every digit; 1.2k and 12k are for the day a stack can be that large. */
export function slotCountText(count: number): string {
  if (count < 1000) return String(count);
  if (count < 10_000) return `${(Math.floor(count / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`;
  return count < 1_000_000 ? `${Math.floor(count / 1000)}k` : `${Math.floor(count / 1_000_000)}M`;
}
/** The time left: whole seconds, from a minute on whole minutes. */
export const slotRestText = (seconds: number): string => seconds > 60 ? `${Math.ceil(seconds / 60)}m` : String(Math.max(1, Math.ceil(seconds)));

// ---------------------------------------------------------------------------------------------- signs
const SIGN = {
  check: ['.......', '......x', '.....xx', 'x...xx.', 'xx.xx..', '.xxx...', '..x....'], cross: ['x.....x', 'xx...xx', '.xx.xx.', '..xxx..', '.xx.xx.', 'xx...xx', 'x.....x'],
  lock: ['..xxx..', '.x...x.', '.x...x.', 'xxxxxxx', 'xxx.xxx', 'xxx.xxx', 'xxxxxxx'], out: ['...x...', '..xxx..', '.xxxxx.', '...x...', 'x..x..x', 'x.....x', 'xxxxxxx'],
  drop: ['...x...', '...x...', '..xxx..', '.xxxxx.', '.xxxxx.', '.xxxxx.', '..xxx..'], staff: ['....xxx', '....x.x', '....xxx', '...x...', '..x....', '.x.....', 'x......'],
  broken: ['xxx....', 'xxx.x..', 'xx.xx..', '..xx.xx', '.xx.xxx', '.x.xxxx', '....xxx'],
} as const;
export type LookSign = keyof typeof SIGN;
const BADGE: Readonly<Record<LookSign, readonly [face: string, light: string, glyph: string]>> = {
  check: [MOSSY[2]!, MOSSY[4]!, CREAM], cross: [BERRY[1]!, BERRY[3]!, CREAM], lock: [IRON[2]!, IRON[4]!, BRASS[4]!], out: [WAL[2]!, WAL[4]!, BRASS[5]!], drop: [NIGHT[2]!, NIGHT[4]!, SEA[6]!], staff: [IRON[2]!, IRON[4]!, BERRY[4]!], broken: [BERRY[1]!, BERRY[3]!, BRASS[5]!],
};
/** A small badge, 13 art pixels with its dark edge, at a screen position. */
function badge(pen: LookPen, sign: LookSign, X: number, Y: number): void {
  const p = pen.p, [face, light, glyph] = BADGE[sign];
  pen.device(X + p, Y, X + 12 * p, Y + 13 * p, INK); pen.device(X, Y + p, X + 13 * p, Y + 12 * p, INK);
  pen.device(X + p, Y + p, X + 12 * p, Y + 12 * p, face); pen.device(X + p, Y + p, X + 12 * p, Y + 2 * p, light); pen.device(X + p, Y + p, X + 2 * p, Y + 11 * p, light);
  SIGN[sign].forEach((row, j) => { for (let i = 0; i < 7; i++) if (row[i] === 'x') pen.device(X + (3 + i) * p, Y + (3 + j) * p, X + (4 + i) * p, Y + (4 + j) * p, glyph); });
}

// ---------------------------------------------------------------------------------------------- the slot
/** Light, face and shade of the rim of each quality, and how many studs say the same without colour. */
const QUALITY: Readonly<Record<LookQuality, readonly [light: string, face: string, shade: string, studs: number]>> = {
  common: ['', '', '', 0], uncommon: [MOSSY[5]!, MOSSY[3]!, MOSSY[2]!, 1], rare: [SEA[5]!, SEA[2]!, SEA[1]!, 2], epic: [IRIS[3]!, IRIS[2]!, IRIS[1]!, 3], legendary: [BRASS[5]!, BRASS[3]!, BRASS[2]!, 4], quest: [CHALK[6]!, CHALK[4]!, CHALK[2]!, 0],
};
export interface LookMaterial { readonly rim: readonly [light: string, face: string, shade: string, deep: string]; readonly well: readonly [edge: string, ground: string, lit: string, glint: string] }
export const LOOK_MATERIALS: Readonly<Record<'plain' | 'spell' | 'grey', LookMaterial>> = {
  plain: { rim: [TIMBER[6]!, BRASS[2]!, BRASS[1]!, BRASS[0]!], well: [BASALT[0]!, BASALT[1]!, BASALT[2]!, BASALT[3]!] },
  spell: { rim: [NIGHT[5]!, NIGHT[3]!, NIGHT[2]!, NIGHT[1]!], well: [NIGHT[0]!, BASALT[1]!, NIGHT[1]!, NIGHT[2]!] },
  grey: { rim: [IRON[4]!, IRON[3]!, IRON[2]!, IRON[1]!], well: [IRON[0]!, IRON[1]!, IRON[2]!, IRON[2]!] },
};
/** The glass of an empty slot in a light window. */
const CALM_WELL: LookMaterial['well'] = [BASALT[2]!, BASALT[3]!, BASALT[4]!, ''];
export const LOOK_MARKS: Readonly<Record<'selected' | 'accept' | 'refuse', readonly [light: string, face: string, shade: string]>> = { selected: [BRASS[5]!, BRASS[4]!, BRASS[3]!], accept: [MOSSY[6]!, MOSSY[4]!, MOSSY[3]!], refuse: [BERRY[4]!, BERRY[3]!, BERRY[2]!] };
export const LOOK_SHADOW = 'rgba(16, 17, 30, 0.45)';
const SIDE = 5;
/** A slot of 28 x 31, or two and three times that size. */
const placeOf = (context: CanvasRenderingContext2D, r: UiRect): LookPlace => new LookPlace(context, r, Math.max(1, Math.floor(Math.min(r.width / 28, r.height / 31))));
const stuffOf = (slot: LookSlot): 'plain' | 'spell' | 'grey' => slot.grey || slot.locked ? 'grey' : slot.spell ? 'spell' : 'plain';

function face(pen: LookPen, slot: LookSlot): void {
  const { w, h } = pen, stuff = LOOK_MATERIALS[stuffOf(slot)], dull = slot.grey === true || slot.locked === true, quality = QUALITY[slot.quality];
  const own = dull || quality[1] === '' ? stuff.rim : [quality[0], quality[1], quality[2], stuff.rim[3]] as const;
  const mark = slot.mark === 'selected' || slot.mark === 'accept' || slot.mark === 'refuse' ? LOOK_MARKS[slot.mark] : null, rim = mark ?? own, hover = slot.mark === 'hover';
  const [edge, ground, lit, glint] = slot.calm && !slot.hasItem && !dull ? CALM_WELL : stuff.well, foot = h - 4, cut = [6, 4, 3, 2, 1, 1];
  pen.plate(1, 5, w - 1, h, [0], LOOK_SHADOW, [6, 4, 2, 1]);
  if (mark || hover) { pen.plate(-2, -2, w + 2, foot + 2, [7, 5, 4, 3, 2, 1, 1], INK); pen.plate(-1, -1, w + 1, foot + 1, cut, mark ? mark[0] : CREAM); }
  pen.plate(0, 0, w, foot, cut, INK);
  pen.plate(1, 1, w - 1, foot - 1, [5, 4, 2, 1, 1], rim[1]); pen.plate(1, 1, w - 2, foot - 2, [5, 4, 2, 1, 1], rim[0]); pen.plate(2, 2, w - 2, foot - 2, [5, 3, 2, 1, 1], rim[1]);
  pen.box(w - 3, 14, w - 1, foot - 5, rim[2]); pen.box(6, foot - 3, w - 6, foot - 1, rim[2]); pen.box(w - 16, 1, w - 6, 2, rim[1]);
  pen.plate(4, 4, w - 4, foot - 4, [3, 2, 1], INK);
  pen.plate(5, 5, w - 5, foot - 5, [2, 1], ground); pen.box(8, 5, w - 8, 7, edge); pen.box(5, 8, 7, foot - 8, edge);
  pen.plate(11, 13, w - 11, foot - 9, [5, 3, 2, 1, 1], lit);
  // the glint of a glass, upper left, as on the map
  if (glint) for (let step = 0; step < 6; step++) pen.box(8 + (5 - step), 8 + step, 10 + (5 - step), 9 + step, glint);
  const p = pen.p;
  if (quality[3] && !dull) {
    // one to four studs say the quality without its colour
    const wide = quality[3] * 5 - 1, left = pen.x(w / 2) - Math.round(wide * p / 2), top = pen.y(h - 10);
    for (let index = 0; index < quality[3]; index++) { const X = left + index * 5 * p; pen.device(X - p, top, X + 5 * p, top + 4 * p, INK); pen.device(X, top - p, X + 4 * p, top + 5 * p, INK); pen.device(X, top, X + 4 * p, top + 4 * p, quality[1]); pen.device(X, top, X + 2 * p, top + 2 * p, quality[0]); }
  } else if (slot.quality === 'quest' && !slot.grey) { const X = pen.x(w / 2) - 2 * p, Y = pen.y(h - 15); pen.device(X - p, Y - p, X + 5 * p, Y + 12 * p, INK); pen.device(X + p, Y, X + 3 * p, Y + 7 * p, BRASS[4]!); pen.device(X + p, Y + 8 * p, X + 3 * p, Y + 10 * p, BRASS[4]!); }
}
/** Everything below the item. */
export function paintLookSlotFace(context: CanvasRenderingContext2D, r: UiRect, slot: LookSlot): void {
  const calm = slot.calm && !slot.hasItem ? 'c' : '';
  placeOf(context, r).draw(`face${stuffOf(slot)}${slot.quality}${slot.mark ?? ''}${calm}`, pen => face(pen, slot));
}

const BOTTOM = 9;
/** The time a thing still rests: a line that sinks through the glass, the shade below it, and the time left. */
function paintRest(place: LookPlace, rest: LookRest): void {
  // The same edges as the pen's: from the left or the top, or measured back from the right and the foot.
  const u = place.s * place.k / 2, p = Math.max(1, Math.round(u)), left = place.X + Math.round((SIDE + 1) * u), right = place.X + place.W - Math.round((SIDE + 1) * u);
  const top = place.Y + Math.round(SIDE * u) + p, bottom = place.Y + place.H - Math.round(BOTTOM * u), share = Math.min(1, Math.max(0, rest.fraction)), line = Math.round(bottom - (bottom - top) * share);
  place.fill(left, line, right, bottom, 'rgba(16, 17, 30, 0.72)'); place.fill(left, line, right, line + p, CREAM);
  if (rest.seconds === undefined) return;
  const words = slotRestText(rest.seconds);
  place.draw(`rest${words}${readSmoothLetters()}`, pen => pen.text(words, pen.x(pen.w / 2) - Math.round(pen.textWidth(words) / 2), pen.y(22), CREAM, { rim: INK }));
}
const STAR = ['...o...', '..olo..', 'ooolooo', 'ollllmo', '.ollmo.', '.olomo.', '.oo.oo.'], STAR_INKS: Readonly<Record<string, string>> = { o: BRASS[0]!, l: BRASS[4]!, m: BRASS[3]! };
const signOf = (slot: LookSlot): LookSign | null => slot.mark === 'accept' ? 'check' : slot.mark === 'refuse' ? 'cross' : slot.locked ? 'lock' : slot.lack === 'mana' ? 'drop' : slot.lack === 'tool' ? 'staff' : slot.readOnly ? 'out'
  : slot.wear !== null && slot.wear !== undefined && slot.wear <= .2 ? 'broken' : null;
/** The bar as whole letter pixels, so that a bar only becomes a new picture when it looks different. */
const barSteps = (place: LookPlace, share: number): number => { const u = place.s * place.k / 2, p = Math.max(1, Math.round(u)), wide = place.W - 2 * Math.round((SIDE + 3) * u) - 2 * p; return share <= 0 ? 0 : Math.max(1, Math.round(wide * Math.min(1, share) / p)); };
function over(pen: LookPen, slot: LookSlot, steps: number, sign: LookSign | null): void {
  const { w, h, p } = pen, stuff = LOOK_MATERIALS[stuffOf(slot)], foot = h - BOTTOM, bar = slot.wear ?? slot.fill; let lift = 0;
  if (bar !== null && bar !== undefined) {
    const level = slot.wear === null || slot.wear === undefined, ramp = level ? [SEA[1]!, SEA[3]!, SEA[6]!] : bar > .5 ? [MOSSY[2]!, MOSSY[4]!, MOSSY[6]!] : bar > .2 ? [BRASS[2]!, BRASS[4]!, BRASS[5]!] : [BERRY[1]!, BERRY[3]!, BERRY[4]!];
    const left = pen.x(SIDE + 3), right = pen.x(w - SIDE - 3), bottom = pen.y(foot) - p, top = bottom - 5 * p, wide = right - left - 2 * p, long = steps * p; lift = 7;
    pen.device(left, top, right, bottom, INK); pen.device(left + p, top + p, right - p, bottom - p, IRON[1]!);
    pen.device(left + p, top + p, left + p + long, bottom - p, ramp[1]!); pen.device(left + p, top + p, left + p + long, top + 2 * p, ramp[2]!); pen.device(left + p, bottom - 2 * p, left + p + long, bottom - p, ramp[0]!);
    // quarters, so that the length can be read; a vessel has a drop instead
    if (!level) for (const at of [.25, .5, .75]) pen.device(left + p + Math.round(wide * at / p) * p, top + p, left + 2 * p + Math.round(wide * at / p) * p, bottom - p, 'rgba(28, 13, 24, 0.55)');
    else { const X = left - p, Y = bottom - 9 * p; [[3, 1], [3, 1], [2, 3], [1, 5], [1, 5], [1, 5], [2, 3]].forEach(([x, n], j) => { pen.device(X + (x! - 1) * p, Y + j * p, X + (x! + n! + 1) * p, Y + (j + 1) * p, INK); }); [[3, 1], [2, 3], [2, 3], [2, 3]].forEach(([x, n], j) => pen.device(X + x! * p, Y + (j + 2) * p, X + (x! + n!) * p, Y + (j + 3) * p, SEA[6]!)); }
  }
  if (slot.count !== null && slot.count !== undefined) { const words = slotCountText(slot.count); pen.text(words, pen.x(w - 3) - pen.textWidth(words), pen.y(foot + 1) - pen.digits().cap - lift * p, slot.grey || slot.locked ? IRON[5]! : CREAM, { rim: INK }); }
  if (slot.stars) { const X = pen.x(w - SIDE - 1) - 7 * p, Y = pen.y(SIDE + 1); for (let n = 0; n < slot.stars; n++) STAR.forEach((row, j) => [...row].forEach((ink, i) => { if (ink !== '.') pen.device(X + i * p, Y + (j + n * 6) * p, X + (i + 1) * p, Y + (j + 1 + n * 6) * p, STAR_INKS[ink]!); })); }
  if (slot.key) {
    // a seal in the middle of the upper rim
    const wide = pen.textWidth(slot.key), { z, cap } = pen.digits(), chosen = slot.mark === 'selected', ink = wide - z;
    const middle = pen.x(w / 2), left = middle - Math.floor((ink + 6 * p) / 2), right = left + ink + 6 * p, top = pen.y(0) - 4 * p, bottom = top + cap + 4 * p, [light, face] = chosen ? [BRASS[5]!, BRASS[4]!] : [stuff.rim[1], BASALT[1]!];
    pen.device(left - p, top + 2 * p, right + p, bottom - 2 * p, INK); pen.device(left + p, top, right - p, bottom, INK); pen.device(left, top + p, right, bottom - p, INK); pen.device(left + p, top + p, right - p, bottom - p, light); pen.device(left, top + 2 * p, right, bottom - 2 * p, light); pen.device(left + p, top + 2 * p, right - p, bottom - 2 * p, face);
    pen.text(slot.key, middle - Math.floor(ink / 2), top + 2 * p, chosen ? INK : CREAM);
  }
  if (sign === 'lock' && !slot.hasItem) badge(pen, sign, pen.x(w / 2) - Math.floor(6.5 * p), pen.y((foot + SIDE) / 2) - 6 * p); else if (sign) badge(pen, sign, pen.x(w) - 12 * p, pen.y(0) - p);
}
/** Everything above the item: washes, rest, wear, count, stars, key and signs. */
export function paintLookSlotOver(context: CanvasRenderingContext2D, r: UiRect, slot: LookSlot): void {
  const sign = signOf(slot), bar = slot.wear ?? slot.fill ?? null, wet = slot.lack === 'mana' && slot.hasItem, rest = slot.hasItem ? slot.rest : null;
  const plain = sign === null && bar === null && slot.count == null && !slot.stars && !slot.key; if (plain && !wet && !rest) return;
  const place = placeOf(context, r);
  if (wet) place.draw('wet', pen => pen.device(pen.x(SIDE + 1), pen.y(SIDE) + pen.p, pen.x(pen.w - SIDE - 1), pen.y(pen.h - BOTTOM), 'rgba(27, 38, 80, 0.62)'));
  if (rest) paintRest(place, rest);
  if (plain) return;
  const steps = bar === null ? 0 : barSteps(place, bar), ramp = bar === null ? '' : slot.wear == null ? 'l' : bar > .5 ? 'g' : bar > .2 ? 'w' : 'b';
  const key = `over${slot.count ?? ''}/${slot.key ?? ''}/${slot.key ? stuffOf(slot) : slot.grey || slot.locked ? 'grey' : ''}/${slot.key && slot.mark === 'selected' ? 's' : ''}/${slot.stars ?? 0}/${ramp}${steps}/${sign ?? ''}${sign === 'lock' && !slot.hasItem ? 'm' : ''}/${readSmoothLetters()}`;
  place.draw(key, pen => over(pen, slot, steps, sign));
}
/** A ring of its own round a slot that is painted already: green for what fits a machine, red for a refused drop. */
export function paintLookRing(context: CanvasRenderingContext2D, r: UiRect, kind: 'accept' | 'refuse', sign: LookSign | null = null): void {
  placeOf(context, r).draw(`ring${kind}${sign ?? ''}`, pen => {
    const { w, h, p } = pen, foot = h - 4, [light, face] = LOOK_MARKS[kind];
    for (const [out, ink] of [[1, INK], [0, face], [-1, light]] as const) { const at = -out - 1, cut = 5; pen.box(cut, at, w - cut, at + 1, ink); pen.box(cut, foot - at - 1, w - cut, foot - at, ink); pen.box(at, cut, at + 1, foot - cut, ink); pen.box(w - at - 1, cut, w - at, foot - cut, ink);
      for (let step = 0; step < 5; step++) { const x = at + 4 - step, y = at + step; pen.box(x, y, x + 2, y + 1, ink); pen.box(w - x - 2, y, w - x, y + 1, ink); pen.box(x, foot - y - 1, x + 2, foot - y, ink); pen.box(w - x - 2, foot - y - 1, w - x, foot - y, ink); } }
    if (sign) badge(pen, sign, pen.x(w) - 12 * p, pen.y(0) - p);
  });
}
/** A sign alone, in the upper left corner: on a stack under a finger, which hides the slot's own. */
export function paintLookSign(context: CanvasRenderingContext2D, r: UiRect, sign: LookSign): void { placeOf(context, r).draw(`sign${sign}`, pen => badge(pen, sign, pen.x(0) - pen.p, pen.y(0) - pen.p)); }
/** A wash over the glass of a slot. */
export function paintLookWash(context: CanvasRenderingContext2D, r: UiRect, ink: string): void {
  placeOf(context, r).draw(`wash${ink}`, pen => pen.plate(5, 5, pen.w - 5, pen.h - BOTTOM, [2, 1], ink));
}
/** Where a silhouette is put into the ink of the glass. */
export const LOOK_SILHOUETTE = Object.freeze({ ink: BASALT[4]!, alpha: .8 });
/** The same on calm glass. */
export const LOOK_CALM_SILHOUETTE = Object.freeze({ ink: BASALT[2]!, alpha: .7 });
/** How far a slot may paint outside its box: the ring of a mark, and the seal of its key above it. Logical pixels. */
export const LOOK_SPILL = Object.freeze({ side: 1, seal: 4 });

/** What joins the slots of the bar: links in the metal of the rims, one picture for a whole row. */
export function paintLookBar(context: CanvasRenderingContext2D, slots: readonly UiRect[]): void {
  for (let from = 0; from < slots.length;) {
    let to = from; while (to + 1 < slots.length && slots[to + 1]!.y === slots[from]!.y) to++;
    const first = slots[from]!, last = slots[to]!, row = slots.slice(from, to + 1); from = to + 1; if (row.length < 2) continue;
    const area = { x: first.x, y: first.y + 8, width: last.x + last.width - first.x, height: 12 };
    new LookPlace(context, area).draw(`links${row.map(slot => `${slot.x - first.x}+${slot.width}`).join()}`, pen => {
      for (let index = 0; index + 1 < row.length; index++) { const left = (row[index]!.x + row[index]!.width - first.x) * 2 - 3, right = (row[index + 1]!.x - first.x) * 2 + 3;
        for (const y of [0, 16]) { pen.box(left, y, right, y + 8, INK); pen.box(left, y + 1, right, y + 7, BRASS[2]!); pen.box(left, y + 1, right, y + 3, TIMBER[6]!); pen.box(left, y + 5, right, y + 7, BRASS[1]!); } }
    });
  }
}
