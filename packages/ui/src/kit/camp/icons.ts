import { any, box, but, disc, oval, seg, shape, type Mask } from './shapes.js';

/** Symbols of the camp's screens, 20 by 20, one ink. The colour comes from where they stand. */
const teeth = (cx: number, cy: number, inner: number, outer: number, n: number, width: number): Mask => (x, y) => {
  const X = x + .5 - cx, Y = y + .5 - cy, r = Math.hypot(X, Y);
  if (r <= inner) return true;
  if (r > outer) return false;
  const a = Math.atan2(Y, X) / (Math.PI * 2) * n;
  return Math.abs(a - Math.round(a)) < width / 2;
};
const right: Mask = any(but(disc(9, 11, 7.6), disc(9, 11, 5), shape([9, 11], [9, -2], [22, -2], [22, 11])), shape([9, 0], [16.4, 4.8], [9, 9.6]));
const tray: Mask = any(box(3, 13, 4, 17), box(15, 13, 16, 17), box(3, 16, 16, 17));
const MASKS = {
  gear: but(teeth(10, 10, 6.6, 9, 8, .52), disc(10, 10, 2.7)),
  check: any(seg(4, 10.5, 8, 14.5, 1.6), seg(8, 14.5, 16, 5.5, 1.6)),
  cross: any(seg(5, 5, 15, 15, 1.7), seg(15, 5, 5, 15, 1.7)),
  box: any(but(box(2, 8, 17, 17), box(4, 10, 15, 10), box(8, 12, 11, 13)), but(shape([4, 7], [7, 2], [13, 2], [16, 7]), box(7, 5, 12, 5))),
  hourglass: any(box(4, 2, 15, 3), box(4, 16, 15, 17), shape([5.5, 4], [14.5, 4], [11, 9.8], [14.5, 16], [5.5, 16], [9, 9.8])),
  play: shape([5.5, 3], [16.5, 10], [5.5, 17]),
  plus: any(box(4, 8, 15, 11), box(8, 4, 11, 15)),
  load: any(box(8, 2, 11, 7), shape([4.4, 7], [15.6, 7], [10, 13.4]), tray),
  left: any(shape([3, 10], [10, 3.4], [10, 16.6]), box(10, 8, 16, 11)),
  turn: any(but(disc(10, 10, 7.8), disc(10, 10, 5.2), shape([10, 10], [22, -2], [22, 9])), shape([11.6, 7.6], [18.6, 7.6], [17.6, .8]), disc(10, 10, 2.2)),
  clock: but(disc(10, 10, 7.8), any(box(9, 5, 10, 10), box(9, 10, 13, 11))),
  pencil: any(shape([4, 12.4], [12.4, 4], [16, 7.6], [7.6, 16]), shape([3.4, 13.6], [6.4, 16.6], [2.4, 17.6]), shape([13.4, 3], [15, 1.6], [18.4, 5], [17, 6.6])),
  bin: any(box(3, 4, 16, 5), box(7, 2, 12, 3), but(shape([4, 7], [16, 7], [15, 18], [5, 18]), box(7, 9, 7, 15), box(10, 9, 10, 15), box(13, 9, 13, 15))),
  door: any(but(box(2, 2, 11, 17), box(4, 4, 11, 15)), box(8, 9, 14, 10), shape([13, 5.4], [18.6, 10], [13, 14.6])),
  pin: but(any(disc(10, 7.6, 5.8), shape([4.8, 10], [15.2, 10], [10, 18.4])), disc(10, 7.6, 2.3)),
  more: any(disc(3.6, 10, 2.1), disc(10, 10, 2.1), disc(16.4, 10, 2.1)),
  dice: but(shape([3, 5], [5, 3], [15, 3], [17, 5], [17, 15], [15, 17], [5, 17], [3, 15]), disc(6.8, 6.8, 1.5), disc(13.2, 13.2, 1.5), disc(13.2, 6.8, 1.5), disc(6.8, 13.2, 1.5), disc(10, 10, 1.4)),
  spinRight: right,
  spinLeft: (x: number, y: number) => right(19 - x, y),
  chevronLeft: shape([12.6, 2.6], [15, 5], [10, 10], [15, 15], [12.6, 17.4], [5.2, 10]),
  chevronRight: shape([7.4, 2.6], [5, 5], [10, 10], [5, 15], [7.4, 17.4], [14.8, 10]),
  person: any(disc(10, 6, 4), shape([3, 18], [4, 13], [7, 11], [13, 11], [16, 13], [17, 18])),
  hair: any(but(disc(10, 9, 7.6), oval(10.6, 11.8, 5, 5), box(0, 14, 19, 19)), box(2, 9, 4, 16), box(15, 9, 17, 16)),
  shirt: shape([7, 3], [13, 3], [18.4, 6.4], [16.4, 10.4], [14.4, 9.4], [14.4, 17], [5.6, 17], [5.6, 9.4], [3.6, 10.4], [1.6, 6.4]),
  face: but(disc(10, 10, 8), disc(7, 8, 1.6), disc(13, 8, 1.6), but(disc(10, 10, 5.4), disc(10, 10, 3.7), box(0, 0, 19, 11))),
  heart: any(disc(6.6, 7.4, 4.3), disc(13.4, 7.4, 4.3), shape([2.8, 9.4], [17.2, 9.4], [10, 17.6])),
  bolt: shape([11.6, 1], [4, 11.4], [9, 11.4], [7.2, 19], [16, 8], [10.8, 8]),
  apple: but(any(disc(6.6, 11.8, 5), disc(12.4, 11.8, 5), oval(9.5, 13.4, 6.2, 5.2), seg(9.5, 9, 10.2, 3, .9), oval(14, 4, 3.2, 1.9)), disc(9.5, 5.6, 1.7), disc(9.5, 19.6, 1.4), seg(3.6, 11.4, 5, 9, .7)),
  barn: but(shape([1.4, 9], [4, 4.4], [10, 1.6], [16, 4.4], [18.6, 9], [17, 9], [17, 18], [3, 18], [3, 9]), but(box(7, 11, 12, 17), seg(7, 11, 13, 18, .6), seg(13, 11, 7, 18, .6)), box(9, 6, 10, 7)),
} satisfies Readonly<Record<string, Mask>>;
export type CampIcon = keyof typeof MASKS;
export const CAMP_ICONS = Object.keys(MASKS) as readonly CampIcon[];
export const campIconMask = (name: CampIcon): Mask => MASKS[name];
