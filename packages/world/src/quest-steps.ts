import { effectiveGuildNowMicros } from './guilds.js';
import { table, t } from 'spacetimedb/server';
import { guildRealDayFromMicros, placeContains, QUEST_OWN_COUNTER, questObjectiveProgress, type ContentRegistry } from '@orchard/sim';
import { openQuestGoals, questWorkAt, type QuestGoal, type QuestGraph, type QuestRun } from '@orchard/sim/quest-engine';
import type { WorldReducerContext as Context } from './index.js';
import { questFacts, running, type QuestServices } from './quest-runs.js';
import type { OwnShown } from './quest-shown.js';

/**
 * Steps of quests beyond counting: a store everybody fills, work on a thing in several presses, time at a place. Design:
 * wiki `Roadmap/Quest System`, "More kinds of steps". Each raises the count a goal keeps for itself.
 */

/** What all players together have brought to one place, one row for each kind of thing. */
export const quest_store = table({ name: 'quest_store' }, { id: t.string().primaryKey(), store: t.string(), itemKind: t.string(), amount: t.u64() });

type Identity = Context['sender'];
type Read = Pick<Context, 'db'>;
const storeId = (store: string, itemKind: string): string => JSON.stringify([store, itemKind]);
export const storeHolds = (ctx: Read, store: string, itemKind: string): bigint => ctx.db.quest_store?.id.find(storeId(store, itemKind))?.amount ?? 0n;
export function putInStore(ctx: Read, store: string, itemKind: string, amount: bigint): void {
  const id = storeId(store, itemKind), known = ctx.db.quest_store.id.find(id);
  if (known === null) ctx.db.quest_store.insert({ id, store, itemKind, amount }); else ctx.db.quest_store.id.update({ ...known, amount: known.amount + amount });
}

const asking = new WeakMap<QuestGraph, { readonly store: boolean; readonly stay: boolean }>();
/** Most quests ask for none of this, and are not looked at again. */
export function asksFor(graph: QuestGraph): { readonly store: boolean; readonly stay: boolean } {
  let asks = asking.get(graph);
  if (asks === undefined) {
    const goals = graph.stages.flatMap((stage) => stage.goals);
    asking.set(graph, asks = { store: goals.some((goal) => goal.kind === 'give' && goal.store !== undefined), stay: goals.some(({ kind }) => kind === 'stay') });
  }
  return asks;
}
const open = (graph: QuestGraph, run: QuestRun): readonly QuestGoal[] => openQuestGoals(graph, run).filter(({ id }) => run.goals[id]!.doneTick === undefined);

/** What others have brought counts for this character as well. Nothing is counted twice: only what is still missing is. */
export function countStores(ctx: Context, s: QuestServices, identity: Identity, graph: QuestGraph, run: QuestRun, tick: bigint): void {
  if (!asksFor(graph).store) return;
  for (const goal of open(graph, run)) {
    if (goal.kind !== 'give' || goal.store === undefined) continue;
    const counted = questObjectiveProgress(graph, goal, run.goals[goal.id]!.baseline, { statistic: (kind, subject) => s.statisticValue(ctx, identity, kind, subject), itemCount: () => 0 }).components[0]!.current;
    const holds = storeHolds(ctx, goal.store, goal.itemKind), lies = holds < BigInt(goal.count) ? holds : BigInt(goal.count);
    if (lies > counted) s.record(ctx, identity, QUEST_OWN_COUNTER, lies - counted, tick, `${graph.id}:${goal.id}`);
  }
}

/** Called once a second for everybody who is awake in the world: a goal that asks to stay somewhere counts it. */
export function passQuestSecond(ctx: Context, s: QuestServices, identity: Identity, tick: bigint): void {
  const stands = ctx.db.player_position.identity.find(identity);
  if (stands === null) return;
  for (const { graph, run } of [...running(ctx, s, identity, (entry) => asksFor(entry).stay)]) for (const goal of open(graph, run)) {
    if (goal.kind !== 'stay' || !placeContains(goal, stands)) continue;
    const subject = `${graph.id}:${goal.id}`;
    if (goal.dailyLimit !== undefined) {
      // Unlike pay, service belongs to a character. Abandoning the quest cannot reset today's allowance.
      const id = JSON.stringify([identity.toHexString(), 'stay', graph.id]);
      const day = guildRealDayFromMicros(effectiveGuildNowMicros(ctx));
      const prior = ctx.db.contract_day.id.find(id);
      const completed = prior?.day === day ? prior.completed : 0;
      if (completed >= goal.dailyLimit) continue;
      const next = { id, identity, day, completed: completed + 1 };
      if (prior) ctx.db.contract_day.id.update(next);
      else ctx.db.contract_day.insert(next);
    }
    s.record(ctx, identity, QUEST_OWN_COUNTER, 1n, tick, subject);
  }
}

/**
 * The key beside a thing of the player's quest. `done`: a step of its work was done. `lacks`: there is work, and
 * something for it is missing; nothing was taken then. Null: there is nothing to work on.
 */
export function workOnOwn(ctx: Context, s: QuestServices, { graph, run, npcId }: OwnShown, tick: bigint): 'done' | 'lacks' | null {
  const identity = ctx.sender, facts = questFacts(ctx, s, identity), work = questWorkAt(graph, run, npcId, facts);
  if (work?.next === undefined) return null;
  const { takes = [] } = work.next, missing = takes.filter(({ itemKind, count }) => facts.itemCount(itemKind) < count);
  if (missing.length > 0) {
    const name = (itemKind: string): string => itemName(s.registry(ctx), itemKind);
    s.think(ctx, identity, { body: `This needs ${missing.map(({ itemKind, count }) => `${count} ${name(itemKind)}`).join(' and ')}.`, tone: 'thought', durationTicks: 80 }, tick);
    return 'lacks';
  }
  for (const { itemKind, count } of takes) s.take(ctx, identity, itemKind, count);
  s.record(ctx, identity, QUEST_OWN_COUNTER, 1n, tick, `${graph.id}:${work.goal.id}`);
  return 'done';
}
const itemName = (registry: ContentRegistry, itemKind: string): string => registry.items.get(`item:${itemKind}`)?.displayName ?? itemKind.replaceAll('_', ' ');
