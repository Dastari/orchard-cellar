import { seaHash } from './sea-field.js';

/**
 * Life on the open sea (wiki: Roadmap/The Crossing North): whales, dolphins, flying fish, jellyfish by night, and gulls over the water where the fish are.
 * Nothing is stored and nothing is sent. What swims where follows from the place and the clock of the world, so two players on one ship see the same whale.
 * All of it is for the eye. What one can catch, take or fight lives in the world module.
 */
export interface SeaSight {
  readonly asset: string; readonly group: string; readonly frame: number;
  /** In map tiles: where the anchor of the picture lies on the water. */ readonly x: number; readonly y: number;
  /** World pixels above the water. */ readonly up: number;
  readonly alpha: number;
}
export interface SeaGlow { readonly x: number; readonly y: number; readonly radius: number; readonly colour: readonly [number, number, number]; readonly strength: number }
export interface SeaLifeView { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface SeaConditions {
  readonly season: string;
  /** 0 to 24. */ readonly hour: number;
  /** Rain or storm: gulls go home and the small ones stay below. */ readonly foul: boolean;
  /** Whether a tile is open sea with room round it. */ readonly deep: (tileX: number, tileY: number) => boolean;
  /** Where the fish gather now, and other places that draw gulls: a net in the water. */ readonly fish: readonly { readonly x: number; readonly y: number; readonly radius: number }[];
}
export interface SeaLife { readonly low: readonly SeaSight[]; readonly high: readonly SeaSight[]; readonly glows: readonly SeaGlow[] }

const WHALE = { cell: 46, every: 84, part: .5, frames: 20, fps: 5, rises: 3, pause: 5, way: 7 }, DOLPHIN = { cell: 26, every: 47, part: .42, frames: 14, fps: 14, leaps: 6, way: 3.6 };
const FLYING = { cell: 17, every: 19, part: .5, glide: 1.7, way: 6.5 }, JELLY = { cell: 15, part: .5 }, GULL_WAYS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export const isNight = (hour: number): boolean => hour >= 20 || hour < 5;

/** The cells of a grid that can be seen, with room for what sticks out of them. */
function* cells(view: SeaLifeView, size: number, room: number): Generator<readonly [number, number]> {
  for (let y = Math.floor((view.top - room) / size); y <= Math.floor((view.bottom + room) / size); y += 1) for (let x = Math.floor((view.left - room) / size); x <= Math.floor((view.right + room) / size); x += 1) yield [x, y];
}
/** One visit to a cell: which round of its clock it is and how many seconds of it have gone. */
function visit(seconds: number, x: number, y: number, seed: number, every: number): { readonly round: number; readonly age: number } {
  const time = seconds / every + seaHash(x, y, seed), round = Math.floor(time);
  return { round: round % 4_096, age: (time - round) * every };
}
const spot = (x: number, y: number, size: number, seed: number): readonly [number, number] => [(x + .15 + .7 * seaHash(x, y, seed)) * size, (y + .15 + .7 * seaHash(x, y, seed + 1)) * size];

function whales(view: SeaLifeView, seconds: number, { deep }: SeaConditions, low: SeaSight[]): void {
  const { cell, every, part, frames, fps, rises, pause, way } = WHALE;
  for (const [cx, cy] of cells(view, cell, 14)) {
    const { round, age } = visit(seconds, cx, cy, 1201, every), seed = 1210 + 7 * round;
    if (seaHash(cx, cy, seed) >= part) continue;
    const one = frames / fps + pause, rise = Math.floor(age / one), into = age - rise * one;
    if (rise >= rises || into >= frames / fps) continue;
    const [x, y] = spot(cx, cy, cell, seed + 1), right = seaHash(cx, cy, seed + 3) < .5, at = x + (right ? 1 : -1) * (rise - 1) * way, down = y + (rise - 1) * (seaHash(cx, cy, seed + 4) - .5) * 4;
    if (!deep(at, down) || !deep(at - 4, down) || !deep(at + 4, down)) continue;
    low.push({ asset: 'sea_whale', group: right ? 'rise_right' : 'rise_left', frame: Math.floor(into * fps), x: at, y: down, up: 0, alpha: 1 });
  }
}
function dolphins(view: SeaLifeView, seconds: number, { deep, foul, hour }: SeaConditions, low: SeaSight[]): void {
  if (foul || isNight(hour)) return;
  const { cell, every, part, frames, fps, leaps, way } = DOLPHIN, leap = frames / fps + .35;
  for (const [cx, cy] of cells(view, cell, 14)) {
    const { round, age } = visit(seconds, cx, cy, 1301, every), seed = 1310 + 7 * round;
    if (seaHash(cx, cy, seed) >= part) continue;
    const [x, y] = spot(cx, cy, cell, seed + 1), right = seaHash(cx, cy, seed + 3) < .5, pod = 2 + Math.floor(seaHash(cx, cy, seed + 4) * 3);
    for (let one = 0; one < pod; one += 1) {
      const own = age - one * .42 - seaHash(cx + one, cy, seed + 5) * .3, turn = Math.floor(own / leap), into = own - turn * leap;
      if (own < 0 || turn >= leaps || into >= frames / fps) continue;
      const at = x + (right ? 1 : -1) * ((turn - leaps / 2) * way - one * .9), down = y + (one - pod / 2) * 1.5 + Math.sin(turn * .9 + one) * .4;
      if (!deep(at, down) || !deep(at - 2, down) || !deep(at + 2, down)) continue;
      low.push({ asset: 'sea_dolphin', group: right ? 'leap_right' : 'leap_left', frame: Math.floor(into * fps), x: at, y: down, up: 0, alpha: 1 });
    }
  }
}
function flyingFish(view: SeaLifeView, seconds: number, { deep, foul, hour, season }: SeaConditions, low: SeaSight[]): void {
  if (foul || isNight(hour) || season === 'winter') return;
  const { cell, every, part, glide, way } = FLYING;
  for (const [cx, cy] of cells(view, cell, 9)) {
    const { round, age } = visit(seconds, cx, cy, 1401, every), seed = 1410 + 7 * round;
    if (age > glide + 1.4 || seaHash(cx, cy, seed) >= part) continue;
    const [x, y] = spot(cx, cy, cell, seed + 1), right = seaHash(cx, cy, seed + 3) < .5, school = 4 + Math.floor(seaHash(cx, cy, seed + 4) * 4);
    for (let one = 0; one < school; one += 1) {
      const into = (age - seaHash(cx + one, cy, seed + 5) * 1.2) / glide;
      if (into < 0 || into >= 1) continue;
      const at = x + (right ? 1 : -1) * ((into - .5) * way + seaHash(cx, cy + one, seed + 6) * 2.4), down = y + (one - school / 2) * .8;
      if (!deep(at, down)) continue;
      low.push({ asset: 'sea_flying_fish', group: right ? 'glide_right' : 'glide_left', frame: Math.floor(age * 10 + one), x: at, y: down, up: Math.sin(into * Math.PI) * 11, alpha: 1 });
    }
  }
}
function jellyfish(view: SeaLifeView, seconds: number, { deep, foul, hour }: SeaConditions, low: SeaSight[], glows: SeaGlow[]): void {
  if (foul || !isNight(hour)) return;
  // They come up in the first hour of the night and sink in the last one.
  const up = Math.min(1, hour >= 20 ? hour - 20 : 5 - hour), { cell, part } = JELLY;
  for (const [cx, cy] of cells(view, cell, 6)) {
    if (seaHash(cx, cy, 1501) >= part) continue;
    const [x, y] = spot(cx, cy, cell, 1502), kind = seaHash(cx, cy, 1504) < .6 ? 'teal' : 'violet', many = 5 + Math.floor(seaHash(cx, cy, 1505) * 7), drift = Math.sin(seconds / 31 + cx) * 1.6;
    if (!deep(x, y)) continue;
    let seen = 0;
    for (let one = 0; one < many; one += 1) {
      const turn = seaHash(cx, cy + one, 1506) * Math.PI * 2, far = Math.sqrt(seaHash(cx + one, cy, 1507)) * 4.6, beat = seconds / 1.33 + seaHash(cx + one, cy, 1508) * 8;
      const at = x + Math.cos(turn) * far + drift + Math.sin(seconds / 9 + one) * .25, down = y + Math.sin(turn) * far * .7 + Math.cos(seconds / 23 + cy) * .8 - Math.max(0, Math.sin(beat * Math.PI * 2)) * .06;
      if (!deep(at, down)) continue;
      seen += 1;
      // Some swim deeper than others.
      low.push({ asset: 'sea_jellyfish', group: kind, frame: Math.floor(beat * 8) % 8, x: at, y: down, up: 0, alpha: up * (.45 + .5 * seaHash(cx, cy + one, 1509)) });
    }
    if (seen > 0) glows.push({ x: x + drift, y, radius: 4.5, colour: kind === 'teal' ? [84, 214, 200] : [180, 112, 230], strength: .34 * up });
  }
}
function gulls(view: SeaLifeView, seconds: number, { fish, foul, hour }: SeaConditions, high: SeaSight[]): void {
  if (foul || hour < 5 || hour >= 21) return;
  for (const { x, y, radius } of fish) {
    if (x + radius < view.left - 3 || x - radius > view.right + 3 || y + radius < view.top - 3 || y - radius > view.bottom + 6) continue;
    const kx = Math.round(x), ky = Math.round(y), many = Math.min(11, 3 + Math.round(radius * .7));
    for (let one = 0; one < many; one += 1) {
      const wide = radius * (.3 + .6 * seaHash(kx + one, ky, 1601)), slow = 2.4 + wide * .34, way = seaHash(kx, ky + one, 1602) < .75 ? 1 : -1, turn = seconds / slow * way + seaHash(kx + one, ky + one, 1603) * 7;
      // The circle itself wanders, so no two rounds are the same.
      const at = x + Math.cos(turn) * wide + Math.sin(seconds / 13 + one * 2) * 1.3, down = y + Math.sin(turn) * wide * .72 + Math.cos(seconds / 17 + one) * 1.1;
      const point = Math.floor(((Math.atan2(Math.cos(turn) * way * .72, -Math.sin(turn) * way) / (Math.PI * 2) + 1.25) % 1) * 8 + .5) % 8;
      // Now and then one lets itself fall on the water and climbs again.
      const dive = (seconds / 9 + seaHash(kx + one, ky, 1604)) % 1, fall = dive < .16 ? Math.sin(dive / .16 * Math.PI) : 0, base = 34 + 26 * seaHash(kx, ky + one, 1605), beat = seconds * 8 + one * 3;
      // It sails on spread wings for a while, then beats again.
      high.push({ asset: 'sea_gull', group: `fly_${GULL_WAYS[point]!}`, frame: Math.sin(seconds * .7 + one * 1.9) > .2 && fall === 0 ? 0 : Math.floor(beat) % 4, x: at, y: down, up: base * (1 - .85 * fall), alpha: 1 });
    }
  }
}

export function seaLife(view: SeaLifeView, seconds: number, here: SeaConditions): SeaLife {
  const low: SeaSight[] = [], high: SeaSight[] = [], glows: SeaGlow[] = [];
  jellyfish(view, seconds, here, low, glows); whales(view, seconds, here, low); dolphins(view, seconds, here, low); flyingFish(view, seconds, here, low); gulls(view, seconds, here, high);
  // Animals side by side cover each other from front to back.
  low.sort((a, b) => a.y - b.y || a.x - b.x);
  return { low, high, glows };
}
