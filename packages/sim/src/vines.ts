import type { ContentRegistry } from './content/registry.js';
import type { ResourceContentDefinition } from './content/resource-definition.js';
import { runtimeResourceDefinition } from './content/runtime.js';
import type { FruitHarvest } from './orchard-harvest.js';
import { seasonAtCalendarTick, seasonPart } from './season-ticks.js';
import { mixedLabel } from './stars.js';
import { TILE_SIZE_FIXED } from './state.js';
import { normalizeTreeGrowthStage } from './tree-regrowth.js';

/** Vineyards (wiki Roadmap/Farm Helpers and Vineyards): a vine is a fruit tree on posts and wires. It bears in its own
 * seasons only, is cut while it rests, and stands best where the ground falls away beside it. */

/** A cut belongs to the rest of the plant: a vine rests whenever it does not bear, a fruit tree in winter. */
export function mayPrune(harvest: FruitHarvest, calendarTick: bigint): boolean {
  const season = seasonAtCalendarTick(calendarTick);
  return harvest.seasons === undefined ? season === 'winter' : !harvest.seasons.includes(season);
}

/** How far water and sun of a slope reach. */
const SLOPE_TILES = 2;
/** Whether the ground falls away close by. `levelAt` gives null outside the known land. */
export function vineOnSlope(levelAt: (x: number, y: number) => number | null, x: number, y: number): boolean {
  const own = levelAt(x, y);
  if (own === null) return false;
  for (let dy = -SLOPE_TILES; dy <= SLOPE_TILES; dy += 1) for (let dx = -SLOPE_TILES; dx <= SLOPE_TILES; dx += 1) {
    const level = levelAt(x + dx, y + dy);
    if (level !== null && level < own) return true;
  }
  return false;
}

/** The pictures of a vine through the year, as its sprite names them. */
export type VineLook = 'bare' | 'bud' | 'leaf' | 'full' | 'red' | 'cut' | `small_${'bare' | 'leaf' | 'red'}` | `young_${'bare' | 'bud' | 'leaf' | 'red'}`;
/** Bare in winter, buds and then leaves in spring, a full wall of leaves in summer. In autumn it turns: when it is
 * picked, and late in the season also with the last grapes on it. */
export function vineLook(plant: { readonly growthStage: number; readonly depleted: boolean }, hanging: number, calendarTick: bigint): VineLook {
  if (plant.depleted) return 'cut';
  const season = seasonAtCalendarTick(calendarTick), part = seasonPart(calendarTick), stage = normalizeTreeGrowthStage(plant.growthStage);
  if (stage === 1) return season === 'winter' ? 'small_bare' : season === 'autumn' ? 'small_red' : 'small_leaf';
  if (stage === 2) return season === 'winter' ? 'young_bare' : season === 'autumn' ? 'young_red' : season === 'spring' && part < 1 / 3 ? 'young_bud' : 'young_leaf';
  if (season === 'winter') return 'bare';
  if (season === 'spring') return part < 1 / 3 ? 'bud' : 'leaf';
  return season === 'summer' || (hanging > 0 && part < 2 / 3) ? 'full' : 'red';
}

/** Which ends of its row a vine closes: beside a vine the trellis goes on, whatever sort grows there. */
export function vineRowEnds(vineAt: (x: number, y: number) => boolean, x: number, y: number): { readonly left: boolean; readonly right: boolean } {
  return { left: !vineAt(x - 1, y), right: !vineAt(x + 1, y) };
}

/** What the posts and wires still lack in this bag; empty when the vine can be planted. */
export function missingPosts(plant: Pick<ResourceContentDefinition, 'vine'>, carried: (itemKind: string) => number): readonly { readonly itemKind: string; readonly count: number }[] {
  return (plant.vine?.posts ?? []).flatMap(({ item, count }) => {
    const itemKind = item.slice('item:'.length), have = carried(itemKind);
    return have >= count ? [] : [{ itemKind, count: count - have }];
  });
}

export const isVine = (registry: ContentRegistry, plant: { readonly kind: string; readonly definitionId?: string }): boolean =>
  runtimeResourceDefinition(registry, plant)?.vine !== undefined;

export interface TreadingTub { readonly fruitPerTread: number; readonly restTicks: number; readonly vigourCenti: number }
/** What a few steps in the tub make of the fruit in the hand: the same as a press does, but feet leave the pips whole, so
 * every star stays. Null when nobody would press this. */
export function treadFruit(
  registry: ContentRegistry, tub: TreadingTub, held: { readonly itemKind: string; readonly quantity: number; readonly label?: string | undefined },
): { readonly fruit: number; readonly goods: readonly { readonly itemKind: string; readonly quantity: number; readonly label?: string }[] } | null {
  const process = [...registry.processes.values()].find((entry) => entry.retired !== true && entry.stationTag === 'station.press' && entry.input.item === `item:${held.itemKind}`
    && entry.outputs.some(({ item }) => registry.items.get(item)?.tags.includes('cellar.must') === true));
  if (process === undefined) return null;
  const times = Math.floor(Math.min(tub.fruitPerTread, held.quantity) / process.input.count);
  if (times < 1) return null;
  const fruit = times * process.input.count;
  return { fruit, goods: process.outputs.map(({ item, count }) => {
    const itemKind = item.slice('item:'.length);
    const label = mixedLabel(registry, itemKind, [{ itemKind: held.itemKind, quantity: fruit, ...(held.label === undefined ? {} : { label: held.label }) }]);
    return { itemKind, quantity: count * times, ...(label === undefined ? {} : { label }) };
  }) };
}
/** One treads inside the tub, so the feet must be in it. */
export const standsInTub = (tub: { readonly tileX: number; readonly tileY: number }, feet: { readonly x: number; readonly y: number }): boolean =>
  Math.hypot(feet.x - (tub.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2), feet.y - (tub.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2)) <= TILE_SIZE_FIXED * .8;
/** What lies in the tub after a tread, as its picture knows it. */
export const treadingMash = (itemKind: string): string => ['grape', 'white_grape', 'golden_grape'].includes(itemKind) ? itemKind : 'other';
/** How long the mash stays in the tub before it is empty again. */
const MASH_TICKS = 600n;
/** The picture of a tub: the mash of the last tread for a while, then clean boards. */
export const treadingTubLook = (mash: unknown, sinceTread: bigint): string =>
  typeof mash === 'string' && mash !== 'empty' && sinceTread >= 0n && sinceTread < MASH_TICKS ? mash : 'base';
