import {
  ALCHEMY_ACTS, ALCHEMY_BASES, ALCHEMY_DREGS, ALCHEMY_VIAL, ALCHEMY_WAYS, alchemyBaseAmount, alchemyFromJson, alchemyLoreIssues, alchemyPortion, alchemyRepeat, alchemyToJson, alchemyYield,
  atDesk, beginAlchemy, deskHasRoom, deskIsFree, deskSeenBy, EMPTY_ALCHEMY_DESK, EMPTY_ALCHEMY_NOTES, endMixing, isUntouched, itemContainerContentResolver, knownLore, knowsMixture, learnMixtures, learnTraits, longDraught, MAX_ALCHEMY_LORE_BYTES,
  mixtureOf, notesAfter, parseAlchemyLore, quickMoveItemStack, REPEAT_TICKS, slipsOf, takeGoods, traitKey,
  type AlchemyAct, type AlchemyBase, type AlchemyDesk, type AlchemyLore, type AlchemyMixture, type AlchemyNotes, type AlchemySize, type AlchemyTrack, type AlchemyWay, type AlchemyWork, type CarriedContainers, type ContentRegistry, type RecipeDefinition,
} from '@orchard/sim';
import { SenderError, table, t } from 'spacetimedb/server';

import { guildRowId } from './guilds.js';
import type { WorldReducerContext } from './index.js';

/** The alchemy bench on the server (wiki: Roadmap/Chemistry). The goods leave the bag when the work begins and come back
 * when it is put away before anything was done with them. Nothing burns down, however long somebody is away. */

type Actor = WorldReducerContext['sender'];
/** Only what is read, so a view can ask as well as a reducer. */
interface AlchemyDb {
  readonly blade_coating: { readonly identity: { find(identity: Actor): { readonly weapon: string; readonly item: string; readonly left: number } | null } };
  readonly alchemy_lore: { readonly id: { find(id: number): { readonly loreJson: string } | null } };
  readonly player_alchemy: { readonly identity: { find(identity: Actor): { readonly deskJson: string; readonly notesJson: string } | null } };
  readonly player_guild: { readonly id: { find(id: string): { readonly state: string } | null } };
}

/** What there is to find out: which ingredient does what and which pairs make a mixture. Private and never in this
 * repository; a world gets it by `upsert_alchemy_lore`. One row, number 0. */
export const alchemy_lore = table(
  { name: 'alchemy_lore' },
  { id: t.u8().primaryKey(), loreJson: t.string(), updatedBy: t.identity(), updatedAt: t.timestamp() },
);
/** What a character has at the bench and in the notebook. Private; `own_alchemy` shows it to its owner. */
export const player_alchemy = table(
  { name: 'player_alchemy' },
  { identity: t.identity().primaryKey(), deskJson: t.string(), notesJson: t.string() },
);
export const ownAlchemyRow = t.object('OwnAlchemyRecord', { identity: t.identity(), alchemyJson: t.string() });

/** The step of trade a batch may have by the level of its own track. */
export const SIZE_LEVELS: readonly [number, number, number] = [1, 8, 15];
/** So many healing batches give everybody the better hand that members of a guild have at their own part. */
export const HEALING_HAND = 25;

export interface AlchemyDependencies {
  readonly now: (ctx: WorldReducerContext) => bigint;
  readonly registry: (ctx: WorldReducerContext) => ContentRegistry;
  readonly benchNear: (ctx: WorldReducerContext) => boolean;
  readonly carried: (ctx: WorldReducerContext) => { readonly carried: CarriedContainers; readonly keep: (left: CarriedContainers) => void };
  readonly level: (ctx: WorldReducerContext, track: AlchemyTrack) => number;
  /** Statistics, experience and quests for what was made. */
  readonly credit: (ctx: WorldReducerContext, recipe: RecipeDefinition, quantity: number, track: AlchemyTrack) => void;
}

// ---- the lore ----

let parsed: { readonly json: string; readonly lore: AlchemyLore } | null = null;
function loreOf(db: Pick<AlchemyDb, 'alchemy_lore'>): AlchemyLore | null {
  const json = db.alchemy_lore.id.find(0)?.loreJson;
  if (json === undefined) return null;
  if (parsed?.json !== json) parsed = { json, lore: parseAlchemyLore(JSON.parse(json)) };
  return parsed.lore;
}
const requireLore = (ctx: WorldReducerContext): AlchemyLore => { const lore = loreOf(ctx.db); if (lore === null) throw new SenderError('alchemy_not_ready'); return lore; };
const priceOf = (registry: ContentRegistry, itemKind: string): number => registry.items.get(`item:${itemKind}`)?.economy?.sell ?? 0;

/** Puts the lore into the world. The caller MUST have checked the Studio scope `world_rules`. */
export function upsertAlchemyLore(ctx: Pick<WorldReducerContext, 'db' | 'timestamp'>, registry: ContentRegistry, updatedBy: Actor, loreJson: string): void {
  if (loreJson.length > MAX_ALCHEMY_LORE_BYTES) throw new SenderError('alchemy_lore_too_large');
  let lore: AlchemyLore;
  try { lore = parseAlchemyLore(JSON.parse(loreJson)); } catch (error) { throw new SenderError(error instanceof Error ? error.message : 'alchemy_lore: unreadable'); }
  const issue = alchemyLoreIssues(lore, (itemKind) => registry.items.has(`item:${itemKind}`) ? priceOf(registry, itemKind) : undefined, alchemyPortion)[0];
  if (issue !== undefined) throw new SenderError(`alchemy_lore: ${issue}`);
  const row = { id: 0, loreJson: JSON.stringify(lore), updatedBy, updatedAt: ctx.timestamp };
  if (ctx.db.alchemy_lore.id.find(0) === null) ctx.db.alchemy_lore.insert(row); else ctx.db.alchemy_lore.id.update(row);
}

// ---- a character's own ----

interface Own { readonly desk: AlchemyDesk; readonly notes: AlchemyNotes }
const ownOf = (db: Pick<AlchemyDb, 'player_alchemy'>, identity: Actor): Own => {
  const row = db.player_alchemy.identity.find(identity);
  return { desk: alchemyFromJson(row?.deskJson ?? '', EMPTY_ALCHEMY_DESK), notes: alchemyFromJson(row?.notesJson ?? '', EMPTY_ALCHEMY_NOTES) };
};
function keepOwn(ctx: Pick<WorldReducerContext, 'db' | 'sender'>, { desk, notes }: Own, identity = ctx.sender): void {
  const row = { identity, deskJson: alchemyToJson(desk), notesJson: alchemyToJson(notes) };
  if (ctx.db.player_alchemy.identity.find(identity) === null) ctx.db.player_alchemy.insert(row); else ctx.db.player_alchemy.identity.update(row);
}
/** A leaflet or a lesson teaches mixtures, as `mixture:<id>`. Says how many of them were new. */
export function teachMixtures(ctx: Pick<WorldReducerContext, 'db' | 'sender'>, identity: Actor, references: readonly string[]): number {
  const own = ownOf(ctx.db, identity), notes = learnMixtures(own.notes, ...references.map((reference) => reference.replace('mixture:', '')));
  if (notes.mixtures !== own.notes.mixtures) keepOwn(ctx, { ...own, notes }, identity);
  return notes.mixtures.length - own.notes.mixtures.length;
}
export const knowsMixtures = (db: Pick<AlchemyDb, 'player_alchemy'>, identity: Actor, references: readonly string[]): boolean => {
  const { mixtures } = ownOf(db, identity).notes;
  return references.every((reference) => mixtures.includes(reference.replace('mixture:', '')));
};
const isMember = (db: Pick<AlchemyDb, 'player_guild'>, identity: Actor, guildId: string): boolean => { const state = db.player_guild.id.find(guildRowId(identity, guildId))?.state; return state === 'member' || state === 'finished'; };
/** The parts at which somebody is forgiven one slip. */
const forgivenOf = (db: Pick<AlchemyDb, 'player_guild'>, identity: Actor, lore: AlchemyLore, notes: AlchemyNotes): readonly string[] => [
  ...(notes.healed >= HEALING_HAND ? ['healing'] : []), ...Object.entries(lore.guilds ?? {}).filter(([, guildId]) => isMember(db, identity, guildId)).map(([hand]) => hand),
];
/** The only way out for anything of the lore: what this character has found, and how their own work stands. */
export function ownAlchemyRows(db: AlchemyDb, identity: Actor): { readonly identity: Actor; readonly alchemyJson: string }[] {
  const lore = loreOf(db);
  if (lore === null) return [];
  const { desk, notes } = ownOf(db, identity);
  const coating = db.blade_coating.identity.find(identity);
  return [{ identity, alchemyJson: alchemyToJson({
    ...(coating ? { coating: { weapon: coating.weapon, item: coating.item, left: coating.left } } : {}), desk: deskSeenBy(desk, notes), known: knownLore(notes, lore), forgiven: forgivenOf(db, identity, lore, notes) }) }];
}

// ---- goods ----

type Goods = Readonly<Record<string, number>>;
const recipeFor = (inputs: Goods, output = { itemKind: ALCHEMY_DREGS, quantity: 1 }, experience = 0): RecipeDefinition => ({ id: 'alchemy', kind: 'shapeless', inputs, output, experience });
function take(deps: AlchemyDependencies, ctx: WorldReducerContext, carried: CarriedContainers, goods: Goods): CarriedContainers {
  const left = takeGoods(carried, recipeFor(goods), deps.registry(ctx));
  if (left === null) throw new SenderError('recipe_inputs_missing');
  return left;
}
function give(deps: AlchemyDependencies, ctx: WorldReducerContext, carried: CarriedContainers, itemKind: string, quantity: number): CarriedContainers {
  const content = itemContainerContentResolver(deps.registry(ctx)), stack = Math.max(1, content.maxStackFor(itemKind) ?? 1);
  let { hotbar, backpack } = carried;
  for (let left = quantity; left > 0; left -= stack) {
    const slots = [{ itemKind, quantity: Math.min(left, stack) }];
    const placed = quickMoveItemStack({ output: { id: 'output', capacity: 1, slots }, hotbar, backpack }, { fromContainer: 'output', fromIndex: 0, toContainers: ['backpack', 'hotbar'] }, content);
    if (!placed.ok || placed.movedQuantity !== slots[0]!.quantity) throw new SenderError('recipe_output_blocked');
    hotbar = placed.containers['hotbar']!; backpack = placed.containers['backpack']!;
  }
  return { ...carried, hotbar, backpack };
}
/** Everything a batch takes when it begins. The glass comes later, one vial for each that is filled. */
function goodsFor(registry: ContentRegistry, pair: readonly { readonly itemKind: string }[], base: AlchemyBase, size: AlchemySize, fine: AlchemyMixture['fine'] = []): Goods {
  const goods: Record<string, number> = { [base]: alchemyBaseAmount(base) };
  const add = (itemKind: string, quantity: number) => { goods[itemKind] = (goods[itemKind] ?? 0) + quantity; };
  for (const { itemKind } of pair) { const portion = alchemyPortion(priceOf(registry, itemKind), base, size); if (portion === null) throw new SenderError('alchemy_ingredient_unknown'); add(itemKind, portion); }
  if (size === 2) for (const { itemKind, quantity } of fine) add(itemKind, quantity);
  return goods;
}

/** A lesson from somebody in the world adds one observation. It never requires the client to supply a property. */
export function teachObservation(ctx: Pick<WorldReducerContext, 'db' | 'sender'>, identity: Actor): void {
  const lore = loreOf(ctx.db);
  if (!lore) return;
  const own = ownOf(ctx.db, identity);
  const key = Object.keys(lore.traits).find((entry) => !own.notes.traits.includes(entry));
  if (key !== undefined) keepOwn(ctx, { ...own, notes: learnTraits(own.notes, key) }, identity);
}

/** Each herbal covers up to three plants that still have something to teach. */
function readHerbal(notes: AlchemyNotes, lore: AlchemyLore): AlchemyNotes {
  const missing = Object.keys(lore.traits).filter((key) => !notes.traits.includes(key));
  const plants = new Set([...new Set(missing.map((key) => key.split(':')[0]!))].slice(0, 3));
  return learnTraits(notes, ...missing.filter((key) => plants.has(key.split(':')[0]!)));
}

/** Takes one item, only when there is something new to write down. Never accept a client-supplied lesson or batch. */
export function studyAtBench(deps: AlchemyDependencies, ctx: WorldReducerContext, itemKind: string): void {
  if (!deps.benchNear(ctx)) throw new SenderError('station_required');
  const lore = requireLore(ctx), own = ownOf(ctx.db, ctx.sender), { notes } = own;
  const { carried, keep } = deps.carried(ctx);
  const left = take(deps, ctx, carried, { [itemKind]: 1 });
  const ground = traitKey(itemKind, 'ground');
  let learnt: AlchemyNotes;
  if (itemKind === 'herbal') learnt = readHerbal(notes, lore);
  else if (Object.hasOwn(lore.traits, ground)) {
    const now = deps.now(ctx);
    if (now < (notes.tasteTick ?? 0n)) throw new SenderError('alchemy_numb');
    learnt = { ...learnTraits(notes, ground), tasteTick: now + 100n };
  } else {
    const mixture = lore.mixtures.find((one) => one.outputs.includes(itemKind)
      || (one.bases.includes('clear_spirit') && one.outputs.some((output) => longDraught(output) === itemKind)));
    if (!mixture) throw new SenderError('alchemy_gives_nothing');
    if (knowsMixture(notes, mixture)) throw new SenderError('mixture_known');
    learnt = learnMixtures(notes, mixture.id);
  }
  if (learnt.traits === notes.traits && learnt.mixtures === notes.mixtures) throw new SenderError('alchemy_already_studied');
  keep(left);
  keepOwn(ctx, { ...own, notes: learnt });
}

// ---- the work ----

export interface AlchemyBegin { readonly first: string; readonly firstWay: string; readonly second: string; readonly secondWay: string; readonly base: string; readonly size: number; readonly again: boolean }
const wordOf = <T extends string>(word: string, words: readonly T[]): T => { if (!(words as readonly string[]).includes(word)) throw new SenderError('alchemy_unknown_way'); return word as T; };

/** Lays the goods of one batch on the bench, or lets the bench make a mixture as last time. */
export function beginAtBench(deps: AlchemyDependencies, ctx: WorldReducerContext, begin: AlchemyBegin): void {
  const lore = requireLore(ctx), registry = deps.registry(ctx), now = deps.now(ctx), own = ownOf(ctx.db, ctx.sender);
  if (!deps.benchNear(ctx)) throw new SenderError('station_required');
  if (!deskIsFree(own.desk)) throw new SenderError('hands_are_full');
  const base = wordOf(begin.base, ALCHEMY_BASES), size = ([0, 1, 2] as const).find((one) => one === begin.size);
  const pair = [{ itemKind: begin.first, way: wordOf<AlchemyWay>(begin.firstWay, ALCHEMY_WAYS) }, { itemKind: begin.second, way: wordOf<AlchemyWay>(begin.secondWay, ALCHEMY_WAYS) }] as const;
  if (size === undefined) throw new SenderError('invalid_quantity');
  if (pair.some(({ itemKind, way }) => lore.traits[traitKey(itemKind, way)] === undefined)) throw new SenderError('alchemy_gives_nothing');
  // Of a mixture somebody does not know, nothing is said, whether there is one or not.
  const found = mixtureOf(lore, pair, base), mixture = found !== null && knowsMixture(own.notes, found) ? found : null;
  if (size > 0) {
    if (mixture === null || mixture.outputs.length === 1) throw new SenderError('alchemy_size_unknown');
    if (deps.level(ctx, mixture.track) < SIZE_LEVELS[size]) throw new SenderError('skill_level_required');
  }
  const { carried, keep } = deps.carried(ctx);
  if (begin.again) {
    if (mixture === null || !own.notes.clean.includes(mixture.id)) throw new SenderError('alchemy_not_by_heart');
    if (size === 2) throw new SenderError('alchemy_only_by_hand');
    const made = alchemyRepeat(mixture, size, base);
    keep(take(deps, ctx, carried, { ...goodsFor(registry, pair, base, size), [ALCHEMY_VIAL]: made.quantity }));
    keepOwn(ctx, { ...own, desk: { ...own.desk, repeat: { mixtureId: mixture.id, size, base, startTick: now, endsTick: now + REPEAT_TICKS } } });
    return;
  }
  if (!deskHasRoom(own.desk)) throw new SenderError('alchemy_jars_full');
  keep(take(deps, ctx, carried, goodsFor(registry, pair, base, size, mixture?.fine)));
  keepOwn(ctx, { ...own, desk: { ...own.desk, nextId: own.desk.nextId + 1, work: beginAlchemy(own.desk.nextId, pair[0], pair[1], base, size, now) } });
}

/** One movement of the hands at the bench. */
export function handAtBench(deps: AlchemyDependencies, ctx: WorldReducerContext, act: string, at: number): void {
  const lore = requireLore(ctx), own = ownOf(ctx.db, ctx.sender);
  if (!deps.benchNear(ctx)) throw new SenderError('station_required');
  if (!(ALCHEMY_ACTS as readonly string[]).includes(act)) throw new SenderError('alchemy_unknown_way');
  const done = atDesk(own.desk, act as AlchemyAct, at, lore, deps.now(ctx));
  if (!done.ok) throw new SenderError(done.code);
  keepOwn(ctx, { ...own, desk: done.desk });
}

/** Gives a finished batch into the bag, with all that follows from it. */
function handOver(deps: AlchemyDependencies, ctx: WorldReducerContext, made: { readonly itemKind: string; readonly quantity: number }, mixture: AlchemyMixture | null, glass: number, experience: number): void {
  const { carried, keep } = deps.carried(ctx);
  if (glass > 0 && takeGoods(carried, recipeFor({ [ALCHEMY_VIAL]: glass }), deps.registry(ctx)) === null) throw new SenderError('alchemy_glass_missing');
  keep(give(deps, ctx, glass > 0 ? take(deps, ctx, carried, { [ALCHEMY_VIAL]: glass }) : carried, made.itemKind, made.quantity));
  if (mixture !== null) deps.credit(ctx, recipeFor({}, made, experience), made.quantity, mixture.track);
}
/** Ends the mixing: what was made goes into the bag, and what was learnt into the notebook. */
export function fillVials(deps: AlchemyDependencies, ctx: WorldReducerContext): void {
  const lore = requireLore(ctx), own = ownOf(ctx.db, ctx.sender);
  if (!deps.benchNear(ctx)) throw new SenderError('station_required');
  if (own.desk.work === null) throw new SenderError('nothing_at_the_bench');
  const mixed = endMixing(own.desk.work);
  if (!mixed.ok) throw new SenderError(mixed.code);
  const work = mixed.work, slips = slipsOf(work), mixture = mixtureOf(lore, work.goods, work.base);
  if (mixture === null) handOver(deps, ctx, { itemKind: ALCHEMY_DREGS, quantity: 1 }, null, 0, 0);
  else {
    const counted = forgivenOf(ctx.db, ctx.sender, lore, own.notes).includes(mixture.hand) ? Math.max(0, slips - 1) : slips, made = alchemyYield(mixture, work.size, counted, work.base);
    handOver(deps, ctx, made, mixture, made.quantity, mixture.experience * (work.size + 1));
  }
  const notes = notesAfter(own.notes, lore, work, slips);
  keepOwn(ctx, { notes: mixture?.hand === 'healing' ? { ...notes, healed: notes.healed + 1 } : notes, desk: { ...own.desk, work: null } });
}
/** Takes what the bench has made as last time. */
export function takeRepeated(deps: AlchemyDependencies, ctx: WorldReducerContext): void {
  const lore = requireLore(ctx), own = ownOf(ctx.db, ctx.sender), repeat = own.desk.repeat, mixture = lore.mixtures.find(({ id }) => id === repeat?.mixtureId);
  if (!deps.benchNear(ctx)) throw new SenderError('station_required');
  if (repeat === null || mixture === undefined) throw new SenderError('nothing_at_the_bench');
  if (deps.now(ctx) < repeat.endsTick) throw new SenderError('hands_are_busy');
  handOver(deps, ctx, alchemyRepeat(mixture, repeat.size, repeat.base), mixture, 0, mixture.experience);
  keepOwn(ctx, { ...own, desk: { ...own.desk, repeat: null } });
}
const goodsOf = (registry: ContentRegistry, work: AlchemyWork, lore: AlchemyLore): Goods => goodsFor(registry, work.goods, work.base, work.size, mixtureOf(lore, work.goods, work.base)?.fine);
/** Clears the bench. Goods that nothing was done with go back into the bag; the rest is poured away. */
export function putAway(deps: AlchemyDependencies, ctx: WorldReducerContext): void {
  const lore = requireLore(ctx), own = ownOf(ctx.db, ctx.sender), { work } = own.desk;
  if (work === null) throw new SenderError('nothing_at_the_bench');
  if (isUntouched(work)) {
    const { carried, keep } = deps.carried(ctx);
    keep(Object.entries(goodsOf(deps.registry(ctx), work, lore)).reduce((bag, [itemKind, quantity]) => give(deps, ctx, bag, itemKind, quantity), carried));
  }
  keepOwn(ctx, { ...own, desk: { ...own.desk, work: null } });
}
