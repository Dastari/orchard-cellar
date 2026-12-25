import { statelessRoll } from './checks.js';
import { along, type Ship } from './sailing.js';
import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';
import type { TravelPace } from './travel-pace.js';

/**
 * The Sea Serpent (wiki Roadmap/The Crossing North): it hunts ships in its own waters, by its own hours. It circles, stops with its head out of the water, and
 * then rams in a straight line that is shown on the water before. Whoever turns out of that line leaves it dazed with its neck out: the time to shoot. After
 * enough rams that missed it has had enough, and leaves what it had in its coils, so a lone sailor who only steers well wins too.
 * All of it is reckoned by the world. The client draws the row.
 */
export type HuntPhase = 'rise' | 'circle' | 'warn' | 'ram' | 'dazed' | 'dive' | 'gone';
/** Authority ticks, 20 a second. */
export const HUNT_TICKS = { rise: 36, circle: 84, warn: 32, dazed: 76, dive: 30 } as const;
/** Fixed units in one tick: round the ship, and in a ram. */
const SWIM = 160, RAM = 300;
/** It was tried out against ships at a thousand. Against slower ones it warns for longer and rams more slowly, so that one gets as far out of its line. */
export const huntWarning = ({ sailing }: Pick<TravelPace, 'sailing'>): number => Math.ceil(HUNT_TICKS.warn * 1_000 / sailing);
/** So long a ram may take. */
export const ramTicks = ({ sailing }: Pick<TravelPace, 'sailing'>): number => Math.ceil(40_000 / sailing);
const tiles = (many: number): number => many * TILE_SIZE_FIXED;
/** How wide it circles, how far beyond the ship a ram goes, and how far away a ship is out of its sight. */
export const RING = tiles(8), BEYOND = tiles(7), LOST = tiles(60);
/** Half as wide as the serpent's head pushes. */
const HEAD = tiles(.8);
export interface Hunt extends Vec2Fixed {
  readonly phase: HuntPhase; readonly sinceTick: bigint;
  /** Where the ram began and where it ends. Set from the warning on. */ readonly fromX: number; readonly fromY: number; readonly toX: number; readonly toY: number;
  /** Rams that hit nothing, and whether this one has struck already. */ readonly missed: number; readonly struck: boolean;
}
export interface Hunted extends Vec2Fixed { readonly heading: number; /** Fixed units in a tick. */ readonly way: number; readonly ship: Pick<Ship, 'length' | 'beam'> }
export type HuntEvent = 'struck' | 'spent' | null;

const far = (a: Vec2Fixed, b: Vec2Fixed): number => Math.hypot(a.x - b.x, a.y - b.y);
/** Where a serpent comes up: to one side of the bow, seen at once and never under the keel. */
export function huntPlace(seed: readonly (string | number | bigint)[], ship: Hunted): Vec2Fixed {
  const side = statelessRoll([...seed, 'hunt.side'], 2) === 0 ? -1 : 1, off = along(ship.heading + side * (6_000 + statelessRoll([...seed, 'hunt.turn'], 9_000)), RING + tiles(2));
  return { x: Math.round(ship.x + off.x), y: Math.round(ship.y + off.y) };
}
/** Whether its head lies against the hull: the hull is a line along the keel, half a beam wide. */
export function rammed(at: Vec2Fixed, { x, y, heading, ship }: Hunted): boolean {
  const bow = along(heading, 1_000), dx = at.x - x, dy = at.y - y, half = (ship.length - ship.beam) / 2 * TILE_SIZE_FIXED / 16;
  const on = Math.max(-half, Math.min(half, (dx * bow.x + dy * bow.y) / 1_000));
  return Math.hypot(dx - bow.x / 1_000 * on, dy - bow.y / 1_000 * on) <= ship.beam * TILE_SIZE_FIXED / 32 + HEAD;
}
const toward = (from: Vec2Fixed, to: Vec2Fixed, most: number): Vec2Fixed => { const way = far(from, to); return way <= most ? to : { x: Math.round(from.x + (to.x - from.x) * most / way), y: Math.round(from.y + (to.y - from.y) * most / way) }; };

/** One tick of a hunt. `rams`: so many misses and it gives up. */
export function stepHunt(hunt: Hunt, target: Hunted, tick: bigint, rams: number, pace: Pick<TravelPace, 'sailing'>): { readonly hunt: Hunt; readonly event: HuntEvent } {
  const warning = huntWarning(pace), ram = Math.max(1, Math.round(RAM * pace.sailing / 1_000));
  const age = Number(tick - hunt.sinceTick), next = (phase: HuntPhase, more: Partial<Hunt> = {}, event: HuntEvent = null) => ({ hunt: { ...hunt, ...more, phase, sinceTick: tick }, event }), stay = (more: Partial<Hunt> = {}, event: HuntEvent = null) => ({ hunt: { ...hunt, ...more }, event });
  if (hunt.phase === 'gone') return stay();
  if (hunt.phase === 'dive') return age >= HUNT_TICKS.dive ? next('gone') : stay();
  if (far(hunt, target) > LOST) return next('dive');
  // Near a ship it swims along with her, so a fast ship is circled like a slow one. Only while it warns, rams and lies dazed does she leave it behind.
  const wake = along(target.heading, Math.round(target.way)), beside = { x: hunt.x + wake.x, y: hunt.y + wake.y };
  switch (hunt.phase) {
    case 'rise': return age >= HUNT_TICKS.rise ? next('circle', beside) : stay(beside);
    case 'circle': {
      // It always turns the same way round the ship and is drawn to its ring.
      const dx = beside.x - target.x, dy = beside.y - target.y, way = Math.max(1, Math.hypot(dx, dy)), turn = .5, goal = { x: target.x + (dx * Math.cos(turn) - dy * Math.sin(turn)) / way * RING, y: target.y + (dx * Math.sin(turn) + dy * Math.cos(turn)) / way * RING };
      const at = toward(beside, goal, SWIM);
      const bow = along(target.heading, 1_000), before = (at.x - target.x) * bow.x + (at.y - target.y) * bow.y > 0;
      // It turns on the ship from ahead or abeam, where she sees it.
      if (age < HUNT_TICKS.circle || !before || far(at, target) > RING * 1.6) return stay(at);
      // It aims where a ship that holds its course and speed will be when it gets there.
      let aim: Vec2Fixed = target;
      for (let guess = 0; guess < 8; guess += 1) { const lead = along(target.heading, Math.round(target.way * (warning + far(at, aim) / ram))); aim = { x: target.x + lead.x, y: target.y + lead.y }; }
      const long = Math.max(1, far(at, aim));
      return next('warn', { ...at, fromX: Math.round(at.x), fromY: Math.round(at.y), toX: Math.round(at.x + (aim.x - at.x) * (long + BEYOND) / long), toY: Math.round(at.y + (aim.y - at.y) * (long + BEYOND) / long), struck: false });
    }
    case 'warn': return age >= warning ? next('ram') : stay();
    case 'ram': {
      const end = { x: hunt.toX, y: hunt.toY }, at = toward(hunt, end, ram), struck = !hunt.struck && rammed(at, target);
      if (struck) return stay({ ...at, struck }, 'struck');
      if (far(at, end) > 0) return stay(at);
      if (hunt.struck) return next('circle', at);
      return next('dazed', { ...at, missed: hunt.missed + 1 });
    }
    case 'dazed': return age < HUNT_TICKS.dazed ? stay() : hunt.missed >= rams ? next('dive', {}, 'spent') : next('circle');
  }
}
/** What a hit does to it: twice as much while it is dazed, nothing while it is under water. */
export const huntHurt = (phase: string): number => phase === 'dazed' ? 2 : phase === 'dive' || phase === 'gone' ? 0 : 1;
