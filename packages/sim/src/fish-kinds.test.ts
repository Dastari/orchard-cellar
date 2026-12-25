import { describe, expect, it } from 'vitest';
import { resolveFishingLoot } from './behaviour/handlers/loot.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseItemDefinition } from './content/definitions.js';
import { fishGrams, fishingHour, fishKinds, fishTimesInWords, nextFishRecord, type FishingHour } from './fish-kinds.js';
import { SEASONS, TICKS_PER_DAY, DAYS_PER_SEASON } from './time.js';
import { SIM_STEPS_PER_AUTHORITY_TICK } from './net-timing.js';

const registry = bootstrapContentRegistry(), kinds = fishKinds(registry), CATCHES = 3_000;
const kindIds = new Set(kinds.map(({ item }) => item.id.slice('item:'.length)));
/** What many catches of one player bring at one time. */
const fished = (hour: FishingHour, dexterity = 10, loots = registry.loots) => {
  const found = new Map<string, number>();
  for (let cast = 0; cast < CATCHES; cast += 1) for (const { itemKind, quantity } of resolveFishingLoot(loots, [7, 'ann', cast, 'fishing.catch'], dexterity, 3, [], undefined, undefined, hour).drops) found.set(itemKind, (found.get(itemKind) ?? 0) + quantity);
  return found;
};
const caught = (hour: FishingHour, dexterity?: number) => [...fished(hour, dexterity).keys()].filter((kind) => kindIds.has(kind)).sort();

describe('fish of the seasons', () => {
  it('bite when the notebook says so, and only then', () => {
    for (const season of SEASONS) for (const night of [false, true]) for (const rain of [false, true]) {
      const hour = { season, night, rain }, due = kinds.filter(({ bites }) => bites.some((bite) => (bite.season ?? season) === season && (bite.night ?? night) === night && (bite.rain ?? rain) === rain));
      expect(caught(hour, 20), JSON.stringify(hour)).toEqual(due.map(({ item }) => item.id.slice('item:'.length)).sort());
    }
  });
  it('give everybody something new in every season, by day or at night', () => {
    const seasons = SEASONS.map((season) => new Set([...caught({ season, night: false, rain: false }, 20), ...caught({ season, night: true, rain: false }, 20)]));
    for (const found of seasons) expect(found.size).toBeGreaterThanOrEqual(3);
    for (const [index, found] of seasons.entries()) expect([...found]).not.toEqual([...seasons[(index + 1) % 4]!]);
  });
  it('come beside the plain fish: nobody catches less than before', () => {
    const pool = registry.loots.get('loot:fishing_pool')!, hour: FishingHour = { season: 'spring', night: false, rain: false };
    const before = fished(hour, 10, new Map([...registry.loots, [pool.id, { ...pool, groups: pool.groups.filter(({ id }) => id !== 'kind' && id !== 'map') }]])), now = fished(hour);
    expect(before.size).toBeGreaterThan(1);
    expect([...before.keys()].filter((kind) => kindIds.has(kind))).toEqual([]);
    for (const [kind, count] of before) expect(now.get(kind), kind).toBe(count);
  });
  it('come more often to a skilled hand, and never to a common catch', () => {
    const share = (dexterity: number) => [...fished({ season: 'winter', night: true, rain: false }, dexterity)].reduce((sum, [kind, count]) => sum + (kindIds.has(kind) ? count : 0), 0) / CATCHES;
    expect(share(10)).toBeGreaterThan(0.1); expect(share(10)).toBeLessThan(0.2); expect(share(20)).toBeGreaterThan(share(10) * 1.5);
    for (let cast = 0; cast < 400; cast += 1) { const { quality, drops } = resolveFishingLoot(registry.loots, [cast], 10, 3, [], undefined, undefined, { season: 'summer', night: false, rain: false }); if (quality === 'common') expect(drops.map(({ itemKind }) => itemKind)).toEqual(['raw_fish']); }
  });
  it('are of use: every kind can be cooked, for more than a plain fish or as much, and no shop sells it', () => {
    const sold = new Set([...registry.shops.values()].flatMap(({ offers }) => offers.map(({ item }) => item)));
    for (const { item } of kinds) {
      const cook = [...registry.processes.values()].find(({ input }) => input.item === item.id);
      expect(cook?.stationTag, item.id).toBe('station.campfire'); expect(cook!.outputs[0]!.count, item.id).toBeGreaterThanOrEqual(1);
      expect(item.economy.sell, item.id).toBeGreaterThan(registry.items.get('item:raw_fish')!.economy.sell!);
      expect([item.economy.buy, sold.has(item.id)], item.id).toEqual([null, false]);
    }
  });
  it('are weighed between the two weights of the content, mostly small', () => {
    const pike = { leastGrams: 700, mostGrams: 16_000 }, weights = Array.from({ length: 4_000 }, (_none, cast) => fishGrams(pike, [cast])).sort((left, right) => left - right);
    expect(weights[0]).toBeGreaterThanOrEqual(700); expect(weights.at(-1)).toBeLessThanOrEqual(16_000); expect(weights.at(-1)).toBeGreaterThan(15_000);
    expect(weights[2_000]).toBeLessThan(5_500); expect(fishGrams(pike, [1, 'a'])).toBe(fishGrams(pike, [1, 'a']));
    expect(nextFishRecord(null, 500)).toEqual({ caught: 1, heaviestGrams: 500, lastGrams: 500 });
    expect(nextFishRecord({ caught: 1, heaviestGrams: 500, lastGrams: 500 }, 400)).toEqual({ caught: 2, heaviestGrams: 500, lastGrams: 400 });
  });
  it('know the hour and the season that everybody sees', () => {
    const day = BigInt(TICKS_PER_DAY / SIM_STEPS_PER_AUTHORITY_TICK), at = (days: number, hours: number) => day * BigInt(days) + day * BigInt(hours) / 24n;
    // A game day begins at 6:00.
    expect(fishingHour(at(0, 4), 'clear')).toEqual({ season: 'spring', night: false, rain: false });
    expect(fishingHour(at(DAYS_PER_SEASON, 16), 'rain')).toEqual({ season: 'summer', night: true, rain: true });
    expect([14, 15, 22, 23].map((hours) => fishingHour(at(0, hours) + 1n, 'clear').night)).toEqual([false, true, true, false]);
  });
  it('have their times said in words', () => {
    expect(kinds.map((kind) => `${kind.item.displayName}: ${fishTimesInWords(kind)}`)).toEqual(['Bream: All year', 'Perch: Spring and summer, by day', 'Trout: All year, in the rain', 'Carp: Summer, by day',
      'Eel: Summer and autumn, at night', 'Pike: Autumn and winter, by day', 'Burbot: Winter, at night', 'Sturgeon: Spring, at night']);
  });
  it('refuse a weight that ends before it begins', () => {
    const { item } = kinds[0]!;
    expect(parseItemDefinition(item).fish).toEqual({ leastGrams: 300, mostGrams: 3_200 });
    expect(() => parseItemDefinition({ ...item, fish: { leastGrams: 9, mostGrams: 8 } })).toThrow(); expect(() => parseItemDefinition({ ...item, fish: { leastGrams: 0, mostGrams: 8 } })).toThrow();
  });
});
