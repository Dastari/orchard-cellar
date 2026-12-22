import type { Direction } from '@orchard/sim';
import { artDetailVersion } from '../../art-density.js';
import sheetData from './camp-sheets.json' with { type: 'json' };
import { campCanvas, campPixels, type CampBrush, type CampCanvas } from './brush.js';
import { CAMP_BELT, CAMP_SOLES, campFigure, campShade, type CampArt, type CampLooks } from './figure.js';
import type { CampHour, CampLight } from './light.js';
import type { CampPictureName, CampPictures } from './pictures.js';

/** The camp in three shapes: a wide window, a phone held upright and a phone lying down. */
export type CampShape = 'desk' | 'upright' | 'flat';
/** Left and top on the sheet, size, then where it lies in the picture. */
type Layer = readonly [number, number, number, number, number, number];
interface Place { readonly x: number; readonly y: number; readonly r: number; readonly face: Direction }
interface Sheet {
  readonly width: number; readonly height: number; readonly layers: Readonly<Record<string, Layer>>;
  readonly fire: readonly [number, number]; readonly flame: number; readonly glow: number; readonly farm: readonly [number, number];
  readonly places: readonly Place[]; readonly stars: readonly (readonly [number, number, number])[]; readonly fireflies: readonly (readonly [number, number, number])[];
  readonly things: readonly { readonly key: string; readonly x: number; readonly y: number; readonly z: number; readonly frames: number }[];
  readonly dim: Readonly<Record<string, string>>; readonly foot: Readonly<Record<string, string>>;
}
const SHEETS = sheetData as unknown as Readonly<Record<string, Sheet>>;
/** The part of each picture its composition was made for. Plants in the lower corners keep to the window's corners. */
const FRAMES: Readonly<Record<CampShape, readonly [number, number, number, number]>> = {
  desk: [80, 60, 640, 360], upright: [28, 60, 195, 422], flat: [24, 25, 422, 195],
};
export const CAMP_PLACES = 6;
export const CAMP_FRAMES_A_SECOND = 8;
const TAU = Math.PI * 2, BREATH = [0, 0, 0, 1, 1, 1, 1, 0], WAITING = .62;

export interface CampPerson {
  readonly looks: CampLooks;
  /** Shown as moonlight: this one has left and can come back. */
  readonly leaving?: boolean;
}
export interface CampSceneState {
  readonly shape: CampShape; readonly hour: CampHour;
  readonly people: readonly (CampPerson | null)[];
  /** Who stands in front, nearest to us. */
  readonly selected: number;
  readonly facing?: Direction;
  /** The fire has burnt low and waits. */
  readonly low?: boolean;
  /** The first visit: another moon, and the outline of somebody at the free place. */
  readonly nobodyYet?: boolean;
  /** Marks the empty places with a plus. */
  readonly invite?: boolean;
  /** Moves the front place and changes the size of who stands there, in picture pixels. */
  readonly front?: { readonly dx: number; readonly dy: number; readonly r: number };
}
export interface CampView {
  readonly width: number; readonly height: number;
  /** Screen pixels to a design pixel. */
  readonly density: number;
  /** Where the front place's soles belong in the window when the picture is drawn at `zoom`. */
  readonly sole: (zoom: number) => { readonly x: number; readonly y: number };
}
export interface CampSpot {
  readonly x: number; readonly y: number;
  /** Top of hat or hair, or of the seat of a free place. */
  readonly top: number;
  /** Index into `people`, or null at a free place. */
  readonly person: number | null;
}

/** How large a picture pixel is drawn: whole screen pixels, and always enough to fill the window. */
export function campZoom(shape: CampShape, view: Pick<CampView, 'width' | 'height' | 'density'>): number {
  const { width, height } = SHEETS[`${shape}-night`]!, d = view.density;
  // on a phone held upright the dock covers the lower part, so only the width counts there
  return Math.max(2 * d, Math.ceil(view.width * d / width - .001), shape === 'upright' ? 0 : Math.ceil(view.height * d / height - .001)) / d;
}
export const campPicturesFor = (shape: CampShape, hour: CampHour, extra: { readonly low?: boolean; readonly nobodyYet?: boolean } = {}): readonly CampPictureName[] => [
  `${shape}-${hour}`, 'moving', ...(extra.low === true ? [`${shape}-low` as const] : []), ...(extra.nobodyYet === true && shape === 'desk' ? ['hello-night' as const] : []),
];

function lightAt(sheet: Sheet, x: number, y: number, hour: CampHour, front: boolean, glow: number): CampLight {
  if (hour === 'dawn') return { side: Math.sign(sheet.farm[0] - x) || 1, power: .74, front: .42, hour };
  const dx = sheet.fire[0] - x, dy = (sheet.fire[1] - y) * 1.7;
  const power = Math.max(0, Math.min(1, 1.22 - Math.hypot(dx, dy) / (250 * glow)));
  // steps, so that a figure is lit once and not anew for every small difference
  return { side: Math.sign(dx) || 1, power: front ? 1 : Math.round(power * 50) / 50,
    front: front ? .74 : Math.round(Math.max(.25, Math.min(1, .62 + dy / 130)) * 50) / 50, hour };
}

export class CampScene {
  private readonly ground = new Map<string, CampCanvas>();
  private still: { readonly canvas: CampCanvas; readonly context: CanvasRenderingContext2D } | null = null;
  private drawn = '';
  /** Every place as it was last drawn, in design pixels. */
  spots: readonly CampSpot[] = [];
  constructor(private readonly pictures: CampPictures, private readonly art: CampArt) {}

  /** Draws the camp over the whole window. `frame` counts eight a second; the motion repeats after 48. */
  draw(brush: CampBrush, state: CampSceneState, view: CampView, frame: number, version = 0): void {
    const sheet = SHEETS[`${state.shape}-${state.hour}`]!, zoom = campZoom(state.shape, view), sole = view.sole(zoom);
    const wide = Math.min(sheet.width, Math.ceil(view.width / zoom)), high = Math.ceil(view.height / zoom), home = sheet.places[0]!;
    const left = Math.max(0, Math.min(sheet.width - wide, Math.round(home.x - sole.x / zoom)));
    const top = Math.max(0, Math.min(state.shape === 'upright' ? sheet.height : Math.max(0, sheet.height - high), Math.round(home.y - sole.y / zoom)));
    const key = JSON.stringify([state, wide, high, left, top, frame, version, artDetailVersion()]);
    if (this.still === null || this.still.canvas.width !== wide || this.still.canvas.height !== high) { this.still = campCanvas(wide, high); this.drawn = ''; }
    if (this.drawn !== key) {
      const { context } = this.still;
      context.setTransform(1, 0, 0, 1, 0, 0); context.fillStyle = state.hour === 'night' ? '#0a1f2b' : '#28485a'; context.fillRect(0, 0, wide, high);
      context.setTransform(1, 0, 0, 1, -left, -top);
      const complete = this.compose(context, sheet, state, frame, { left, top, wide, high });
      this.spots = this.spots.map(spot => ({ ...spot, x: (spot.x - left) * zoom, y: (spot.y - top) * zoom, top: (spot.top - top) * zoom }));
      this.drawn = complete ? key : '';
    }
    brush.picture(this.still.canvas, 0, 0, wide, high, 0, 0, zoom);
  }

  private compose(context: CanvasRenderingContext2D, sheet: Sheet, state: CampSceneState, frame: number,
    window: { readonly left: number; readonly top: number; readonly wide: number; readonly high: number }): boolean {
    const { shape, hour } = state, night = hour === 'night', image = this.pictures.get(`${shape}-${hour}`), moving = this.pictures.get('moving');
    const low = state.low === true ? this.pictures.get(`${shape}-low`) : undefined, first = state.nobodyYet === true && shape === 'desk' ? this.pictures.get('hello-night') : undefined;
    const i = frame % 8, places = this.placesOf(sheet, state), glow = state.low === true ? sheet.glow * WAITING : sheet.glow;
    this.spots = places.map(({ place, person }) => ({ x: place.x, y: place.y, top: place.y, person }));
    if (image === undefined || moving === undefined) return false;
    const lay = (name: string, dx = 0, from: CanvasImageSource = image, own: Sheet = sheet) => {
      const layer = own.layers[name];
      if (layer !== undefined) context.drawImage(from, layer[0], layer[1], layer[2], layer[3], layer[4] + dx, layer[5], layer[2], layer[3]);
    };
    const drift = (name: string, dx: number) => {
      const width = sheet.layers[name]![2], shift = ((Math.round(dx) % width) + width) % width;
      lay(name, shift); lay(name, shift - width);
    };
    const strips = SHEETS['moving']!.layers;
    const cell = (name: string, count: number, n: number, x: number, y: number) => {
      const [sx, sy, width, height] = strips[name]!, one = width / count;
      context.drawImage(moving, sx + n * one, sy, one, height, Math.round(x), Math.round(y), one, height);
    };
    if (first === undefined) lay('back'); else lay('back', 0, first, SHEETS['hello-night']!);
    for (const [x, y, phase] of sheet.stars) cell('star', 4, (phase + (frame >> 2)) % 4, x - 4, y - 4);
    drift('mist0', frame / 6); lay('mid'); drift('mist1', -frame / 4);
    this.layGround(context, sheet, state, low, i % 4, places);
    // a tall window looks below the painted ground: the grass goes on, turned over
    const painted = sheet.layers['ground']!, end = painted[5] + painted[3], more = Math.min(painted[3] >> 2, window.top + window.high - end);
    if (more > 0) { context.save(); context.translate(0, end * 2); context.scale(1, -1); context.beginPath(); context.rect(window.left, end - more, window.wide, more); context.clip(); this.layGround(context, sheet, state, low, i % 4, places); context.restore(); }
    lay('wisps', Math.round(14 * Math.sin(frame / 240 * TAU))); lay('near');
    // everything that stands in the clearing, from back to front
    const things: { readonly z: number; readonly draw: () => void }[] = [];
    for (const { key, x, y, z, frames } of sheet.things) things.push({ z, draw: () => {
      const [sx, sy, width, height] = sheet.layers[key]!, one = width / frames;
      context.drawImage(image, sx + (frame >> 2) % frames * one, sy, one, height, x, y, one, height);
    } });
    const flame = state.low === true ? sheet.flame * WAITING : sheet.flame, fire = `${sheet.flame > 1 ? 'fire_large' : 'fire'}${state.low === true ? '_low' : ''}`;
    things.push({ z: sheet.fire[1], draw: () => cell(night ? fire : `${fire}_out`, night ? 8 : 1, night ? i : 0, sheet.fire[0] - Math.round(36 * flame), sheet.fire[1] - Math.round(58 * flame)) });
    let complete = true;
    this.spots = places.map(({ place, person, seat }) => {
      if (person === null) {
        const lying = seat === null ? undefined : sheet.layers[seat];
        if (lying === undefined) return { x: place.x, y: place.y, top: place.y, person };
        things.push({ z: place.y - 6, draw: () => { lay(seat!); if (state.invite === true) cell('plus', 2, 0, place.x - 9, lying[5] - 22); } });
        return { x: place.x, y: place.y, top: lying[5] - 22, person };
      }
      const who = state.people[person]!, scale = place.r, left = Math.round(place.x - (place.face === 'left' ? 64 - CAMP_SOLES.x : CAMP_SOLES.x) * scale), top = Math.round(place.y - CAMP_SOLES.y * scale);
      const light = who.leaving === true ? 'moonlight' as const : lightAt(sheet, place.x, place.y, hour, person === state.selected, glow);
      const figure = campFigure(who.looks, place.face, scale, this.art, light);
      if (figure === null) { complete = false; return { x: place.x, y: place.y, top: place.y, person }; }
      const breath = who.leaving === true ? 0 : BREATH[Math.floor((frame + person * 11) / 3) % 8]!, belt = Math.round(CAMP_BELT * scale), { size } = figure;
      things.push({ z: place.y, draw: () => {
        context.drawImage(figure.canvas, 0, belt, size, size - belt, left, top + belt, size, size - belt);
        context.drawImage(figure.canvas, 0, 0, size, belt - breath, left, top + breath, size, belt - breath);
      } });
      return { x: place.x, y: place.y, top: top + figure.top, person };
    });
    if (state.nobodyYet === true) {
      const place = places[0]!.place, shade = campShade(place.r, this.art, { hairKind: 'hair_1_brown', shirtKind: 'farmer_white_brown', pantsKind: 'farmer_blue', shoesKind: 'brown' });
      if (shade === null) complete = false;
      else things.push({ z: place.y, draw: () => context.drawImage(shade, Math.round(place.x - CAMP_SOLES.x * place.r), Math.round(place.y - CAMP_SOLES.y * place.r)) });
    }
    things.sort((a, b) => a.z - b.z).forEach(({ draw }) => draw());
    const [fx, fy] = sheet.fire;
    cell(`smoke_${hour}`, 16, frame % 16, fx - 26, fy - (night ? 168 + 10 * flame : 128));
    if (night) cell('embers', 16, i + (frame >> 3) % 2 * 8, fx - 44, fy - 132);
    sheet.fireflies.forEach(([x, y, phase], n) => {
      const q = frame + phase * 6;
      cell('firefly', 8, (q >> 1) % 8, x + Math.round(5 * Math.sin((q + n * 9) / 48 * TAU)) - 4, y + Math.round(4 * Math.cos((q * 2 + n * 5) / 48 * TAU)) - 4);
    });
    // plants close to us belong to the window's corners, however large the window is
    const [frameX, frameY, frameWidth, frameHeight] = FRAMES[shape], swing = (frame >> 1) % 4;
    for (const side of ['left', 'right'] as const) {
      const layer = sheet.layers[`plants_${side}`];
      if (layer === undefined) continue;
      const [sx, sy, width, height, x, y] = layer, one = width / 4;
      context.drawImage(image, sx + swing * one, sy, one, height, x + (side === 'left' ? window.left - frameX : window.left + window.wide - frameX - frameWidth),
        y + window.top + window.high - Math.min(frameY + frameHeight, sheet.height), one, height);
    }
    return complete;
  }

  /** Who stands where: the chosen one in front, the others keep their order round the fire. */
  private placesOf(sheet: Sheet, state: CampSceneState): readonly { readonly place: Place; readonly person: number | null; readonly seat: string | null }[] {
    const people = state.people.slice(0, CAMP_PLACES), others = people.flatMap((person, n) => person === null || n === state.selected ? [] : [n]);
    return sheet.places.map((place, n) => {
      if (n === 0) {
        const front = state.front, person = people[state.selected] === undefined || people[state.selected] === null ? null : state.selected;
        return { place: { x: place.x + (front?.dx ?? 0), y: place.y + (front?.dy ?? 0), r: front?.r ?? place.r, face: state.facing ?? place.face }, person, seat: null };
      }
      const person = others[n - 1] ?? null;
      // with all six there the last one steps out from behind the list
      const x = state.shape === 'desk' && n === 5 && person !== null ? place.x + 15 : place.x;
      return { place: { ...place, x }, person, seat: `seat${n}` };
    });
  }

  /** The ground with the shadows people throw away from the fire. */
  private layGround(context: CanvasRenderingContext2D, sheet: Sheet, state: CampSceneState, low: CanvasImageSource | undefined, flicker: number,
    places: readonly { readonly place: Place; readonly person: number | null }[]): void {
    const image = low ?? this.pictures.get(`${state.shape}-${state.hour}`)!, own = low === undefined ? sheet : SHEETS[`${state.shape}-low`]!;
    const casters = places.flatMap(({ place, person }) => person === null || state.people[person]?.leaving === true ? [] : [[place.x, place.y - 1, 3.8 * place.r] as const]);
    const [sx, sy, width, height, x, y] = own.layers['ground']!, change = own.layers[`ground${flicker}`];
    const key = JSON.stringify([state.shape, state.hour, low !== undefined, change === undefined ? 0 : flicker, casters]);
    let ground = this.ground.get(key);
    if (ground === undefined) {
      const made = campCanvas(width, height);
      made.context.drawImage(image, sx, sy, width, height, 0, 0, width, height);
      if (change !== undefined) made.context.drawImage(image, change[0], change[1], change[2], change[3], change[4] - x, change[5] - y, change[2], change[3]);
      if (casters.length > 0) castShadows(made.context, sheet, state.hour, casters, x, y, width, height);
      if (this.ground.size > 24) this.ground.clear();
      this.ground.set(key, ground = made.canvas);
    }
    context.drawImage(ground, x, y);
  }
}

const colourMaps = new WeakMap<object, ReadonlyMap<number, number>>();
function colourMap(from: Readonly<Record<string, string>>): ReadonlyMap<number, number> {
  let map = colourMaps.get(from);
  if (map === undefined) colourMaps.set(from, map = new Map(Object.entries(from).map(([a, b]) => [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)])));
  return map;
}
function castShadows(context: CanvasRenderingContext2D, sheet: Sheet, hour: CampHour, casters: readonly (readonly [number, number, number])[],
  left: number, top: number, width: number, height: number): void {
  const picture = campPixels(context, width, height), { data } = picture, dim = colourMap(sheet.dim), foot = colourMap(sheet.foot), [fx, fy] = sheet.fire;
  const rays = casters.map(([x, y, half]) => {
    const dx = x - fx, dy = (y - fy) * 2.15, d = Math.hypot(dx, dy) || 1;
    return { ux: dx / d, uy: dy / d, d, half, reach: 74 * (.8 + d / 160) };
  });
  const recolour = (at: number, map: ReadonlyMap<number, number>) => {
    const next = map.get(data[at]! << 16 | data[at + 1]! << 8 | data[at + 2]!);
    if (next !== undefined) { data[at] = next >> 16; data[at + 1] = next >> 8 & 255; data[at + 2] = next & 255; }
  };
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const X = x + left, Y = y + top, at = (y * width + x) * 4;
    if (data[at + 3] !== 255) continue;
    if (casters.some(([cx, cy, half]) => Math.hypot((X - cx) / (half * 1.05), (Y - cy) / (half * .34)) < 1)) { recolour(at, foot); continue; }
    const shaded = hour === 'night' ? rays.some(({ ux, uy, d, half, reach }) => {
      const a = X - fx, b = (Y - fy) * 2.15, along = a * ux + b * uy;
      return along > d - 2 && along < d + reach && Math.abs(a * uy - b * ux) < half * (along / d) * (1 - .35 * (along - d) / reach);
    }) : casters.some(([cx, cy, half]) => { const u = cx - X; return Math.abs(Y - cy + u * .12) < half * .42 && u > -half * .5 && u < 118; });
    if (shaded) recolour(at, dim);
  }
  context.putImageData(picture, 0, 0);
}

/** The pictures behind the sign-in card: one still picture and the fire. */
const SIGN_IN = { wide: { width: 720, height: 420, fire: [244, 281], flame: 1.25 }, tall: { width: 240, height: 560, fire: [106, 200], flame: 1 }, low: { width: 480, height: 240, fire: [153, 162], flame: 1 } } as const;
export type CampSignInShape = keyof typeof SIGN_IN;
/** `rise` moves the picture up behind a high card, in design pixels. */
export function drawSignInCamp(brush: CampBrush, pictures: CampPictures, shape: CampSignInShape, view: Pick<CampView, 'width' | 'height' | 'density'>, frame: number, rise = 0): void {
  const { width, height, fire: [fx, fy], flame } = SIGN_IN[shape], image = pictures.get(`signin-${shape}`), moving = pictures.get('moving'), d = view.density;
  brush.fill(0, 0, view.width, view.height, '#0e173c');
  if (image === undefined) return;
  const zoom = Math.max(2 * d, Math.ceil(view.width * d / width - .001), Math.ceil((view.height + rise) * d / height - .001)) / d;
  const snap = (value: number) => Math.round(value * d) / d;
  const x = -snap(shape === 'low' ? width * zoom - view.width : (width * zoom - view.width) / 2), y = -snap(shape === 'tall' ? rise : (height * zoom - view.height) / 2);
  brush.picture(image, 0, 0, width, height, x, y, zoom);
  if (moving === undefined) return;
  const strips = SHEETS['moving']!.layers, i = frame % 16;
  const cell = (name: string, count: number, n: number, ax: number, ay: number) => {
    const [sx, sy, w, h] = strips[name]!, one = w / count;
    brush.picture(moving, sx + n * one, sy, one, h, x + Math.round(ax) * zoom, y + Math.round(ay) * zoom, zoom);
  };
  cell(flame > 1 ? 'fire_large' : 'fire', 8, i % 8, fx - Math.round(36 * flame), fy - Math.round(58 * flame));
  cell('smoke_night', 16, i, fx - 26, fy - Math.round(168 + 10 * flame)); cell('embers', 16, i, fx - 44, fy - 132);
}
