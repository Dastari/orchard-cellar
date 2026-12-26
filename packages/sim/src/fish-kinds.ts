import { calendarAtTick, SEASONS, type Season } from './time.js';
import { SIM_STEPS_PER_AUTHORITY_TICK } from './net-timing.js';
import { statelessRoll, type SkillCheckSeedPart } from './checks.js';
import { rainForWeatherMode, type WeatherMode } from './weather.js';
import type { ItemContentDefinition } from './content/definitions.js';
import type { ContentRegistry } from './content/registry.js';
import type { LootEntryDefinition, LootScalar } from './content/loot-definition.js';

/** Fish of the seasons (wiki Systems/Fishing). What bites when stands in the loot table of the pool; how heavy a kind
 * gets stands with the item (`fish`). There is no list of kinds in the code. */

/** What the water is like now, as the loot table asks for it. */
export type FishingHour = { readonly season: Season; readonly night: boolean; readonly rain: boolean };

/** Night is when the moon is up: from 21:00 to 5:00. `calendarTick` is the calendar of the world in authority ticks. */
export function fishingHour(calendarTick: bigint, weather: WeatherMode, dayMinutes?: number): FishingHour {
  const { season, hour } = calendarAtTick(Number(calendarTick) * SIM_STEPS_PER_AUTHORITY_TICK);
  return { season, night: hour >= 21 || hour < 5, rain: rainForWeatherMode(weather, calendarTick, dayMinutes) };
}

export interface FishKind {
  readonly item: ItemContentDefinition; readonly leastGrams: number; readonly mostGrams: number;
  /** One line for each time it bites; an empty line is always. */
  readonly bites: readonly { readonly season?: Season; readonly night?: boolean; readonly rain?: boolean }[];
}

const asked = (entry: LootEntryDefinition, key: string): LootScalar | undefined => {
  for (const condition of entry.conditions ?? []) if ('context' in condition && condition.context.key === key) return condition.context.value;
  return undefined;
};

/** Every kind of fish with a weight, in the order of the loot tables, with the times it bites. */
export function fishKinds(registry: ContentRegistry): readonly FishKind[] {
  const kinds = new Map<string, { item: ItemContentDefinition; bites: FishKind['bites'][number][] }>();
  for (const loot of registry.loots.values()) if (loot.retired !== true) for (const entry of loot.groups.flatMap(({ entries }) => entries)) {
    const item = 'item' in entry.target ? registry.items.get(entry.target.item) : undefined;
    if (item?.fish === undefined || item.retired === true) continue;
    const season = asked(entry, 'season'), night = asked(entry, 'night'), rain = asked(entry, 'rain'), kind = kinds.get(item.id) ?? { item, bites: [] };
    kind.bites.push({ ...(SEASONS.includes(season as Season) ? { season: season as Season } : {}), ...(typeof night === 'boolean' ? { night } : {}), ...(typeof rain === 'boolean' ? { rain } : {}) });
    kinds.set(item.id, kind);
  }
  return [...kinds.values()].map(({ item, bites }) => ({ item, bites, ...item.fish! }));
}

/** "Spring and summer, by day" */
export function fishTimesInWords({ bites }: Pick<FishKind, 'bites'>): string {
  const seasons = bites.some(({ season }) => season === undefined) ? [] : SEASONS.filter((season) => bites.some((bite) => bite.season === season));
  const all = (key: 'night' | 'rain', value: boolean) => bites.every((bite) => bite[key] === value);
  const words = [
    seasons.length === 0 ? 'all year' : seasons.length === 1 ? seasons[0]! : `${seasons.slice(0, -1).join(', ')} and ${seasons.at(-1)!}`,
    ...(all('night', true) ? ['at night'] : all('night', false) ? ['by day'] : []), ...(all('rain', true) ? ['in the rain'] : all('rain', false) ? ['in dry weather'] : []),
  ].join(', ');
  return `${words[0]!.toUpperCase()}${words.slice(1)}`;
}

/** The weight of one catch. Most are small: a big one is rare, and the biggest of all is one in ten thousand. */
export function fishGrams({ leastGrams, mostGrams }: Pick<FishKind, 'leastGrams' | 'mostGrams'>, seedParts: readonly SkillCheckSeedPart[]): number {
  const share = statelessRoll([...seedParts, 'fishing.grams'], 10_000) / 9_999;
  return leastGrams + Math.round((mostGrams - leastGrams) * share * share);
}

export interface FishRecord { readonly caught: number; readonly heaviestGrams: number; readonly lastGrams: number }
export function nextFishRecord(old: FishRecord | null, grams: number): FishRecord {
  return { caught: Math.min(0xffff_ffff, (old?.caught ?? 0) + 1), heaviestGrams: Math.max(old?.heaviestGrams ?? 0, grams), lastGrams: grams };
}
