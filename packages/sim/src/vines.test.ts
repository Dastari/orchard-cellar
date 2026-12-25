import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeResourceDefinition } from './content/runtime.js';
import { HANGING_FRUIT_MAXIMUM, hangingFruit, nextFruitTick, orchardFruitStatus } from './orchard-harvest.js';
import { farmStars, prunedNow, stationLabel, treeStars } from './stars.js';
import { TILE_SIZE_FIXED } from './state.js';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON } from './time.js';
import { mayPrune, missingPosts, standsInTub, treadFruit, treadingMash, treadingTubLook, vineLook, vineOnSlope, vineRowEnds } from './vines.js';

const registry = bootstrapContentRegistry(), rules = farmStars(registry)!;
const SEASON = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON), [SPRING, SUMMER, AUTUMN, WINTER] = [0n, SEASON, 2n * SEASON, 3n * SEASON];
const vine = (sort: 'red' | 'white' | 'golden') => runtimeResourceDefinition(registry, { kind: `vine_${sort}` })!;
const grown = (sort: string) => ({ kind: `vine_${sort}`, tileX: 3, tileY: 3, depleted: false, health: 3, growthStage: 3, fruitReadyAtTick: 0n });

describe('the year of a vine', () => {
  it('bears only in its seasons, and says when the next grapes come', () => {
    const red = vine('red').fruitHarvest!, golden = vine('golden').fruitHarvest!;
    expect([SPRING, SUMMER, AUTUMN, WINTER].map((tick) => hangingFruit(grown('red'), red, tick))).toEqual([0, HANGING_FRUIT_MAXIMUM, HANGING_FRUIT_MAXIMUM, 0]);
    expect([SPRING, SUMMER, AUTUMN, WINTER].map((tick) => hangingFruit(grown('golden'), golden, tick) > 0)).toEqual([false, false, true, true]);
    expect(orchardFruitStatus(grown('red'), red, WINTER)).toBe('fruit_out_of_season');
    expect(nextFruitTick(grown('red'), red, WINTER + 5n)).toBe(5n * SEASON);
    // The calendar may run ahead of the clock; the answer stays a tick of the clock.
    expect(hangingFruit(grown('red'), red, 0n, SUMMER)).toBe(HANGING_FRUIT_MAXIMUM);
    expect(nextFruitTick(grown('red'), red, 10n, WINTER)).toBe(5n * SEASON - WINTER);
  });

  it('is cut in its rest: a vine without grapes, a fruit tree in winter', () => {
    const may = (kind: string) => [SPRING, SUMMER, AUTUMN, WINTER].map((tick) => mayPrune(runtimeResourceDefinition(registry, { kind })!.fruitHarvest!, tick));
    expect(may('vine_red')).toEqual([true, false, false, true]);
    expect(may('vine_golden')).toEqual([true, true, false, false]);
    expect(may('tree_apple')).toEqual([false, false, false, true]);
  });

  it('looks bare, budding, green, full and red, and small while it is young', () => {
    const look = (tick: bigint, hanging = 0, growthStage = 3) => vineLook({ growthStage, depleted: false }, hanging, tick);
    expect([look(WINTER), look(SPRING), look(SPRING + SEASON / 2n), look(SUMMER)]).toEqual(['bare', 'bud', 'leaf', 'full']);
    expect([look(AUTUMN, 4), look(AUTUMN, 0), look(AUTUMN + SEASON * 5n / 6n, 4)]).toEqual(['full', 'red', 'red']);
    expect([look(WINTER, 0, 1), look(SUMMER, 0, 1), look(AUTUMN, 0, 2), look(SPRING, 0, 2)]).toEqual(['small_bare', 'small_leaf', 'young_red', 'young_bud']);
    expect(vineLook({ growthStage: 3, depleted: true }, 0, SUMMER)).toBe('cut');
  });
});

describe('where and how a vine stands', () => {
  it('stands on a slope when lower ground lies within two tiles, and not beside a rise or unknown land', () => {
    const land = (x: number) => (x < 0 ? null : x < 5 ? 1 : 2);
    expect([4, 5, 6, 7].map((x) => vineOnSlope(land, x, 0))).toEqual([false, true, true, false]);
    expect(vineOnSlope(land, -1, 0)).toBe(false); expect(vineOnSlope(land, 0, 0)).toBe(false);
  });

  it('needs posts and wire, and joins the vine beside it', () => {
    const bag: Record<string, number> = { wood: 1 };
    expect(missingPosts(vine('red'), (kind) => bag[kind] ?? 0)).toEqual([{ itemKind: 'wood', count: 1 }, { itemKind: 'nails', count: 1 }]);
    expect(missingPosts(vine('red'), () => 9)).toEqual([]);
    expect(missingPosts(runtimeResourceDefinition(registry, { kind: 'tree_apple' })!, () => 0)).toEqual([]);
    const row = new Set(['4:1', '5:1']), at = (x: number, y: number) => row.has(`${x}:${y}`);
    expect([vineRowEnds(at, 4, 1), vineRowEnds(at, 5, 1), vineRowEnds(at, 9, 1)]).toEqual([{ left: true, right: false }, { left: false, right: true }, { left: true, right: true }]);
  });

  it('counts slope and knife for its stars, so flat land never gives five', () => {
    const best = { fruitKind: 'grape', land: rules.loves.find(({ item }) => item === 'item:grape')!.lands[0]!, calendarTick: AUTUMN, fed: true, pruned: true, farmingLevel: 25, slope: true };
    const season = [SPRING, SUMMER, AUTUMN, WINTER].map((calendarTick) => treeStars(registry, { ...best, calendarTick }).stars);
    expect(Math.max(...season)).toBe(5);
    const at = [SPRING, SUMMER, AUTUMN, WINTER][season.indexOf(5)]!;
    expect(treeStars(registry, { ...best, calendarTick: at, slope: false }).stars).toBe(4);
    expect(treeStars(registry, { ...best, calendarTick: at, pruned: false }).stars).toBeLessThan(5);
    expect(Object.values(rules.vine).reduce((sum, points) => sum + points, 0)).toBe(100);
  });

  it('keeps the good of a cut for some years', () => {
    const year = 4n * SEASON;
    expect([1n, 2n, 3n, 4n].map((later) => prunedNow(registry, 1, year * (later - 1n)))).toEqual([true, true, true, false]);
    expect(prunedNow(registry, 0, 0n)).toBe(false);
  });
});

describe('treading', () => {
  const tub = registry.objects.get('object:treading_tub')!.components.farming!.treadingTub!;
  it('makes must and pomace of a few grapes and keeps every star, where the press keeps four', () => {
    const goods = treadFruit(registry, tub, { itemKind: 'white_grape', quantity: 20, label: '5' })!;
    expect(goods).toEqual({ fruit: tub.fruitPerTread, goods: [{ itemKind: 'white_grape_must', quantity: 3, label: '5' }, { itemKind: 'pomace', quantity: 3 }] });
    expect(stationLabel(registry, 'white_grape_must', [{ itemKind: 'white_grape', quantity: 1, label: '5' }], () => ({}))).toBe('4');
    expect(stationLabel(registry, 'white_grape_must', [{ itemKind: 'white_grape', quantity: 1, label: '2' }], () => ({}))).toBe('2');
    expect(treadFruit(registry, tub, { itemKind: 'golden_grape', quantity: 2 })!.fruit).toBe(2);
    expect(treadFruit(registry, tub, { itemKind: 'wood', quantity: 5 })).toBeNull();
    expect(treadFruit(registry, tub, { itemKind: 'grape', quantity: 0 })).toBeNull();
  });

  it('is done inside the tub, which shows the mash for a while', () => {
    const middle = { x: 3.5 * TILE_SIZE_FIXED, y: 3.5 * TILE_SIZE_FIXED }, place = { tileX: 3, tileY: 3 };
    expect(standsInTub(place, middle)).toBe(true); expect(standsInTub(place, { ...middle, x: middle.x + TILE_SIZE_FIXED })).toBe(false);
    expect([treadingMash('golden_grape'), treadingMash('apple')]).toEqual(['golden_grape', 'other']);
    expect([treadingTubLook('grape', 0n), treadingTubLook('grape', 5_000n), treadingTubLook('empty', 0n), treadingTubLook(undefined, 0n)]).toEqual(['grape', 'base', 'base', 'base']);
  });

  it('leads each grape of the vineyard to a wine of its own, that ages twice', () => {
    for (const sort of ['white_grape', 'golden_grape']) {
      const made = [...registry.processes.values()].filter((entry) => entry.input.item === `item:${sort}_must`).flatMap(({ outputs }) => outputs.map(({ item }) => item));
      expect(made).toEqual([`item:${sort}_wine`]);
      for (const wine of [`${sort}_wine`, `fine_${sort}_wine`, `select_${sort}_wine`]) expect(registry.items.get(`item:${wine}`)?.onUse.length, wine).toBeGreaterThan(0);
    }
  });
});
