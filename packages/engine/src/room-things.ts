import { objectBounds, type ArtStyle, type ContentRegistry } from '@orchard/sim';
import { roomAt, roomWallAbove, type RoomPlan, type RoomThing } from '@orchard/sim/room-plan';
import { lookAround, sightAlong, sightWall, type SightGround } from '@orchard/sim/sight-field';
import { atlasFrames, type LoadedAsset } from '@orchard/ui';
import { roomLight } from './art-styles.js';
import { dressedArt, silhouette, type Bend } from './dressed-art.js';
import { artSlot } from './lazy-art.js';
import { LIGHT_FIELD_TEXEL, lightField } from './light-field.js';
import type { PointLight, RgbColor } from './lighting.js';
import { drawAuthoredOverworldObject } from './overworld-art.js';
import { coveredShare, coverOpacity } from './person-cover.js';
import type { WorldDepthItem } from './renderer.js';
import { FITTING_SHADOW, fittingPaint } from './room-fitting-paint.js';
import { roomMotes } from './room-dust.js';
import { nearFittings } from './room-fittings.js';
import { insidePicture } from './window-lights.js';

/** Everything that stands and hangs in planned rooms (wiki: Roadmap/Mage Tower). It belongs to the plan; no row is stored for it. */
interface Placed {
  readonly thing: RoomThing; readonly asset: string; readonly style: ArtStyle;
  readonly x: number; readonly y: number; readonly foot: number; readonly up: number; readonly bend: Bend | undefined;
  /** How far the wall goes on above the point it hangs from; none for what stands. */
  readonly wall: number | undefined;
  readonly lies: boolean;
  /** Two of a kind do not move in step. */
  readonly phase: number;
}
const plans = new WeakMap<RoomPlan, { readonly registry: ContentRegistry; readonly things: readonly Placed[] }>();
/** Pieces that hang on a wall carry this tag; they are drawn where the wall above `at` meets the floor. */
const HANGS = 'wall_mounted';
function placedThings(registry: ContentRegistry, plan: RoomPlan): readonly Placed[] {
  const known = plans.get(plan);
  if (known?.registry === registry) return known.things;
  const things = (plan.things ?? []).flatMap((thing, index): readonly Placed[] => {
    const components = registry.objects.get(thing.object)?.components, sprite = components?.sprite, [x, y] = thing.at;
    if (sprite === undefined) return [];
    const wall = components?.identity?.tags.includes(HANGS) === true ? roomWallAbove(plan, x, y) : null, circle = wall?.shape.length === 3 ? wall.shape : undefined;
    const foot = wall === null ? y : circle === undefined ? wall.foot : Math.ceil(circle[1] - Math.sqrt(Math.max(0, circle[2] ** 2 - (x - circle[0]) ** 2)) - .5);
    const up = thing.up ?? 0, reach = Math.asin(Math.min(1, Math.abs(circle === undefined ? 0 : x - circle[0]) / (circle?.[2] ?? 1))) * 180 / Math.PI * Math.sign(x - (circle?.[0] ?? x));
    // A case may stand before a window. Only pieces near its stretch of wall can be hidden by it.
    const cases = circle === undefined ? [] : (wall?.room.fittings ?? []).filter(({ from, to }) => [-360, 0, 360].some(turn => from + turn < reach + 25 && to + turn > reach - 25));
    const paints = cases.map(fitting => fittingPaint(circle![2], fitting, true));
    const behind = paints.length === 0 ? {} : { behind: { key: `${JSON.stringify(cases)}:${up}`, hides: (dx: number, dy: number) => paints.some(paint => (paint(dx, dy - up) ?? FITTING_SHADOW) !== FITTING_SHADOW) } };
    return [{ thing, asset: sprite.asset, style: thing.style ?? roomAt(plan, x, y)?.style ?? 'tower', x, y: foot, foot, up, wall: wall === null ? undefined : wall.room.height - up, phase: index * 7, lies: objectBounds(sprite.asset)?.flat === true,
      bend: circle === undefined ? undefined : { radius: circle[2], offset: x - circle[0], middleY: circle[1], ...behind } }];
  });
  plans.set(plan, { registry, things });
  return things;
}
export interface RoomThingsFrame {
  readonly context: CanvasRenderingContext2D;
  readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  /** Milliseconds, for things that move. */
  readonly now: number;
  /** The hours in which windows are lit, `windowsLitAt`. */
  readonly night: boolean;
  /** Everybody in the room, by their foot point. Asked when a piece is drawn, after all of them have moved. */
  readonly people?: () => Iterable<{ readonly x: number; readonly y: number }>;
  /** How far something in a room that has just opened is out of the dark, 0 to 1. */
  readonly appeared?: (x: number, y: number) => number;
  readonly visible: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
  readonly enqueue: (x: number, y: number, item: WorldDepthItem, terrainSampleY?: number, receiver?: 'flat' | 'south') => void;
}
/** Which animation and frame an asset shows now, by its own pace. */
export function thingFrame(asset: LoadedAsset, now: number, night: boolean, phase = 0): { readonly animation: string; readonly frame: number } {
  const { metadata } = asset, wanted = insidePicture(asset, 'base', night), found = atlasFrames(metadata, wanted).length;
  // Plants of the outdoors only have the picture in which they sway.
  const animation = found > 0 ? wanted : Object.keys(metadata.animations)[0] ?? wanted, count = found > 0 ? found : atlasFrames(metadata, animation).length;
  return { animation, frame: count > 1 ? (Math.floor(now / 1000 * (metadata.animationMeta?.[animation]?.fps ?? 8)) + phase) % count : 0 };
}
export function enqueueRoomThings(registry: ContentRegistry, plan: RoomPlan, { context, cameraX, cameraY, scale, now, night, people, appeared, visible, enqueue }: RoomThingsFrame): void {
  const near = (x: number, y: number, reach: number) => x > visible.left - reach && x < visible.right + reach && y > visible.top - reach && y < visible.bottom + reach;
  const placed = placedThings(registry, plan), fittings = plan.rooms.flatMap(nearFittings);
  /** How solid each piece is drawn, worked out when the first is drawn: all that covers somebody counts, also a bench along the wall. */
  let solid: Map<number, number> | undefined;
  const seen = (piece: number): number => {
    if (people === undefined) return 1;
    if (solid === undefined) {
      solid = new Map();
      for (const person of people()) {
        const share = (asset: LoadedAsset | undefined, x: number, foot: number, y: number) => {
          const outline = asset === undefined || person.y >= foot || person.y < foot - 80 || Math.abs(person.x - x) > 64 ? null : silhouette(asset);
          return outline === null ? 0 : coveredShare(outline, person.x - x, person.y - y, person.y - foot);
        };
        const by = placed.flatMap(({ asset, bend, x, foot, up }, index) => { const part = bend === undefined ? share(artSlot(asset).loaded, x, foot, foot - up) : 0; return part > 0 ? [[index, part] as const] : []; });
        const clear = coverOpacity(by.reduce((sum, [, part]) => sum + part, 0) + fittings.reduce((sum, { asset, x, y, foot }) => sum + share(asset, x, foot, y), 0));
        for (const [index] of by) solid.set(index, Math.min(solid.get(index) ?? 1, clear));
      }
    }
    return solid.get(piece) ?? 1;
  };
  placed.forEach(({ thing, asset: name, style, bend, x, y, foot, up, wall, phase, lies }, index) => {
    if (!near(x, y, 96)) return;
    const asset = artSlot(name).loaded;
    if (asset === undefined) return;
    enqueue(x, y, { footY: foot, elevationLayer: 0, depthPhase: 'entity', tie: `room-thing:${index}`, ...(lies ? { lies } : {}), draw: () => {
      const { animation, frame } = thingFrame(asset, now, night, phase), dressed = dressedArt(asset, animation, style, bend, wall);
      const clear = (bend === undefined ? seen(index) : 1) * (appeared?.(...thing.at) ?? 1), before = context.globalAlpha;
      if (clear < 1) context.globalAlpha = before * clear;
      if (dressed === null) drawAuthoredOverworldObject(context, asset, animation, frame, x, y - up, cameraX, cameraY, scale);
      else drawAuthoredOverworldObject(context, dressed[frame]!, 'base', 0, x, y - up, cameraX, cameraY, scale);
      if (clear < 1) context.globalAlpha = before;
    } });
  });
  plan.rooms.forEach((room, index) => nearFittings(room).forEach(({ asset, x, y, foot }, piece) => {
    if (near(x, y, 128)) enqueue(x, foot, { footY: foot, elevationLayer: 0, depthPhase: 'entity', tie: `room-fitting:${index}:${piece}`,
      draw: () => {
        const clear = appeared?.(x, foot) ?? 1, before = context.globalAlpha;
        if (clear < 1) context.globalAlpha = before * clear;
        drawAuthoredOverworldObject(context, asset, 'base', 0, x, y, cameraX, cameraY, scale);
        if (clear < 1) context.globalAlpha = before;
      } });
  }));
  roomMotes(plan, now, night).forEach(({ x, y, foot, alpha }, index) => {
    if (near(x, y, 8)) enqueue(x, foot, { footY: foot, elevationLayer: 0, depthPhase: 'entity', tie: `room-mote:${index}`, draw: () => {
      const before = context.globalAlpha, fill = context.fillStyle, size = Math.max(1, Math.round(scale / 2));
      context.globalAlpha = before * alpha * (appeared?.(x, foot) ?? 1);
      context.fillStyle = '#fff3cf';
      context.fillRect(Math.round((x - cameraX) * scale), Math.round((y - cameraY) * scale), size, size);
      context.globalAlpha = before; context.fillStyle = fill;
    } });
  });
}
const lamps = new WeakMap<RoomPlan, Partial<Record<string, readonly PointLight[]>>>();
/** The light that is everywhere in a planned room now. `night` are the hours in which windows are lit. */
export function roomAmbient(plan: RoomPlan | undefined, ambient: RgbColor, night: boolean): RgbColor {
  const [r, g, b] = night ? plan?.night ?? [] : [];
  return r === undefined || g === undefined || b === undefined ? ambient : { r, g, b };
}
/** A lamp shines in the style of the room it is in, or, when it lights a wall, of the room below that wall. */
function lampStyle(plan: RoomPlan, x: number, y: number): ArtStyle | undefined {
  for (let down = 0; down <= 64; down += 4) {
    const room = roomAt(plan, x, y + down);
    if (room !== undefined && (down === 0 || 'height' in room && down <= room.height)) return room.style;
  }
  return undefined;
}
/** The point of the floor by which each texel is lit: its own, or, on the face of a wall, the foot of that wall. */
function litFeet(walls: SightGround, left: number, top: number, width: number, height: number): Float32Array {
  const feet = new Float32Array(width * height);
  for (let i = 0; i < width; i++) for (let j = height - 1; j >= 0; j--) {
    const x = left + (i + .5) * LIGHT_FIELD_TEXEL, y = top + (j + .5) * LIGHT_FIELD_TEXEL;
    feet[j * width + i] = sightWall(walls, x, y) && j + 1 < height ? feet[(j + 1) * width + i]! : y;
  }
  return feet;
}
/** How much of a lamp comes to a point of the floor. One on a wall shines from the foot of that wall. */
function lampReach(walls: SightGround | undefined, { x, y, radius }: { readonly x: number; readonly y: number; readonly radius: number }): (x: number, foot: number) => number {
  if (walls === undefined) return () => 1;
  let from = y;
  while (from < y + 80 && sightWall(walls, x, from)) from += 2;
  const fan = lookAround(walls, [], x, from + (from === y ? 0 : 3), radius + 40);
  return (px, foot) => {
    const far = Math.hypot(px - fan.x, foot - fan.y);
    // A soft edge, a texel wide on either side.
    return far < 10 ? 1 : Math.min(1, Math.max(0, (sightAlong(fan, Math.atan2(foot - fan.y, px - fan.x)) - far + 10) / 8));
  };
}
/** The light of a plan, as one field: `ambient` is there everywhere, and the lamps add to it. They burn steadily, so this is worked out once for the day and once for the night.
 * With `walls` no lamp shines through one; that is for places in which one does not look through them either. */
export function roomPlanLights(plan: RoomPlan, daylight: RgbColor, night = false, walls?: SightGround): readonly PointLight[] {
  const hours = night ? 'night' : 'day', key = walls === undefined ? hours : `${hours}:walls`, known = lamps.get(plan) ?? {}, ambient = roomAmbient(plan, daylight, night);
  if (known[key] !== undefined) return known[key];
  const keep = (lights: readonly PointLight[]) => { lamps.set(plan, { ...known, [key]: lights }); return lights; };
  const list = (plan.lamps ?? []).filter(({ when }) => when === undefined || when === hours).map(({ at: [x, y], radius, light, strength = 1000, style }) =>
    ({ x, y, radius, colour: roomLight(light, style ?? lampStyle(plan, x, y)).map(value => value * strength / 1000) as unknown as readonly [number, number, number] }));
  if (list.length === 0) return keep([]);
  const snap = (value: number) => Math.floor(value / LIGHT_FIELD_TEXEL) * LIGHT_FIELD_TEXEL;
  const left = snap(Math.min(...list.map(lamp => lamp.x - lamp.radius))), top = snap(Math.min(...list.map(lamp => lamp.y - lamp.radius)));
  const right = Math.max(...list.map(lamp => lamp.x + lamp.radius)), bottom = Math.max(...list.map(lamp => lamp.y + lamp.radius));
  const width = Math.ceil((right - left) / LIGHT_FIELD_TEXEL), height = Math.ceil((bottom - top) / LIGHT_FIELD_TEXEL);
  const sum = new Float32Array(width * height * 3), foot = walls === undefined ? undefined : litFeet(walls, left, top, width, height);
  // Lamp by lamp, each only as far as it shines: a maze has hundreds.
  for (const lamp of list) {
    const reach = lampReach(walls, lamp), from = Math.max(0, Math.floor((lamp.x - lamp.radius - left) / LIGHT_FIELD_TEXEL)), to = Math.min(width, Math.ceil((lamp.x + lamp.radius - left) / LIGHT_FIELD_TEXEL));
    const high = Math.max(0, Math.floor((lamp.y - lamp.radius / 1.1 - top) / LIGHT_FIELD_TEXEL)), low = Math.min(height, Math.ceil((lamp.y + lamp.radius / 1.1 - top) / LIGHT_FIELD_TEXEL));
    for (let j = high; j < low; j++) for (let i = from; i < to; i++) {
      const x = left + (i + .5) * LIGHT_FIELD_TEXEL, y = top + (j + .5) * LIGHT_FIELD_TEXEL, far = Math.hypot(x - lamp.x, (y - lamp.y) * 1.1) / lamp.radius;
      if (far >= 1) continue;
      const share = (1 - far) ** 1.35 * (foot === undefined ? 1 : reach(x, foot[j * width + i]!));
      if (share > 0) for (let channel = 0; channel < 3; channel++) sum[(j * width + i) * 3 + channel]! += lamp.colour[channel]! * share;
    }
  }
  const field = lightField(left, top, width, height, (x, y) => {
    const at = (Math.floor((y - top) / LIGHT_FIELD_TEXEL) * width + Math.floor((x - left) / LIGHT_FIELD_TEXEL)) * 3;
    return [ambient.r / 255 + sum[at]!, ambient.g / 255 + sum[at + 1]!, ambient.b / 255 + sum[at + 2]!];
  });
  return keep([{ worldX: (left + right) / 2, worldY: (top + bottom) / 2, radiusTiles: Math.max(right - left, bottom - top) / 16, color: { r: 0, g: 0, b: 0 }, profile: 'steady', elevationLayer: 0, field }]);
}
