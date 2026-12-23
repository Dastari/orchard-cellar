/** What a foot area must meet whatever the drawing looks like. `content:validate` and the page of a thing in Studio ask the same rules. */
import { FOOT_AREA, type FootBox, type ObjectBounds } from './object-bounds.js';

/** A player's box, from their own foot line: 8 wide, 12 to 6 above it. */
export const FOOT_HALF = FOOT_AREA[2], FOOT_HEAD = -FOOT_AREA[1], FOOT_SOLE = -FOOT_AREA[3];
/** How far a foot area may differ from the drawing before it reads as an invisible wall or as a hole. */
export const FOOT_FIT_PIXELS = 4;
type Side = 'north' | 'east' | 'south' | 'west';
export type ObjectBoundsFault =
  | { readonly kind: 'line' } | { readonly kind: 'feet' } | { readonly kind: 'empty'; readonly box: FootBox }
  /** Somebody north of the box is drawn in front of the thing: its top may be at most `most`. */
  | { readonly kind: 'north'; readonly box: FootBox; readonly most: number }
  /** Somebody south of the box is drawn behind the thing: its bottom must be at least `least`. */
  | { readonly kind: 'south'; readonly box: FootBox; readonly least: number }
  /** A part above people: it has no size, it hangs lower than `most`, or the ground below it is blocked. */
  | { readonly kind: 'above-empty'; readonly box: FootBox } | { readonly kind: 'above-blocked'; readonly box: FootBox } | { readonly kind: 'above-low'; readonly box: FootBox; readonly most: number }
  /** Somebody who uses the thing from this side stops so many pixels short of it. */
  | { readonly kind: 'use'; readonly side: Side; readonly from: number; readonly to: number; readonly short: number };

export function objectBoundsFaults(bounds: ObjectBounds): readonly ObjectBoundsFault[] {
  const faults: ObjectBoundsFault[] = [];
  if (!Number.isInteger(bounds.line)) faults.push({ kind: 'line' });
  if (bounds.feet.length === 0) faults.push({ kind: 'feet' });
  for (const box of bounds.feet) {
    const [left, top, right, bottom] = box;
    if (left >= right || top >= bottom) { faults.push({ kind: 'empty', box }); continue; }
    if (bounds.flat === true) continue;
    // North of the box a player's foot line is at most top + FOOT_SOLE; south of it at least bottom + FOOT_HEAD.
    if (top + FOOT_SOLE >= bounds.line) faults.push({ kind: 'north', box, most: bounds.line - FOOT_SOLE - 1 });
    if (bottom + FOOT_HEAD < bounds.line) faults.push({ kind: 'south', box, least: bounds.line - FOOT_HEAD });
  }
  for (const box of bounds.under ?? []) {
    const [left, top, right, bottom] = box;
    if (left >= right || top >= bottom) faults.push({ kind: 'above-empty', box });
    else if (bottom > bounds.line - FOOT_HEAD) faults.push({ kind: 'above-low', box, most: bounds.line - FOOT_HEAD });
    else if (bounds.feet.some(foot => foot[0] < right - FOOT_HALF && foot[2] > left + FOOT_HALF)) faults.push({ kind: 'above-blocked', box });
  }
  for (const [side, from, to] of bounds.use ?? []) { const short = useReach(bounds.feet, side, from, to); if (short > FOOT_FIT_PIXELS) faults.push({ kind: 'use', side, from, to, short }); }
  return faults;
}
/** The farthest a player is kept from the side they use, compared with the nearest box they could stand against. */
function useReach(feet: readonly FootBox[], side: Side, from: number, to: number): number {
  const vertical = side === 'north' || side === 'south', sign = side === 'south' || side === 'east' ? 1 : -1, stops: number[] = [];
  const half = vertical ? FOOT_HALF : (FOOT_HEAD - FOOT_SOLE) / 2;
  for (let at = from; at <= to; at += 1) {
    const met = feet.filter(([left, top, right, bottom]) => (vertical ? at + half > left && at - half < right : at + half > top && at - half < bottom));
    if (met.length === 0) continue;
    stops.push(Math.max(...met.map(([left, top, right, bottom]) => sign * (side === 'south' ? bottom : side === 'north' ? top : side === 'east' ? right : left))));
  }
  return stops.length === 0 ? Infinity : Math.max(...stops) - Math.min(...stops);
}
