import type { TradeId } from './content/definitions.js';
import type { ContentRegistry } from './content/registry.js';
import type { SkillBenchEffect } from './content/world-definition.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { recipeIngredientStacks, type RecipeDefinition } from './recipes.js';
import { BLOWS, blowTotal, BRIGHT_TICKS, type BlowCounts } from './smithing.js';
import { ownedSkillNodesWithPrerequisites } from './skill-trees.js';

/** Work at a trade bench takes its time (wiki: Systems/Trades). Somebody stands at the bench, the bench moves with them,
 * and the goods leave the bag piece by piece, each when it is finished. Walking away loses nothing. The numbers are
 * content: the seconds stand in the recipe, what a skill does stands in the skill. */

/** No skill leaves a hot piece with fewer blows than this, or than it needs without skill. */
export const FEWEST_BLOWS = 3;
/** No skill makes work faster than this share of its time. */
export const FASTEST_WORK_PERCENT = 40;
/** How long a bench shows that it is finished, or that it had to stop. */
export const BENCH_SHOWS_END_TICKS = 160n;
/** Somebody at work stands within this many tiles of the bench. */
export const BENCH_WORK_REACH = 2.5;

export type BenchLook = 'idle' | 'working' | 'done' | 'blocked';
/** The state of a placed bench that its picture follows. */
export const BENCH_STATE = 'work';

/** How the hands move, by the station that is worked at. A tag `motion.<name>` on the object decides. */
export const BENCH_MOTIONS = ['scrape', 'stitch', 'turn', 'stir', 'hammer', 'saw'] as const;
export type BenchMotion = typeof BENCH_MOTIONS[number];
export const benchMotion = (tags: readonly string[]): BenchMotion =>
  BENCH_MOTIONS.find((motion) => tags.includes(`motion.${motion}`)) ?? 'stitch';

type Ranks = Readonly<Record<string, number>>;
interface HeldEffect extends SkillBenchEffect { readonly rank: number }
/** What the learnt skills of a trade do. */
export function benchEffects(registry: Pick<ContentRegistry, 'skillTrees'>, ranks: Ranks, trade: TradeId): readonly HeldEffect[] {
  const nodes = [...registry.skillTrees.values()].filter((tree) => tree.retired !== true).flatMap((tree) => tree.nodes).filter((node) => node.implemented === true);
  const owned = ownedSkillNodesWithPrerequisites(nodes, ranks);
  return nodes.flatMap((node) => {
    const rank = owned.has(node.id) ? Math.min(node.maxRank, Math.floor(ranks[node.id] ?? 0)) : 0;
    return rank < 1 ? [] : (node.benchEffects ?? []).filter((effect) => effect.trade === trade).map((effect) => ({ ...effect, rank }));
  });
}

export interface BenchWorkTerms {
  /** Ticks at the bench for one piece, 0 when it is made at once. */ readonly ticks: number;
  /** Ticks the thing lies by itself, 0 when it does not. */ readonly waitTicks: number;
  /** Chance, in hundredths, of one more of what is made. */ readonly extraPercent: number;
  /** Ticks that metal stays bright. */ readonly brightTicks: bigint;
  /** The blows a hot piece needs, or undefined when it is not worked hot. */ readonly blows: BlowCounts | undefined;
  /** Chance, in hundredths, to keep one of an ingredient. */ readonly spare: readonly { readonly itemKind: string; readonly percent: number }[];
}
/** A design with this share of its blows less. The commonest blow goes first, so the design keeps its kinds. */
export function fewerBlows(blows: BlowCounts, percent: number): BlowCounts {
  const total = blowTotal(blows), left = { ...blows };
  let less = Math.min(Math.floor(total * percent / 100), Math.max(0, total - FEWEST_BLOWS));
  for (; less > 0; less -= 1) {
    const most = BLOWS.reduce((best, blow) => left[blow] > left[best] ? blow : best);
    if (left[most] <= 1) break;
    left[most] -= 1;
  }
  return left;
}
/** What one piece asks from these hands. The bench shows it before the work begins, and the server uses the same. */
export function benchWorkTerms(registry: Pick<ContentRegistry, 'skillTrees' | 'items'>, recipe: RecipeDefinition, ranks: Ranks): BenchWorkTerms {
  const effects = recipe.trade === undefined ? [] : benchEffects(registry, ranks, recipe.trade);
  const tagged = (itemKind: string, tag: string | undefined) => tag === undefined || registry.items.get(`item:${itemKind}`)?.tags.includes(tag) === true;
  const sum = (kind: SkillBenchEffect['kind'], fits: (effect: HeldEffect) => boolean) =>
    effects.filter((effect) => effect.kind === kind && fits(effect)).reduce((total, effect) => total + effect.percentPerRank * effect.rank, 0);
  const made = (effect: HeldEffect) => tagged(recipe.output.itemKind, effect.goods);
  // Quick hands without a kind of goods hurry the work, and never what lies there by itself.
  const percent = (fits: (effect: HeldEffect) => boolean) => Math.max(FASTEST_WORK_PERCENT, 100 - sum('faster', fits));
  return {
    ticks: Math.ceil((recipe.workSeconds ?? 0) * AUTHORITY_HZ * percent(made) / 100),
    waitTicks: Math.ceil((recipe.waitSeconds ?? 0) * AUTHORITY_HZ * percent((effect) => effect.goods !== undefined && made(effect)) / 100),
    brightTicks: BRIGHT_TICKS * BigInt(100 + sum('bright', made)) / 100n,
    blows: recipe.blows === undefined ? undefined : fewerBlows(recipe.blows, sum('blows', made)),
    extraPercent: Math.min(100, sum('extra', made)),
    spare: recipeIngredientStacks(recipe).flatMap(({ itemKind, quantity }) => {
      const chance = Math.min(100, sum('spare', (effect) => tagged(itemKind, effect.goods) && quantity >= (effect.atLeast ?? 1)));
      return chance > 0 ? [{ itemKind, percent: chance }] : [];
    }),
  };
}

/** What a piece came out as, after the dice of the skills: rolls are whole numbers from 0 to 99, one for the extra and
 * one for each thing that may be spared. */
export function benchLuck(terms: BenchWorkTerms, roll: () => number): { readonly extra: number; readonly spared: readonly string[] } {
  const extra = terms.extraPercent > 0 && roll() < terms.extraPercent ? 1 : 0;
  return { extra, spared: terms.spare.filter(({ percent }) => roll() < percent).map(({ itemKind }) => itemKind) };
}

/** The recipe as this piece came out: one more made, or one less used. */
export function luckyRecipe(recipe: RecipeDefinition, { extra, spared }: ReturnType<typeof benchLuck>): RecipeDefinition {
  if (extra === 0 && spared.length === 0) return recipe;
  const inputs = Object.fromEntries(recipeIngredientStacks(recipe)
    .map(({ itemKind, quantity }) => [itemKind, quantity - (spared.includes(itemKind) ? 1 : 0)] as const).filter(([, quantity]) => quantity > 0));
  // Goods for a bench have no places in a grid, so the pattern goes.
  const loose = { ...recipe, kind: 'shapeless', inputs, output: { ...recipe.output, quantity: recipe.output.quantity + extra } };
  if ('pattern' in loose) delete (loose as { pattern?: unknown }).pattern;
  return loose as RecipeDefinition;
}

// ---- things that lie by themselves: the tanning vat ----

/** The tag of a thing that lies in a vat, and of what it lies in. */
export const SOAKED_TAG = 'vat.hide', LIQUOR_TAG = 'vat.liquor';
/** One step of what a hide becomes with time. */
export interface SoakGrade { readonly recipe: RecipeDefinition; readonly ticks: number; readonly liquor: number }
/** What becomes of a hide in the vat, the quickest first. The grades are ordinary recipes with `waitSeconds`: one hide,
 * and the liquor it takes. */
export function soakGrades(registry: Pick<ContentRegistry, 'compiled' | 'recipes' | 'items' | 'skillTrees'>, station: string, ranks: Ranks): readonly SoakGrade[] {
  const liquid = (itemKind: string) => registry.items.get(`item:${itemKind}`)?.tags.includes(LIQUOR_TAG) === true;
  return Object.values(registry.compiled.recipes)
    .filter((recipe) => recipe.station === station && recipe.waitSeconds !== undefined && registry.recipes.get(`recipe:${recipe.id}`)?.retired !== true)
    .map((recipe) => ({ recipe, ticks: benchWorkTerms(registry, recipe, ranks).waitTicks,
      liquor: recipeIngredientStacks(recipe).reduce((total, { itemKind, quantity }) => total + (liquid(itemKind) ? quantity : 0), 0) }))
    .sort((a, b) => a.ticks - b.ticks);
}
export interface SoakPlace { /** Tick when the hide went in, 0 for an empty place. */ readonly since: number; readonly liquor: number }
/** The places of a vat, from the state of the placed object. A vat has as many as its definition names. */
export function soakPlaces(states: Readonly<Record<string, unknown>> | undefined, state: Readonly<Record<string, unknown>>): readonly SoakPlace[] {
  const number = (name: string) => typeof state[name] === 'number' ? state[name] : 0, places: SoakPlace[] = [];
  while (states?.[`hide${places.length}`] !== undefined) places.push({ since: number(`hide${places.length}`), liquor: number(`liquor${places.length}`) });
  return places;
}
export const soakState = (places: readonly SoakPlace[]): Readonly<Record<string, number>> =>
  Object.fromEntries(places.flatMap(({ since, liquor }, index) => [[`hide${index}`, since], [`liquor${index}`, liquor]]));
/** The grade a hide has now, or null while it is still raw. It goes no further than its liquor reaches. */
export const soakedGrade = (grades: readonly SoakGrade[], place: SoakPlace, tick: number): SoakGrade | null =>
  [...grades].reverse().find(({ ticks, liquor }) => liquor <= place.liquor && tick - place.since >= ticks) ?? null;
/** The last grade its liquor allows. */
export const lastGrade = (grades: readonly SoakGrade[], place: SoakPlace): SoakGrade | null => [...grades].reverse().find(({ liquor }) => liquor <= place.liquor) ?? null;
