import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED } from './state.js';
import {
  calmLook, COVER, DOUBT_TICKS, LOOK_EVERY_TICKS, MOST_COVER, TURN_WARNING_TICKS, coverOf, hearsNoise, lookAgain, looksAtTick, lowWalkSpeedPermille,
  noiseReach, shroudStep, sightShare, ticksToBeSure, type Doubt,
} from './watching.js';

const tiles = (value: number) => value * TILE_SIZE_FIXED;
const person = { sightTiles: 8, sightDegrees: 100, hearingPermille: 1_000 };
const deer = { sightTiles: 6, sightDegrees: 240, hearingPermille: 1_500 };
const watcher = { x: 0, y: 0, facing: 'down' as const };
const night = { light: 0, low: false, still: false };

describe('cover', () => {
  it('adds up as in the plan', () => {
    expect(coverOf({ light: 1, low: false, still: false })).toBe(0);
    expect(coverOf(night)).toBe(50);
    expect(coverOf({ ...night, low: true })).toBe(70);
    expect(coverOf({ light: .5, low: true, still: false, plant: 'tall_grass' })).toBe(75);
  });
  it('never makes anybody quite invisible', () => {
    expect(coverOf({ ...night, low: true, still: true, plant: 'bush', wet: true, clothes: 'dark', skill: 40 })).toBe(MOST_COVER);
    expect(sightShare(watcher, person, { x: 0, y: tiles(.9) }, MOST_COVER)).not.toBeNull();
  });
  it('counts grass only for the low, a crowd only for the upright, dark clothes only in the dark', () => {
    expect(coverOf({ ...night, plant: 'tall_grass' })).toBe(COVER.darkness);
    expect(coverOf({ light: 1, low: true, still: false, crowd: true })).toBe(COVER.low);
    expect(coverOf({ light: 1, low: false, still: false, crowd: true })).toBe(COVER.crowd);
    expect(coverOf({ light: 1, low: false, still: false, clothes: 'dark' })).toBe(0);
    expect(coverOf({ ...night, clothes: 'bright' })).toBe(45);
  });
  it('tells others only one of four steps', () => {
    expect([0, 29, 30, 49, 50, 74, 75, 95].map(shroudStep)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });
});

describe('seeing', () => {
  it('reaches ahead and not behind', () => {
    expect(sightShare(watcher, person, { x: 0, y: tiles(7) }, 0)).toBeCloseTo(7 / 8);
    expect(sightShare(watcher, person, { x: 0, y: -tiles(2) }, 0)).toBeNull();
    expect(sightShare(watcher, person, { x: tiles(3), y: 0 }, 0)).toBeNull();
    expect(sightShare(watcher, deer, { x: tiles(3), y: -tiles(1) }, 0)).not.toBeNull();
    expect(sightShare(watcher, deer, { x: 0, y: -tiles(3) }, 0)).toBeNull();
  });
  it('is cut short by cover, and drawn out by a light in the hand', () => {
    expect(sightShare(watcher, person, { x: 0, y: tiles(4.1) }, 50)).toBeNull();
    expect(sightShare(watcher, person, { x: 0, y: tiles(3.9) }, 50)).not.toBeNull();
    expect(sightShare(watcher, person, { x: 0, y: tiles(10.3) }, 20, true)).not.toBeNull();
    expect(sightShare(watcher, person, { x: 0, y: tiles(10.5) }, 20, true)).toBeNull();
  });
});

describe('hearing', () => {
  it('knows the step, the ground and the rain', () => {
    expect(noiseReach('still')).toBe(0);
    expect(noiseReach('low')).toBe(tiles(1));
    expect(noiseReach('run', { ground: 'hard', mailPieces: 4 })).toBe(Math.round(tiles(8 * 1.6)));
    expect(noiseReach('walk', { rain: true })).toBe(tiles(1.5));
    // The ground is for feet. A fight is as loud on moss as on boards.
    expect(noiseReach('fight', { ground: 'carpet', mailPieces: 4 })).toBe(tiles(10));
  });
  it('goes round corners, and a wall halves it', () => {
    const noise = (away: number) => ({ x: 0, y: -tiles(away), reach: noiseReach('walk') });
    expect(hearsNoise(watcher, person, noise(2.9), () => false)).toBe(true);
    expect(hearsNoise(watcher, person, noise(2.9), () => true)).toBe(false);
    expect(hearsNoise(watcher, person, noise(1.4), () => { throw new Error('need not ask'); })).toBe(true);
    expect(hearsNoise(watcher, person, noise(3.1), () => { throw new Error('need not ask'); })).toBe(false);
    expect(hearsNoise(watcher, deer, noise(4.4), () => false)).toBe(true);
  });
});

describe('a watcher in doubt', () => {
  const doubt = (outcome: ReturnType<typeof lookAgain>): Doubt => {
    if (outcome.mood !== 'doubt') throw new Error(outcome.mood);
    return outcome.doubt;
  };
  it('is sure after half a second close by and two and a half at the edge', () => {
    expect(ticksToBeSure(0)).toBe(10);
    expect(ticksToBeSure(1)).toBe(50);
    let state: Doubt | null = null, tick = 100n;
    for (; ; tick += BigInt(LOOK_EVERY_TICKS)) {
      const outcome = lookAgain(state, 0, false, tick);
      if (outcome.mood === 'sure') break;
      state = doubt(outcome);
    }
    expect(tick - 100n).toBe(10n);
  });
  it('writes nothing while nothing changes', () => {
    const seen = doubt(lookAgain(null, .5, false, 100n));
    expect(doubt(lookAgain(seen, .5, false, 105n))).toBe(seen);
    expect(doubt(lookAgain(seen, 1, false, 105n))).toBe(seen);
    expect(doubt(lookAgain(seen, .1, false, 105n)).dueTick).toBeLessThan(seen.dueTick);
    const lost = doubt(lookAgain(seen, null, false, 110n));
    expect(doubt(lookAgain(lost, null, false, 115n))).toBe(lost);
    expect(doubt(lookAgain(lost, null, true, 115n))).toBe(lost);
  });
  it('only looks up at a noise, and calms down when nothing comes', () => {
    const heard = doubt(lookAgain(null, null, true, 100n));
    expect(heard).toEqual({ seen: false, dueTick: 100n + BigInt(DOUBT_TICKS) });
    expect(lookAgain(heard, null, false, heard.dueTick - 1n).mood).toBe('doubt');
    expect(lookAgain(heard, null, false, heard.dueTick)).toEqual({ mood: 'calm' });
    expect(lookAgain(null, null, false, 100n)).toEqual({ mood: 'calm' });
  });
  it('starts afresh when it loses sight for a moment', () => {
    const lost = doubt(lookAgain(doubt(lookAgain(null, 0, false, 100n)), null, false, 105n));
    expect(lookAgain(lost, 0, false, 110n)).toEqual({ mood: 'doubt', doubt: { seen: true, dueTick: 120n } });
  });
  it('has forgotten everything after a time without looking', () => {
    const seen = doubt(lookAgain(null, 0, false, 100n));
    expect(lookAgain(seen, 0, false, 115n)).toEqual({ mood: 'sure' });
    expect(lookAgain(seen, 0, false, 5_000n)).toEqual({ mood: 'doubt', doubt: { seen: true, dueTick: 5_010n } });
    expect(lookAgain(seen, null, false, 5_000n)).toEqual({ mood: 'calm' });
  });
});

it('looks four times a second, neighbours in turn', () => {
  const looks = (id: bigint) => Array.from({ length: 20 }, (_, tick) => looksAtTick(id, BigInt(tick))).filter(Boolean).length;
  expect(looks(1n)).toBe(4);
  expect(looksAtTick(1n, 4n)).toBe(true);
  expect(looksAtTick(2n, 4n)).toBe(false);
});
it('halves whatever speed the way allows', () => {
  expect(lowWalkSpeedPermille(1_000)).toBe(500);
  expect(lowWalkSpeedPermille(1_060)).toBe(530);
});

describe('a calm watcher', () => {
  it('looks ahead and to both sides, never back, and warns half a second before', () => {
    const seen = new Set<string>(); let last = calmLook(7n, 0n, 'down'), turns = 0;
    for (let tick = 1n; tick < 2_000n; tick += 1n) {
      const now = calmLook(7n, tick, 'down'); seen.add(now.facing);
      if (now.facing !== last.facing) { turns += 1; expect(last.turning).toBe(true); expect(calmLook(7n, tick - BigInt(TURN_WARNING_TICKS), 'down').turning).toBe(true); }
      last = now;
    }
    expect([...seen].sort()).toEqual(['down', 'left', 'right']); expect(turns).toBeGreaterThan(8);
  });
  it('does not turn together with its neighbour', () => {
    const at = (id: bigint) => Array.from({ length: 400 }, (_, tick) => calmLook(id, BigInt(tick), 'up').facing).join();
    expect(at(1n)).not.toBe(at(2n));
  });
});
