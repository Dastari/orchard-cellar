import type { FarmStarsContentDefinition } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { calendarAt, type CalendarLead } from './calendar-pace.js';
import { cropGrowingTimeBetween, cropGrowthAt, winterCover, type CropDefinition } from './crops.js';
import { SEASONS, type Season } from './time.js';
import { seasonAtCalendarTick, yearAtCalendarTick } from './season-ticks.js';
export { seasonAtCalendarTick, yearAtCalendarTick };

/** Stars for fruit, dishes and wine (wiki Roadmap/Fine Food and Wine). A farmer earns them with choices, never by luck:
 * the same care always gives the same stars, and the client shows them beforehand with these very functions. Every number
 * is in the balance row with the profile `farm_stars`; without that row nothing ever has a star. */

export const STARS_MAXIMUM = 5;

/** A stack writes its stars, and later who made it, on its `label`: `3` or `3|2|Ada`. No label is a plain thing. */
export interface GoodsLabel { readonly stars: number; readonly year?: number; readonly maker?: string; readonly blend?: readonly string[] }

const MAKER_MAXIMUM = 32;

export function readLabel(label: string | undefined): GoodsLabel {
  if (label === undefined) return { stars: 0 };
  const [stars = '', year = '', maker = '', ...blend] = label.split('|');
  return /^[1-5]$/u.test(stars)
    ? { stars: Number(stars), ...(/^[1-9]\d{0,5}$/u.test(year) ? { year: Number(year) } : {}), ...(maker === '' ? {} : { maker }), ...(blend.length ? { blend } : {}) }
    : { stars: 0 };
}

/** The label for goods, or undefined for plain ones, so plain goods always lie together with those from before. */
export function writeLabel({ stars, year, maker, blend }: GoodsLabel): string | undefined {
  const count = Math.min(STARS_MAXIMUM, Math.floor(stars));
  if (!(count >= 1)) return undefined;
  const name = (maker ?? '').replaceAll('|', ' ').trim().slice(0, MAKER_MAXIMUM);
  if (blend?.length) return [count, year ?? '', name, ...blend].join('|');
  return year === undefined && name === '' ? String(count) : `${count}|${year ?? ''}|${name}`;
}

export const labelStars = (label: string | undefined): number => readLabel(label).stars;

export function farmStars(registry: Pick<ContentRegistry, 'balances'>): FarmStarsContentDefinition['fields'] | null {
  for (const row of registry.balances.values()) {
    if (row.retired !== true && 'profile' in row && row.profile === 'farm_stars') return row.fields;
  }
  return null;
}

type StarRegistry = Pick<ContentRegistry, 'balances' | 'items'>;
const itemTags = (registry: StarRegistry, itemKind: string): readonly string[] => registry.items.get(`item:${itemKind}`)?.tags ?? [];

/** Whether stars mean anything on this item. Everything else loses them when it is made. */
export function takesStars(registry: StarRegistry, itemKind: string): boolean {
  const rules = farmStars(registry), tags = itemTags(registry, itemKind);
  return rules !== null && rules.tags.some((tag) => tags.includes(tag));
}

export interface StarPoint {
  readonly id: 'soil' | 'slope' | 'season' | 'water' | 'ripe' | 'food' | 'prune' | 'skill';
  readonly points: number;
  readonly most: number;
}
export interface StarForecast { readonly stars: number; readonly points: number; readonly parts: readonly StarPoint[] }

export function starsForPoints(rules: Pick<FarmStarsContentDefinition['fields'], 'steps'>, points: number): number {
  return rules.steps.filter((step) => points >= step).length;
}

function forecast(rules: FarmStarsContentDefinition['fields'], parts: readonly StarPoint[]): StarForecast {
  const points = parts.reduce((sum, part) => sum + part.points, 0);
  return { stars: starsForPoints(rules, points), points, parts };
}

const share = (most: number, part: number): number => Math.floor(most * Math.max(0, Math.min(1, part)) + 1e-9);
/** Its own season gives all points, the one before and after it half. */
function seasonShare(best: Season | undefined, now: Season): number {
  if (best === undefined) return 0;
  const apart = Math.abs(SEASONS.indexOf(best) - SEASONS.indexOf(now));
  return apart === 0 ? 1 : apart === 2 ? 0 : .5;
}
/** The kind of land without its family: `ground:peat` is `peat`, as the farm and the island write it. */
const landName = (land: string | null): string => land === null ? '' : land.slice(land.indexOf(':') + 1);
function soilShare(loves: { readonly lands: readonly string[] } | undefined, land: string | null): number {
  return loves !== undefined && loves.lands.includes(landName(land)) ? 1 : 0;
}

export interface CropStarsInput {
  readonly definition: CropDefinition;
  readonly plantedAtTick: bigint;
  readonly growthTicks: bigint;
  readonly growthUpdatedAtTick: bigint;
  readonly composted: boolean;
  /** When straw was laid over the bed; 0 or nothing for a bare one. */
  readonly strawAtTick?: bigint;
  readonly watered: boolean;
  readonly wateredAtTick: bigint;
  readonly automaticallyWatered: boolean;
  readonly calendarOffsetTicks: CalendarLead;
  readonly greenhouse: boolean;
  /** What the ground is, in the words of the farm rules or of the map. */
  readonly land: string | null;
  readonly farmingLevel: number;
  readonly authorityTick: bigint;
}

/** When a grown crop became ripe. Between two waterings it follows from the clock alone, so it is searched, not stored. */
export function cropRipeTick(input: CropStarsInput): bigint | null {
  const { definition, growthTicks, growthUpdatedAtTick, authorityTick } = input;
  if (growthTicks >= definition.growthTicks) return growthUpdatedAtTick;
  const ripeAt = (tick: bigint) => cropGrowthAt(definition, growthTicks, growthUpdatedAtTick, input.wateredAtTick, tick,
    input.watered, input.automaticallyWatered, input.calendarOffsetTicks, winterCover(input.greenhouse, input)).mature;
  if (!ripeAt(authorityTick)) return null;
  let early = growthUpdatedAtTick, late = authorityTick;
  while (early < late) {
    const middle = (early + late) / 2n;
    if (ripeAt(middle)) late = middle; else early = middle + 1n;
  }
  return late;
}

/** The stars of a crop that is picked now. While it still grows, those it will have if it never goes dry again. */
export function cropStars(registry: Pick<ContentRegistry, 'balances'>, input: CropStarsInput): StarForecast {
  const rules = farmStars(registry), { definition, authorityTick } = input;
  if (rules === null) return { stars: 0, points: 0, parts: [] };
  const most = rules.crop, loves = rules.loves.find(({ item }) => item === `item:${definition.harvestItemKind}`);
  const ripe = cropRipeTick(input), until = ripe ?? authorityTick, offset = input.calendarOffsetTicks;
  const whole = input.greenhouse || definition.seasonless === true, night = definition.grows === 'night', strawAt = input.strawAtTick ?? 0n;
  // Before the straw came the winter was no time to grow, so nobody could have watered better.
  const lived = strawAt > 0n && !whole
    ? cropGrowingTimeBetween(offset, input.plantedAtTick, strawAt < until ? strawAt : until, false, night) + cropGrowingTimeBetween(offset, strawAt, until, 'straw', night)
    : cropGrowingTimeBetween(offset, input.plantedAtTick, until, whole, night);
  const grown = ripe !== null ? definition.growthTicks : cropGrowthAt(definition, input.growthTicks, input.growthUpdatedAtTick,
    input.wateredAtTick, authorityTick, input.watered, input.automaticallyWatered, offset, winterCover(input.greenhouse, input)).growthTicks;
  // Compost gave a quarter of the growth at once: that part never needed water. The first minutes until the can comes are free.
  const wanted = input.composted ? grown - definition.growthTicks / 4n : grown;
  const dry = lived - (wanted > 0n ? wanted : 0n) - BigInt(rules.dryGraceTicks);
  const total = wanted + (dry > 0n ? dry : 0n);
  const waterShare = total <= 0n ? 1 : Number(wanted) / Number(total);
  const waited = ripe === null ? 0n : authorityTick - ripe;
  return forecast(rules, [
    { id: 'soil', most: most.soil, points: share(most.soil, soilShare(loves, input.land)) },
    { id: 'season', most: most.season, points: share(most.season, definition.grows === undefined
      ? seasonShare(loves?.season, seasonAtCalendarTick(calendarAt(offset, until))) : 1) },
    { id: 'water', most: most.water, points: share(most.water, waterShare) },
    { id: 'ripe', most: most.ripe, points: waited <= BigInt(rules.ripeTicks) ? most.ripe : 0 },
    { id: 'food', most: most.food, points: input.composted ? most.food : 0 },
    { id: 'skill', most: most.skill, points: share(most.skill, input.farmingLevel / rules.fullSkillLevel) },
  ]);
}

export interface TreeStarsInput {
  readonly fruitKind: string;
  readonly land: string | null;
  readonly calendarTick: bigint;
  /** Compost still feeds the tree. */
  readonly fed: boolean;
  /** It was cut in its last rest. */
  readonly pruned: boolean;
  readonly farmingLevel: number;
  /** Only for a vine: whether the ground falls away beside it, so water runs off and the sun comes under the leaves. */
  readonly slope?: boolean;
}

/** The stars of the fruit on a tree or a vine, which stands for years: rain waters it, so food and the knife count instead. */
export function treeStars(registry: Pick<ContentRegistry, 'balances'>, input: TreeStarsInput): StarForecast {
  const rules = farmStars(registry);
  if (rules === null) return { stars: 0, points: 0, parts: [] };
  const most = input.slope === undefined ? rules.tree : rules.vine, loves = rules.loves.find(({ item }) => item === `item:${input.fruitKind}`);
  return forecast(rules, [
    { id: 'soil', most: most.soil, points: share(most.soil, soilShare(loves, input.land)) },
    ...(input.slope === undefined ? [] : [{ id: 'slope' as const, most: rules.vine.slope, points: input.slope ? rules.vine.slope : 0 }]),
    { id: 'season', most: most.season, points: share(most.season, seasonShare(loves?.season, seasonAtCalendarTick(input.calendarTick))) },
    { id: 'food', most: most.food, points: input.fed ? most.food : 0 },
    { id: 'prune', most: most.prune, points: input.pruned ? most.prune : 0 },
    { id: 'skill', most: most.skill, points: share(most.skill, input.farmingLevel / rules.fullSkillLevel) },
  ]);
}

/** Whether the last cut still counts. A tree without a row has the year 0. */
export const prunedNow = (registry: Pick<ContentRegistry, 'balances'>, prunedYear: number, calendarTick: bigint): boolean =>
  prunedYear > 0 && yearAtCalendarTick(calendarTick) < prunedYear + (farmStars(registry)?.pruneYears ?? 1);

/** The label of what is made from these goods: the stars of all that can have some, evenly mixed and rounded down. Salt,
 * wood and water say nothing about it. */
export function mixedLabel(
  registry: StarRegistry, outputKind: string, used: readonly { readonly itemKind: string; readonly quantity: number; readonly label?: string }[],
): string | undefined {
  if (!takesStars(registry, outputKind)) return undefined;
  let count = 0, stars = 0;
  for (const { itemKind, quantity, label } of used) {
    if (quantity <= 0 || !takesStars(registry, itemKind)) continue;
    count += quantity; stars += labelStars(label) * quantity;
  }
  return count === 0 ? undefined : writeLabel({ stars: Math.floor(stars / count) });
}

/** What stands on the goods of a press, cask or barrel. A bottle gets its year and its maker when it is first filled and
 * keeps them while it ages further. */
export function stationLabel(
  registry: StarRegistry, outputKind: string, used: readonly { readonly itemKind: string; readonly quantity: number; readonly label?: string }[],
  signed: () => Pick<GoodsLabel, 'year' | 'maker'>,
): string | undefined {
  const mixed = mixedLabel(registry, outputKind, used), first = used[0], pressed = itemTags(registry, outputKind).includes('cellar.must');
  const label = mixed === undefined || !pressed ? mixed : writeLabel({ stars: Math.min(labelStars(mixed), farmStars(registry)!.pressMostStars) });
  if (label === undefined || first === undefined || !itemTags(registry, outputKind).includes('cellar.bottles')) return label;
  if (itemTags(registry, first.itemKind).includes('cellar.bottles')) return first.label;
  return writeLabel({ stars: labelStars(label), ...signed() });
}

/** Whether these two can lie in one stack in a cask: the same stars are enough, the older label stays on top. */
export const sameStars = (left: string | undefined, right: string | undefined): boolean => labelStars(left) === labelStars(right);

/** Bottles have stars of their own from the time in the cask. Good fruit adds to them. */
export function goodsStars(registry: StarRegistry, itemKind: string, label: string | undefined): number {
  const stars = labelStars(label), rules = farmStars(registry);
  const own = itemTags(registry, itemKind).find((tag) => tag.startsWith('drink.stars.'));
  if (own === undefined || rules === null) return stars;
  return Math.min(STARS_MAXIMUM, Number(own.slice('drink.stars.'.length)) + (rules.fruitStarsInBottle[stars] ?? 0));
}

/** What a shop pays for one, before the cellar's rank: the price of the content row, or that of its stars. */
export function starredPrice(registry: StarRegistry, itemKind: string, label: string | undefined, price: number): number {
  const rules = farmStars(registry);
  if (rules === null || label === undefined || price <= 0) return price;
  const tags = itemTags(registry, itemKind), row = rules.prices.find((entry) => entry.tags.some((tag) => tags.includes(tag)));
  const stars = goodsStars(registry, itemKind, label);
  if (row === undefined || stars < 1) return price;
  // A bottle's own price already holds the stars of its age.
  const own = goodsStars(registry, itemKind, undefined), base = own < 1 ? 100 : row.percents[own - 1]!;
  return Math.max(price, Math.floor(price * row.percents[stars - 1]! / base));
}

/** The effect of a dish or drink with these stars, as the content names it; the plain one when it names none. */
export function starredEffect(registry: StarRegistry, itemKind: string, label: string | undefined, effectId: string): string {
  const row = label === undefined ? undefined : farmStars(registry)?.effects.find(({ item }) => item === `item:${itemKind}`);
  const stars = row === undefined ? 0 : goodsStars(registry, itemKind, label);
  if (row === undefined || stars < 1) return effectId;
  const first = row.stars[stars - 1]!.slice('effect:'.length);
  const other = readLabel(label).blend?.[0];
  if (!other) return first;
  const second = farmStars(registry)?.effects.find(({ item }) => item === `item:${other}`)?.stars[stars - 1];
  return second ? `blend/${first}/${second.slice('effect:'.length)}` : first;
}

/** Good food fills more. */
export function starredHunger(registry: Pick<ContentRegistry, 'balances'>, label: string | undefined, amountCenti: number): number {
  const percent = farmStars(registry)?.hungerPercents[labelStars(label) - 1];
  return percent === undefined ? amountCenti : Math.floor(amountCenti * percent / 100);
}


/** The lines of a sale by stars: from everything carried the plainest goods go first, as in `planMerchantSale`. The full
 * price of a plain one comes from `price`, with the cellar's rank already in it. */
export function starredSale(
  registry: StarRegistry, sold: readonly { readonly itemKind: string; readonly quantity: number; readonly label?: string | undefined }[],
  price: (itemKind: string) => number,
): readonly { readonly itemKind: string; readonly quantity: number; readonly unitPriceBronze: number }[] {
  const lines = new Map<string, { itemKind: string; quantity: number; unitPriceBronze: number }>();
  for (const { itemKind, quantity, label } of sold) {
    const unitPriceBronze = starredPrice(registry, itemKind, label, price(itemKind)), key = `${itemKind}:${unitPriceBronze}`, line = lines.get(key);
    if (line === undefined) lines.set(key, { itemKind, quantity, unitPriceBronze }); else line.quantity += quantity;
  }
  return [...lines.values()];
}
export function plainestFirst<Stack extends { readonly itemKind: string; readonly quantity: number; readonly label?: string | undefined }>(
  stacks: readonly Stack[], itemKind: string, quantity: number,
): readonly { readonly itemKind: string; readonly quantity: number; readonly label?: string }[] {
  let left = quantity;
  return stacks.filter((stack) => stack.itemKind === itemKind).sort((one, two) => labelStars(one.label) - labelStars(two.label)).flatMap((stack) => {
    const taken = Math.min(left, stack.quantity); left -= taken;
    return taken <= 0 ? [] : [{ itemKind, quantity: taken, ...(stack.label === undefined ? {} : { label: stack.label }) }];
  });
}
