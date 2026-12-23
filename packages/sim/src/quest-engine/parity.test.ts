import { describe, expect, it } from 'vitest';
import { bootstrapDefinitionsOfKind } from '../content/bootstrap-pack-loader.js';
import {
  QUEST_DEFINITIONS, questAcceptBaselines, questCounterKey, questIsComplete, questObjectiveProgress,
  type QuestDefinition, type QuestItemRequirement, type QuestState,
} from '../quests.js';
import { checkQuestGraph } from './check.js';
import type { QuestFacts } from './conditions.js';
import { abandonQuestEffects, handInQuest, questGoalViews, questTopics, refreshQuest, settleQuest, startQuest, type QuestRun, type QuestStep } from './engine.js';
import { questGraphFromDefinition } from './flat.js';
import type { QuestEffect } from './model.js';

/** One player's things and counters, changed the way the world changes them. */
class Player {
  readonly counters = new Map<string, bigint>();
  readonly items = new Map<string, number>();
  readonly state = { weapon: 0, body: 0, furnishing: new Map<string, number>() };
  readonly log: string[] = [];
  readonly facts: QuestFacts = {
    statistic: (kind, subject) => this.counters.get(`${kind}:${subject}`) ?? 0n,
    itemCount: (kind) => this.items.get(kind) ?? 0,
    equipmentCount: (category) => this.state[category],
    furnishingCount: (category) => this.state.furnishing.get(category) ?? 0,
  };
  count(kind: string, subject: string, by = 1n): void { this.counters.set(`${kind}:${subject}`, this.facts.statistic(kind, subject) + by); }
  item(kind: string, by: number): void { this.items.set(kind, Math.max(0, this.facts.itemCount(kind) + by)); }
  give(items: readonly QuestItemRequirement[]): void { for (const { itemKind, count } of items) { this.item(itemKind, count); this.log.push(`give ${itemKind} ${count}`); } }
  take(items: readonly QuestItemRequirement[]): void { for (const { itemKind, count } of items) { this.item(itemKind, -count); this.log.push(`take ${itemKind} ${count}`); } }
  drop(items: readonly QuestItemRequirement[]): void { for (const { itemKind, count } of items) { const held = Math.min(count, this.facts.itemCount(itemKind)); if (held > 0) this.take([{ itemKind, count: held }]); } }
}

/** The rules as the world module has them today: accept, refresh, hand in, abandon. */
class Today {
  state: QuestState | null = null;
  baselines: Readonly<Record<string, bigint>> = {};
  readonly moves: string[] = [];
  constructor(readonly quest: QuestDefinition, readonly player: Player) {}
  accept(speaker?: bigint): void {
    this.state = 'active';
    this.baselines = questAcceptBaselines(this.quest, this.player.facts, speaker);
    this.player.give(this.quest.acceptItems ?? []);
    for (const item of this.quest.world?.surfaceItemsOnAccept ?? []) this.player.log.push(`put ${item.itemKind} ${item.surfaceId} ${item.slot}`);
    this.refresh();
  }
  refresh(): void {
    if (this.state !== 'active' && this.state !== 'complete') return;
    const complete = questIsComplete(this.quest, this.baselines, this.player.facts);
    if (complete === (this.state === 'complete')) return;
    this.state = complete ? 'complete' : 'active';
    this.moves.push(this.state);
  }
  handIn(): boolean {
    this.refresh();
    if (this.state !== 'complete') return false;
    for (const objective of this.quest.objectives) if (objective.kind === 'collect' && objective.consumeOnTurnIn === true) this.player.take(objective.items);
    this.player.give(this.quest.rewards.items);
    this.player.log.push(`pay ${this.quest.rewards.bronze} ${this.quest.rewards.experience.map(({ track, amount }) => `${track}${amount}`).join()} ${this.quest.rewards.homesteadSizeTier ?? '-'}`);
    this.state = 'turned_in';
    this.moves.push('turned_in');
    return true;
  }
  abandon(): void { this.player.drop(this.quest.abandonRemovesItems ?? []); this.state = null; this.baselines = {}; }
}

/** The same quest on the new engine. */
class Drawn {
  run: QuestRun | null = null;
  tick = 0n;
  readonly moves: string[] = [];
  readonly graph;
  constructor(quest: QuestDefinition, readonly player: Player) { this.graph = questGraphFromDefinition(quest); }
  get state(): QuestState | null { return this.run === null ? null : this.run.ending !== undefined ? 'turned_in' : this.run.readyTick !== undefined ? 'complete' : 'active'; }
  private readonly apply = (step: QuestStep): void => {
    this.run = step.run;
    for (const change of step.changes) if (change.kind !== 'started' && change.kind !== 'goalDone') this.moves.push({ ready: 'complete', notReady: 'active', ended: 'turned_in', stage: 'stage' }[change.kind]);
    step.effects.forEach((effect) => this.carryOut(effect));
  };
  private carryOut(effect: QuestEffect): void {
    if (effect.kind === 'giveItems') this.player.give(effect.items);
    else if (effect.kind === 'takeItems') this.player.take(effect.items);
    else if (effect.kind === 'removeQuestItems') this.player.drop(effect.items);
    else if (effect.kind === 'placeSurfaceItem') this.player.log.push(`put ${effect.itemKind} ${effect.surfaceId} ${effect.slot}`);
    else if (effect.kind === 'reward') {
      this.player.give(effect.reward.items);
      this.player.log.push(`pay ${effect.reward.bronze} ${effect.reward.experience.map(({ track, amount }) => `${track}${amount}`).join()} ${effect.reward.homesteadSizeTier ?? '-'}`);
    } else throw new Error(`a flat quest never does ${effect.kind}`);
  }
  private settle(before: QuestRun | null, step: QuestStep): void { this.run = settleQuest(this.graph, before, step, () => this.player.facts, this.tick, this.apply); }
  accept(speaker?: bigint): void { this.settle(null, startQuest(this.graph, this.player.facts, this.tick, speaker === undefined ? {} : { speakerNpcId: speaker })); }
  refresh(): void { this.tick += 1n; if (this.run !== null) this.settle(this.run, refreshQuest(this.graph, this.run, this.player.facts, this.tick)); }
  handIn(): boolean {
    if (this.run === null) return false;
    const answer = handInQuest(this.graph, this.run, this.player.facts, this.tick);
    // The world refreshes first and keeps what it saw even when it then refuses.
    if (!answer.ok) { this.refresh(); return false; }
    this.settle(this.run, answer.step);
    return true;
  }
  abandon(): void { abandonQuestEffects(this.graph).forEach((effect) => this.carryOut(effect)); this.run = null; }
}

/** Everything the objectives of a quest look at, one thing at a time. */
function pokes(quest: QuestDefinition): ((player: Player, amount: number) => void)[] {
  return quest.objectives.flatMap((objective): ((player: Player, amount: number) => void)[] => {
    if (objective.kind === 'collect') return objective.items.flatMap(({ itemKind }) => [(player: Player, n: number) => player.item(itemKind, n), (player: Player, n: number) => player.item(itemKind, -n)]);
    if (objective.kind === 'equipment') return [(player, n) => { player.state[objective.category] = n % 2; }];
    if (objective.kind === 'furnishing') return [(player, n) => { player.state.furnishing.set(objective.category, n % 3); }];
    if (objective.kind === 'talk') return objective.npcIds.map((npcId) => (player: Player) => player.count('quest_npc_talks', npcId.toString()));
    const counter = questCounterKey(quest.id, objective);
    if (counter === null) throw new Error(`no counter for ${objective.id}`);
    return [(player, n) => player.count(counter.statisticKind, counter.subjectKind, BigInt(n))];
  });
}
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

describe('the ten quests of today on the new engine', () => {
  const ids = bootstrapDefinitionsOfKind('quest').map(({ id }) => id.slice('quest:'.length));
  it('covers every quest in the content', () => { expect(Object.keys(QUEST_DEFINITIONS).sort()).toEqual([...ids].sort()); expect(ids.length).toBeGreaterThanOrEqual(10); });

  it.each(ids)('%s reads as a drawing without a fault', (id) => {
    expect(checkQuestGraph(questGraphFromDefinition(QUEST_DEFINITIONS[id]!))).toEqual([]);
  });

  it.each(ids)('%s does the same at every step of 60 random lives', (id) => {
    const quest = QUEST_DEFINITIONS[id]!, actions = pokes(quest);
    let finished = 0, refused = 0;
    for (let life = 0; life < 60; life += 1) {
      const next = random(life * 7919 + id.length), before = new Player(), after = new Player();
      const today = new Today(quest, before), drawn = new Drawn(quest, after);
      const both = (change: (player: Player) => void) => { change(before); change(after); };
      // Things done before the quest is taken must not count, or must, exactly as today.
      for (let i = 0; i < 4; i += 1) { const act = actions[Math.floor(next() * actions.length)]!, n = Math.floor(next() * 3); both((player) => act(player, n)); }
      for (let event = 0; event < 80; event += 1) {
        const roll = next();
        if (today.state === null) { const speaker = next() < .5 ? quest.giverNpcId : undefined; today.accept(speaker); drawn.accept(speaker); }
        else if (roll < .82) { const act = actions[Math.floor(next() * actions.length)]!, n = Math.floor(next() * 4); both((player) => act(player, n)); if (next() < .8) { today.refresh(); drawn.refresh(); } }
        else if (roll < .97) { const result = today.handIn(); expect(drawn.handIn()).toBe(result); if (result) finished += 1; else refused += 1; }
        else if (today.state !== 'turned_in') { today.abandon(); drawn.abandon(); }
        expect(drawn.state).toBe(today.state);
        expect(after.log).toEqual(before.log);
        if (today.state === 'active' || today.state === 'complete') {
          expect(questGoalViews(drawn.graph, drawn.run!, after.facts).map(({ components }) => components)).toEqual(
            quest.objectives.map((objective) => questObjectiveProgress(quest, objective, today.baselines[objective.id] ?? 0n, before.facts).components));
        }
        if (today.state === 'turned_in') break;
      }
      expect(drawn.moves).toEqual(today.moves);
      expect([...after.items]).toEqual([...before.items]);
    }
    expect(finished).toBeGreaterThan(5);
    expect(refused).toBeGreaterThan(5);
  });

  it.each(ids)('%s listens to everything that can move it', (id) => {
    const quest = QUEST_DEFINITIONS[id]!, player = new Player(), drawn = new Drawn(quest, player);
    drawn.accept();
    const topics = questTopics(drawn.graph, drawn.run!);
    for (const objective of quest.objectives) {
      if (objective.kind === 'collect') expect(topics).toEqual(expect.arrayContaining(objective.items.map(({ itemKind }) => `item:${itemKind}`)));
      else if (objective.kind === 'talk') expect(topics).toEqual(expect.arrayContaining(objective.npcIds.map((npcId) => `statistic:quest_npc_talks:${npcId}`)));
      else if (objective.kind === 'equipment' || objective.kind === 'furnishing') expect(topics).toContain(objective.kind);
      else { const counter = questCounterKey(quest.id, objective)!; expect(topics).toContain(`statistic:${counter.statisticKind}:${counter.subjectKind}`); }
    }
  });
});
