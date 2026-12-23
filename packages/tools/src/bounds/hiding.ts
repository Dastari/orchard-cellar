/** Footprint and height: the ground a thing blocks, and what its picture covers behind it (wiki: Art/Art Bible/Where You Stand). */
import { FOOT_AREA, OBJECT_BOUNDS, type FootBox, type ObjectBounds } from '@orchard/sim';
import { framesForAsset } from '../assets/pixels.js';
import { drawnFoot, type FramePixels, type SpritePixels } from './pixels.js';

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
/** The place behind a drawing where it covers most of a player. Being hidden there is right: the game shows whoever it covers. */
export function hidingPlace(frames: readonly FramePixels[], bounds: Pick<ObjectBounds, 'feet' | 'line'>): Hiding {
  const count = covered(frames);
  let best: Hiding = { share: 0, at: [0, 0] };
  const reach = Math.max(...frames.map(frame => Math.max(frame.anchor[0], frame.width / frame.density - frame.anchor[0]))), high = Math.max(...frames.map(frame => frame.anchor[1]));
  for (let y = bounds.line - 1; y > -high; y -= 1) for (let x = -Math.ceil(reach); x <= reach; x += 1) {
    if (blocks(bounds.feet, x, y)) continue;
    const hidden = share(count, x, y);
    if (hidden > best.share) best = { share: hidden, at: [x, y] };
  }
  return best;
}
export function everyFrame(pictures: SpritePixels, asset: string): readonly FramePixels[] {
  const source = pictures.source(asset);
  return source === null ? [] : Object.entries(framesForAsset(source)).flatMap(([animation, frames]) => frames.flatMap((_, frame) => pictures.frame({ asset, animation, frame }) ?? []));
}
/** How far the back edge of a footprint may lie from where the height puts it. */
const DEPTH_PIXELS = 4;
/** The top of a drawing over the ground it stands on. With several boxes that each state a height, only above that box. */
function drawnTop(frames: readonly FramePixels[], columns: FootBox | null): number {
  if (columns === null) return Math.min(...frames.flatMap(frame => drawnFoot(frame)?.body.top ?? []));
  const count = covered(frames), [left, , right] = columns;
  for (let y = -Math.max(...frames.map(frame => frame.anchor[1])); y < 0; y += 0.5) if (count([left, y, right, y + 0.5]) > 0) return y;
  return 0;
}
export interface BackEdge { readonly height: number; /** Where the feet end now, and where the height puts that edge. */ readonly stated: number; readonly real: number; readonly from: number; readonly to: number }
/** A thing stands on its footprint and rises by its height, so its top is drawn `height` above the back edge of the
 * footprint. Too thin a footprint lets people walk into the back of it; too deep a one is a wall on open ground. */
export function backEdges({ height, feet }: Pick<ObjectBounds, 'feet' | 'height'>, frames: readonly FramePixels[]): readonly BackEdge[] {
  if (height === undefined) return [];
  const edge = (each: number, boxes: readonly FootBox[], columns: FootBox | null): BackEdge => ({
    height: each, stated: Math.min(...boxes.map(box => box[1])), real: Math.round(drawnTop(frames, columns) + each), from: Math.min(...boxes.map(box => box[0])), to: Math.max(...boxes.map(box => box[2])),
  });
  return typeof height === 'number' ? [edge(height, feet, null)] : height.map((each, index) => edge(each, [feet[index]!], feet[index]!));
}
export function depthProblem(bounds: Pick<ObjectBounds, 'feet' | 'height'>, frames: readonly FramePixels[]): string | null {
  const { height, feet } = bounds;
  if (height === undefined) return 'covers a whole player, but states no `height`';
  if (typeof height !== 'number' && height.length !== feet.length) return `states ${height.length} heights for ${feet.length} boxes`;
  for (const { height: high, stated, real } of backEdges(bounds, frames)) {
    if (high <= 0) return 'has no height; leave it out for flat things';
    const off = stated - real;
    if (Math.abs(off) > DEPTH_PIXELS) return `blocks ${Math.abs(off)} px too ${off > 0 ? 'little' : 'much'} ground at its back: it is ${high} high, so its back edge stands at ${real}, not at ${stated}`;
  }
  return null;
}
/** Everything that covers a whole player or states a height, and where its footprint does not go with it. */
export function depthProblems(pictures: SpritePixels): ReadonlyMap<string, string> {
  return new Map(Object.entries(OBJECT_BOUNDS).flatMap(([name, bounds]) => {
    if (bounds.flat === true) return [];
    const frames = everyFrame(pictures, name);
    if (frames.length === 0 || bounds.height === undefined && hidingPlace(frames, bounds).share < HIDDEN_SHARE) return [];
    const problem = depthProblem(bounds, frames);
    return problem === null ? [] : [[name, problem] as const];
  }));
}
