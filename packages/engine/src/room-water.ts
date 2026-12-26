import { roomSluiceWater, type RoomBox, type RoomPlan, type RoomSluice } from '@orchard/sim/room-plan';
import { atlasFrames, type LoadedAsset } from '@orchard/ui';
import { artSlot } from './lazy-art.js';
import { drawAuthoredOverworldObject } from './overworld-art.js';
import type { RoomThingsFrame } from './room-things.js';
import { floodPicture } from './room-water-paint.js';
import { markCanvasRevision } from './webgl/hooks.js';

/**
 * What moves about water in planned rooms: glints on it, the ways that a wheel floods, and the bars of its grates. It is drawn over the painted
 * floor, so nothing is painted again when somebody turns a wheel; the water comes and goes in a moment that one can follow.
 */
const RISE_MS = 1_100, AWAY_MS = 600, DENSITY = 2, BAR = 'prop_drain_bar', BAR_STEP = 7;
interface Turn { to: boolean; since: number; drawn: number }
const turns = new WeakMap<RoomPlan, Map<string, Turn>>(), pictures = new WeakMap<RoomPlan, Map<string, HTMLCanvasElement | null>>();

/** How far a wheel's work is done, 0 at rest and 1 turned. Nobody sees it move who was not there. */
export function sluiceShare(plan: RoomPlan, wheel: string, turned: boolean, now: number): number {
  let known = turns.get(plan);
  if (known === undefined) turns.set(plan, known = new Map());
  const before = known.get(wheel);
  if (before === undefined || now - before.drawn > AWAY_MS) { known.set(wheel, { to: turned, since: now - RISE_MS, drawn: now }); return turned ? 1 : 0; }
  const done = Math.min(1, Math.max(0, (now - before.since) / RISE_MS));
  before.drawn = now;
  if (before.to !== turned) { before.to = turned; before.since = now - (1 - done) * RISE_MS; return turned ? 1 - done : done; }
  return turned ? done : 1 - done;
}
/** Where each bar of a grate stands, by its foot. */
export function grateBars([left, top, right, bottom]: RoomBox): readonly (readonly [x: number, foot: number])[] {
  const long = Math.max(right - left, bottom - top), count = Math.max(1, Math.floor(long / BAR_STEP)), down = bottom - top > right - left;
  return Array.from({ length: count }, (_, at) => { const along = (at + .5) * long / count; return down ? [(left + right) / 2, Math.round(top + along)] : [Math.round(left + along), (top + bottom) / 2]; });
}
function flooded(plan: RoomPlan, box: RoomBox): HTMLCanvasElement | null {
  let known = pictures.get(plan);
  if (known === undefined) pictures.set(plan, known = new Map());
  const key = box.join(), before = known.get(key);
  if (before !== undefined) return before;
  const { width, height, pixels } = floodPicture(plan, box), canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) { known.set(key, null); return null; }
  const image = context.createImageData(width, height);
  pixels.forEach((colour, at) => { image.data[at * 4] = colour >>> 16 & 255; image.data[at * 4 + 1] = colour >>> 8 & 255; image.data[at * 4 + 2] = colour & 255; image.data[at * 4 + 3] = colour >>> 24; });
  context.putImageData(image, 0, 0); markCanvasRevision(canvas); known.set(key, canvas);
  return canvas;
}
const LIFT = 34;
function barFrame(asset: LoadedAsset, up: boolean): string { return up && atlasFrames(asset.metadata, 'on').length > 0 ? 'on' : 'base'; }

/** Two glints for a square of water this wide; how long one shines, and how far a brook carries it meanwhile. */
const GLINT_SQUARE = 40, GLINT_MS = 2_600, GLINT_WAY = 22;
/** A repeatable number from 0 to 1. */
const roll = (seed: number): number => { const value = Math.sin(seed * 127.1 + 11.7) * 43_758.5453; return value - Math.floor(value); };
export interface WaterGlint { readonly x: number; readonly y: number; readonly wide: number; readonly alpha: number }
/** The glints on the water within a part of the plan: they drift with a brook and stay on still water. */
export function waterGlints(plan: RoomPlan, now: number, visible: RoomThingsFrame['visible']): readonly WaterGlint[] {
  const over = (x: number, y: number, [left, top, right, bottom]: RoomBox) => x > left - 3 && x < right + 3 && y > top - 2 && y < bottom + 4;
  return (plan.waters ?? []).flatMap(({ look, bounds: [left, top, right, bottom] }, index) => {
    if (look === 'basin') return [];
    const down = bottom - top > right - left, runs = look === 'pool' ? 0 : GLINT_WAY, glints: WaterGlint[] = [];
    // Where the bed shows below the far edge there is no surface.
    const x0 = left + 4, x1 = right - 4, y0 = top + 10, y1 = bottom - 3;
    for (let row = Math.floor(Math.max(0, visible.top - y0) / GLINT_SQUARE); y0 + row * GLINT_SQUARE < Math.min(y1, visible.bottom); row++)
      for (let column = Math.floor(Math.max(0, visible.left - x0) / GLINT_SQUARE); x0 + column * GLINT_SQUARE < Math.min(x1, visible.right); column++) for (let twin = 0; twin < 2; twin++) {
        const own = index * 7_919 + row * 331 + column * 17 + twin, time = now / GLINT_MS + roll(own), turn = Math.floor(time), share = time - turn, seed = own * 13 + turn * 5.31;
        const x = x0 + column * GLINT_SQUARE + roll(seed) * GLINT_SQUARE + (down ? 0 : share * runs), y = y0 + row * GLINT_SQUARE + roll(seed + 1) * GLINT_SQUARE + (down ? share * runs : 0);
        if (x < x1 && y < y1 && !(plan.bridges ?? []).some(bridge => over(x, y, bridge))) glints.push({ x, y, wide: 1 + Math.floor(roll(seed + 2) * 3), alpha: Math.sin(share * Math.PI) * .5 });
      }
    return glints;
  });
}
export function enqueueRoomWater(plan: RoomPlan, turned: ReadonlySet<string>, { context, cameraX, cameraY, scale, now, visible, enqueue }: Pick<RoomThingsFrame, 'context' | 'cameraX' | 'cameraY' | 'scale' | 'now' | 'visible' | 'enqueue'>): void {
  const near = ([left, top, right, bottom]: RoomBox) => right > visible.left - 16 && left < visible.right + 16 && bottom > visible.top - 64 && top < visible.bottom + 64;
  const water = (sluice: RoomSluice, on: boolean, share: number, name: string) => roomSluiceWater(sluice, on).forEach((box, index) => {
    if (share <= 0 || !near(box)) return;
    const [left, top, right, bottom] = box;
    enqueue((left + right) / 2, top, { footY: top, elevationLayer: 0, depthPhase: 'entity', tie: `room-flood:${name}:${on ? 1 : 0}:${index}`, lies: true, draw: () => {
      const picture = flooded(plan, box), before = context.globalAlpha;
      if (picture === null) return;
      context.globalAlpha = before * share;
      context.drawImage(picture, Math.round((left - cameraX) * scale), Math.round((top - cameraY) * scale), picture.width / DENSITY * scale, picture.height / DENSITY * scale);
      context.globalAlpha = before;
    } }, bottom, 'flat');
  });
  waterGlints(plan, now, visible).forEach(({ x, y, wide, alpha }, index) => enqueue(x, y, { footY: y, elevationLayer: 0, depthPhase: 'entity', tie: `room-glint:${index}`, lies: true, draw: () => {
    const before = context.globalAlpha, fill = context.fillStyle, size = Math.max(1, Math.round(scale / 2));
    context.globalAlpha = before * alpha; context.fillStyle = '#d8f0ec';
    context.fillRect(Math.round((x - cameraX) * scale), Math.round((y - cameraY) * scale), size * 2 * wide, size);
    context.globalAlpha = before; context.fillStyle = fill;
  } }));
  for (const sluice of plan.sluices ?? []) {
    const share = sluiceShare(plan, sluice.wheel, turned.has(sluice.wheel), now);
    water(sluice, true, share, sluice.wheel); water(sluice, false, 1 - share, sluice.wheel);
    (sluice.grates ?? []).forEach((box, index) => {
      if (!near(box)) return;
      const asset = artSlot(BAR).loaded;
      if (asset === undefined) return;
      grateBars(box).forEach(([x, foot], bar) => enqueue(x, foot, { footY: foot, elevationLayer: 0, depthPhase: 'entity', tie: `room-thing:grate:${sluice.wheel}:${index}:${bar}`,
        // The bars go up into the vault; what is left of them there is a picture of its own.
        draw: () => drawAuthoredOverworldObject(context, asset, barFrame(asset, share > .85), 0, x, foot - (share > .85 ? 0 : Math.round(share * LIFT)), cameraX, cameraY, scale) }));
    });
  }
}
