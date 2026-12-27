import { describe, expect, it } from 'vitest';
import { casts, LOUD_TILES, NOISE_TICKS, noiseStands, noiseWaves, ownReach, whoHears, type Doing, type Heard } from './noises.js';
import { TILE_SIZE_FIXED } from './state.js';
import { looksAtTick, NOISE_TILES, noiseReach } from './watching.js';

const at = (x: number, spaceId = 0) => ({ x: x * TILE_SIZE_FIXED, y: 0, spaceId });
const calm = { raining: false, hearing: () => 1_000, walled: () => false };

describe('who hears a noise at a place', () => {
  const shout = { ...at(0), reach: noiseReach('shout') }, near = at(7), far = at(14), beyond = at(15), elsewhere = at(1, 4);
  it('is everybody in the same room as far as it reaches', () => { expect(whoHears(shout, [near, far, beyond, elsewhere], calm)).toEqual([near, far]); });
  it('is only half of them behind a wall or in the rain, and a quarter behind both', () => {
    expect(whoHears(shout, [near, far], { ...calm, walled: () => true })).toEqual([near]);
    expect(whoHears(shout, [near, far], { ...calm, raining: true })).toEqual([near]);
    expect(whoHears(shout, [at(3), near], { ...calm, raining: true, walled: () => true })).toEqual([at(3)]);
  });
  it('hears further with sharp ears and only half as far asleep', () => {
    expect(whoHears(shout, [beyond], { ...calm, hearing: () => 1_500 })).toEqual([beyond]);
    expect(whoHears(shout, [near, far], { ...calm, hearing: () => 500 })).toEqual([near]);
  });
  it('asks for a wall only where one could make the difference', () => {
    const asked: object[] = [];
    whoHears(shout, [near, far, beyond], { ...calm, walled: listener => { asked.push(listener); return false; } });
    expect(asked).toEqual([far]);
  });
});

describe('the moment of a noise', () => {
  it('is heard exactly once by everybody who takes turns with looking', () => {
    for (let watcher = 0n; watcher < 9n; watcher += 1n) {
      let times = 0;
      for (let tick = 90n; tick < 130n; tick += 1n) if (noiseStands(100n, tick) && looksAtTick(watcher, tick)) times += 1;
      expect(times, String(watcher)).toBe(1);
    }
    expect([noiseStands(100n, 100n), noiseStands(100n, 101n), noiseStands(100n, 100n + NOISE_TICKS), noiseStands(100n, 101n + NOISE_TICKS)]).toEqual([false, true, true, false]);
  });
});

describe('how far one is heard', () => {
  const still: Doing = { moving: false, low: false, actionKind: 'none', actionStartedTick: 0n };
  const quiet: Heard = { running: false, ridesHorse: false, casting: false, picksLock: false, rustles: false, ground: 'soft', raining: false };
  const tiles = (doing: Partial<Doing>, heard: Partial<Heard> = {}) => ownReach({ ...still, ...doing }, { ...quiet, ...heard }, 100n) / TILE_SIZE_FIXED;
  it('is the loudest of all that one does', () => {
    expect([tiles({}), tiles({ moving: true, low: true }), tiles({ moving: true }), tiles({ moving: true }, { running: true }), tiles({ moving: true }, { ridesHorse: true })]).toEqual([0, 1, 3, 6, 8]);
    expect([tiles({}, { ridesHorse: true }), tiles({}, { casting: true }), tiles({}, { picksLock: true }), tiles({ moving: true, low: true }, { rustles: true })]).toEqual([0, 6, 2, 2]);
    expect(tiles({ moving: true, actionKind: 'swing_axe', actionStartedTick: 98n }, { casting: true })).toBe(10);
    expect(tiles({ moving: true }, { raining: true })).toBe(1.5);
  });
  it('is shown as none, one, two or three waves', () => {
    expect([0, 1, 2, 2.01, 6, 6.01, 14].map(reach => noiseWaves(reach * TILE_SIZE_FIXED))).toEqual([0, 1, 1, 2, 2, 3, 3]);
    // Running on boards is louder than on grass, and one can see it.
    expect([noiseWaves(noiseReach('run')), noiseWaves(noiseReach('run', { ground: 'boards' })), noiseWaves(noiseReach('low', { ground: 'hard' }))]).toEqual([2, 3, 1]);
  });
  it('is loud from work and a fight on, and not from a step or a door', () => {
    expect([NOISE_TILES.work, NOISE_TILES.fight, NOISE_TILES.hook, NOISE_TILES.shout].every(reach => reach >= LOUD_TILES)).toBe(true);
    expect([NOISE_TILES.walk, NOISE_TILES.run, NOISE_TILES.door, NOISE_TILES.rope, NOISE_TILES.spell].some(reach => reach >= LOUD_TILES)).toBe(false);
  });
  it('counts a spell while it gathers and half a second after it', () => { expect([casts([], 100n), casts([{ release: 0n }], 100n), casts([{ release: 91n }], 100n), casts([{ release: 90n }], 100n)]).toEqual([false, true, true, false]); });
});
