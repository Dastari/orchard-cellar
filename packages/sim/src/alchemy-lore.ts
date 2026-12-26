import { ALCHEMY_BASES, ALCHEMY_HANDS, ALCHEMY_PROPERTIES, ALCHEMY_WAYS, longDraught, pairKey, traitKey, type AlchemyBase, type AlchemyHand, type AlchemyLore, type AlchemyMark, type AlchemyMixture, type AlchemyProperty, type AlchemyTrack, type AlchemyTrait } from './alchemy.js';

/** Reads the lore of alchemy from JSON and says what is wrong with it. The lore itself is not in this repository: the
 * owner puts it into the private table of a world, as with the places of spell pages. */
export const MAX_ALCHEMY_LORE_BYTES = 64 * 1_024;
const fail = (path: string, message: string): never => { throw new Error(`alchemy_lore: ${path}: ${message}`); };
const object = (value: unknown, path: string, keys: readonly string[]): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail(path, 'expected object');
  const strange = Object.keys(value).find((key) => !keys.includes(key)); if (strange !== undefined) return fail(`${path}.${strange}`, 'unknown field');
  return value as Record<string, unknown>;
};
const oneOf = <T extends string>(value: unknown, path: string, words: readonly T[]): T => words.includes(value as T) ? value as T : fail(path, `expected one of ${words.join(', ')}`);
const whole = (value: unknown, path: string, low: number, high: number): number => Number.isInteger(value) && Number(value) >= low && Number(value) <= high ? Number(value) : fail(path, `expected a whole number from ${low} to ${high}`);
const text = (value: unknown, path: string): string => typeof value === 'string' && /^[a-z0-9_]{1,64}$/u.test(value) ? value : fail(path, 'expected a slug');
const list = <T>(value: unknown, path: string, read: (entry: unknown, path: string) => T): readonly T[] => Array.isArray(value) ? value.map((entry, at) => read(entry, `${path}[${at}]`)) : fail(path, 'expected list');
const mark = (value: unknown, path: string): AlchemyMark => {
  const row = object(value, path, ['from', 'to']), from = whole(row['from'], `${path}.from`, 0, 1_000), to = whole(row['to'], `${path}.to`, 0, 1_000);
  // Narrower than one stroke or pump could not be met on purpose.
  return to - from >= 180 ? { from, to } : fail(path, 'a mark is at least 180 wide');
};
function trait(value: unknown, path: string, way: string): AlchemyTrait {
  const row = object(value, path, ['property', 'grain', 'heat', 'turns', 'heart']), needs = way === 'heated' ? ['heat', 'turns'] : way === 'distilled' ? ['grain', 'heart'] : ['grain'];
  for (const key of ['grain', 'heat', 'turns', 'heart']) if ((row[key] !== undefined) !== needs.includes(key)) fail(`${path}.${key}`, needs.includes(key) ? 'missing' : `not for ${way} goods`);
  return { property: oneOf<AlchemyProperty>(row['property'], `${path}.property`, ALCHEMY_PROPERTIES),
    ...(row['grain'] === undefined ? {} : { grain: mark(row['grain'], `${path}.grain`) }), ...(row['heat'] === undefined ? {} : { heat: mark(row['heat'], `${path}.heat`), turns: whole(row['turns'], `${path}.turns`, 1, 8) }),
    ...(row['heart'] === undefined ? {} : { heart: mark(row['heart'], `${path}.heart`) }) };
}
function mixture(value: unknown, path: string): AlchemyMixture {
  const row = object(value, path, ['id', 'pair', 'bases', 'outputs', 'fine', 'hand', 'track', 'experience', 'first']);
  const pair = list(row['pair'], `${path}.pair`, (entry, at) => oneOf<AlchemyProperty>(entry, at, ALCHEMY_PROPERTIES)), outputs = list(row['outputs'], `${path}.outputs`, text), bases = list(row['bases'], `${path}.bases`, (entry, at) => oneOf<AlchemyBase>(entry, at, ALCHEMY_BASES));
  if (pair.length !== 2) fail(`${path}.pair`, 'expected two properties');
  if (outputs.length !== 1 && outputs.length !== 3) fail(`${path}.outputs`, 'expected one item, or one for each of three sizes');
  if (bases.length === 0 || (bases.includes('sunflower_oil') && bases.length > 1)) fail(`${path}.bases`, 'oil stands alone');
  return { id: text(row['id'], `${path}.id`), pair: [pair[0]!, pair[1]!], bases, outputs, hand: oneOf<AlchemyHand>(row['hand'], `${path}.hand`, ALCHEMY_HANDS), track: oneOf<AlchemyTrack>(row['track'], `${path}.track`, ['magic', 'farming', 'combat']), experience: whole(row['experience'], `${path}.experience`, 0, 1_000),
    ...(row['first'] === undefined ? {} : { first: row['first'] === true }),
    ...(row['fine'] === undefined ? {} : { fine: list(row['fine'], `${path}.fine`, (entry, at) => { const one = object(entry, at, ['itemKind', 'quantity']); return { itemKind: text(one['itemKind'], `${at}.itemKind`), quantity: whole(one['quantity'], `${at}.quantity`, 1, 99) }; }) }) };
}
export function parseAlchemyLore(value: unknown): AlchemyLore {
  const row = object(value, 'lore', ['traits', 'mixtures', 'oilGoods', 'guilds']), traits = object(row['traits'], 'traits', Object.keys((row['traits'] ?? {}) as object));
  return {
    traits: Object.fromEntries(Object.entries(traits).map(([key, entry]) => { const [itemKind = '', way = ''] = key.split(':'); text(itemKind, `traits.${key}`); return [traitKey(itemKind, oneOf(way, `traits.${key}`, ALCHEMY_WAYS)), trait(entry, `traits.${key}`, way)]; })),
    mixtures: list(row['mixtures'], 'mixtures', mixture), oilGoods: list(row['oilGoods'], 'oilGoods', text),
    ...(row['guilds'] === undefined ? {} : { guilds: Object.fromEntries(Object.entries(object(row['guilds'], 'guilds', ALCHEMY_HANDS)).map(([hand, guild]) => [hand, typeof guild === 'string' && /^guild:[a-z0-9_]{1,64}$/u.test(guild) ? guild : fail(`guilds.${hand}`, 'expected a guild')])) }),
  };
}
/** Everything that would make the lore unplayable or dishonest. `priceOf` is what a shop pays, undefined for no such item. */
export function alchemyLoreIssues(lore: AlchemyLore, priceOf: (itemKind: string) => number | undefined, portion: (price: number, base: AlchemyBase, size: 0 | 1 | 2) => number | null): readonly string[] {
  const issues: string[] = [], pairs = new Map<string, string>(), ids = new Set<string>(), price = (itemKind: string): number => { const found = priceOf(itemKind); if (found === undefined) issues.push(`no such item: ${itemKind}`); return found ?? 0; };
  const goods = [...new Set(Object.keys(lore.traits).map((key) => key.split(':')[0]!))];
  for (const itemKind of goods) if (portion(price(itemKind), 'water', 0) === null) issues.push(`${itemKind} is worth nothing, so nobody can say how much of it is needed`);
  for (const one of lore.mixtures) {
    if (ids.has(one.id)) issues.push(`${one.id} stands twice`); ids.add(one.id);
    for (const base of one.bases) { const key = `${pairKey(...one.pair)}@${base}`; if (pairs.has(key)) issues.push(`${one.id} and ${pairs.get(key)} are the same pair in ${base}`); pairs.set(key, one.id); }
    const ways = (property: AlchemyProperty) => Object.entries(lore.traits).filter(([key, entry]) => entry.property === property && (!one.bases.includes('sunflower_oil') || lore.oilGoods.includes(key.split(':')[0]!))).map(([key]) => key.split(':')[0]!);
    if (one.pair.some((property) => ways(property).length === 0)) { issues.push(`${one.id} cannot be made: nothing gives one of its properties`); continue; }
    // The cheapest goods that make it, for every size and every number of slips.
    const base = one.bases[0]!, tube = price('glass_tube'), least = (property: AlchemyProperty, size: 0 | 1 | 2) => Math.min(...ways(property).map((itemKind) => { const each = priceOf(itemKind) ?? 0; return each * (portion(each, base, size) ?? 0); }));
    const cost = (size: 0 | 1 | 2) => least(one.pair[0], size) + least(one.pair[1], size) + (base === 'sunflower_oil' ? 2 * price(base) : base === 'clear_spirit' ? price(base) : 0) + (size === 2 ? (one.fine ?? []).reduce((sum, { itemKind, quantity }) => sum + price(itemKind) * quantity, 0) : 0);
    const honest = (itemKind: string, quantity: number, size: 0 | 1 | 2) => { const earns = quantity * price(itemKind), costs = cost(size) + quantity * tube; if (earns > costs) issues.push(`${one.id}: ${quantity} ${itemKind} sell for ${earns}, the goods for ${costs}`); };
    if (one.outputs.length === 1) honest(one.outputs[0]!, one.bases.includes('sunflower_oil') ? 3 : 5, 0);
    else one.outputs.forEach((itemKind, size) => { honest(itemKind, 4, size as 0 | 1 | 2); if (size > 0) honest(one.outputs[size - 1]!, 6, size as 0 | 1 | 2); });
    // With spirit in place of water it is another item, for the price of the spirit more.
    if (one.bases.includes('clear_spirit') && base !== 'clear_spirit') one.outputs.forEach((itemKind) => { if (price(longDraught(itemKind)) > price(itemKind)) issues.push(`${one.id}: ${longDraught(itemKind)} sells for more than ${itemKind}`); });
  }
  return issues;
}
