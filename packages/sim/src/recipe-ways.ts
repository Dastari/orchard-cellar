import { QUEST_PATTERNS } from './recipe-thanks.js';
import { TOWN_PATTERNS } from './recipe-theft.js';
import { CARRIERS, DELVE_NAMES, drawingPlaces, SKILL_PATTERNS, TROPHIES, trophyEncounters } from './recipe-sources.js';
import { TRADES, type TradeId } from './content/definitions.js';
import type { ContentRegistry } from './content/registry.js';
import { runtimeRecipeDefinition } from './content/runtime.js';
import { leadsTo } from './discovery.js';
import { delveCompletionRecipe } from './delve-keepsake.js';
import { hearthLegendaryRecipeOffer } from './hearth-seal-exchange.js';
import { VILLAGE_ORDER_RECIPES } from './village-order-milestones.js';

/** How a recipe can be learned (wiki: Decisions/Craft-D6). Every recipe has at least one way; a test holds that. */
export type RecipeWay =
  /** Everybody knows it from the first day. */ | 'start'
  /** The bench it is made at shows it to everybody. */ | 'bench'
  /** The workbench shows it to whoever has made something in its trade. */ | 'trade'
  /** A book or a plan one can get teaches it. */ | 'book'
  /** A sheet found in a chest or in the sea teaches it. */ | 'drawing'
  /** Whoever makes a similar thing by hand may see how it is made. */ | 'discovery'
  | 'theft' | 'place' | 'trophy' | 'skill' | 'quest' | 'orders' | 'seals' | 'delve';

type Registry = ContentRegistry;
/** Whether a recipe is laid out in the nine places: by hand or at the workbench. */
export const recipeAtGrid = (station: string | undefined): boolean => station === undefined || station === 'workbench';

/** Whether the workbench shows a recipe to whoever has made something in its trade: the ordinary goods of that trade.
 * Goods that are better than common, and those behind a plan, are found in other ways. */
export function plainTradeRecipe(registry: Registry, recipeId: string): boolean {
  const recipe = runtimeRecipeDefinition(registry, recipeId);
  return recipe !== null && recipe.trade !== undefined && recipeAtGrid(recipe.station) && recipe.requiresKnowledge !== true
    && registry.items.get(`item:${recipe.output.itemKind}`)?.quality === 'common';
}

interface TradeLists { readonly kinds: ReadonlySet<string>; readonly plain: readonly string[] }
const lists = new WeakMap<Registry, ReadonlyMap<TradeId, TradeLists>>();
/** What each trade makes, and which of its recipes the workbench shows. Worked out once for each version of the content. */
function tradeLists(registry: Registry): ReadonlyMap<TradeId, TradeLists> {
  const known = lists.get(registry);
  if (known !== undefined) return known;
  const recipes = Object.values(registry.compiled.recipes).filter(({ id }) => runtimeRecipeDefinition(registry, id) !== null);
  const all = new Map(TRADES.map((trade) => {
    const own = recipes.filter((recipe) => recipe.trade === trade);
    return [trade, { kinds: new Set(own.map(({ output }) => output.itemKind)), plain: own.flatMap(({ id }) => plainTradeRecipe(registry, id) ? [id] : []) }];
  }));
  lists.set(registry, all);
  return all;
}

/** The trades somebody has made something in. `made` holds the kinds of piece (`madeItemKinds`). */
export function tradesBegun(registry: Registry, made: ReadonlySet<string>): readonly TradeId[] {
  return [...tradeLists(registry)].flatMap(([trade, { kinds }]) => [...made].some((kind) => kinds.has(kind)) ? [trade] : []);
}

/** The recipes the workbench shows without anybody having learned them one by one. World and client both ask here, so
 * nothing about it is stored or sent. */
export function recipesShownByTrades(registry: Registry, made: ReadonlySet<string>): readonly string[] {
  return tradesBegun(registry, made).flatMap((trade) => tradeLists(registry).get(trade)!.plain);
}
export function recipeShownByTrade(registry: Registry, recipeId: string, made: ReadonlySet<string>): boolean {
  if (!plainTradeRecipe(registry, recipeId)) return false;
  return tradesBegun(registry, made).includes(runtimeRecipeDefinition(registry, recipeId)!.trade!);
}

type Json = Readonly<Record<string, unknown>>;
/** Every object inside a piece of content, however deep. */
function* objectsIn(value: unknown): Generator<Json> {
  if (value === null || typeof value !== 'object') return;
  if (!Array.isArray(value)) yield value as Json;
  for (const inner of Object.values(value)) yield* objectsIn(inner);
}
const live = <Row extends { readonly retired?: boolean }>(rows: ReadonlyMap<string, Row>): Row[] => [...rows.values()].filter((row) => row.retired !== true);

/** What quests give: whole things and recipes. What a quest only asks for does not count. */
function questGifts(registry: Registry): ReadonlySet<string> {
  return new Set(live(registry.quests).flatMap((quest) => [...objectsIn(quest)]).flatMap((part) => part.kind === 'learnRecipe' ? [String(part.recipe)]
    : part.kind === 'giveItems' ? [...objectsIn(part.items)].map(({ item }) => String(item))
      : part.reward !== undefined ? [...objectsIn(part.reward)].map(({ item }) => String(item)) : []));
}

const booksByRecipe = new WeakMap<Registry, ReadonlyMap<string, readonly string[]>>();
/** A recipe can be in an old plan, a quest book and a trade book. List only copies somebody can actually get. */
function teachingBooks(registry: Registry, gifts: ReadonlySet<string>): ReadonlyMap<string, readonly string[]> {
  const cached = booksByRecipe.get(registry);
  if (cached) return cached;
  const shops = live(registry.shops), people = live(registry.npcs);
  const found = new Set([...gifts, ...[...live(registry.loots), ...live(registry.enemies), ...live(registry.encounters)]
    .flatMap(row => [...objectsIn(row)].map(({ item }) => String(item)))]);
  const lines = new Map<string, string[]>();
  for (const { id, displayName, onUse } of live(registry.items)) {
    const teaches = onUse.flatMap(({ effects }) => effects.flatMap(effect => 'learnRecipes' in effect ? effect.learnRecipes : []));
    if (!teaches.length) continue;
    const sellers = new Set(shops.filter(shop => shop.offers.some(offer => offer.item === id)).map(shop => shop.id));
    const names = [...new Set(people.filter(npc => npc.shop && sellers.has(npc.shop)).map(npc => npc.displayName))].sort();
    if (!names.length && !found.has(id)) continue;
    const hint = `Read ${displayName}${names.length ? ', sold by ' + names.join(' and ') : ''}.`;
    for (const recipe of teaches) {
      const hints = lines.get(recipe) ?? [];
      if (registry.recipes.get(recipe)?.unlockHint?.book === id) hints.unshift(hint);
      else hints.push(hint);
      lines.set(recipe, hints);
    }
  }
  booksByRecipe.set(registry, lines);
  return lines;
}

const drawingTables = new WeakMap<Registry, ReadonlyMap<string, readonly string[]>>();
/** The recipes that drawings teach, each with the loot tables, camps and foes that hold one. */
function drawnIn(registry: Registry): ReadonlyMap<string, readonly string[]> {
  const cached = drawingTables.get(registry);
  if (cached) return cached;
  const found = new Map<string, string[]>(), add = (recipe: string, id: string): void => { found.set(recipe, [...found.get(recipe) ?? [], id]); };
  for (const { id, groups } of live(registry.loots)) for (const { target } of groups.flatMap(({ entries }) => entries)) {
    if ('item' in target && target.recipe !== undefined) add(target.recipe, id);
  }
  for (const { id, drops } of [...live(registry.encounters).map(({ id, reward }) => ({ id, drops: reward.drops })), ...live(registry.enemies)])
    for (const { recipe } of drops ?? []) if (recipe !== undefined) add(recipe, id);
  drawingTables.set(registry, found);
  return found;
}

const skillsFor = (registry: Registry, id: string) => registry.compiled.skillNodes.filter(node => SKILL_PATTERNS[node.id]?.includes(id));
const trophyFor = (registry: Registry, id: string) => Object.entries(TROPHIES).flatMap(([enemy, recipe]) => {
  if (recipe !== id) return [];
  const foe = registry.enemies.get('enemy:' + enemy);
  return foe && !foe.retired && trophyEncounters(registry, enemy).length > 0 ? [foe.displayName] : [];
});

function questTeachers(registry: Registry, id: string) {
  return live(registry.quests).filter(quest => QUEST_PATTERNS[quest.id.slice(6)]?.includes(id) && quest.endings.some(end => end.outcome === 'success'));
}
function townPapers(registry: Registry, id: string) {
  return live(registry.townLaws).flatMap(law => law.goods).filter(good => TOWN_PATTERNS[good.id]?.recipes.includes(id) && registry.spaces.has(good.space) && !registry.spaces.get(good.space)?.retired);
}

/** Every way to learn each recipe. An empty list is a recipe nobody can find. For tests and tables, not for play. */
export function recipeWays(registry: Registry): ReadonlyMap<string, readonly RecipeWay[]> {
  const gifts = questGifts(registry), books = teachingBooks(registry, gifts), drawings = drawnIn(registry), delve = delveCompletionRecipe(registry)?.id;
  const start = new Set<string>(live(registry.loadouts).flatMap(({ role, recipes }) => role === 'new_player' ? recipes ?? [] : []));
  const found = new Set(live(registry.recipes).flatMap(({ id }) => leadsTo(registry, id.slice('recipe:'.length))));
  const exchanges = live(registry.npcs).filter(({ commerce }) => commerce?.recipeExchange !== undefined);
  return new Map(live(registry.recipes).map((recipe) => {
    const id = recipe.id.slice('recipe:'.length), station = runtimeRecipeDefinition(registry, id)?.station;
    const ways: readonly (readonly [RecipeWay, boolean])[] = [
      ['start', start.has(recipe.id)], ['bench', !recipeAtGrid(station) && recipe.requiresKnowledge !== true], ['trade', plainTradeRecipe(registry, id)],
      ['book', books.has(recipe.id)], ['drawing', drawings.has(recipe.id)], ['discovery', found.has(id)], ['quest', gifts.has(recipe.id) || questTeachers(registry, id).length > 0], ['orders', VILLAGE_ORDER_RECIPES.includes(id)],
      ['place', drawingPlaces(registry).some(spot => spot.recipe === id)], ['trophy', trophyFor(registry, id).length > 0],
      ['theft', townPapers(registry, id).length > 0], ['skill', skillsFor(registry, id).length > 0],
      ['seals', exchanges.some((npc) => hearthLegendaryRecipeOffer(registry, npc.id, id) !== null)], ['delve', recipe.id === delve],
    ];
    return [recipe.id, ways.flatMap(([way, open]) => open ? [way] : [])];
  }));
}

const waysOf = new WeakMap<Registry, ReadonlyMap<string, readonly RecipeWay[]>>();
/** What the workbench may show as something one does not know yet: goods of the trades somebody has begun which they
 * cannot make so far and which can be learned somewhere. A recipe without a way stays out, for nobody could find it. */
export function recipesToFind(registry: Registry, made: ReadonlySet<string>, known: ReadonlySet<string>): readonly string[] {
  const begun = new Set(tradesBegun(registry, made)); if (begun.size === 0) return [];
  let ways = waysOf.get(registry); if (ways === undefined) waysOf.set(registry, ways = recipeWays(registry));
  return [...ways].flatMap(([rowId, open]) => {
    const id = rowId.slice('recipe:'.length), recipe = open.length === 0 || known.has(id) ? null : runtimeRecipeDefinition(registry, id);
    return recipe?.trade !== undefined && begun.has(recipe.trade) && recipeAtGrid(recipe.station) ? [id] : [];
  });
}
const WHERE: Readonly<Partial<Record<RecipeWay, string>>> = {
  discovery: 'Whoever makes similar things by hand may work it out.',
  quest: 'Somebody teaches it for a job done.', orders: 'Fill orders from the village board.',
  seals: 'It is traded for Hearth Seals.', delve: 'It waits at the end of a Delve.',
};
/** Which chest may hold the drawing, and who may carry it: of a camp that is its leader. The sea has no chest with a name. */
function drawingHints(registry: Registry, recipeId: string): readonly string[] {
  const tables = drawnIn(registry).get(`recipe:${recipeId}`) ?? [], chests = [...registry.townLaws.values()].flatMap(({ locked }) => locked.filter(({ loot }) => loot !== undefined && tables.includes(loot)).map(({ name }) => name));
  const carriers = [...new Set(tables.flatMap((id) => registry.encounters.get(id)?.members.map(({ enemy }) => enemy).filter((enemy) => registry.enemies.get(enemy)?.rank === 'elite') ?? id).flatMap((id) => registry.enemies.get(id)?.displayName ?? []))];
  const pools = tables.flatMap(table => {
    const theme = DELVE_NAMES[table.slice('loot:drawing_delve_'.length)];
    if (table.startsWith('loot:drawing_delve_') && theme) return [`Search the chests or beat the guardian in ${theme} of a Delve.`];
    const foes = CARRIERS[table.slice('loot:drawing_'.length)];
    const carrier = foes?.map(id => registry.enemies.get('enemy:' + id)).find(foe => foe && !foe.retired);
    return carrier ? [`${carrier.displayName} may carry a drawing of it.`] : [];
  });
  return [...pools, ...(chests.length > 0 ? [`A drawing of it may lie in the ${chests.join(' or the ')}.`] : []), ...(tables.some((id) => id.startsWith('loot:sea_')) ? ['A drawing of it may drift in the open sea.'] : []), ...(carriers.length > 0 ? [`${carriers.join(' or ')} may carry a drawing of it.`] : [])];
}
/** Where somebody can learn a recipe, one short line for each way. */
export function recipeWayHints(registry: Registry, recipeId: string): readonly string[] {
  let ways = waysOf.get(registry); if (ways === undefined) waysOf.set(registry, ways = recipeWays(registry));
  return (ways.get(`recipe:${recipeId}`) ?? []).flatMap((way) => {
    if (way === 'theft') return townPapers(registry, recipeId).map(good => `A drawing sometimes lies in ${registry.spaces.get(good.space)!.name}.`);
    if (way === 'place') return drawingPlaces(registry).filter(spot => spot.recipe === recipeId).map(({ name, when }) =>
      `Look near ${name}${when === 'night' ? ' at night' : when === 'after rain' ? ' the day after rain' : ''}.`);
    if (way === 'skill') return skillsFor(registry, recipeId).map(node => `Learn ${node.name}.`);
    if (way === 'trophy') return trophyFor(registry, recipeId).map(name => `Defeat ${name}.`);
    if (way === 'drawing') return drawingHints(registry, recipeId);
    if (way !== 'book') return WHERE[way] ?? [];
    return booksByRecipe.get(registry)?.get('recipe:' + recipeId) ?? [];
  });
}
