/** Where a drawing hides a player who stands behind it (wiki: Art/Art Bible/Where You Stand). */
import { FOOT_AREA, OBJECT_BOUNDS, type FootBox, type ObjectBounds } from '@orchard/sim';
import { framesForAsset } from '../assets/pixels.js';
import type { FramePixels, SpritePixels } from './pixels.js';

/** What a player shows of themself, from their own foot line: head to shoes, without the loose hair at the sides. */
const BODY: FootBox = [-5, -28, 5, -7];
/** Covered up to here, one still sees that somebody is there. */
export const HIDDEN_SHARE = 0.85;

export interface Hiding { /** The largest share of a player that disappears. */ readonly share: number; /** Foot line of the player there. */ readonly at: readonly [x: number, y: number] }

/** Solid pixels of every frame together, as native pixels from the anchor. */
function covered(frames: readonly FramePixels[]) {
  const sums = frames.map(frame => {
    const { width, height, density, anchor, rgba } = frame, sum = new Uint32Array((width + 1) * (height + 1));
    for (let y = 0; y < height; y += 1) for (let x = 0, row = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3]! >= 200) row += 1;
      sum[(y + 1) * (width + 1) + x + 1] = sum[y * (width + 1) + x + 1]! + row;
    }
    const count = ([left, top, right, bottom]: FootBox): number => {
      const x = (value: number) => Math.max(0, Math.min(width, Math.round((value + anchor[0]) * density)));
      const y = (value: number) => Math.max(0, Math.min(height, Math.round((value + anchor[1]) * density)));
      const [l, t, r, b] = [x(left), y(top), x(right), y(bottom)], at = (px: number, py: number) => sum[py * (width + 1) + px]!;
      return (at(r, b) - at(l, b) - at(r, t) + at(l, t)) / (density * density);
    };
    return count;
  });
  return (box: FootBox) => Math.max(...sums.map(count => count(box)));
}
const blocks = (feet: readonly FootBox[], x: number, y: number) => feet.some(([left, top, right, bottom]) => (
  x + FOOT_AREA[2] > left && x + FOOT_AREA[0] < right && y + FOOT_AREA[3] > top && y + FOOT_AREA[1] < bottom));

const share = (count: (box: FootBox) => number, x: number, y: number): number => (
  count([x + BODY[0], y + BODY[1], x + BODY[2], y + BODY[3]]) / ((BODY[2] - BODY[0]) * (BODY[3] - BODY[1])));
/** How much of a player with their foot line at `x`, `y` a drawing covers. */
export const coveredShare = (frames: readonly FramePixels[], x: number, y: number): number => share(covered(frames), x, y);
/** The place where a drawing covers most of a player and does not say that this part of it is above people's heads (`under`). */
export function hidingPlace(frames: readonly FramePixels[], bounds: Pick<ObjectBounds, 'feet' | 'line' | 'under'>): Hiding {
  const count = covered(frames), middle = (BODY[1] + BODY[3]) / 2, { under } = bounds;
  let best: Hiding = { share: 0, at: [0, 0] };
  const reach = Math.max(...frames.map(frame => Math.max(frame.anchor[0], frame.width / frame.density - frame.anchor[0]))), high = Math.max(...frames.map(frame => frame.anchor[1]));
  for (let y = bounds.line - 1; y > -high; y -= 1) for (let x = -Math.ceil(reach); x <= reach; x += 1) {
    if (under !== undefined && x >= under[0] && x <= under[2] && y + middle >= under[1] && y + middle <= under[3] || blocks(bounds.feet, x, y)) continue;
    const hidden = share(count, x, y);
    if (hidden > best.share) best = { share: hidden, at: [x, y] };
  }
  return best;
}
export function everyFrame(pictures: SpritePixels, asset: string): readonly FramePixels[] {
  const source = pictures.source(asset);
  return source === null ? [] : Object.entries(framesForAsset(source)).flatMap(([animation, frames]) => frames.flatMap((_, frame) => pictures.frame({ asset, animation, frame }) ?? []));
}
/** Every drawing with a foot area that covers a whole player with a part that is not stated. */
export function hidingThings(pictures: SpritePixels): ReadonlyMap<string, Hiding> {
  return new Map(Object.entries(OBJECT_BOUNDS).flatMap(([name, bounds]) => {
    const frames = everyFrame(pictures, name), place = frames.length === 0 || bounds.flat === true ? null : hidingPlace(frames, bounds);
    return place !== null && place.share >= HIDDEN_SHARE ? [[name, place] as const] : [];
  }));
}
