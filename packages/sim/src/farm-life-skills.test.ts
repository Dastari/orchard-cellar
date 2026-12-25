import { describe, expect, it } from 'vitest';
import * as sim from './index.js';

const registry = sim.bootstrapContentRegistry();
const at = (id: string, rank: number) => sim.farmingSkillEffects(registry, rank === 0 ? {} : { [id]: rank });
const open: sim.CollisionMap = { width: 60, height: 60, blocked: new Uint8Array(3_600) };
const tile = sim.TILE_SIZE_FIXED;

describe('farming skills: rank 0, 1 and the last rank', () => {
  it('Grafting gives one more for every second fruit', () => {
    const harvest = registry.resources.get('resource:tree_apple')!.fruitHarvest!, tree = { id: 1n, kind: 'tree_apple', activationOrdinal: 0 };
    expect([0, 1].map((rank) => sim.fruitYield(registry, tree, harvest, 6, at('grafting', rank), 1).fruit)).toEqual([[1, 1, 1, 1, 1, 1], [1, 2, 1, 2, 1, 2]]);
  });

  it('Master Angler shortens the wait and lifts the catch by five points a rank', () => {
    const ranks = [0, 1, 3].map((rank) => at('master_angler', rank).masterAngler);
    expect(ranks.map(sim.fishingCastTicks)).toEqual([80n, 70n, 50n]);
    const better = (rank: number) => {
      let good = 0;
      for (let seed = 0; seed < 8_000; seed += 1) good += Number(sim.fishingCatchQuality(['angler', seed], 10, sim.anglerCatchModifiers(rank)) !== 'common');
      return good / 8_000;
    };
    expect(better(1) - better(0)).toBeCloseTo(0.05, 1);
    expect(better(3) - better(0)).toBeCloseTo(0.15, 1);
  });

  it('Master Forester doubles wood 15% of the time per rank and starts the stump ahead', () => {
    const doubled = (rank: number) => {
      let count = 0;
      for (let seed = 0; seed < 10_000; seed += 1) count += Number(sim.foresterDoublesWood(at('master_forester', rank).masterForester, [seed]));
      return count / 10_000;
    };
    expect(doubled(0)).toBe(0);
    expect(doubled(1)).toBeCloseTo(0.15, 1);
    expect(doubled(3)).toBeCloseTo(0.45, 1);
    expect([0, 1, 3].map(sim.foresterStumpProgress)).toEqual([0, 1, 3]);
    // One step of growth keeps its 37.5 real-second cadence (24 steps = 15 real minutes).
    expect(sim.TREE_REGROWTH_SWEEP_TICKS * 24).toBe(sim.REAL_QUARTER_TICKS);
  });

  it('Herd Keeper gathers from the animals that grow wool or feathers, once a day', () => {
    const produce = (species: string) => sim.runtimeCreatureDefinition(registry, species)?.husbandry;
    const ready = { produceReady: true, following: false }, empty = { produceReady: false, following: false };
    expect(['sheep', 'chicken', 'rooster', 'duck', 'goose'].map((species) => produce(species)?.produce))
      .toEqual(['item:wool', 'item:feather', 'item:feather', 'item:feather', 'item:feather']);
    expect(sim.animalCareAction(produce('sheep'), at('herd_keeper', 0), ready)).toBe('none');
    expect(sim.animalCareAction(produce('sheep'), at('herd_keeper', 1), ready)).toBe('gather');
    expect(sim.animalCareAction(produce('sheep'), at('herd_keeper', 2), empty)).toBe('wait');
    expect(sim.animalCareAction(produce('cow'), at('herd_keeper', 2), ready)).toBe('none');
    expect([0, 1, 2].map((rank) => sim.animalProduceQuantity(at('herd_keeper', rank)))).toEqual([0, 1, 2]);
    expect(sim.ANIMAL_PRODUCE_TICKS).toBe(BigInt(sim.REAL_QUARTER_TICKS));
  });

  it('Animal Friend befriends walking farm animals and nothing wild', () => {
    const care = (species: string, rank: number, following = false) => sim.animalCareAction(
      sim.runtimeCreatureDefinition(registry, species)?.husbandry, at('animal_friend', rank), { produceReady: true, following });
    expect(care('cow', 0)).toBe('none');
    for (const species of ['cow', 'sheep', 'pig', 'chicken', 'rooster']) expect(care(species, 1), species).toBe('befriend');
    expect(care('cow', 2, true)).toBe('release');
    for (const species of ['duck', 'goose', 'horse', 'bee', 'vulture']) expect(care(species, 2), species).toBe('none');
    expect(sim.ANIMAL_FRIEND_TICKS).toBe(6_000n);
  });

  it('Beekeeping empties a wild hive four combs at a time, and Hive Keeper takes more for less honey', () => {
    expect([0, 1].map((rank) => at('beekeeping', rank).beekeeping)).toEqual([false, true]);
    const gather = (honey: number, rank: number) => sim.wildHiveHoneycombs(honey, at('hive_keeper', rank));
    expect(gather(24, 0)).toEqual({ combs: 0, honey: 24 });
    expect(gather(60, 0)).toEqual({ combs: 2, honey: 10 });
    expect(gather(250, 0)).toEqual({ combs: 4, honey: 150 });
    expect(gather(250, 1).combs).toBe(6);
    expect(gather(250, 3).combs).toBe(10);
    expect(250 - gather(250, 3).honey).toBe(170);
    // A hive that filled up before the limit gives ten combs in all, not forty.
    let honey = 1_000, combs = 0;
    for (let visit = 0; visit < 5; visit += 1) { const got = gather(honey, 0); honey = got.honey; combs += got.combs; }
    expect(combs).toBe(10);
  });

  it('fills a kept beehive over time without losing the comb in progress', () => {
    const beehive = registry.objects.get('object:beehive')!.components.farming!.beehive!;
    expect(beehive.ticksPerComb * 4).toBe(sim.REAL_QUARTER_TICKS);
    const check = (ticks: bigint, rank: number) => sim.beehiveHoneycombs(beehive, 100n, 100n + ticks, at('hive_keeper', rank));
    expect(check(4_499n, 0)).toEqual({ combs: 0, capacity: 4, fillingSinceTick: 100n });
    expect(check(10_000n, 0)).toEqual({ combs: 2, capacity: 4, fillingSinceTick: 9_100n });
    expect(check(900_000n, 0)).toEqual({ combs: 4, capacity: 4, fillingSinceTick: 900_100n });
    expect(check(3_913n, 1).combs).toBe(1);
    expect(check(3_103n, 3).combs).toBe(1);
    expect(check(900_000n, 3)).toMatchObject({ combs: 10, capacity: 10 });
  });
});

describe('a following animal', () => {
  const animal = (x: number, y: number): sim.AmbientWildlifeState => ({ id: 7n, position: { x: x * tile, y: y * tile }, home: { x: 0, y: 0 },
    facing: 'down', moving: false, activity: 'rest', nextDecisionTick: 0 });
  const follow = (state: sim.AmbientWildlifeState, friend: sim.Vec2Fixed, ticks: number, collision = open) => {
    let next = state;
    for (let tick = 1; tick <= ticks; tick += 1) next = sim.stepFollowingWildlife(next, { authorityTick: tick, collision, friend, pace: sim.USUAL_TRAVEL_PACE });
    return next;
  };
  it('walks up to its friend, then rests without changing', () => {
    const friend = { x: 30 * tile, y: 20 * tile };
    const arrived = follow(animal(20, 24), friend, 200);
    const distance = Math.hypot(arrived.position.x - friend.x, arrived.position.y - friend.y) / tile;
    expect(distance).toBeGreaterThan(1);
    expect(distance).toBeLessThanOrEqual(1.5);
    expect(arrived).toMatchObject({ moving: false, activity: 'rest' });
    expect(follow(arrived, friend, 1)).toBe(arrived);
  });
  it('keeps up with a walking player', () => {
    let state = animal(10, 20);
    let friend = { x: 11 * tile, y: 20 * tile };
    for (let tick = 0; tick < 200; tick += 1) {
      friend = { x: friend.x + 48, y: friend.y };
      state = sim.stepFollowingWildlife(state, { authorityTick: tick, collision: open, friend, pace: sim.USUAL_TRAVEL_PACE });
    }
    expect((friend.x - state.position.x) / tile).toBeLessThan(5);
  });
  it('stays where it is when its friend is far away, and never walks through a wall', () => {
    const lost = animal(5, 5);
    expect(follow(lost, { x: 50 * tile, y: 5 * tile }, 20)).toBe(lost);
    const blocked = new Uint8Array(3_600);
    for (let y = 0; y < 60; y += 1) blocked[y * 60 + 15] = 1;
    const stopped = follow(animal(10, 10), { x: 20 * tile, y: 10 * tile }, 400, { ...open, blocked });
    expect(stopped.position.x).toBeLessThan(15 * tile);
    expect(stopped.moving).toBe(false);
  });
});

it('gives honeycomb a source, a recipe for the hive and a use', () => {
  expect(registry.recipes.get('recipe:beehive')?.skillRequirement).toEqual({ skillNode: 'beekeeping', minimumRank: 1 });
  expect(sim.runtimeRecipeSkillSatisfied(registry, 'beehive', {})).toBe(false);
  expect(sim.runtimeRecipeSkillSatisfied(registry, 'beehive', { beekeeping: 1 })).toBe(true);
  expect(registry.processes.get('process:press_honeycomb')?.outputs).toEqual([{ item: 'item:beeswax', count: 1 }]);
  expect(sim.runtimeHomesteadBuildDefinition(registry, 'beehive')).toMatchObject({ itemKind: 'beehive', recipeId: 'beehive' });
  expect(registry.items.get('item:beeswax')?.tags).not.toContain('material.pending_source');
});
