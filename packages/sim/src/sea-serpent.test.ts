import { describe, expect, it } from 'vitest';
import { SIM_STEPS_PER_AUTHORITY_TICK } from './net-timing.js';
import { sailingShip, startSailing, stepSailing, type Helm, type Sailing } from './sailing.js';
import { HUNT_TICKS, LOST, RING, huntHurt, huntPlace, huntWarning, rammed, stepHunt, type Hunt, type HuntEvent } from './sea-serpent.js';
import { TILE_SIZE_FIXED } from './state.js';
import { USUAL_TRAVEL_PACE, pacedShip } from './travel-pace.js';

const pace = USUAL_TRAVEL_PACE, ship = pacedShip(sailingShip('orchard_sloop')!, pace), side = 2_048, water = { width: side, height: side, blocked: new Uint8Array(side * side) };
const hunted = (state: Sailing) => ({ x: state.x, y: state.y, heading: state.heading, way: state.speed * SIM_STEPS_PER_AUTHORITY_TICK / 256, ship });
/** A hunt over so many ticks. `steer` sees what a sailor sees. */
function hunt(steer: (now: Hunt, state: Sailing) => Helm, ticks: number, throttle = 2, rams = 3) {
  let state: Sailing = { ...startSailing(ship, { x: 1_000 * TILE_SIZE_FIXED, y: 1_000 * TILE_SIZE_FIXED, heading: 0 }), throttle };
  for (let step = 0; step < 300; step += 1) state = stepSailing(state, ship, water, { wind: 0, legs: 0, trim: 0 });
  let now: Hunt = { ...huntPlace([1], hunted(state)), phase: 'rise', sinceTick: 0n, fromX: 0, fromY: 0, toX: 0, toY: 0, missed: 0, struck: false };
  const events: Exclude<HuntEvent, null>[] = [], phases = new Set<string>(); let widest = 0, longest = 0;
  for (let tick = 1; tick <= ticks; tick += 1) {
    const before = now, helm = steer(now, state);
    for (let step = 0; step < SIM_STEPS_PER_AUTHORITY_TICK; step += 1) state = stepSailing({ ...state, steer: helm }, ship, water, { wind: 0, legs: 0, trim: 0 });
    const { hunt: next, event } = stepHunt(now, hunted(state), BigInt(tick), rams, pace); now = next; phases.add(now.phase);
    if (event !== null) events.push(event);
    longest = Math.max(longest, Math.hypot(now.x - before.x, now.y - before.y)); if (now.phase === 'circle' && tick - Number(now.sinceTick) > 50) widest = Math.max(widest, Math.hypot(now.x - state.x, now.y - state.y));
  }
  return { events, phases, widest, longest, now, state };
}
/** Turns away from the line on the water, as a player would who sees it. */
const dodge = (now: Hunt, state: Sailing): Helm => {
  if (now.phase !== 'warn' && now.phase !== 'ram') return 0;
  const angle = state.heading / 65_536 * Math.PI * 2, bow = { x: Math.sin(angle), y: -Math.cos(angle) }, line = { x: now.toX - now.fromX, y: now.toY - now.fromY };
  return bow.x * line.y - bow.y * line.x > 0 ? 1 : -1;
};

describe('the hunt of the serpent', () => {
  it('hits a ship that holds its course', () => {
    const { events } = hunt(() => 0, 700); expect(events.filter(event => event === 'struck').length).toBeGreaterThanOrEqual(2); expect(events).not.toContain('spent');
  });
  it('misses a ship that turns out of the line, and gives up after enough misses', () => {
    const { events, now, phases } = hunt(dodge, 1_200); expect(events).toEqual(['spent']); expect(now).toMatchObject({ phase: 'gone', missed: 3 }); expect([...phases]).toEqual(['rise', 'circle', 'warn', 'ram', 'dazed', 'dive', 'gone']);
  });
  it('hits a ship that only lies still', () => { expect(hunt(() => 0, 400, 0).events.length).toBeGreaterThan(0); });
  it('keeps to its ring round a ship under full sail and never jumps', () => {
    const { widest, longest } = hunt(() => 0, 700); expect(widest).toBeLessThan(RING * 1.7); expect(longest).toBeLessThan(TILE_SIZE_FIXED * 1.3);
  });
  it('shows the line of its ram at least a second and a half before', () => { expect(HUNT_TICKS.warn).toBeGreaterThanOrEqual(30); });
  it('warns a slower ship for longer, so that she gets as far as ever before the ram', () => { expect(huntWarning({ sailing: 1_000 })).toBe(HUNT_TICKS.warn); expect(huntWarning(pace) * ship.topSpeed).toBeGreaterThanOrEqual(HUNT_TICKS.warn * sailingShip('orchard_sloop')!.topSpeed * .999); });
  it('strikes at most once in one ram', () => {
    const { state } = hunt(() => 0, 1, 0), at = hunted(state); let now: Hunt = { x: at.x - 1_500, y: at.y, phase: 'ram', sinceTick: 0n, fromX: at.x - 1_500, fromY: at.y, toX: at.x + 1_500, toY: at.y, missed: 0, struck: false }, struck = 0;
    for (let tick = 1n; now.phase === 'ram'; tick += 1n) { const next = stepHunt(now, at, tick, 3, pace); now = next.hunt; if (next.event === 'struck') struck += 1; }
    expect(struck).toBe(1); expect(now).toMatchObject({ phase: 'circle', missed: 0 });
  });
  it('lets go of a ship that is far away', () => {
    const { state } = hunt(() => 0, 1), at = hunted(state), now: Hunt = { x: at.x + LOST + 1, y: at.y, phase: 'circle', sinceTick: 0n, fromX: 0, fromY: 0, toX: 0, toY: 0, missed: 0, struck: false };
    expect(stepHunt(now, at, 1n, 3, pace)).toMatchObject({ hunt: { phase: 'dive' }, event: null });
  });
  it('feels the hull along the keel, not a circle round it', () => {
    const at = { x: 0, y: 0, heading: 0, way: 0, ship }, long = ship.length * 8;
    expect(rammed({ x: 0, y: -long }, at)).toBe(true); expect(rammed({ x: long, y: 0 }, at)).toBe(false); expect(rammed({ x: long, y: 0 }, { ...at, heading: 16_384 })).toBe(true);
  });
  it('is open to blows while it is dazed and safe below', () => { expect(['circle', 'warn', 'ram', 'dazed', 'dive', 'gone'].map(huntHurt)).toEqual([1, 1, 1, 2, 0, 0]); });
});
