import {
  CARRIERS, FORMER_BENCH_RECIPES, SKILL_PATTERNS, TROPHIES, trophyEncounters, drawingItemId, drawingLabel,
  madeItemKinds, rollLoot, tradesBegun, type ContentRegistry, type SkillCheckSeedPart,
} from '@orchard/sim';
import { chance } from './chance.js';
import type { WorldReducerContext as Context } from './index.js';

type Identity = Context['sender'];
type Personal = Pick<Context['db'], 'player_known_recipe' | 'player_quest_flag'>;

export function teachPatterns(db: Pick<Personal, 'player_known_recipe'>, registry: ContentRegistry, identity: Identity,
  patterns: readonly string[], learnedAtTick: bigint, sourceKind: string): number {
  let learned = 0;
  for (const recipeId of patterns) {
    const recipe = registry.recipes.get(`recipe:${recipeId}`), id = `${identity.toHexString()}:${recipeId}`;
    if (!recipe || recipe.retired || db.player_known_recipe.id.find(id) !== null) continue;
    db.player_known_recipe.insert({ id, identity, recipeId, learnedAtTick, sourceKind });
    learned++;
  }
  return learned;
}

/** A permanent personal receipt, independent of the bag and of quest progress. */
export function firstFind(db: Pick<Personal, 'player_quest_flag'>, identity: Identity, key: string): boolean {
  const flag = 'pattern:' + key, id = `${identity.toHexString()}:${flag}`;
  if (db.player_quest_flag.id.find(id) !== null) return false;
  db.player_quest_flag.insert({ id, identity, flag });
  return true;
}

export function catchUpPatterns(db: Pick<Context['db'], 'player_known_recipe' | 'player_quest_flag' | 'player_industry' | 'player_skill_node' | 'player_quest' | 'player_quest_run'>,
  registry: ContentRegistry, identity: Identity, tick: bigint): number {
  let count = 0;
  // Check once on first sign-in under the new rules, even for a beginner. Later work cannot trigger this again.
  if (FORMER_BENCH_RECIPES.some(id => registry.recipes.get('recipe:' + id)?.requiresKnowledge) && firstFind(db, identity, 'bench')) {
    const trades = tradesBegun(registry, madeItemKinds(db.player_industry.identity.find(identity)?.machineKinds ?? []));
    count += teachPatterns(db, registry, identity, FORMER_BENCH_RECIPES.filter(id => {
      const recipe = registry.recipes.get('recipe:' + id);
      return recipe?.trade !== undefined && trades.includes(recipe.trade);
    }), tick, 'bench');
  }
  for (const { id, questId, state } of db.player_quest.by_identity.filter(identity)) {
    if (state !== 'turned_in') continue;
    const quest = registry.quests.get('quest:' + questId);
    if (!quest || quest.retired) continue;
    // Older hand-ins have no recorded ending. Only restore recipes common to every success in that case.
    const ending = db.player_quest_run.id.find(id)?.ending;
    const successes = quest.endings.filter(end => end.outcome === 'success' && (ending === undefined || end.id === ending));
    const patterns = (successes[0]?.effects ?? []).flatMap(effect => effect.kind === 'learnRecipe'
      && successes.every(end => end.effects?.some(other => other.kind === 'learnRecipe' && other.recipe === effect.recipe))
      ? [effect.recipe.slice('recipe:'.length)] : []);
    count += teachPatterns(db, registry, identity, patterns, tick, 'quest');
  }
  for (const { nodeId, rank } of db.player_skill_node.by_identity.filter(identity)) {
    if (rank > 0) count += teachPatterns(db, registry, identity, SKILL_PATTERNS[nodeId] ?? [], tick, 'skill');
  }
  return count;
}

export function sheetFor(registry: ContentRegistry, id: string) {
  const recipe = registry.recipes.get('recipe:' + id);
  const output = recipe && !recipe.retired && registry.items.get(recipe.output.item);
  if (!output || output.retired) return;
  const sheet = registry.items.get(drawingItemId(output.quality ?? 'common'));
  if (sheet && !sheet.retired) return { itemKind: sheet.id.slice(5), quantity: 1, label: drawingLabel(id) };
}

/** A drawing is rolled once per character per event, even in rooms with several rolls for ordinary goods. */
export function rollSheet(ctx: Context, registry: ContentRegistry, identity: Identity, pool: string, parts: readonly SkillCheckSeedPart[], leader = false) {
  const lootId = `loot:drawing_${pool}` as const, table = registry.loots.get(lootId);
  if (!table || table.retired) return;
  let known: Set<string> | undefined;
  return rollLoot(registry.loots, { lootId, seedParts: chance(ctx.db, [lootId, identity.toHexString(), ...parts]), context: {
    skillRanks: { leader: Number(leader) },
    // Only read the book if the rare roll succeeded.
    get knownRecipes() { return known ??= new Set([...ctx.db.player_known_recipe.by_identity.filter(identity)].map(row => 'recipe:' + row.recipeId)); },
  } }).drops[0];
}

export function defeatedPattern(ctx: Context, registry: ContentRegistry, identity: Identity, enemy: string, tick: bigint, npcId: bigint, encounter?: string) {
  const trophy = TROPHIES[enemy];
  if (trophy && (!trophyEncounters(registry, enemy).some(camp => camp.runtimeId === encounter) || ctx.db.scene_trial.identity.find(identity) !== null)) return;
  if (trophy) return { learned: teachPatterns(ctx.db, registry, identity, [trophy], tick, 'trophy') };
  const pool = Object.keys(CARRIERS).find(key => CARRIERS[key]!.includes(enemy));
  if (!pool) return;
  const leader = registry.enemies.get('enemy:' + enemy)?.rank === 'elite';
  const sheet = rollSheet(ctx, registry, identity, pool, [npcId, tick], leader);
  return sheet && { sheet };
}
