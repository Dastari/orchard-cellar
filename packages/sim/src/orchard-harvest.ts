import { calendarAt, tickAtCalendar, type CalendarLead } from './calendar-pace.js';
import type { ContentRegistry } from './content/registry.js';
import { runtimeResourceDefinition } from './content/runtime.js';
import { normalizeTreeGrowthStage } from './tree-regrowth.js';
import { ITEM_PICKUP_REACH_FIXED } from './tile-targeting.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED } from './state.js';
import { fruitSeedDrop } from './fruit-seeds.js';
import type { SkillCheckSeedPart } from './checks.js';
import type { ResourceContentDefinition } from './content/resource-definition.js';
import { nextSeasonTick, seasonAtCalendarTick } from './season-ticks.js';

export interface OrchardHarvestResource {
  readonly kind: string;
  readonly definitionId?: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly depleted: boolean;
  readonly health: number;
  readonly growthStage: number;
  /** When every place on the tree bears a ripe fruit again; 0 is a full tree. The fruit that hangs there follows
   * from this alone: one place is empty for each `fruitRipenTicks` still to go. Optional for old snapshots. */
  readonly fruitReadyAtTick?: bigint;
}
export type FruitHarvest = NonNullable<ResourceContentDefinition['fruitHarvest']>;

/** The places for fruit on one tree. */
export const HANGING_FRUIT_MAXIMUM = 6;
/** `quantity` fruit ripen in `cooldownTicks`, one after the other. */
export function fruitRipenTicks(harvest: FruitHarvest): bigint {
  const ticks = BigInt(harvest.cooldownTicks) / BigInt(harvest.quantity);
  return ticks > 0n ? ticks : 1n;
}
/** Empty places on a grown tree: at most all of them, however long the row has to wait. */
function emptyPlaces(resource: OrchardHarvestResource, harvest: FruitHarvest, authorityTick: bigint): number {
  const wait = (resource.fruitReadyAtTick ?? 0n) - authorityTick, ripen = fruitRipenTicks(harvest);
  if (wait <= 0n) return 0;
  const empty = (wait + ripen - 1n) / ripen;
  return empty >= BigInt(HANGING_FRUIT_MAXIMUM) ? HANGING_FRUIT_MAXIMUM : Number(empty);
}
/** Whether ripe fruit can hang on it now. `calendarOffset` is what the calendar is ahead of the clock. */
export const bearsNow = (harvest: FruitHarvest, authorityTick: bigint, calendarOffset: CalendarLead): boolean =>
  harvest.seasons === undefined || harvest.seasons.includes(seasonAtCalendarTick(calendarAt(calendarOffset, authorityTick)));
export function hangingFruit(resource: OrchardHarvestResource, harvest: FruitHarvest, authorityTick: bigint, calendarOffset: CalendarLead = 0n): number {
  return !bearsNow(harvest, authorityTick, calendarOffset) || resource.depleted || resource.health <= 0 || normalizeTreeGrowthStage(resource.growthStage) !== 3
    ? 0 : HANGING_FRUIT_MAXIMUM - emptyPlaces(resource, harvest, authorityTick);
}
/** When the next fruit is ripe, or null on a full tree. */
export function nextFruitTick(resource: OrchardHarvestResource, harvest: FruitHarvest, authorityTick: bigint, calendarOffset: CalendarLead = 0n): bigint | null {
  if (!bearsNow(harvest, authorityTick, calendarOffset)) return tickAtCalendar(calendarOffset, nextSeasonTick(harvest.seasons!, calendarAt(calendarOffset, authorityTick)));
  const empty = emptyPlaces(resource, harvest, authorityTick);
  return empty === 0 ? null : resource.fruitReadyAtTick! - BigInt(empty - 1) * fruitRipenTicks(harvest);
}
/** The tree after `count` fruit left it. Each counts in the ordinal, which the rolls and Grafting go by. */
export function fruitTaken<R extends { readonly fruitReadyAtTick: bigint; readonly activationOrdinal: number }>(
  resource: R, harvest: FruitHarvest, authorityTick: bigint, count: number,
): R {
  const from = resource.fruitReadyAtTick > authorityTick ? resource.fruitReadyAtTick : authorityTick;
  return { ...resource, fruitReadyAtTick: from + BigInt(count) * fruitRipenTicks(harvest),
    activationOrdinal: (resource.activationOrdinal + count) >>> 0 };
}
/** What the next `count` fruit of a tree give. Grafting adds one for every `quantity` fruit, a day's worth; the
 * chance of a seed is for a day's worth too, so each fruit rolls for its share of it. */
export function fruitYield(
  registry: ContentRegistry, resource: { readonly id: bigint; readonly kind: string; readonly definitionId?: string; readonly activationOrdinal: number },
  harvest: FruitHarvest, count: number, skills: { readonly grafting: boolean; readonly orchardSeedSaver: number }, worldSeed: SkillCheckSeedPart,
): { readonly itemKind: string; readonly fruit: readonly number[]; readonly seed: { readonly itemKind: string; readonly quantity: number } | null } {
  const itemKind = harvest.item.slice('item:'.length), fruit: number[] = [];
  let seedKind = '', seeds = 0;
  for (let index = 0; index < count; index += 1) {
    const ordinal = (resource.activationOrdinal + index) >>> 0;
    const quantity = 1 + Number(skills.grafting && ordinal % harvest.quantity === harvest.quantity - 1);
    fruit.push(quantity);
    const found = fruitSeedDrop(registry, resource, [{ itemKind, quantity }], skills.orchardSeedSaver,
      [worldSeed, resource.id, ordinal], harvest.quantity);
    if (found !== null) { seedKind = found.itemKind; seeds += found.quantity; }
  }
  return { itemKind, fruit, seed: seeds === 0 ? null : { itemKind: seedKind, quantity: seeds } };
}

/** Pixels from the tree's foot to where the fruit of each hanging place lands, all in front of the trunk and further
 * apart than the reach in which dropped stacks join. */
const FALLEN_FRUIT_PLACES = [[-13, 8], [23, 8], [14, 5], [5, 8], [-22, 5], [-4, 5]] as const;
export function fallenFruitPlace(tileX: number, tileY: number, index: number): { readonly x: number; readonly y: number } {
  const [x, y] = FALLEN_FRUIT_PLACES[index % HANGING_FRUIT_MAXIMUM]!;
  return { x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 + x * FIXED_UNITS_PER_PIXEL, y: (tileY + 1) * TILE_SIZE_FIXED + y * FIXED_UNITS_PER_PIXEL };
}
/** The hanging place a fallen fruit came from, if it lies where one of this tree's fruit lands. */
export function fallenFruitIndex(tileX: number, tileY: number, x: number, y: number): number | null {
  const index = FALLEN_FRUIT_PLACES.findIndex((_, at) => {
    const place = fallenFruitPlace(tileX, tileY, at);
    return place.x === x && place.y === y;
  });
  return index < 0 ? null : index;
}

/** 'ok' while at least one fruit hangs on the tree. */
export function orchardFruitStatus(resource: OrchardHarvestResource, harvest: FruitHarvest, authorityTick: bigint, calendarOffset: CalendarLead = 0n):
  'depleted' | 'tree_immature' | 'fruit_out_of_season' | 'fruit_ripening' | 'ok' {
  if (resource.depleted || resource.health <= 0) return 'depleted';
  if (normalizeTreeGrowthStage(resource.growthStage) !== 3) return 'tree_immature';
  if (!bearsNow(harvest, authorityTick, calendarOffset)) return 'fruit_out_of_season';
  return hangingFruit(resource, harvest, authorityTick, calendarOffset) > 0 ? 'ok' : 'fruit_ripening';
}

export function orchardHarvestResult(
  registry: ContentRegistry, resource: OrchardHarvestResource,
  playerX: number, playerY: number, authorityTick: bigint, calendarOffset: CalendarLead = 0n,
): ReturnType<typeof orchardFruitStatus> | 'not_gatherable' | 'out_of_range' {
  const harvest = runtimeResourceDefinition(registry, resource)?.fruitHarvest;
  if (harvest === undefined) return 'not_gatherable';
  const status = orchardFruitStatus(resource, harvest, authorityTick, calendarOffset);
  if (status !== 'ok') return status;
  const dx = resource.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 - playerX;
  const dy = resource.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 - playerY;
  return dx * dx + dy * dy <= ITEM_PICKUP_REACH_FIXED ** 2 ? 'ok' : 'out_of_range';
}
