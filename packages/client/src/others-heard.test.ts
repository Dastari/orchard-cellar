import { MAP_BIOME_IDS, biomeGround, footstep, surfaceGround } from '@orchard/sim';
import { FARM_LAND_GROUNDS } from '@orchard/sim/farm-land-rules';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, goodPoint, TILE_SIZE_FIXED, townLawOf, wildChest } from '@orchard/sim';
import { soundFor, type WorldSound } from '@orchard/engine/audio/recorded';
import { groundLoudness, OthersHeard, type HeardFrom, type OtherPlayer } from './others-heard.js';

const registry = bootstrapContentRegistry(), tiles = (value: number): number => Math.round(value * TILE_SIZE_FIXED);
const ear = (more: Partial<HeardFrom> = {}): HeardFrom => ({
  space: 0, listener: { x: 0, y: 0 }, tick: 100n, registry, raining: false, walls: [], groundAt: () => 'meadow', mountOf: () => null, aloft: () => false, ...more,
});
const other = (more: Partial<OtherPlayer> = {}): OtherPlayer => ({
  id: 'a', spaceId: 0, x: 0, y: 0, moving: false, low: false, deck: false, authorityTick: 100n, actionKind: 'none', actionStartedTick: 0n, equippedKind: 'copper_sword', ...more,
});
const WALK = 3.75, RUN = 5.6;
/** Two seconds of walking to and fro, `away` tiles from the listener. */
function along(away: number, pace: number, from: Partial<HeardFrom> = {}, who: Partial<OtherPlayer> = {}): WorldSound[] {
  const heard: WorldSound[] = [], ears = new OthersHeard(sound => heard.push(sound));
  let x = 0, step = pace / 20;
  for (let tick = 0; tick <= 40; tick += 1) {
    x += step; if (Math.abs(x) > .6) step = -step;
    const row = other({ x: tiles(x), y: tiles(-away), moving: true, authorityTick: BigInt(100 + tick), ...who });
    for (let picture = 0; picture < 3; picture += 1) ears.observe([row], ear({ tick: BigInt(100 + tick), ...from }));
  }
  return heard;
}

describe('the steps of others', () => {
  it('are heard as far as the rule of noise says: a walk three tiles, a run six, the low walk one', () => {
    const heard = (away: number, pace: number, who: Partial<OtherPlayer> = {}) => along(away, pace, {}, who).length > 0;
    expect([heard(2.5, WALK), heard(3.5, WALK), heard(5.5, RUN), heard(6.5, RUN)]).toEqual([true, false, true, false]);
    expect([heard(.8, WALK / 2, { low: true }), heard(1.5, WALK / 2, { low: true })]).toEqual([true, false]);
  });
  it('samples the deck under the feet when the sprite extends into the next tile', () => {
    // The anchor has passed y = -1, but the feet are still on row -2.
    const heard = along(1, WALK, { groundAt: (_, y, up) => y === -2 && up ? 'oak_bridge' : 'water' }, { deck: true });
    expect(soundFor(heard[0]!)).toBe('step_oak');
  });
  it('come at the pace of the feet, once for each stride and not for each picture', () => {
    const run = along(2, RUN).length, walk = along(2, WALK).length;
    expect(walk).toBeGreaterThanOrEqual(8); expect(walk).toBeLessThanOrEqual(10);
    expect(run).toBeGreaterThan(walk); expect(run).toBeLessThanOrEqual(15);
  });
  it('carry further on boards and stone, and less over sand, in the rain and through a wall', () => {
    const heard = (away: number, from: Partial<HeardFrom>) => along(away, WALK, from).length > 0;
    expect([heard(4.5, { groundAt: () => 'paving' }), heard(3.7, { groundAt: () => 'boardwalk' }), heard(3.7, {})]).toEqual([true, true, false]);
    expect([heard(2.5, { groundAt: () => 'beach' }), heard(2.5, { raining: true })]).toEqual([false, false]);
    const walls = [{ left: tiles(-9), right: tiles(9), top: tiles(-1.2), bottom: tiles(-1) }];
    expect(along(1.3, WALK, { walls })[0]?.recording).toBe('step_wall');
    expect(along(1.3, WALK)[0]?.recording).toBe('step_rug');
    expect([heard(2.5, { walls }), heard(1.3, { walls })]).toEqual([false, true]);
  });
  it.each([
    ['cobble', 'stone'], ['gravel', 'sand'], ['boardwalk', 'step_board'], ['oak_bridge', 'step_oak'],
    ['stone_bridge', 'step_slab'], ['wood', 'wood_hit'], ['meadow', 'step_rug'], ['rug', 'step_rug'],
    ['orchard_moss', 'step_moss'], ['snow', 'snow'], ['water', 'splash'],
  ])('keeps the sound of %s unless a wall stands between the walkers', (ground, recording) => {
    const groundAt = () => ground;
    expect(soundFor(along(.8, WALK, { groundAt })[0]!)).toBe(recording);
    const walls = [{ left: tiles(-9), right: tiles(9), top: tiles(-.6), bottom: tiles(-.4) }];
    if (ground === 'rug') expect(along(.8, WALK, { groundAt, walls })).toEqual([]);
    else expect(soundFor(along(.8, WALK, { groundAt, walls })[0]!)).toBe(ground === 'water' ? 'splash' : 'step_wall');
  });
  it('are none in the air, in a boat, on another level of the world and through a door', () => {
    expect(along(1, WALK, { aloft: () => true })).toEqual([]);
    expect(along(1, WALK, { mountOf: () => 'boat' })).toEqual([]);
    expect(along(1, WALK, {}, { spaceId: 7 })).toEqual([]);
    const heard: WorldSound[] = [], ears = new OthersHeard(sound => heard.push(sound));
    ears.observe([other({ x: tiles(40) })], ear()); ears.observe([other({ x: tiles(1), authorityTick: 101n })], ear());
    expect(heard).toEqual([]);
  });
  it('are hooves under a rider, eight tiles far', () => {
    expect(along(7.5, RUN, { mountOf: () => 'horse' })[0]).toMatchObject({ action: 'step', kind: 'horse' });
    expect(along(8.5, RUN, { mountOf: () => 'horse' })).toEqual([]);
  });
  it('are silent from somebody who stands', () => { expect(along(1, 0, {}, { moving: false })).toEqual([]); });
});

describe('a pull heard by another player', () => {
  it.each([['iron', 6], ['brass', 8], ['steel', 10]] as const)('sounds once at the %s chest and fades beyond its reach', (kind, reach) => {
    const lock = townLawOf(registry)!.locked.find(row => wildChest(row) && row.lock === kind)!, at = goodPoint(lock);
    const space = registry.spaces.get(lock.space)!.spaceId;
    const listen = (away: number, more: Partial<HeardFrom> = {}, equippedKind = 'pry_bar') => {
      const heard: unknown[] = [], ears = new OthersHeard((...args) => heard.push(args));
      const from = ear({ space, listener: { x: at.x + tiles(away), y: at.y }, ...more });
      const row = other({ x: at.x - tiles(1), y: at.y, spaceId: space, equippedKind, low: true });
      ears.observe([row], from);
      for (let frame = 0; frame < 3; frame++) ears.observe([{ ...row, actionKind: 'blow_pry', actionStartedTick: 100n }], from);
      return heard;
    };
    expect(listen(reach)).toEqual([[{ action: 'strike', recording: 'pry_bar', reach: reach * 1.6 }, at, space]]);
    expect(listen(reach + .1)).toEqual([]);
    expect(listen(reach, {}, 'lantern')).toHaveLength(1);
    expect(listen(reach / 2, { raining: true })).toHaveLength(1);
    expect(listen(reach / 2 + .1, { raining: true })).toEqual([]);
    const walls = [{ left: at.x + tiles(1), right: at.x + tiles(2), top: at.y - tiles(1), bottom: at.y + tiles(1) }];
    expect(listen(reach / 2 + .1, { walls })).toEqual([]);
    expect(listen(1, { tick: 107n })).toEqual([]);
  });
});

describe('the swings of others', () => {
  const swing = (away: number, kinds: readonly string[], more: Partial<OtherPlayer> = {}, from: Partial<HeardFrom> = {}): number => {
    let heard = 0; const ears = new OthersHeard(() => { heard += 1; });
    ears.observe([other({ y: tiles(-away) })], ear());
    for (const [index, actionKind] of kinds.entries()) for (let picture = 0; picture < 3; picture += 1) {
      ears.observe([other({ y: tiles(-away), actionKind, actionStartedTick: BigInt(100 + index), ...more })], ear({ tick: BigInt(100 + index), ...from }));
    }
    return heard;
  };
  it('are heard ten tiles far, once each, and not while the arm goes back', () => {
    expect(swing(9, ['blow_light_wind'])).toBe(0);
    expect(swing(9, ['blow_light_wind', 'blow_light'])).toBe(1);
    expect(swing(9, ['blow_light', 'blow_second'])).toBe(2);
    expect(swing(11, ['blow_light'])).toBe(0);
  });
  it('are quiet from the low walk', () => { expect([swing(2, ['blow_light'], { low: true }), swing(5, ['blow_light'], { low: true })]).toEqual([1, 0]); });
  it('are heard when the blow falls in the same tick in which the arm went back', () => {
    expect(swing(3, ['blow_light_wind', 'blow_light'], { actionStartedTick: 100n })).toBe(1);
  });
  it('do not come from the past', () => {
    expect(swing(2, ['blow_light'], {}, { tick: 200n })).toBe(0);
    let heard = 0; const ears = new OthersHeard(() => { heard += 1; });
    ears.observe([other({ actionKind: 'blow_light', actionStartedTick: 99n })], ear());
    expect(heard).toBe(0);
  });
});

it('knows how loud a ground is by the name its footsteps have', () => {
  expect(['boardwalk', 'oak_bridge', 'wood'].map(groundLoudness)).toEqual(['boards', 'boards', 'boards']);
  expect(['paving', 'stone_bridge', 'highland', 'desert_ridge', 'coastal_cliff'].map(groundLoudness)).toEqual(['hard', 'hard', 'hard', 'hard', 'hard']);
  expect(['beach', 'black_beach', 'volcanic_ash', 'snow', 'orchard_moss'].map(groundLoudness)).toEqual(['hushed', 'hushed', 'hushed', 'hushed', 'hushed']);
  expect(['meadow', 'dirt', 'forest', 'plains'].map(groundLoudness)).toEqual(['soft', 'soft', 'soft', 'soft']);
});

it('uses the same contact for the walker, other players and watchers on every ground', () => {
  for (const name of [...MAP_BIOME_IDS, ...FARM_LAND_GROUNDS, 'oak_bridge', 'stone_bridge', 'boardwalk', 'wood', 'carpet', 'stone']) {
    const { recording, ground } = footstep(name);
    expect(soundFor({ action: 'step', kind: name }), name).toBe(recording);
    expect([groundLoudness(name), surfaceGround(name), biomeGround(name)], name).toEqual([ground, ground, ground]);
  }
  expect(groundLoudness('carpet')).toBe('carpet');
  expect(groundLoudness('bogmoss')).toBe('hushed');
});
