import { guildRowId } from './guilds.js';
import { rememberLocal } from './place-standing.js';
import { contractRefusal, contractFor, payContract } from './ashguard.js';
import { SenderError, table, t } from 'spacetimedb/server';
import { calendarAtAuthorityTick, runtimeStatisticDefinition, placeAreas, placeContains, QUEST_OWN_COUNTER, questKeepsOwnCount, questLocationContains, type ContentRegistry, type LifecycleEvent, type QuestProgressSource } from '@orchard/sim';
import {
  abandonQuestEffects, creditQuestTalk, endSceneInQuest, handInQuest, openQuestGoals, openQuestText, questLineCounter, QUEST_WORDS_LOST, questOffer, questRecordFromRun, questRunAgrees, questRunFromRecord, questRunFromRow, questStage, questTopics,
  refreshQuest, runtimeQuestGraph, settleQuest, startQuest,
  type QuestEffect, type QuestFacts, type QuestGoal, type QuestGraph, type QuestOwnResource, type QuestRecord, type QuestRun, type QuestStep, type QuestWords,
} from '@orchard/sim/quest-engine';
import type { WorldReducerContext as Context } from './index.js';
import { asksFor, countStores, storeHolds } from './quest-steps.js';

/**
 * Where each character stands in each quest. Design: wiki `Roadmap/Quest System`.
 *
 * The rules are in the simulation (`quest-engine`): it is given a run and facts and says what comes next. This file
 * keeps the run, brings the facts and carries out the effects, for any character, not only the one who pressed a key.
 *
 * `player_quest` and `player_quest_baseline` are older. They stay, and stay true: the game and the tools read them, and
 * a world without stages could go on from them. A quest without a run here was taken before there were stages; its
 * run is read from those rows the first time something happens in it.
 */
export const player_quest_run = table(
  { name: 'player_quest_run', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] },
  {
    id: t.string().primaryKey(), identity: t.identity(), questId: t.string(),
    /** How often the quest was begun, from 1. */
    run: t.u32(), startedTick: t.u64(),
    stage: t.string(), enteredTick: t.u64(), readyTick: t.option(t.u64()),
    /** The tick at which the clock of the stage runs out, or what was left when it was stopped. */
    clockDueTick: t.option(t.u64()), clockRemainingTicks: t.option(t.u64()),
    goals: t.array(t.object('QuestRunGoal', {
      goalId: t.string(), baseline: t.u64(), doneTick: t.option(t.u64()),
      days: t.option(t.object('QuestRunDays', { count: t.u32(), day: t.u32(), counted: t.bool(), from: t.u64(), seen: t.u64() })),
    })),
    /** Counters of the "something happened" lines, as they stood when the stage began. */
    watch: t.array(t.object('QuestRunWatch', { lineId: t.string(), value: t.u64() })),
    road: t.array(t.string()),
    ending: t.option(t.string()), endedTick: t.option(t.u64()), endedDay: t.option(t.u32()),
    /** Answers of this stage that did something and are gone now. */
    said: t.array(t.string()).default([]),
  },
);

type Identity = Context['sender'];
type RunRow = NonNullable<ReturnType<Context['db']['player_quest_run']['id']['find']>>;
type QuestRow = NonNullable<ReturnType<Context['db']['player_quest']['id']['find']>>;
type Place = { readonly identity: Identity; readonly spaceId: number; readonly x: number; readonly y: number };

/** What the rest of the world does for a quest. */
export interface QuestServices {
  readonly registry: (ctx: Context) => ContentRegistry;
  /** The texts that stand as marks in the content. */
  readonly words: (ctx: Context) => QuestWords;
  readonly statisticValue: (ctx: Context, identity: Identity, kind: string, subject: string) => bigint;
  /** What is carried, and what is counted at home or on the body. Looked up only when a goal asks. */
  readonly counts: (ctx: Context, identity: Identity) => Omit<QuestProgressSource, 'statistic'>;
  readonly skillRank: (ctx: Context, identity: Identity, skill: string) => number;
  /** The level in a whole craft, such as farming. */
  readonly trackLevel: (ctx: Context, identity: Identity, track: string) => number;
  readonly knowsSpell: (ctx: Context, identity: Identity, spell: string) => boolean;
  readonly knowsRecipe: (ctx: Context, identity: Identity, recipe: string) => boolean;
  readonly calendarTick: (ctx: Context) => bigint;
  readonly record: (ctx: Context, identity: Identity, kind: 'items_obtained' | 'quests_accepted' | 'quests_completed' | 'quests_abandoned' | 'quest_locations_reached' | 'quest_goals_counted', amount: bigint, tick: bigint, subject: string) => void;
  /** Tells the behaviours. Only for the character who acts now. */
  readonly raise: (ctx: Context, event: LifecycleEvent) => void;
  /** False when there is no room; nothing was given then. */
  readonly give: (ctx: Context, identity: Identity, itemKind: string, count: number) => boolean;
  /** What has no room is kept for the character and handed over when there is. */
  readonly giveOrKeep: (ctx: Context, identity: Identity, itemKind: string, count: number) => void;
  /** Throws when fewer are carried. */
  readonly take: (ctx: Context, identity: Identity, itemKind: string, count: number) => void;
  readonly experience: (ctx: Context, identity: Identity, track: string, amount: bigint) => void;
  /** False without a homestead. */
  readonly growHomestead: (ctx: Context, identity: Identity, tier: number) => boolean;
  readonly learnSpell: (ctx: Context, identity: Identity, spell: string) => void;
  readonly learnRecipe: (ctx: Context, identity: Identity, recipe: string, tick: bigint) => void;
  readonly learnMixture: (ctx: Context, identity: Identity, mixture: string) => void;
  /** A quest has moved to another stage, or is gone: other scenes wait for this character now. */
  readonly staged: (ctx: Context, identity: Identity, tick: bigint) => void;
  readonly think: (ctx: Context, identity: Identity, thought: { readonly body: string; readonly tone: string; readonly durationTicks: number }, tick: bigint) => void;
  readonly guildFacts: (ctx: Context, identity: Identity) => Pick<QuestFacts, 'guildMembership' | 'guildRankAtLeast' | 'guildRankWhenLeft' | 'guildTimesLeft' | 'inAnyGuild' | 'standing'>;
  readonly joinGuild: (ctx: Context, identity: Identity, guildId: string, tick: bigint, throwOnRefusal: boolean) => void;
  readonly leaveGuild: (ctx: Context, identity: Identity, guildId: string, tick: bigint, throwOnRefusal: boolean) => void;
  readonly setGuildRank: (ctx: Context, identity: Identity, guildId: string, rank: string, tick: bigint, throwOnRefusal: boolean) => void;
  readonly finishGuild: (ctx: Context, identity: Identity, guildId: string, tick: bigint, throwOnRefusal: boolean) => void;
  readonly changeStanding: (ctx: Context, identity: Identity, holder: string, amount: number, duty: boolean, throwOnRefusal: boolean) => void;
}

/** A text of a quest as the player reads it. */
export const questText = (ctx: Context, s: QuestServices, text: string): string => openQuestText(text, s.words(ctx)) ?? QUEST_WORDS_LOST;

export const questRowId = (identity: Identity, questId: string): string => JSON.stringify([identity.toHexString(), questId]);
export const questGoalRowId = (identity: Identity, questId: string, goalId: string): string => JSON.stringify([identity.toHexString(), questId, goalId]);

const rowFromRun = (identity: Identity, run: QuestRun): RunRow => ({
  id: questRowId(identity, run.questId), identity, questId: run.questId, run: run.run, startedTick: run.startedTick,
  stage: run.stage, enteredTick: run.enteredTick, readyTick: run.readyTick,
  clockDueTick: run.clock !== undefined && 'dueTick' in run.clock ? run.clock.dueTick : undefined,
  clockRemainingTicks: run.clock !== undefined && 'remainingTicks' in run.clock ? run.clock.remainingTicks : undefined,
  goals: Object.entries(run.goals).map(([goalId, { baseline, doneTick, days }]) => ({ goalId, baseline, doneTick, days: days === undefined ? undefined : { ...days } })),
  watch: Object.entries(run.watch).map(([lineId, value]) => ({ lineId, value })), road: [...run.road],
  ending: run.ending, endedTick: run.endedTick, endedDay: undefined, said: [...run.said ?? []],
});

const recordOf = (row: QuestRow): QuestRecord => ({
  state: row.state === 'complete' || row.state === 'turned_in' ? row.state : 'active', acceptedTick: row.acceptedTick,
  ...(row.completedTick === undefined ? {} : { completedTick: row.completedTick }), ...(row.turnedInTick === undefined ? {} : { turnedInTick: row.turnedInTick }),
});

/** Where a character stands in a quest now, or stood when it ended. */
export function questRunOf(ctx: Pick<Context, 'db'>, identity: Identity, graph: QuestGraph): QuestRun | null {
  const id = questRowId(identity, graph.id), old = ctx.db.player_quest.id.find(id), stored = ctx.db.player_quest_run.id.find(id), run = stored && questRunFromRow(stored);
  if (old === null) return run?.ending === undefined ? null : run;
  const record = recordOf(old);
  if (run !== null && questRunAgrees(graph, run, record)) return run;
  return questRunFromRecord(graph, record, Object.fromEntries([...ctx.db.player_quest_baseline.by_identity.filter(identity)]
    .filter(({ questId }) => questId === graph.id).map(({ objectiveId, value }) => [objectiveId, value])));
}

function store(ctx: Context, identity: Identity, graph: QuestGraph, run: QuestRun): void {
  const row = rowFromRun(identity, run), known = ctx.db.player_quest_run.id.find(row.id);
  if (known === null) ctx.db.player_quest_run.insert(row); else ctx.db.player_quest_run.id.update(row);

  const record = questRecordFromRun(graph, run), old = ctx.db.player_quest.id.find(row.id);
  if (record === null) { if (old !== null) ctx.db.player_quest.id.delete(row.id); } else {
    const next = { id: row.id, identity, questId: graph.id, state: record.state, acceptedTick: record.acceptedTick, completedTick: record.completedTick, turnedInTick: record.turnedInTick, pinned: old?.pinned ?? true };
    if (old === null) ctx.db.player_quest.insert(next);
    else if (old.state !== next.state || old.acceptedTick !== next.acceptedTick || old.completedTick !== next.completedTick || old.turnedInTick !== next.turnedInTick) ctx.db.player_quest.id.update(next);
  }
  // The counts of the stage the player is in. Those of the last stage stay when the quest is won, as they always did.
  const counts = new Map(record === null ? [] : Object.entries(run.goals).map(([goalId, { baseline }]) => [goalId, baseline]));
  for (const count of [...ctx.db.player_quest_baseline.by_identity.filter(identity)]) {
    if (count.questId !== graph.id) continue;
    const value = counts.get(count.objectiveId);
    if (value === undefined) ctx.db.player_quest_baseline.id.delete(count.id);
    else if (value !== count.value) ctx.db.player_quest_baseline.id.update({ ...count, value });
    counts.delete(count.objectiveId);
  }
  for (const [objectiveId, value] of counts) ctx.db.player_quest_baseline.insert({ id: questGoalRowId(identity, graph.id, objectiveId), identity, questId: graph.id, objectiveId, value });
}

/** What the world can tell about a character. Everything is looked up when it is asked for. */
export function questFacts(ctx: Context, s: QuestServices, identity: Identity): QuestFacts {
  const counts = s.counts(ctx, identity);
  // A talk that lies open is worked out again whenever something it read has changed, and the clock changes all the time.
  let read: ReturnType<typeof calendarAtAuthorityTick> | undefined;
  const calendar = () => read ??= calendarAtAuthorityTick(s.calendarTick(ctx));
  const stateOf = (questId: string) => {
    const state = ctx.db.player_quest.id.find(questRowId(identity, questId))?.state;
    return state === 'active' || state === 'complete' || state === 'turned_in' ? state : 'available';
  };
  // Stands still while one step is worked out, and is only looked up when a quest asks.
  let stands: Place | null | undefined;
  const inPlace = (id: string): boolean => {
    const area = placeAreas(s.registry(ctx))(id); stands ??= ctx.db.player_position.identity.find(identity);
    return area !== undefined && stands !== null && placeContains(area, stands);
  };
  const bronze = ctx.db.player_wallet.identity.find(identity)?.balanceBronze;
  return {
    ...counts,
    statistic: (kind, subject) => {
      // Item counters have a row per item and no row for the total. A condition
      // without an item asks how many in all. Other reads keep the exact key.
      if (subject === '') {
        const definition = runtimeStatisticDefinition(s.registry(ctx), kind);
        if (definition?.subject === 'item_kind' && definition.aggregation === 'counter') {
          let total = 0n;
          for (const row of ctx.db.player_statistic.by_identity.filter(identity)) if (row.statisticKind === kind) total += row.value;
          return total;
        }
      }
      return s.statisticValue(ctx, identity, kind, subject);
    },
    questState: stateOf, questEnding: (questId) => ctx.db.player_quest_run.id.find(questRowId(identity, questId))?.ending,
    ...(bronze === undefined ? {} : { bronze }),
    skillRank: (skill) => s.skillRank(ctx, identity, skill), knowsSpell: (spell) => s.knowsSpell(ctx, identity, spell), knowsRecipe: (recipe) => s.knowsRecipe(ctx, identity, recipe),
    ...s.guildFacts(ctx, identity),
    get minuteOfDay() { return calendar().hour * 60 + calendar().minute; }, get season() { return calendar().season; }, inPlace, storeHolds: (store, itemKind) => Number(storeHolds(ctx, store, itemKind)),
  };
}

/** `asked`: the character pressed something, so it may be refused and nothing has happened. A tick must never be refused. */
interface Doing { readonly identity: Identity; readonly graph: QuestGraph; readonly tick: bigint; readonly asked?: 'accept' | 'hand_in' }

function duty(ctx: Context, s: QuestServices, identity: Identity, tick: bigint, holder: string, amount: number, asked: boolean): void {
  s.changeStanding(ctx, identity, holder, amount, true, asked);
  // A returning member who has already passed the next trial keeps credit for it.
  const guild = s.registry(ctx).guilds.get(holder);
  if (!guild?.reentry.resetsRankOnReentry) return;
  const member = ctx.db.player_guild.id.find(guildRowId(identity, holder));
  if (!member || member.state !== 'member' || !member.timesLeft) return;
  const next = guild.ranks[member.rank];
  if (next?.trialQuest && member.standing >= next.requiredStanding &&
      ctx.db.player_quest.id.find(questRowId(identity, next.trialQuest.slice(6)))?.state === 'turned_in') {
    s.setGuildRank(ctx, identity, holder, next.id, tick, false);
  }
}

function carryOut(ctx: Context, s: QuestServices, { identity, graph, tick, asked }: Doing, effect: QuestEffect): void {
  const give = (itemKind: string, count: number, refusal: string): void => {
    if (asked === undefined) s.giveOrKeep(ctx, identity, itemKind, count);
    else if (!s.give(ctx, identity, itemKind, count)) throw new SenderError(refusal);
  };
  switch (effect.kind) {
    case 'giveItems':
      for (const { itemKind, count } of effect.items) {
        give(itemKind, count, asked === 'accept' ? 'quest_accept_inventory_full' : 'quest_reward_inventory_full');
        s.record(ctx, identity, 'items_obtained', BigInt(count), tick, itemKind);
      }
      return;
    case 'takeItems': case 'removeQuestItems':
      for (const { itemKind, count } of effect.items) {
        const amount = effect.kind === 'takeItems' && asked !== undefined ? count : Math.min(count, s.counts(ctx, identity).itemCount(itemKind));
        if (amount > 0) s.take(ctx, identity, itemKind, amount);
      }
      return;
    case 'placeSurfaceItem': {
      const id = questGoalRowId(identity, graph.id, effect.goalId), row = { id, identity, questId: graph.id, objectiveId: effect.goalId, surfaceId: effect.surfaceId, slot: effect.slot, itemKind: effect.itemKind };
      if (ctx.db.quest_world_item.id.find(id) === null) ctx.db.quest_world_item.insert(row); else ctx.db.quest_world_item.id.update(row);
      return;
    }
    case 'reward': {
      const { bronze: base, experience, items, homesteadSizeTier } = effect.reward, wallet = ctx.db.player_wallet.identity.find(identity);
      const contract = contractFor(s.registry(ctx), graph.id);
      const bronze = contract ? payContract(ctx, identity, contract.board, contract.grade.id, base) : base;
      if (contract && contract.board.standing && s.guildFacts(ctx, identity).guildMembership?.(contract.guild.id) === 'member') {
        duty(ctx, s, identity, tick, contract.guild.id, contract.board.standing, asked !== undefined);
      }
      for (const { itemKind, count } of items) give(itemKind, count, 'quest_reward_inventory_full');
      if (wallet !== null) ctx.db.player_wallet.identity.update({ ...wallet, balanceBronze: wallet.balanceBronze + bronze });
      else if (asked !== undefined) throw new SenderError('wallet_not_ready');
      for (const { track, amount } of experience) s.experience(ctx, identity, track, amount);
      if (homesteadSizeTier !== undefined && !s.growHomestead(ctx, identity, homesteadSizeTier) && asked !== undefined) throw new SenderError('homestead_required');
      return;
    }
    case 'say': s.think(ctx, identity, { ...effect, body: questText(ctx, s, effect.body) }, tick); return;
    case 'learnSpell': s.learnSpell(ctx, identity, effect.spellId); return;
    case 'learnRecipe': s.learnRecipe(ctx, identity, effect.recipeId, tick); return;
    case 'learnMixture': s.learnMixture(ctx, identity, effect.mixture); return;
    case 'joinGuild': s.joinGuild(ctx, identity, effect.guildId, tick, asked !== undefined); return;
    case 'leaveGuild': s.leaveGuild(ctx, identity, effect.guildId, tick, asked !== undefined); return;
    case 'setGuildRank': s.setGuildRank(ctx, identity, effect.guildId, effect.rank, tick, asked !== undefined); return;
    case 'finishGuild': s.finishGuild(ctx, identity, effect.guildId, tick, asked !== undefined); return;
    case 'changeStanding':
      if (effect.duty) duty(ctx, s, identity, tick, effect.with, effect.amount, asked !== undefined);
      else s.changeStanding(ctx, identity, effect.with, effect.amount, false, asked !== undefined);
      return;
    // `questBeyondToday` keeps these out of the content until the world has a place for them.
    default: console.warn(`quest ${graph.id}: the world cannot do ${effect.kind} yet`);
  }
}

/** Quests that are moving now. An effect counts something, a count looks at the quests: not at the one that is moving. */
const moving = new Set<string>();

/** Carries out a step and what follows from it, then tells the rest of the world. */
function move(ctx: Context, s: QuestServices, doing: Doing, before: QuestRun | null, first: QuestStep): void {
  const { identity, graph, tick } = doing, id = questRowId(identity, graph.id), told: LifecycleEvent[] = [], steps: QuestStep[] = [];
  const stateNow = () => ctx.db.player_quest.id.find(id)?.state ?? 'available';
  moving.add(id);
  try {
    settleQuest(graph, before, first, () => questFacts(ctx, s, identity), tick, (step) => {
      const from = stateNow();
      store(ctx, identity, graph, step.run);
      // Only what the character asked for can be refused. What follows by itself is never.
      const by: Doing = steps.length === 0 ? doing : { identity, graph, tick };
      steps.push(step);
      for (const effect of step.effects) carryOut(ctx, s, by, effect);
      const to = stateNow();
      if (from !== to) told.push({ type: 'questState', actor: { entityType: 'player', id: identity.toHexString() }, questId: graph.id, from, to } as LifecycleEvent);
      if (step.run.ending === undefined) {
        // Somebody who stands where the new stage sends them is there. A quest just taken is looked at with its talk.
        const place = step.changes.some(({ kind }) => kind === 'stage') ? ctx.db.player_position.identity.find(identity) : null;
        if (place !== null) lookAtPlaces(ctx, s, place, graph, step.run, tick);
        countStores(ctx, s, identity, graph, step.run, tick);
      } else for (const table of [ctx.db.quest_world_item, ctx.db.player_quest_reach_presence] as const) {
        for (const row of [...table.by_identity.filter(identity)]) if (row.questId === graph.id) table.id.delete(row.id);
      }
    });
  } finally { moving.delete(id); }
  const happened = steps.flatMap(({ changes }) => changes);
  s.staged(ctx, identity, tick);
  for (const event of told) s.raise(ctx, event);
  if (happened.some(({ kind }) => kind === 'started')) s.record(ctx, identity, 'quests_accepted', 1n, tick, graph.id);
  if (happened.some((change) => change.kind === 'ended' && change.outcome === 'success')) {
    rememberLocal(ctx, s.registry(ctx), identity, { kind: 'quest', id: `quest:${graph.id}` });
    s.record(ctx, identity, 'quests_completed', 1n, tick, graph.id);
  }
}

/** The quests of a character that are running, with the live drawing of each. `wanted` spares reading those that cannot matter. */
export function* running(ctx: Context, s: QuestServices, identity: Identity, wanted?: (graph: QuestGraph) => boolean): Generator<{ readonly graph: QuestGraph; readonly run: QuestRun }> {
  for (const { questId, state } of [...ctx.db.player_quest.by_identity.filter(identity)]) {
    if (state !== 'active' && state !== 'complete') continue;
    const graph = runtimeQuestGraph(s.registry(ctx), questId);
    if (graph === null || wanted?.(graph) === false) continue;
    const run = questRunOf(ctx, identity, graph);
    if (run !== null && run.ending === undefined) yield { graph, run };
  }
}

/** Everybody with whom a running quest has something for this character to do now: a talk, a thing to bring, a reward to fetch. */
export function questBusiness(ctx: Context, s: QuestServices, identity: Identity): ReadonlySet<bigint> {
  const people = new Set<bigint>();
  for (const { graph, run } of running(ctx, s, identity)) {
    if (graph.giverNpcId !== undefined) people.add(graph.giverNpcId);
    for (const talk of questStage(graph, run.stage)?.talks ?? []) people.add(talk.npcId);
    for (const goal of openQuestGoals(graph, run)) if ('npcId' in goal && typeof goal.npcId === 'bigint') people.add(goal.npcId);
  }
  return people;
}

/** Whether a quest that waits for these things may move because of a count. Goals about what is carried or worn look at every count. */
const waitsFor = (topics: readonly string[], count: string): boolean => topics.some((topic) => topic === count || !topic.startsWith('statistic:'));

/** Looks at the running quests of a character. With `count`, only at those that may move because of it. */
export function refreshQuests(ctx: Context, s: QuestServices, identity: Identity, tick: bigint, count?: { readonly kind: string; readonly subject: string }): void {
  let facts: QuestFacts | undefined;
  // What others brought since the last look. The count looks at the quest again by itself.
  if (count === undefined) for (const { graph, run } of [...running(ctx, s, identity, (entry) => asksFor(entry).store)]) if (!moving.has(questRowId(identity, graph.id))) countStores(ctx, s, identity, graph, run, tick);
  for (const { graph, run } of running(ctx, s, identity)) {
    const id = questRowId(identity, graph.id);
    if (moving.has(id) || (count !== undefined && !waitsFor(questTopics(graph, run), `statistic:${count.kind}:${count.subject}`))) continue;
    const step = refreshQuest(graph, run, facts ??= questFacts(ctx, s, identity), tick);
    if (step.run !== run || ctx.db.player_quest_run.id.find(id) === null) { move(ctx, s, { identity, graph, tick }, null, step); facts = undefined; }
  }
}

const ownWork = new WeakMap<ContentRegistry, ReadonlySet<string>>();
/** The kinds of work that some quest of this content only counts at a place, or with anything at all. */
function workOfItsOwn(registry: ContentRegistry): ReadonlySet<string> {
  let kinds = ownWork.get(registry);
  if (kinds === undefined) {
    const stages = [...registry.quests.values()].filter(({ retired }) => retired !== true).flatMap((quest) => quest.stages);
    ownWork.set(registry, kinds = new Set([
      ...stages.flatMap(({ goals }) => goals.flatMap((goal) => goal.kind === 'statistic' && (goal.place !== undefined || goal.anySubject === true) ? [goal.statisticKind] : [])),
      ...stages.flatMap(({ lines }) => lines.flatMap(({ trigger }) => trigger.kind === 'event' && trigger.place !== undefined ? [trigger.counter.statisticKind] : [])),
    ]));
  }
  return kinds;
}
/** Work was done: goals and lines that ask where, or do not ask with what, count it for themselves. */
export function countQuestWork(ctx: Context, s: QuestServices, identity: Identity, tick: bigint, kind: string, subject: string, amount: bigint): void {
  const registry = s.registry(ctx);
  if (!workOfItsOwn(registry).has(kind)) return;
  const area = placeAreas(registry), stands = ctx.db.player_position.identity.find(identity);
  const here = (place: string): boolean => { const at = area(place); return at !== undefined && stands !== null && placeContains(at, stands); };
  for (const { graph, run } of running(ctx, s, identity)) {
    // Both of this stage: a goal it completes may move the quest on.
    const { lines = [] } = questStage(graph, run.stage) ?? {}, found: string[] = [];
    for (const { id, trigger } of lines) if (trigger.kind === 'event' && trigger.place !== undefined && trigger.counter.statisticKind === kind && trigger.counter.subjectKind === subject && here(trigger.place)) found.push(questLineCounter(graph.id, id, trigger).subjectKind);
    for (const goal of openQuestGoals(graph, run)) if (goal.kind === 'statistic' && questKeepsOwnCount(goal) && goal.statisticKind === kind && (goal.anySubject === true || goal.subjectKind === subject) && (goal.place === undefined || here(goal.place))) found.push(`${graph.id}:${goal.id}`);
    for (const key of found) s.record(ctx, identity, QUEST_OWN_COUNTER, amount, tick, key);
  }
}

/** Why a quest cannot be taken now, or null. */
export function questRefusal(ctx: Context, s: QuestServices, identity: Identity, graph: QuestGraph, tick: bigint): 'quest_not_available' | 'quest_prerequisite_incomplete' | null {
  if (contractRefusal(ctx, s.registry(ctx), identity, graph.id, track => s.trackLevel(ctx, identity, track))) return 'quest_not_available';
  const last = questRunOf(ctx, identity, graph), ending = last === null ? undefined : graph.endings.find(({ id }) => id === last.ending);
  const offer = questOffer(graph, last === null ? null : {
    ...(ending === undefined ? {} : { outcome: ending.outcome }), ...(last.endedTick === undefined ? {} : { endedTick: last.endedTick }),
  }, questFacts(ctx, s, identity), { tick });
  return offer === 'open' ? null : offer === 'prerequisite' ? 'quest_prerequisite_incomplete' : 'quest_not_available';
}

const known = (ctx: Context, s: QuestServices, questId: string): QuestGraph => {
  const graph = runtimeQuestGraph(s.registry(ctx), questId);
  if (graph === null) throw new SenderError('quest_not_found');
  return graph;
};

export function acceptQuest(ctx: Context, s: QuestServices, questId: string, tick: bigint): void {
  const graph = known(ctx, s, questId), identity = ctx.sender, refusal = questRefusal(ctx, s, identity, graph, tick);
  if (refusal !== null) throw new SenderError(refusal);
  const past = ctx.db.player_quest_run.id.find(questRowId(identity, questId));
  move(ctx, s, { identity, graph, tick, asked: 'accept' }, null, startQuest(graph, questFacts(ctx, s, identity), tick, { run: (past?.run ?? 0) + 1 }));
}

/** Called after an admitted answer took the quest: that talk counts for a goal to speak with this person. */
export function creditQuestSpeaker(ctx: Context, s: QuestServices, questId: string, npcId: bigint, tick: bigint): void {
  const graph = runtimeQuestGraph(s.registry(ctx), questId), run = graph && questRunOf(ctx, ctx.sender, graph);
  if (graph === null || run === null || run.ending !== undefined || run.startedTick !== tick || run.stage !== graph.start) return;
  const credited = creditQuestTalk(graph, run, npcId, questFacts(ctx, s, ctx.sender));
  if (credited !== run) store(ctx, ctx.sender, graph, credited);
  const place = ctx.db.player_position.identity.find(ctx.sender);
  if (place !== null) visitQuestPlaces(ctx, s, place, tick);
  refreshQuests(ctx, s, ctx.sender, tick);
}

export function turnInQuest(ctx: Context, s: QuestServices, questId: string, tick: bigint): void {
  const graph = known(ctx, s, questId), identity = ctx.sender;
  refreshQuests(ctx, s, identity, tick);
  const run = questRunOf(ctx, identity, graph), answer = run && handInQuest(graph, run, questFacts(ctx, s, identity), tick);
  if (answer?.ok !== true) throw new SenderError('quest_objectives_incomplete');
  move(ctx, s, { identity, graph, tick, asked: 'hand_in' }, null, answer.step);
}

/** Carries out what an answer in the quest's own talk did. */
export function moveQuest(ctx: Context, s: QuestServices, graph: QuestGraph, step: QuestStep, tick: bigint): void {
  move(ctx, s, { identity: ctx.sender, graph, tick, asked: 'hand_in' }, null, step);
}

/** The scene of a stage is over, and ended in this way. A stage without a way for it stays as it is. */
export function endQuestScene(ctx: Context, s: QuestServices, identity: Identity, questId: string, stage: string, ends: string | undefined, tick: bigint): void {
  const graph = runtimeQuestGraph(s.registry(ctx), questId), run = graph && questRunOf(ctx, identity, graph);
  if (graph === null || run === null || run.ending !== undefined || run.stage !== stage) return;
  const step = endSceneInQuest(graph, run, ends, questFacts(ctx, s, identity), tick);
  if (step !== null) move(ctx, s, { identity, graph, tick }, null, step);
}

/** Things of the quest go back; what was gathered stays. Without its rows the quest can be taken again from the start. */
export function abandonQuest(ctx: Context, s: QuestServices, questId: string, tick: bigint): void {
  const identity = ctx.sender, id = questRowId(identity, questId), row = ctx.db.player_quest.id.find(id);
  if (row === null || (row.state !== 'active' && row.state !== 'complete')) throw new SenderError('quest_not_active');
  const graph = known(ctx, s, questId);
  for (const effect of abandonQuestEffects(graph)) carryOut(ctx, s, { identity, graph, tick }, effect);
  for (const table of [ctx.db.player_quest_baseline, ctx.db.quest_world_item, ctx.db.player_quest_reach_presence] as const) {
    for (const part of [...table.by_identity.filter(identity)]) if (part.questId === questId) table.id.delete(part.id);
  }
  ctx.db.player_quest.id.delete(id);
  ctx.db.player_quest_run.id.delete(id);
  s.staged(ctx, identity, tick);
  s.record(ctx, identity, 'quests_abandoned', 1n, tick, questId);
}

function lookAtPlaces(ctx: Context, s: QuestServices, place: Place, graph: QuestGraph, run: QuestRun, tick: bigint): void {
  for (const goal of openQuestGoals(graph, run)) {
    if (goal.kind !== 'location') continue;
    const id = questGoalRowId(place.identity, graph.id, goal.id), present = ctx.db.player_quest_reach_presence.id.find(id), inside = questLocationContains(goal, place);
    if (inside && present === null) {
      ctx.db.player_quest_reach_presence.insert({ id, identity: place.identity, questId: graph.id, objectiveId: goal.id });
      s.record(ctx, place.identity, 'quest_locations_reached', 1n, tick, `${graph.id}:${goal.id}`);
    } else if (!inside && present !== null) ctx.db.player_quest_reach_presence.id.delete(id);
  }
}
/** Drawings that never ask where somebody stands are not read at every step. */
const placeQuests = new WeakMap<QuestGraph, boolean>();
const asksForPlace = (graph: QuestGraph): boolean => {
  let asks = placeQuests.get(graph);
  if (asks === undefined) placeQuests.set(graph, asks = graph.stages.some(({ goals, lines }) => goals.some(({ kind }) => kind === 'location') || JSON.stringify(lines.map(({ conditions }) => conditions)).includes('"inPlace"')));
  return asks;
};
/**
 * Stepping into a place that a goal asks for counts once until the character has left it again. A line that asks whether
 * they are at a named place is looked at when they come or go. Runs at every step; `from` is where they stood before.
 */
export function visitQuestPlaces(ctx: Context, s: QuestServices, place: Place, tick: bigint, from?: Omit<Place, 'identity'>): void {
  if (ctx.db.scene_trial.identity.find(place.identity) !== null) return;
  const area = placeAreas(s.registry(ctx)); let facts: QuestFacts | undefined;
  for (const { graph, run } of running(ctx, s, place.identity, asksForPlace)) {
    if (questRecordFromRun(graph, run)?.state === 'active') lookAtPlaces(ctx, s, place, graph, run, tick);
    const crossed = questTopics(graph, run).some((topic) => { const at = topic.startsWith('place:') ? area(topic.slice('place:'.length)) : undefined; return at !== undefined && (from === undefined || placeContains(at, from) !== placeContains(at, place)); });
    if (!crossed || moving.has(questRowId(place.identity, graph.id))) continue;
    // The goal above may have moved the quest already.
    const now = questRunOf(ctx, place.identity, graph);
    if (now === null || now.ending !== undefined) continue;
    const step = refreshQuest(graph, now, facts ??= questFacts(ctx, s, place.identity), tick);
    if (step.run !== now) { move(ctx, s, { identity: place.identity, graph, tick }, null, step); facts = undefined; }
  }
}

/** Small effects the first time a thing happens in a stage, once for each character. */
export function questMoment(ctx: Context, s: QuestServices, event: 'water_crop', subjectKind: string, tick: bigint): void {
  const identity = ctx.sender;
  for (const { graph, run } of running(ctx, s, identity, ({ stages }) => stages.some(({ moments }) => moments !== undefined))) {
    if (questRecordFromRun(graph, run)?.state !== 'active') continue;
    for (const moment of questStage(graph, run.stage)?.moments ?? []) {
      const id = JSON.stringify([identity.toHexString(), moment.id]);
      if (moment.event !== event || moment.subjectKind !== subjectKind || ctx.db.player_quest_flag.id.find(id) !== null) continue;
      ctx.db.player_quest_flag.insert({ id, identity, flag: moment.id });
      for (const effect of moment.effects) carryOut(ctx, s, { identity, graph, tick }, effect);
    }
  }
}

/** The pool, vein or bush that only this character sees, and how much of it is left. */
export function ownQuestResource(ctx: Context, s: QuestServices, identity: Identity, resourceId: bigint) {
  for (const { graph, run } of running(ctx, s, identity)) {
    if (questRecordFromRun(graph, run)?.state !== 'active') continue;
    for (const goal of openQuestGoals(graph, run)) {
      if (goal.kind !== 'statistic' || goal.ownResource?.resourceId !== resourceId) continue;
      const lifetime = s.statisticValue(ctx, identity, goal.statisticKind, goal.subjectKind), baseline = run.goals[goal.id]!.baseline, taken = lifetime > baseline ? lifetime - baseline : 0n;
      const own: QuestOwnResource = goal.ownResource;
      return { ...own, objectiveId: goal.id, statisticKind: goal.statisticKind, subjectKind: goal.subjectKind, maximum: goal.count, remaining: Number(goal.count > taken ? goal.count - taken : 0n) };
    }
  }
  return null;
}

/** A goal that is open for a character now, by its id. */
export function openQuestGoal(ctx: Context, s: QuestServices, identity: Identity, questId: string, goalId: string): QuestGoal | null {
  const graph = runtimeQuestGraph(s.registry(ctx), questId), run = graph && questRunOf(ctx, identity, graph);
  return graph === null || run === null || run.ending !== undefined || questRecordFromRun(graph, run)?.state !== 'active' ? null : openQuestGoals(graph, run).find(({ id }) => id === goalId) ?? null;
}
