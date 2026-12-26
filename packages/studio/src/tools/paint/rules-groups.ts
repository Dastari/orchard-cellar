import type { SupportedContentDefinition, SupportedContentKind } from '@orchard/sim';
import { PEOPLE_DRAFT_KINDS, RULES_DRAFT_KINDS } from '../items/live-model.js';
import { ITEMS_TOOL_CONTENT_KINDS } from '../items/contracts.js';

/** What a page of rules is called, and which kinds of content stand on it. */
export interface RuleGroup { readonly id: RuleGroupId; readonly name: string; readonly icon: 'bag' | 'collect' | 'warn' | 'heat' | 'load' | 'wrench' | 'box' | 'flame' | 'list' | 'gear' | 'dot' | 'info'; readonly kinds: readonly SupportedContentKind[]; /** Only the numbers of this group of numbers. */ readonly within?: string }
export type RuleGroupId = 'shops' | 'loot' | 'enemies' | 'animals' | 'crops' | 'making' | 'things' | 'magic' | 'growth' | 'travel' | 'numbers' | 'places' | 'more' | 'elsewhere';
const NAMED: readonly RuleGroup[] = [
  { id: 'shops', name: 'Shops', icon: 'bag', kinds: ['shop'] },
  { id: 'loot', name: 'Loot', icon: 'collect', kinds: ['loot'] },
  { id: 'enemies', name: 'Enemies', icon: 'warn', kinds: ['enemy', 'encounter', 'combat_ability'] },
  { id: 'animals', name: 'Animals', icon: 'heat', kinds: ['creature', 'spawn'] },
  { id: 'crops', name: 'Crops', icon: 'load', kinds: ['crop', 'resource'] },
  { id: 'making', name: 'Making', icon: 'wrench', kinds: ['process', 'machine', 'upgrade'] },
  { id: 'things', name: 'Things', icon: 'box', kinds: ['object'] },
  { id: 'magic', name: 'Magic', icon: 'flame', kinds: ['spell'] },
  { id: 'growth', name: 'Growth', icon: 'list', kinds: ['skill_tree', 'effect', 'progression', 'statistic', 'gear', 'loadout'] },
  { id: 'travel', name: 'Travel', icon: 'load', kinds: ['balance'], within: 'travel' },
  { id: 'numbers', name: 'Numbers', icon: 'gear', kinds: ['balance', 'balance_group', 'world_rules', 'land_rules'] },
  { id: 'places', name: 'Places', icon: 'dot', kinds: ['place', 'space', 'zone', 'sea'] },
];
/** Kinds that came after this page was made: they stand here with every fact until somebody gives them a better place. */
const late = RULES_DRAFT_KINDS.filter(kind => !NAMED.some(({ kinds }) => kinds.includes(kind)));
export const RULE_GROUPS: readonly RuleGroup[] = [...NAMED, ...(late.length > 0 ? [{ id: 'more', name: 'More', icon: 'list', kinds: late } as const] : []), { id: 'elsewhere', name: 'Not here', icon: 'info', kinds: [] }];
/** Kinds with a page of their own in this frame. */
export const OWN_PAGE: Readonly<Partial<Record<SupportedContentKind, 'items' | 'people' | 'talk' | 'quests' | 'rooms'>>> = { item: 'items', private_area: 'rooms', recipe: 'items', npc: 'people', dialogue: 'talk', quest: 'quests' };
/** What cannot be changed inside the game, and why. */
export const ELSEWHERE: readonly { readonly name: string; readonly why: string; readonly where: string; readonly kinds?: readonly SupportedContentKind[] }[] = [
  { name: 'Tile sets', kinds: ['tileset'], where: 'Studio site, Tile sets', why: 'New ground needs new pictures, and the game only loads those with a release.' },
  { name: 'Frames of windows', kinds: ['frame'], where: 'Studio site, Parts of the screens', why: 'They hold the windows you are looking at. A wrong one would leave no button to press.' },
  { name: 'Trails of spells', kinds: ['spell_trail'], where: 'Studio site, Creatures and rules', why: 'They are drawn over a picture of the spell, which the game does not carry.' },
  { name: 'Guilds', kinds: ['guild'], where: 'Studio site, Creatures and rules', why: 'They belong to several quests at once, and the site shows those side by side.' },
  { name: 'New pictures, sounds and music', where: 'A release', why: 'They are files of the game. Things here can only use the ones it already has.' },
  { name: 'Time of day and weather', where: 'Menu of the game, Developer', why: 'You want to see them while you play. They change for everybody.' },
  { name: 'What players own', where: 'Studio site, Players', why: 'Nothing here touches the bag, the house or the farm of somebody.' },
  { name: 'New clothes and hair', where: 'Studio site, Player looks', why: 'They are made of pictures, which come with a release.' },
  { name: 'New things from pieces', where: 'Studio site, Things', why: 'The pieces are put together from pictures the game does not carry. What a thing does and how far it shines can be changed here.' },
  { name: 'Rights and this mode', where: 'Studio site, Who may do what', why: 'Only the owner gives rights and turns Developer Mode on and off.' },
];

/** Which draft holds a kind. No two drafts hold the same one, so none can overwrite another. */
export type RuleDraft = 'items' | 'people' | 'rules';
const holds = (kinds: readonly SupportedContentKind[], kind: SupportedContentKind): boolean => kinds.includes(kind);
export const ruleDraftOf = (kind: SupportedContentKind): RuleDraft | null => holds(ITEMS_TOOL_CONTENT_KINDS, kind) ? 'items' : holds(PEOPLE_DRAFT_KINDS, kind) ? 'people' : holds(RULES_DRAFT_KINDS, kind) ? 'rules' : null;
export const ruleGroupOf = (kind: SupportedContentKind): RuleGroup | null => RULE_GROUPS.find(({ kinds, within }) => within === undefined && kinds.includes(kind)) ?? null;
/** Where one definition stands. Some groups of numbers have a page of their own. */
export const rulePageOf = (entry: SupportedContentDefinition): RuleGroup | null => (entry.kind === 'balance' ? RULE_GROUPS.find(({ within }) => within !== undefined && within === entry.group) : undefined) ?? ruleGroupOf(entry.kind);
/** A press on plus or minus moves a large number further than a small one. */
export const stepOf = (now: number, { step, path }: RuleFact): number => path !== 'value' ? step : Math.abs(now) >= 500 ? 25 : Math.abs(now) >= 100 ? 5 : Number.isInteger(now) ? 1 : .05;
export const KIND_NAMES: Readonly<Partial<Record<SupportedContentKind, string>>> = { shop: 'Shop', loot: 'Loot', enemy: 'Enemy', encounter: 'Camp of enemies', creature: 'Animal', spawn: 'Where they live', crop: 'Crop', resource: 'Tree, rock or plant', process: 'Made at a station', machine: 'Machine', upgrade: 'Improvement', object: 'Thing', spell: 'Spell', skill_tree: 'Skills', effect: 'Effect', progression: 'Levels', statistic: 'What is counted', gear: 'Gear', loadout: 'What everybody starts with', balance: 'Number', balance_group: 'Group of numbers', world_rules: 'Rules of the world', land_rules: 'Rules of the land', place: 'Place', space: 'House or room', combat_ability: 'What an enemy can do', zone: 'Part of a land and its levels', sea: 'Winds, fish and ferries of a sea' };

/** The drawing of an animal or a tree. Both name only their family: the first animal of it stands for all, and the young tree, which fits a small place. */
export const drawingOf = (entry: SupportedContentDefinition): string | null => entry.kind === 'creature' ? `wildlife_cf_${entry.presentation.asset}_01`
  : entry.kind === 'resource' && entry.visual.kind === 'tree' ? readFact(entry, 'visual.states.medium.0') as string | undefined ?? null : null;

// ---------- numbers that matter most ----------
/** A number by the words a person uses for it. `scale`: how many of the stored ones make one of those. `text`: it is stored as text because it can be very large. */
export interface RuleFact { readonly path: string; readonly name: string; readonly step: number; readonly least?: number; readonly scale?: number; readonly text?: true }
const seconds = 20;
export const RULE_FACTS: Readonly<Partial<Record<SupportedContentKind, readonly RuleFact[]>>> = {
  enemy: [{ path: 'health', name: 'Health', step: 5, least: 1 }, { path: 'damageCenti', name: 'Harm it does', step: 1, scale: 100 }, { path: 'speedPermille', name: 'Speed, in percent', step: 5, scale: 10 }, { path: 'rangeTiles', name: 'Reach, in tiles', step: 1 }, { path: 'aggroTiles', name: 'Notices you at, in tiles', step: 1 }],
  encounter: [{ path: 'respawnDelayTicks', name: 'Comes back after, in seconds', step: 30, scale: seconds }, { path: 'radiusTiles', name: 'How wide, in tiles', step: 1, least: 1 }, { path: 'reward.combatExperience', name: 'Experience for it', step: 1 }],
  creature: [{ path: 'speedFixed', name: 'Speed', step: 1 }, { path: 'wanderRadiusTiles', name: 'Walks as far as, in tiles', step: 1 }, { path: 'combat.level', name: 'Level', step: 1, least: 1 }, { path: 'combat.experience', name: 'Experience for it', step: 1 }, { path: 'combat.respawnTicks', name: 'Comes back after, in seconds', step: 30, scale: seconds }],
  spawn: [{ path: 'packCount', name: 'How many groups', step: 1 }, { path: 'packSize', name: 'How many in a group', step: 1, least: 1 }, { path: 'minimumPackSpacing', name: 'Room between groups, in tiles', step: 1 }],
  crop: [{ path: 'growthTicks', name: 'Grows for, in minutes', step: 1, least: 1, scale: seconds * 60, text: true }, { path: 'harvestQuantity', name: 'Gives', step: 1, least: 1 }, { path: 'seedBuyPriceBronze', name: 'Price of the seed', step: 1, least: 1 }, { path: 'harvestSellPriceBronze', name: 'What a shop pays', step: 1 }],
  process: [{ path: 'input.count', name: 'Needs', step: 1, least: 1 }, { path: 'outputs.0.count', name: 'Gives', step: 1, least: 1 }, { path: 'ticksPerUnit', name: 'Takes, in seconds', step: 5, scale: seconds }, { path: 'experience.amount', name: 'Experience for it', step: 1 }],
  upgrade: [{ path: 'maximumRank', name: 'How often', step: 1, least: 1 }, { path: 'baseCostGold', name: 'First price, in gold', step: 1 }, { path: 'costGrowth', name: 'Dearer each time by', step: 1, least: 1 }],
  effect: [{ path: 'durationTicks', name: 'Lasts, in seconds', step: 10, scale: seconds }, { path: 'maxStacks', name: 'Adds up to', step: 1, least: 1 }],
  resource: [{ path: 'health.initial', name: 'Blows it takes', step: 1, least: 1 }, { path: 'mining.richness', name: 'Gives as often as', step: 1, least: 1 }, { path: 'fruitHarvest.quantity', name: 'Fruit each time', step: 1, least: 1 }, { path: 'fruitHarvest.cooldownTicks', name: 'New fruit after, in minutes', step: 1, scale: seconds * 60 }],
  machine: [{ path: 'power.need', name: 'Power it needs', step: 1 }, { path: 'engine.speed', name: 'Speed it gives', step: 1, least: 1 }, { path: 'engine.gives', name: 'Power it gives', step: 1 }],
  object: [{ path: 'components.light.radiusTiles', name: 'Light reaches, in tiles', step: 1, least: 1 }, { path: 'components.processor.ticksPerUnit', name: 'Takes for one, in seconds', step: 5, least: .05, scale: seconds }],
  spell: [{ path: 'price.manaCenti', name: 'Mana it costs', step: 1, scale: 100 }, { path: 'cooldownTicks', name: 'Rests for, in seconds', step: .5, scale: seconds }, { path: 'castTicks', name: 'Takes to cast, in seconds', step: .1, scale: seconds }, { path: 'numbers.damageCenti', name: 'Harm it does', step: 1, scale: 100 }, { path: 'numbers.radiusTiles', name: 'How wide, in tiles', step: 1, least: 1 }, { path: 'numbers.durationTicks', name: 'Lasts, in seconds', step: 1, scale: seconds }],
  combat_ability: [{ path: 'windUpTicks', name: 'Warning before it, in seconds', step: .1, least: .5, scale: seconds }, { path: 'recoveryTicks', name: 'Stands open after it, in seconds', step: .1, scale: seconds }, { path: 'cooldownTicks', name: 'Again after, in seconds', step: .5, scale: seconds }, { path: 'hit.damagePermille', name: 'Harm, in percent of the enemy\'s own', step: 5, scale: 10 }, { path: 'reachTiles', name: 'Reach, in tiles', step: 1, least: 1 }],
  zone: [{ path: 'levels.0', name: 'Lowest level', step: 1, least: 1 }, { path: 'levels.1', name: 'Highest level', step: 1, least: 1 }],
  place: [{ path: 'radius', name: 'How wide, in tiles', step: 1, least: 1 }],
  skill_tree: [{ path: 'levelCap', name: 'Highest level', step: 1, least: 1 }],
  progression: [{ path: 'levelCap', name: 'Highest level', step: 1, least: 1 }],
  balance: [{ path: 'value', name: 'Value', step: 1, least: Number.NEGATIVE_INFINITY }],
};
export const readFact = (value: unknown, path: string): unknown => path.split('.').reduce<unknown>((inner, key) => (inner as Record<string, unknown> | null | undefined)?.[key], value);
export function writeFact<T>(value: T, path: string, next: unknown): T {
  const [key, ...rest] = path.split('.'), inner = value as Record<string, unknown>, made = rest.length === 0 ? next : writeFact(inner[key!], rest.join('.'), next);
  return (Array.isArray(value) ? value.map((entry: unknown, at) => at === Number(key) ? made : entry) : { ...inner, [key!]: made }) as T;
}
/** What the number is for a person, or null when this one has none. */
export function shownFact(value: unknown, { path, scale = 1 }: RuleFact): number | null { const found = readFact(value, path), number = typeof found === 'string' && /^\d+$/u.test(found) ? Number(found) : found; return typeof number === 'number' ? number / scale : null; }
export function withFact<T extends SupportedContentDefinition>(value: T, fact: RuleFact, shown: number): T {
  const { path, scale = 1, least = 0, text } = fact, whole = (!Number.isInteger(readFact(value, path)) || !Number.isInteger(fact.step)) && !text && scale === 1 ? shown : Math.round(shown * scale), next = Math.max(least * scale, whole); return writeFact(value, path, text ? String(next) : next);
}

// ---------- shops ----------
type Shop = Extract<SupportedContentDefinition, { kind: 'shop' }>; type Loot = Extract<SupportedContentDefinition, { kind: 'loot' }>;
export const withOffer = (shop: Shop, item: string): Shop => shop.offers.some(offer => offer.item === item) ? shop : { ...shop, offers: [...shop.offers, { item } as Shop['offers'][number]] };
export const withoutOffer = (shop: Shop, item: string): Shop => ({ ...shop, offers: shop.offers.filter(offer => offer.item !== item) });
export function movedOffer(shop: Shop, item: string, by: -1 | 1): Shop { const from = shop.offers.findIndex(offer => offer.item === item), to = from + by; if (from < 0 || to < 0 || to >= shop.offers.length) return shop; const offers = [...shop.offers], [taken] = offers.splice(from, 1); offers.splice(to, 0, taken!); return { ...shop, offers }; }

// ---------- loot ----------
export type LootEntry = Loot['groups'][number]['entries'][number];
/** How often an entry comes out of its group, when nothing else decides it. */
export const lootChance = (group: Loot['groups'][number], entry: LootEntry): number => { const all = group.entries.reduce((sum, { weight }) => sum + weight, 0); return all > 0 ? entry.weight / all : 0; };
export const percentWords = (share: number): string => share <= 0 ? 'Never' : share >= .995 ? 'Always' : share < .01 ? `1 in ${Math.round(1 / share)}` : `${Math.round(share * 100)}%`;
const mapGroup = (loot: Loot, group: string, change: (entries: readonly LootEntry[]) => readonly LootEntry[]): Loot => ({ ...loot, groups: loot.groups.map(one => one.id === group ? { ...one, entries: change(one.entries) } : one) });
export const withLootEntry = (loot: Loot, group: string, id: string, change: (entry: LootEntry) => LootEntry): Loot => mapGroup(loot, group, entries => entries.map(entry => entry.id === id ? change(entry) : entry));
/** A group keeps at least one thing: an empty one could never be rolled. */
export const withoutLootEntry = (loot: Loot, group: string, id: string): Loot => mapGroup(loot, group, entries => entries.length > 1 ? entries.filter(entry => entry.id !== id) : entries);
export function withMoreLoot(loot: Loot, group: string, item: string): Loot {
  return mapGroup(loot, group, entries => { const stem = item.slice(item.indexOf(':') + 1); let id = stem; for (let more = 2; entries.some(entry => entry.id === id); more += 1) id = `${stem}_${more}`; return [...entries, { id, weight: 1, target: { item, min: 1, max: 1 } } as LootEntry]; });
}
