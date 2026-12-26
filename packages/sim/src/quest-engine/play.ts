import type { StateValue } from '../behaviour/effects.js';
import { questCounterKey, type QuestItemRequirement } from '../quests.js';
import type { QuestRoad } from './check.js';
import type { QuestFacts } from './conditions.js';
import { chooseInQuest, endSceneInQuest, handInQuest, questLineCounter, refreshQuest, settleQuest, startQuest, type QuestRun, type QuestStep } from './engine.js';
import { questEnding, questStage, type QuestCondition, type QuestEffect, type QuestGoal, type QuestGraph, type QuestGuildMembership, type QuestLine } from './model.js';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Known = Pick<QuestFacts, 'bronze' | 'minuteOfDay' | 'day' | 'season' | 'weather' | 'moon' | 'partySize'>;

/** A made-up player for playing a quest through without a world: Studio shows it, and the tests of the content use it. */
export class QuestPlayer {
  readonly counters = new Map<string, bigint>();
  readonly items = new Map<string, number>();
  /** Answers to questions about the player, by name of the question and its subject. */
  readonly answers = new Map<string, StateValue>();
  readonly paid: QuestEffect[] = [];
  readonly facts: Mutable<Known> & Omit<QuestFacts, keyof Known>;

  constructor() {
    const answers = this.answers;
    const yes = (question: string) => (subject: string): boolean => this.answers.get(`${question} ${subject}`) === true, held = (question: string, subject: string) => Number(this.answers.get(`${question} ${subject}`) ?? 0);
    this.facts = {
      statistic: (kind, subject) => this.counters.get(`${kind}:${subject}`) ?? 0n, itemCount: (kind) => this.items.get(kind) ?? 0,
      equipmentCount: (category) => held('equipment', category), furnishingCount: (category) => held('furnishing', category),
      memory: (key) => this.answers.get(`memory ${key}`), questState: (id) => (this.answers.get(`questState ${id}`) ?? 'available') as 'available', questEnding: (id) => this.answers.get(`questEnding ${id}`) as string | undefined,
      guildMembership: (id) => (this.answers.get(`guild ${id}`) ?? 'none') as QuestGuildMembership, guildRankAtLeast: (id, rank) => yes('rank')(`${id} ${rank}`), guildRankWhenLeft: id => this.answers.get(`formerRank ${id}`) as string | undefined, guildTimesLeft: (id) => held('timesLeft', id),
      get inAnyGuild() { return [...answers.entries()].some(([key, value]) => key.startsWith('guild ') && value === 'member'); },
      standing: (holder) => held('standing', holder), storeHolds: (store, item) => held('store', `${store} ${item}`), knowsSpell: yes('spell'), knowsRecipe: yes('recipe'), wears: yes('wears'), skillRank: (id) => held('skill', id), inPlace: yes('place'),
      bronze: 0n, minuteOfDay: 720, day: 1, season: 'spring', weather: 'clear', moon: 'new', partySize: 1,
    };
  }

  count(kind: string, subject: string, by = 1n): void { this.counters.set(`${kind}:${subject}`, this.facts.statistic(kind, subject) + by); }
  carry(items: readonly QuestItemRequirement[], sign: 1 | -1 = 1): void { for (const { itemKind, count } of items) this.items.set(itemKind, Math.max(0, this.facts.itemCount(itemKind) + sign * count)); }

  /** Makes a condition true, or false. */
  make(condition: QuestCondition, wanted = true): void {
    const set = (question: string, on: StateValue, off?: StateValue) => { if (wanted) this.answers.set(question, on); else if (off === undefined) this.answers.delete(question); else this.answers.set(question, off); };
    if ('allOf' in condition) { if (wanted) condition.allOf.forEach((part) => this.make(part)); else if (condition.allOf[0] !== undefined) this.make(condition.allOf[0], false); }
    else if ('anyOf' in condition) { if (!wanted) condition.anyOf.forEach((part) => this.make(part, false)); else if (condition.anyOf[0] !== undefined) this.make(condition.anyOf[0]); }
    else if ('not' in condition) this.make(condition.not, !wanted);
    else if ('memory' in condition) set(`memory ${condition.memory.key}`, condition.memory.equals ?? true);
    else if ('questState' in condition) set(`questState ${condition.questState.questId}`, condition.questState.state, condition.questState.state === 'available' ? 'active' : 'available');
    else if ('questEnding' in condition) set(`questEnding ${condition.questEnding.questId}`, condition.questEnding.endingId);
    else if ('guild' in condition) {
      const { id, membership, rankAtLeast, timesLeftAtLeast, timesLeftAtMost } = condition.guild;
      if (condition.guild.rankWhenLeft !== undefined) set(`formerRank ${id}`, condition.guild.rankWhenLeft);
      if (timesLeftAtLeast !== undefined || timesLeftAtMost !== undefined) set(`timesLeft ${id}`, timesLeftAtLeast ?? timesLeftAtMost ?? 0, timesLeftAtLeast === undefined ? timesLeftAtMost! + 1 : timesLeftAtLeast - 1);
      else if (rankAtLeast !== undefined) set(`rank ${id} ${rankAtLeast}`, true);
      if (wanted || (rankAtLeast === undefined && timesLeftAtLeast === undefined && timesLeftAtMost === undefined)) set(`guild ${id}`, membership ?? 'member', membership === 'none' ? 'member' : 'none');
    } else if ('noGuild' in condition) {
      if (wanted) {
        for (const [key, value] of [...this.answers.entries()]) if (key.startsWith('guild ') && value === 'member') this.answers.set(key, 'none');
      } else if (!this.facts.inAnyGuild) {
        this.answers.set('guild guild:other', 'member');
      }
    } else if ('standing' in condition) { const { with: holder, atLeast, atMost } = condition.standing; set(`standing ${holder}`, atLeast ?? atMost ?? 0, atLeast === undefined ? (atMost ?? 0) + 1 : atLeast - 1); }
    else if ('knowsSpell' in condition) set(`spell ${condition.knowsSpell}`, true);
    else if ('knowsRecipe' in condition) set(`recipe ${condition.knowsRecipe}`, true);
    else if ('wears' in condition) set(`wears ${condition.wears}`, true);
    else if ('hasItem' in condition) this.items.set(condition.hasItem.itemKind, wanted ? Math.max(condition.hasItem.count, this.facts.itemCount(condition.hasItem.itemKind)) : 0);
    else if ('bronzeAtLeast' in condition) this.facts.bronze = BigInt(wanted ? condition.bronzeAtLeast : condition.bronzeAtLeast - 1);
    else if ('skillRank' in condition) set(`skill ${condition.skillRank.skillId}`, condition.skillRank.atLeast, condition.skillRank.atLeast - 1);
    else if ('statisticAtLeast' in condition) { const { kind, subject = '', value } = condition.statisticAtLeast; this.counters.set(`${kind}:${subject}`, BigInt(wanted ? value : value - 1)); }
    else if ('timeOfDay' in condition) this.facts.minuteOfDay = wanted ? condition.timeOfDay.fromMinute : (condition.timeOfDay.toMinute + 1) % 1440;
    else if ('season' in condition) this.facts.season = wanted ? condition.season : 'another';
    else if ('weather' in condition) this.facts.weather = wanted ? condition.weather : 'another';
    else if ('moon' in condition) this.facts.moon = wanted ? condition.moon : 'another';
    else if ('partySizeAtLeast' in condition) this.facts.partySize = wanted ? condition.partySizeAtLeast : condition.partySizeAtLeast - 1;
    else if ('storeHolds' in condition) { const { store, itemKind, atLeast } = condition.storeHolds; set(`store ${store} ${itemKind}`, atLeast, atLeast - 1); }
    else set(`place ${condition.inPlace}`, true);
  }

  /** Does the work of one goal. Work for several days takes one day of it. */
  work(graph: Pick<QuestGraph, 'id'>, goal: QuestGoal): void {
    if (goal.kind === 'condition') this.make(goal.when);
    else if (goal.kind === 'days') { this.facts.day = (this.facts.day ?? 0) + 1; this.count(goal.counter.statisticKind, goal.counter.subjectKind, BigInt(goal.perDay)); }
    else if (goal.kind === 'collect') { for (const { itemKind, count } of goal.items) this.items.set(itemKind, Math.max(count, this.facts.itemCount(itemKind))); }
    else if (goal.kind === 'equipment' || goal.kind === 'furnishing') this.answers.set(`${goal.kind} ${goal.category}`, 1);
    else if (goal.kind === 'talk') this.count('quest_npc_talks', (goal.npcIds[0] ?? 0n).toString(), BigInt(goal.count));
    else { const key = questCounterKey(graph.id, goal); if (key !== null) this.count(key.statisticKind, key.subjectKind, goal.kind === 'location' ? 1n : BigInt(goal.kind === 'work' ? goal.steps.length : goal.kind === 'stay' ? goal.seconds : goal.count)); }
  }

  /** What the world would do. Everything a player gets is kept in `paid`. */
  carryOut(effect: QuestEffect): void {
    if (effect.kind === 'giveItems') this.carry(effect.items);
    else if (effect.kind === 'takeItems' || effect.kind === 'removeQuestItems') this.carry(effect.items, -1);
    else if (effect.kind === 'reward') { this.carry(effect.reward.items); this.facts.bronze = (this.facts.bronze ?? 0n) + effect.reward.bronze; }
    else if (effect.kind === 'remember') this.answers.set(`memory ${effect.key}`, effect.value);
    else if (effect.kind === 'changeStanding') this.answers.set(`standing ${effect.with}`, (this.facts.standing?.(effect.with) ?? 0) + effect.amount);
    else if (effect.kind === 'learnSpell') this.answers.set(`spell ${effect.spellId}`, true);
    else if (effect.kind === 'learnRecipe') this.answers.set(`recipe ${effect.recipeId}`, true);
    else if (effect.kind === 'setGuildRank') this.answers.set(`rank ${effect.guildId} ${effect.rank}`, true);
    else if ('guildId' in effect) this.answers.set(`guild ${effect.guildId}`, ({ joinGuild: 'member', finishGuild: 'finished', leaveGuild: 'left' } as const)[effect.kind]);
    if (effect.kind !== 'takeItems' && effect.kind !== 'removeQuestItems' && effect.kind !== 'say') this.paid.push(effect);
  }
}

export interface QuestPlay {
  readonly player: QuestPlayer;
  readonly run: QuestRun;
  /** Set when a line of the road could not be taken. */
  readonly stuckAt?: string;
}

/** Plays one road of a quest: does what each line asks for, and takes it. `option` is the reward picked at an ending that lets the player choose. */
export function playQuestRoad(graph: QuestGraph, road: QuestRoad, option?: string): QuestPlay {
  const player = new QuestPlayer();
  let tick = 1n, run: QuestRun | null = null;
  // One line at a time: everything else of a step is looked at when the next line has what it needs.
  const settle = (step: QuestStep): QuestRun => settleQuest(graph, run, { ...step, again: false }, () => player.facts, tick, ({ effects, run: next }) => { run = next; effects.forEach((effect) => player.carryOut(effect)); });
  run = settle(startQuest(graph, player.facts, tick));
  for (const id of road.lines) {
    const stage = questStage(graph, run.stage), line: QuestLine | undefined = stage?.lines.find((entry) => entry.id === id);
    if (stage === undefined || line === undefined) return { player, run, stuckAt: id };
    // Lines above this one must not come first.
    for (const earlier of stage.lines.slice(0, stage.lines.indexOf(line))) if (earlier.conditions?.[0] !== undefined) player.make(earlier.conditions[0], false);
    line.conditions?.forEach((condition) => player.make(condition));
    const { trigger } = line;
    if (trigger.kind === 'done' || trigger.kind === 'handIn' || (trigger.kind === 'choice' && trigger.needsGoals === true)) {
      for (const goal of stage.goals.filter((entry) => entry.optional !== true)) {
        for (let time = goal.kind === 'days' ? goal.days : 1; time > 0; time -= 1) {
          player.work(graph, goal);
          // The last piece of work is seen together with the line itself.
          const seen: QuestStep = refreshQuest(graph, run, player.facts, tick += 1n);
          if (seen.changes.some(({ kind }) => kind === 'stage' || kind === 'ended')) { run = settle(seen); break; }
          run = settle(seen);
        }
      }
    } else if (trigger.kind === 'event') { const { statisticKind, subjectKind } = questLineCounter(graph.id, id, trigger); player.count(statisticKind, subjectKind, BigInt(trigger.count)); }
    else if (trigger.kind === 'timeout' && run.clock !== undefined && 'dueTick' in run.clock) tick = run.clock.dueTick;
    if (run.road.at(-1) === id && run.road.length === road.lines.indexOf(id) + 1) continue;
    const choice = questEnding(graph, line.to)?.chooseOne === undefined ? undefined : option;
    if (trigger.kind === 'handIn' || trigger.kind === 'choice') {
      const answer = trigger.kind === 'handIn' ? handInQuest(graph, run, player.facts, tick, choice) : chooseInQuest(graph, run, trigger.choiceId, player.facts, tick, choice);
      if (!answer.ok) return { player, run, stuckAt: id };
      run = settle(answer.step);
    } else if (trigger.kind === 'scene') {
      const over = endSceneInQuest(graph, run, trigger.ends, player.facts, tick);
      if (over === null) return { player, run, stuckAt: id };
      run = settle(over);
    } else run = settle(refreshQuest(graph, run, player.facts, tick += 1n));
    if (run.road.at(-1) !== id) return { player, run, stuckAt: id };
  }
  return { player, run };
}
