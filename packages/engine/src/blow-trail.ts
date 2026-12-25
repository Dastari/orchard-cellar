import type { WeaponBlow } from '@orchard/sim/blows';

/**
 * What a blow leaves in the air (wiki: Systems/Weapon Kinds): a crescent for an edge, a streak for a point, a line that cracks
 * for a whip, dust for what strikes the ground. It is as long as the blow reaches, so everybody sees what is hit.
 * Pixels are half a pixel of the world, as in the figures. It is cold steel in the air, never a light: the dark of the night lies over it.
 */
export type TrailForm = 'edge' | 'point' | 'lash' | 'ring' | 'dust';
export interface TrailImage { readonly width: number; readonly height: number; /** The feet of the striker in the picture. */ readonly originX: number; readonly originY: number; readonly rgba: Uint8ClampedArray }
export const TRAIL_DETAIL = 2;
/** Pictures of one trail; the last ones only fade. */
export const TRAIL_FRAMES = 6;
/** Of one picture, in milliseconds. */
export const TRAIL_FRAME_MS = 38;
/** The hands are this far above the feet, in pixels of the world. */
const HAND = 8;
/** A whip goes on in the air where the end of its lash in the hand is: so far ahead, and a little higher. */
const LASH_FROM = 21, LASH_HAND = 12;
type Ink = readonly [number, number, number, number];
const STEEL: readonly Ink[] = [[250, 247, 236, 235], [205, 215, 219, 190], [142, 158, 172, 130], [98, 112, 130, 74]];
const EARTH: readonly Ink[] = [[226, 211, 182, 215], [183, 163, 132, 170], [137, 118, 96, 120], [104, 90, 76, 70]];
const CORD: readonly Ink[] = [[244, 224, 188, 240], [176, 128, 84, 225], [116, 78, 52, 190], [92, 64, 48, 90]];
/** The air behind a blade that is more than steel takes its colour. Not a light either: it only colours the trail. */
export type TrailTint = 'ember' | 'frost' | 'storm' | 'moon' | 'scale' | 'sun';
const TINTS: Readonly<Record<TrailTint, readonly Ink[]>> = {
  ember: [[255, 236, 170, 240], [255, 160, 70, 205], [210, 78, 40, 150], [120, 44, 40, 90]], frost: [[236, 252, 255, 240], [150, 214, 240, 200], [84, 148, 206, 145], [52, 88, 150, 85]],
  storm: [[255, 246, 180, 240], [126, 196, 255, 205], [62, 120, 214, 150], [44, 66, 140, 90]], moon: [[250, 246, 255, 240], [205, 186, 245, 200], [140, 112, 204, 145], [84, 66, 140, 85]],
  scale: [[238, 255, 214, 235], [132, 220, 140, 195], [56, 150, 96, 145], [34, 92, 76, 85]], sun: [[255, 250, 214, 240], [255, 214, 110, 205], [226, 150, 50, 150], [140, 92, 44, 90]],
};

export function trailForm(blow: WeaponBlow): TrailForm | null {
  if (blow.pose === 'guard') return null;
  if (blow.pose === 'smash') return 'dust';
  if (blow.shape.form === 'circle') return 'ring';
  if (blow.shape.form === 'arc') return 'edge';
  return blow.pose === 'slash' || blow.shape.reach > 850 ? 'lash' : 'point';
}
/** A steady speckle: the same place always breaks the same way. */
function grain(a: number, b: number): number { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); }
const turned = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/** `angle`: where the striker looks, 0 to the right, clockwise on the screen. `frame`: 0 to TRAIL_FRAMES - 1. */
export function blowTrail(blow: WeaponBlow, angle: number, frame: number, mirrored = false, tint: TrailTint | null = null): TrailImage | null {
  const steel = tint === null ? STEEL : TINTS[tint], cord = tint === null ? CORD : TINTS[tint];
  const form = trailForm(blow); if (form === null) return null;
  const reach = blow.shape.reach / 16, size = Math.ceil(reach + 6) * TRAIL_DETAIL * 2, middle = size / 2, rgba = new Uint8ClampedArray(size * size * 4), time = (frame + 1) / TRAIL_FRAMES;
  const set = (x: number, y: number, ink: Ink): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const at = (Math.floor(y) * size + Math.floor(x)) * 4; if (rgba[at + 3]! > ink[3]) return;
    rgba[at] = ink[0]; rgba[at + 1] = ink[1]; rgba[at + 2] = ink[2]; rgba[at + 3] = ink[3];
  };
  const cos = Math.cos(angle), sin = Math.sin(angle);
  /** Along the look and across it, in pixels of the world. */
  const put = (along: number, across: number, ink: Ink): void => set(middle + (along * cos - across * sin) * TRAIL_DETAIL, middle + (along * sin + across * cos) * TRAIL_DETAIL, ink);
  const turn = (blow.back === true ? -1 : 1) * (mirrored ? -1 : 1);

  if (form === 'edge' || form === 'ring') {
    const half = form === 'ring' ? Math.PI : blow.shape.form === 'arc' ? blow.shape.degrees * Math.PI / 360 : 1, span = form === 'ring' ? Math.PI * 2 : half * 2;
    // The edge runs ahead in the first three pictures; what follows it thins out and breaks up.
    const run = Math.min(1, time * 1.7), head = -half + span * run, tail = span * (form === 'ring' ? .55 : .85) * (time < .6 ? 1 : 1.7 - time * 1.15), worn = Math.max(0, time - .5) * 2;
    const thick = blow.pose === 'chop' ? 6.4 : blow.pose === 'twin' ? 3.2 : 5.4;
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
      const dx = (x + .5 - middle) / TRAIL_DETAIL, dy = (y + .5 - middle) / TRAIL_DETAIL, r = Math.hypot(dx, dy); if (r > reach || r < reach * .42) continue;
      let ahead = turned(Math.atan2(dy, dx) - angle) * turn; if (form === 'ring' && ahead > head) ahead -= Math.PI * 2;
      const behind = (head - ahead) / tail; if (behind < 0 || behind > 1 || ahead < -half - .001 && form === 'edge') continue;
      const width = thick * Math.pow(1 - behind, .6) * Math.min(1, behind * 9 + .25) * (1 - worn * .55), deep = reach - r;
      const pair = blow.pose === 'twin' && deep > 4.4 && deep < 4.4 + width * .8;
      if (deep > width && !pair) {
        // Two or three threads of air inside the crescent.
        const band = Math.floor(deep * 1.6); if (deep > width + 5 || behind < .08 || grain(band, 3) < .62 || behind > .35 + grain(band, 7) * .5 || worn > .3) continue;
        set(x, y, steel[3]!); continue;
      }
      if (worn > 0 && grain(Math.floor(r * 2), Math.floor(ahead * 14)) < worn * .8) continue;
      const depth = pair ? (deep - 4.4) / Math.max(.1, width) : deep / Math.max(.1, width), shade = behind * 1.9 + depth * 1.4 + worn * 1.6;
      set(x, y, steel[Math.min(3, Math.floor(shade))]!);
    }
  }
  if (form === 'point') {
    const width = blow.shape.form === 'line' ? Math.min(4.2, blow.shape.width / 40) : 3, tip = reach * Math.min(1, .55 + time * .9), from = reach * (time < .5 ? .3 : .3 + (time - .5) * 1.25), long = tip - from;
    for (let along = from; long > 0 && along <= tip; along += .4) {
      const part = (along - from) / long, wide = width * Math.min(part * 1.1, (1 - part) * 5) * (1 - time * .45);
      for (let across = -wide; across <= wide; across += .4) {
        if (time > .6 && grain(Math.floor(along), Math.floor(across * 2)) < (time - .6) * 1.7) continue;
        put(along, across, steel[Math.min(3, Math.floor(Math.abs(across) / Math.max(.4, wide) * 1.5 + (1 - part) * 1.7 + (time > .6 ? 1 : 0)))]!);
      }
      // Two threads beside the point.
      for (const side of [-1, 1]) if (time < .75 && part > .25 && part < .8 && grain(side, Math.floor(along / 3)) > .3) put(along, side * (width + 1.1), steel[3]!);
    }
  }
  if (form === 'lash') {
    // The bend runs out along the cord; at its end it cracks.
    const out = reach * Math.min(1, .45 + time * .95), slack = 4.5 * (1 - Math.min(1, time * 1.15)) + (time > .8 ? 1.6 : 0);
    for (let along = LASH_FROM; along <= out; along += .25) {
      const part = along / out, free = (along - LASH_FROM) / (out - LASH_FROM || 1), across = Math.sin(free * Math.PI * 1.9 + time * 5) * slack * Math.sin(free * Math.PI) * turn, thick = part < .45 ? .9 : part < .8 ? .5 : .2;
      if (time > .84 && grain(Math.floor(along * 1.5), 1) < .45) continue;
      for (let w = -thick; w <= thick; w += .4) put(along, across + w, cord[part < .45 ? 2 : part < .85 ? 1 : 0]!);
    }
    if (time > .55 && time < .95) for (let ray = 0; ray < 6; ray += 1) {
      const a = ray * Math.PI / 3 + .3, r0 = time < .7 ? 1 : 2.4, r1 = time < .7 ? 3.4 : 4.6;
      for (let r = r0; r < r1; r += .4) put(reach - 1 + Math.cos(a) * r, Math.sin(a) * r, steel[time < .7 ? 0 : 1]!);
    }
  }
  if (form === 'dust') {
    // Where it strikes the ground the earth jumps up in a flat ring; a blow all around has its ring at the feet.
    const around = blow.shape.form === 'circle', far = around ? 0 : reach * .62, wide = (around ? reach : reach * .5) * (.45 + .55 * Math.sqrt(time)), centreX = far * cos, centreY = far * sin + HAND;
    if (!around && time < .55) for (let a = -.42; a <= .42; a += .02) for (let deep = 0; deep < 3.4 * (1 - Math.abs(a) * 1.6); deep += .4) put(Math.cos(a) * (reach * .92 - deep), Math.sin(a) * (reach * .92 - deep), steel[Math.min(3, Math.floor(deep / 1.2 + time * 3))]!);
    for (let puff = 0; puff < (around ? 26 : 15); puff += 1) {
      const count = around ? 26 : 15, a = (puff + grain(puff, 2) * .7) / count * Math.PI * 2, r = wide * (.8 + grain(puff, 5) * .3), big = (1.3 + grain(puff, 6) * 1.7) * (time < .3 ? .7 + time : 1.15 - time * .75);
      const x = centreX + Math.cos(a) * r, y = centreY + Math.sin(a) * r * .5 - time * (2 + grain(puff, 7) * 3);
      for (let dy = -big; dy <= big; dy += .45) for (let dx = -big; dx <= big; dx += .45) {
        const near = Math.hypot(dx, dy) / big; if (near > 1 || time > .6 && grain(Math.floor(dx * 2) + puff, Math.floor(dy * 2)) < (time - .6) * 1.6) continue;
        set(middle + (x + dx) * TRAIL_DETAIL, middle + (y + dy * .8) * TRAIL_DETAIL, EARTH[Math.max(0, Math.min(3, Math.round((dx + dy) / big * .9 + .9 + time * 1.3)))]!);
      }
    }
    for (let chip = 0; chip < 12 && time < .9; chip += 1) {
      const a = grain(chip, 11) * Math.PI * 2, r = wide * time * (.5 + grain(chip, 12) * .8), h = Math.sin(time * Math.PI) * (4 + grain(chip, 13) * 7), x = middle + (centreX + Math.cos(a) * r) * TRAIL_DETAIL, y = middle + (centreY + Math.sin(a) * r * .5 - h) * TRAIL_DETAIL;
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1]] as const) set(x + ox, y + oy, EARTH[chip % 2 === 0 ? 0 : 2]!);
    }
  }
  return { width: size, height: size, originX: middle / TRAIL_DETAIL, originY: middle / TRAIL_DETAIL + (form === 'lash' ? LASH_HAND : HAND), rgba };
}

/** The sparks of a hit: six splinters that fly and cool. Places in pixels of the world around the hit. */
export const SPARK_MS = 190;
export interface Spark { readonly x: number; readonly y: number; readonly long: number; readonly across: boolean; readonly ink: string }
export function hitSparks(seed: number, ageMs: number, strong: boolean): readonly Spark[] {
  const time = ageMs / SPARK_MS; if (time < 0 || time >= 1) return [];
  const count = strong ? 9 : 6, inks = ['rgba(255,250,232,1)', 'rgba(246,214,150,.95)', 'rgba(196,128,78,.8)'] as const;
  return Array.from({ length: count }, (_, index) => {
    const angle = (index + grain(seed, index)) / count * Math.PI * 2, far = (3 + grain(index, seed + 1) * 6) * (strong ? 1.35 : 1) * (1 - (1 - time) ** 2);
    return { x: Math.cos(angle) * far, y: Math.sin(angle) * far * .8 + time * time * 3, long: time < .35 ? 2 : 1, across: Math.abs(Math.cos(angle)) > .7, ink: inks[Math.min(2, Math.floor(time * 3 + grain(index, 9) * .6))]! };
  });
}
