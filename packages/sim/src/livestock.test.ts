import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import {
  animalGiftsReady, animalGoods, barnDoor, barnHours, beePace, farmAnimalGrown, farmAnimalHand, farmAnimalLook, farmFlowers, farmLivestock, homeWithRoom, INSIDE_BARN,
  livestockOfYoung, mayStroke, newFarmAnimal, settleFarmAnimals, stepFarmAnimal, strokedAnimal, givenAnimal, winterOnFarmDay, type FarmAnimalState, type MovingFarmAnimal,
} from './livestock.js';
import { changedPace } from './calendar-pace.js';
import { seasonAtCalendarTick } from './season-ticks.js';
import { TILE_SIZE_FIXED, type CollisionMap } from './state.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime, DAYS_PER_SEASON } from './time.js';

const registry = bootstrapContentRegistry(), rules = farmLivestock(registry)!;
const of = (species: string) => registry.creatures.get(`creature:${species}`)!.livestock!;
const sheep = of('sheep'), cow = of('cow'), hen = of('chicken');
const animal = (change: Partial<FarmAnimalState> = {}): FarmAnimalState => ({ ...newFarmAnimal(rules, 0), ...change });
const WINTER = DAYS_PER_SEASON * 3, novice = { farmingLevel: 1, herdKeeper: 0 };
/** Cares for the animal like a farmer who comes every day. */
const strokedFor = (days: number): FarmAnimalState => {
  let row = animal();
  for (let day = 0; day < days; day += 1) row = settleFarmAnimals(rules, [strokedAnimal(row, day)], 99, day + 1).animals[0]!;
  return row;
};

describe('an animal of the farm', () => {
  it('grows in its days and gives nothing before', () => {
    for (const livestock of [sheep, cow, hen]) {
      const young = animal();
      expect(farmAnimalGrown(livestock, young, livestock.growDays - 1)).toBe(false); expect(farmAnimalLook(livestock, young, livestock.growDays - 1)).toBe('young');
      expect(animalGiftsReady(livestock, young, livestock.growDays - 1)).toBe(0); expect(animalGoods(registry, livestock, young, livestock.growDays - 1, novice)).toBeNull();
      expect(animalGiftsReady(livestock, young, livestock.growDays)).toBe(1); expect(farmAnimalLook(livestock, young, livestock.growDays)).toBe('plain');
    }
  });

  it('wears a coat that is shorn, comes back half, and then whole', () => {
    const shorn = givenAnimal(animal(), 10), looks = [10, 11, 12].map((day) => farmAnimalLook(sheep, shorn, day));
    expect(looks).toEqual(['shorn', 'half', 'plain']); expect(animalGiftsReady(sheep, shorn, 11)).toBe(0); expect(animalGiftsReady(sheep, shorn, 12)).toBe(1);
    expect(animalGiftsReady(sheep, shorn, 40)).toBe(1);
    // Only wool can be seen from afar.
    expect(farmAnimalLook(cow, givenAnimal(animal(), 10), 10)).toBe('plain');
  });

  it('lays an egg a day until the nest is full, and no more', () => {
    const laid = givenAnimal(animal(), 10);
    expect([10, 11, 12, 13, 30].map((day) => animalGiftsReady(hen, laid, day))).toEqual([0, 1, 2, 3, 3]);
  });

  it('wants shears for wool and a bucket for milk; without them it can still be stroked, once a day', () => {
    const ready = animal({ givenDay: 0 }), none = () => false, all = () => true;
    expect(farmAnimalHand(sheep, ready, 9, all)).toBe('gather'); expect(farmAnimalHand(sheep, ready, 9, none)).toBe('stroke');
    const stroked = strokedAnimal(ready, 9);
    expect(mayStroke(stroked, 9)).toBe(false); expect(mayStroke(stroked, 10)).toBe(true);
    expect(farmAnimalHand(sheep, stroked, 9, none)).toBe('needs_tool'); expect(farmAnimalHand(cow, stroked, 9, (item) => item === 'bucket')).toBe('gather');
    expect(farmAnimalHand(sheep, givenAnimal(stroked, 9), 9, all)).toBe('content');
    // Eggs lie in the nest, never under the hand.
    expect(farmAnimalHand(hen, ready, 9, all)).toBe('stroke');
  });
});

describe('care', () => {
  it('comes from a hand every day, never from hay alone', () => {
    const alone = settleFarmAnimals(rules, [animal({ care: rules.leastCare })], 0, WINTER).animals[0]!;
    expect(alone.care).toBeLessThanOrEqual(rules.contentCare); expect(strokedFor(8).care).toBeGreaterThan(rules.plentyCare);
    expect(settleFarmAnimals(rules, [animal({ care: 90 })], 0, 1).animals[0]!.care).toBeLessThanOrEqual(90);
  });

  it('gives more and finer goods; machines and neglect give neither', () => {
    const loved = { ...strokedFor(9), givenDay: 0 }, poor = animal({ care: rules.leastCare });
    const best = animalGoods(registry, cow, loved, 9, { farmingLevel: 60, herdKeeper: 0 })!, worst = animalGoods(registry, cow, poor, 9, novice)!;
    expect(best.quantity).toBeGreaterThan(worst.quantity); expect(best.stars).toBeGreaterThanOrEqual(4); expect(worst.stars).toBe(0);
    expect(best.itemKind).toBe('milk'); expect(animalGoods(registry, cow, loved, 9, { farmingLevel: 1, herdKeeper: 2 })!.quantity).toBe(best.quantity + 2);
  });

  it('eats one hay a day in winter only, and goes hungry without', () => {
    const herd = [animal({ settledDay: WINTER - 2 }), animal({ settledDay: WINTER - 2 })];
    const fed = settleFarmAnimals(rules, herd, 24, WINTER + 2);
    expect(fed.hayEaten).toBe(4); expect(fed.animals.every(({ hungry }) => !hungry)).toBe(true); expect(fed.animals.every(({ settledDay }) => settledDay === WINTER + 2)).toBe(true);
    const short = settleFarmAnimals(rules, herd, 3, WINTER + 2);
    expect(short.hayEaten).toBe(3); expect(short.animals.map(({ hungry }) => hungry)).toEqual([false, true]); expect(short.animals[1]!.care).toBeLessThan(fed.animals[1]!.care);
  });

  it('has the winter of the world, and eats once per world day even when care settles more often', () => {
    const DAY = BigInt(AUTHORITY_TICKS_PER_DAY), old = winterOnFarmDay(0n), rows = changedPace(0n, 0n, 200), long = winterOnFarmDay(rows);
    const days = Array.from({ length: 120 }, (_, day) => day), year = days.slice(0, 53);
    for (const day of days) expect(old(day) !== null).toBe(seasonAtCalendarTick(BigInt(day) * DAY) === 'winter');
    expect(year.filter(long).length).toBe(13); expect(year.filter(old).length).toBeGreaterThan(9);
    let row = animal(), hay = 99; for (const day of year) { const settled = settleFarmAnimals(rules, [row], hay, day + 1, long); row = settled.animals[0]!; hay -= settled.hayEaten; }
    expect(99 - hay).toBe(3); expect(row.hungry).toBe(false);
  });
  it('feeds nine animals through a change of pace and remembers which missed out across settlements', () => {
    const start = BigInt(WINTER * AUTHORITY_TICKS_PER_DAY);
    const slow = changedPace(0n, start, 200);
    const herd = Array.from({ length: 9 }, () => animal({ settledDay: WINTER }));
    const first = settleFarmAnimals(rules, herd, 8, WINTER + 1, winterOnFarmDay(slow));
    expect(first.hayEaten).toBe(8);
    const later = settleFarmAnimals(rules, first.animals, 0, WINTER + 3, winterOnFarmDay(slow));
    expect(later.animals.map(a => a.hungry)).toEqual([...Array(8).fill(false), true]);
    expect(later.animals[8]!.care).toBeLessThan(first.animals[8]!.care);
    const refill = settleFarmAnimals(rules, later.animals, 24, WINTER + 4, winterOnFarmDay(slow));
    expect(refill.hayEaten).toBe(1);
    const fast = changedPace(slow, start + 3n * BigInt(AUTHORITY_TICKS_PER_DAY), 46);
    const rest = settleFarmAnimals(rules, refill.animals, 23, WINTER + 6, winterOnFarmDay(fast));
    expect(rest.hayEaten).toBe(18);
    expect(rest.animals.every(a => !a.hungry)).toBe(true);
    expect(settleFarmAnimals(rules, herd, 48, WINTER + 6, winterOnFarmDay(fast)).hayEaten).toBe(27);
  });

  it('never falls below its floor, however long nobody came, and a long absence eats no more than a short one', () => {
    const left = settleFarmAnimals(rules, [animal({ care: 100 })], 0, 4_000).animals[0]!;
    expect(left.care).toBeGreaterThanOrEqual(rules.leastCare); expect(left.settledDay).toBe(4_000);
    expect(settleFarmAnimals(rules, [animal()], 9_999, 4_000).hayEaten).toBeLessThanOrEqual(rules.catchUpDays);
  });

  it('counts each day once, whether seen daily or at the end', () => {
    let daily: { animals: readonly FarmAnimalState[]; hay: number } = { animals: [animal({ settledDay: WINTER })], hay: 5 };
    for (let day = WINTER + 1; day <= WINTER + 3; day += 1) { const next = settleFarmAnimals(rules, daily.animals, daily.hay, day); daily = { animals: next.animals, hay: daily.hay - next.hayEaten }; }
    const once = settleFarmAnimals(rules, [animal({ settledDay: WINTER })], 5, WINTER + 3);
    expect(daily).toEqual({ animals: once.animals, hay: 5 - once.hayEaten });
  });
});

describe('barn and coop', () => {
  it('take the animals of their kind while there is room', () => {
    expect(livestockOfYoung(registry, 'lamb')!.species).toBe('sheep'); expect(livestockOfYoung(registry, 'stick')).toBeNull();
    const homes = [{ id: 9n, room: 1 }, { id: 4n, room: 2 }];
    expect(homeWithRoom(homes, [])!.id).toBe(4n); expect(homeWithRoom(homes, [{ homeId: 4n }, { homeId: 4n }])!.id).toBe(9n);
    expect(homeWithRoom(homes, [{ homeId: 4n }, { homeId: 4n }, { homeId: 9n }])).toBeNull();
  });

  const map: CollisionMap = { width: 40, height: 40, blocked: new Uint8Array(1600) } as unknown as CollisionMap;
  const at = (hour: number, day = 1) => BigInt(Math.floor((day + dayProgressAtClockTime(hour)) * AUTHORITY_TICKS_PER_DAY));
  const door = barnDoor({ tileX: 10, tileY: 10 }, { width: 4, height: 3 });
  const grazing = (change: Partial<MovingFarmAnimal> = {}): MovingFarmAnimal =>
    ({ id: 24n, position: { x: door.x + 3 * TILE_SIZE_FIXED, y: door.y + 2 * TILE_SIZE_FIXED }, facing: 'down', moving: false, activity: 'graze', nextDecisionTick: 0, ...change });

  it('shut their animals in for the night and let them out in the morning', () => {
    expect([21, 2, 5.9].every((hour) => barnHours(rules, at(hour)))).toBe(true); expect([6.1, 12, 19.9].some((hour) => barnHours(rules, at(hour)))).toBe(false);
    let one = grazing(), tick = 1_000;
    for (; one.activity !== INSIDE_BARN && tick < 1_600; tick += 1) one = stepFarmAnimal(rules, one, { authorityTick: tick, calendarTick: at(21), collision: map, door });
    expect(one).toMatchObject({ activity: INSIDE_BARN, position: door, moving: false }); expect(tick).toBeLessThan(1_600);
    expect(stepFarmAnimal(rules, one, { authorityTick: tick + 5_000, calendarTick: at(23), collision: map, door })).toBe(one);
    expect(stepFarmAnimal(rules, one, { authorityTick: tick + 5_000, calendarTick: at(7), collision: map, door }).activity).toBe('rest');
  });

  it('bring home even an animal that is walled in', () => {
    const walls = { ...map, blocked: new Uint8Array(1600).fill(1) } as unknown as CollisionMap; let one = grazing();
    for (let tick = 0; tick <= 1_300; tick += 1) one = stepFarmAnimal(rules, one, { authorityTick: tick, calendarTick: at(21), collision: walls, door });
    expect(one.activity).toBe(INSIDE_BARN);
  });

  it('keep them near by day', () => {
    let one = grazing({ position: door });
    for (let tick = 0; tick < 6_000; tick += 1) {
      one = stepFarmAnimal(rules, one, { authorityTick: tick, calendarTick: at(12), collision: map, door });
      expect(Math.max(Math.abs(one.position.x - door.x), Math.abs(one.position.y - door.y))).toBeLessThanOrEqual((rules.roamTiles + 1) * TILE_SIZE_FIXED);
    }
  });
});

describe('bees', () => {
  const none = { trees: [], crops: [], placeables: [] }, spring = 0n, summer = BigInt(DAYS_PER_SEASON * AUTHORITY_TICKS_PER_DAY);
  it('find fruit trees in spring, sunflowers and garden flowers, but no vines and no cabbage', () => {
    const tree = { kind: 'tree_apple', tileX: 3, tileY: 3, growthStage: 3, depleted: false };
    expect(farmFlowers(registry, spring, { ...none, trees: [tree, { ...tree, kind: 'vine_red' }, { ...tree, growthStage: 1 }] })).toEqual([{ kind: 'tree_apple', tileX: 3, tileY: 3 }]);
    expect(farmFlowers(registry, summer, { ...none, trees: [tree] })).toEqual([]);
    const crops = [...registry.crops.keys()].map((id) => ({ cropKind: id.slice('crop:'.length), tileX: 1, tileY: 1 }));
    expect(farmFlowers(registry, summer, { ...none, crops }).map(({ kind }) => kind)).toEqual(['sunflower']);
  });
  it('work quicker with many flowers and with many sorts of them, within reach, up to a limit', () => {
    const hive = { tileX: 10, tileY: 10 }, flower = (kind: string, tileX: number) => ({ kind, tileX, tileY: 10 }), bees = rules.bees;
    expect(beePace(registry, [], hive)).toBe(0); expect(beePace(registry, [flower('a', 10 + bees.reachTiles + 1)], hive)).toBe(0);
    const same = beePace(registry, [flower('a', 9), flower('a', 8)], hive), mixed = beePace(registry, [flower('a', 9), flower('b', 8)], hive);
    expect(same).toBe(2 * bees.percentEach + bees.percentSort); expect(mixed).toBe(same + bees.percentSort);
    expect(beePace(registry, Array.from({ length: 80 }, (_, i) => flower(`f${i}`, 10)), hive)).toBe(bees.mostPercent);
    expect(beePace({ balances: new Map() }, [flower('a', 9)], hive)).toBe(0);
  });
});
