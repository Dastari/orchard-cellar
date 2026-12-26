import { isTaughtMixture } from '../alchemy.js';
import { validateQuestObjective } from '../quest-objective-rules.js';
import {
  MAX_QUEST_ANSWERS_PER_PAGE, MAX_QUEST_EFFECTS_PER_STEP, MAX_QUEST_GOALS_PER_STAGE, MAX_QUEST_LINES_PER_STAGE, MAX_QUEST_PAGES_PER_TALK, MAX_QUEST_STAGES, MAX_QUEST_TALKS_PER_STAGE,
  QUEST_TALK_MENU,
  type QuestCondition, type QuestCounter, type QuestEffect, type QuestEnding, type QuestGoal, type QuestGraph, type QuestLine, type QuestStage, type QuestTalk, type QuestTalkAnswer,
} from './model.js';
import { questCondition } from './content.js';
import { keepsStanding } from './steps.js';
import { questSceneEnds, questSceneIssues } from './scene.js';

export type QuestIssueCode =
  | 'too_many' | 'duplicate_id' | 'missing_start' | 'missing_target' | 'unreachable' | 'dead_end' | 'no_way_out' | 'may_stick'
  | 'no_good_ending' | 'endless_loop' | 'never_tried' | 'impossible_goal' | 'bad_clock' | 'missing_reference' | 'choice_not_offered'
  | 'choice_unknown' | 'memory_never_written' | 'invalid_goal' | 'invalid_reward' | 'bad_scene' | 'invalid_guild';

export interface QuestIssue {
  readonly code: QuestIssueCode;
  /** An error keeps the quest from going live. A warning is shown. */
  readonly severity: 'error' | 'warning';
  /** Where to look: a stage, an ending, or the quest itself. */
  readonly at?: string;
  readonly line?: string;
  readonly goal?: string;
  /** The talk it is in. */
  readonly talk?: string;
  readonly message: string;
}

export type QuestReferenceKind = 'item' | 'npc' | 'spell' | 'recipe' | 'mixture' | 'guild' | 'quest' | 'skill' | 'place';

/** What the rest of the content knows. A part that is missing is not checked. */
export interface QuestCheckWorld {
  readonly has?: (kind: QuestReferenceKind, id: string) => boolean;
  /** Whether anything in the game ever raises this counter. */
  readonly countable?: (counter: QuestCounter) => boolean;
  /** Whether a player can get this item at all. */
  readonly obtainable?: (itemKind: string) => boolean;
  readonly guildRank?: (guildId: string, rank: string) => boolean;
  /** Trial quest id (without `quest:` prefix) required for a guild rank, null when the rank has no trial, or undefined when unknown. */
  readonly guildRankTrial?: (guildId: string, rank: string) => string | null | undefined;
  /** Whether a quest has this ending. */
  readonly questEnding?: (questId: string, endingId: string) => boolean;
  /** Answers that something beside the quest's own talk offers. Absent: nobody knows, and nothing is said about missing ones. */
  readonly offeredChoices?: ReadonlySet<string>;
  /** Every memory some quest, talk or object writes. */
  readonly writtenMemories?: ReadonlySet<string>;
}

type Add = (issue: Omit<QuestIssue, 'severity'> & { readonly severity?: QuestIssue['severity'] }) => void;
type Where = Pick<QuestIssue, 'at' | 'line' | 'goal' | 'talk'>;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Two lines of which one always fits, such as "has the key" and "has not the key". */
const opposite = (a: readonly QuestCondition[], b: readonly QuestCondition[]): boolean => {
  if (a.length !== 1 || b.length !== 1) return false;
  const [x] = a, [y] = b;
  return x !== undefined && y !== undefined && (('not' in x && same(x.not, y)) || ('not' in y && same(y.not, x)));
};
const free = (line: QuestLine): boolean => line.conditions === undefined || line.conditions.length === 0;
/** Lines of the same trigger together cover every case: one is free, or two are opposites. */
const covers = (lines: readonly QuestLine[]): boolean => lines.some(free)
  || lines.some((a, i) => lines.slice(i + 1).some((b) => opposite(a.conditions ?? [], b.conditions ?? [])));
/** Taken as soon as the stage begins, whatever the player does. */
const falls = (stage: QuestStage, line: QuestLine): boolean => free(line) && (line.trigger.kind === 'when'
  || (line.trigger.kind === 'done' && (stage.need === 0 || !stage.goals.some((goal) => goal.optional !== true))));

/** Whoever can think well or badly of somebody: a guild, one side of two that do not get on, or a person. */
function checkHolder(holder: string, world: QuestCheckWorld, add: Add, where: Where): void {
  if (holder.startsWith('guild:')) { if (world.has?.('guild', holder) === false) add({ code: 'missing_reference', ...where, message: `asks for guild ${holder}, which is not there` }); }
  else if (!keepsStanding(holder)) add({ code: 'missing_reference', ...where, message: `${holder} is no guild, no side and no person, so nobody keeps this standing` });
}

function checkCondition(condition: QuestCondition, world: QuestCheckWorld, add: Add, where: Where): void {
  const missing = (kind: QuestReferenceKind, id: string) => {
    if (world.has?.(kind, id) === false) add({ code: 'missing_reference', ...where, message: `asks for ${kind} ${id}, which is not there` });
  };
  if ('allOf' in condition) condition.allOf.forEach((part) => checkCondition(part, world, add, where));
  else if ('anyOf' in condition) condition.anyOf.forEach((part) => checkCondition(part, world, add, where));
  else if ('not' in condition) checkCondition(condition.not, world, add, where);
  else if ('memory' in condition) {
    if (world.writtenMemories?.has(condition.memory.key) === false) add({ code: 'memory_never_written', ...where, message: `asks for the memory ${condition.memory.key}, which nothing writes` });
  } else if ('questState' in condition) missing('quest', condition.questState.questId);
  else if ('questEnding' in condition) {
    const { questId, endingId } = condition.questEnding;
    missing('quest', questId);
    if (world.has?.('quest', questId) !== false && world.questEnding?.(questId, endingId) === false) add({ code: 'missing_reference', ...where, message: `asks for the ending ${endingId} of ${questId}, which it does not have` });
  } else if ('guild' in condition) {
    const { id, rankAtLeast, rankWhenLeft } = condition.guild;
    missing('guild', id);
    for (const rank of [rankAtLeast, rankWhenLeft]) if (rank !== undefined && world.guildRank?.(id, rank) === false) add({ code: 'missing_reference', ...where, message: `asks for the rank ${rank}, which ${id} does not have` });
  } else if ('standing' in condition) checkHolder(condition.standing.with, world, add, where);
  else if ('knowsSpell' in condition) missing('spell', condition.knowsSpell);
  else if ('knowsRecipe' in condition) missing('recipe', condition.knowsRecipe);
  else if ('wears' in condition) missing('item', condition.wears);
  else if ('hasItem' in condition) missing('item', condition.hasItem.itemKind);
  else if ('skillRank' in condition) missing('skill', condition.skillRank.skillId);
  else if ('inPlace' in condition) missing('place', condition.inPlace);
  else if ('storeHolds' in condition) missing('item', condition.storeHolds.itemKind);
}

interface EffectCheckContext {
  readonly questId: string;
  readonly requiredQuests: ReadonlySet<string>;
  readonly isSuccessEnding: boolean;
}

function turnedInQuests(conditions: readonly QuestCondition[] | undefined): readonly string[] {
  if (conditions === undefined) return [];
  const found: string[] = [];
  const visit = (condition: QuestCondition): void => {
    if ('allOf' in condition) condition.allOf.forEach(visit);
    else if ('questState' in condition && condition.questState.state === 'turned_in') found.push(condition.questState.questId);
  };
  conditions.forEach(visit);
  return found;
}

function withRequired(base: EffectCheckContext, conditions: readonly QuestCondition[] | undefined, isSuccessEnding = false): EffectCheckContext {
  const extra = turnedInQuests(conditions);
  if (extra.length === 0 && base.isSuccessEnding === isSuccessEnding) return base;
  return {
    questId: base.questId,
    requiredQuests: extra.length === 0 ? base.requiredQuests : new Set([...base.requiredQuests, ...extra]),
    isSuccessEnding,
  };
}

function checkEffects(effects: readonly QuestEffect[], world: QuestCheckWorld, add: Add, where: Where, context?: EffectCheckContext): void {
  const missing = (kind: QuestReferenceKind, id: string) => {
    if (world.has?.(kind, id) === false) add({ code: 'missing_reference', ...where, message: `uses ${kind} ${id}, which is not there` });
  };
  for (const effect of effects) {
    if ('items' in effect) effect.items.forEach((item) => missing('item', item.itemKind));
    else if (effect.kind === 'placeSurfaceItem') missing('item', effect.itemKind);
    else if (effect.kind === 'reward') effect.reward.items.forEach((item) => missing('item', item.itemKind));
    else if (effect.kind === 'offerReward') effect.options.forEach(({ reward }) => reward.items.forEach((item) => missing('item', item.itemKind)));
    else if (effect.kind === 'learnSpell') missing('spell', effect.spellId);
    else if (effect.kind === 'learnRecipe') missing('recipe', effect.recipeId);
    else if (effect.kind === 'learnMixture' && !isTaughtMixture(`mixture:${effect.mixture}`)) missing('mixture', `mixture:${effect.mixture}`);
    else if (effect.kind === 'changeStanding') checkHolder(effect.with, world, add, where);
    else if ('guildId' in effect) {
      missing('guild', effect.guildId);
      if (effect.kind === 'setGuildRank') {
        if (world.guildRank?.(effect.guildId, effect.rank) === false) {
          add({ code: 'missing_reference', ...where, message: `gives the rank ${effect.rank}, which ${effect.guildId} does not have` });
        } else if (context !== undefined && world.guildRankTrial !== undefined) {
          const trial = world.guildRankTrial(effect.guildId, effect.rank);
          if (trial !== undefined && trial !== null) {
            const satisfied = (context.questId === trial && context.isSuccessEnding) || context.requiredQuests.has(trial);
            if (!satisfied) {
              add({ code: 'invalid_guild', ...where, message: `gives the rank ${effect.rank} of ${effect.guildId} without its trial quest ${trial}` });
            }
          }
        }
      }
    }
  }
}

function checkGoal(goal: QuestGoal, world: QuestCheckWorld, add: Add, where: Where): void {
  if (goal.kind === 'condition') { checkCondition(goal.when, world, add, where); return; }
  if (goal.kind === 'days') {
    if (![goal.perDay, goal.days].every((value) => Number.isSafeInteger(value) && value > 0)) add({ code: 'invalid_goal', ...where, message: 'needs a number of days, and of times a day' });
    if (world.countable?.(goal.counter) === false) add({ code: 'impossible_goal', ...where, message: `nothing in the game counts ${goal.counter.statisticKind}` });
    return;
  }
  const problems = validateQuestObjective(goal);
  problems.forEach((message) => add({ code: 'invalid_goal', ...where, message }));
  if (goal.kind === 'collect') for (const { itemKind } of goal.items) {
    if (world.has?.('item', itemKind) === false) add({ code: 'missing_reference', ...where, message: `asks for item ${itemKind}, which is not there` });
    else if (world.obtainable?.(itemKind) === false) add({ code: 'impossible_goal', ...where, message: `nobody can get ${itemKind}` });
  }
  if (goal.ownResource !== undefined && (goal.kind !== 'statistic' || goal.subjectKind !== goal.ownResource.itemKind)) add({ code: 'invalid_goal', ...where, message: 'has a resource of its own, but does not count what it gives' });
  if (goal.kind === 'give') {
    if (world.has?.('item', goal.itemKind) === false) add({ code: 'missing_reference', ...where, message: `asks for item ${goal.itemKind}, which is not there` });
    else if (world.obtainable?.(goal.itemKind) === false) add({ code: 'impossible_goal', ...where, message: `nobody can get ${goal.itemKind}` });
  }
  if (goal.kind === 'talk' || goal.kind === 'give') for (const npcId of goal.npcIds) {
    if (world.has?.('npc', npcId.toString()) === false) add({ code: 'missing_reference', ...where, message: `asks for person ${npcId}, who is not there` });
  }
  if (goal.kind === 'work') for (const { takes = [] } of goal.steps) for (const { itemKind } of takes) {
    if (world.has?.('item', itemKind) === false) add({ code: 'missing_reference', ...where, message: `uses up ${itemKind}, which is not there` });
    else if (world.obtainable?.(itemKind) === false) add({ code: 'impossible_goal', ...where, message: `nobody can get ${itemKind}` });
  }
  const counter = goal.kind === 'statistic' ? goal : goal.kind === 'action' ? { statisticKind: 'quest_actions', subjectKind: goal.actionKind } : null;
  if (counter !== null && world.countable?.({ statisticKind: counter.statisticKind, subjectKind: counter.subjectKind }) === false) {
    add({ code: 'impossible_goal', ...where, message: `nothing in the game counts ${counter.statisticKind} ${counter.subjectKind}`.trimEnd() });
  }
}

function reach(from: Iterable<string>, next: (id: string) => Iterable<string>): Set<string> {
  const seen = new Set(from), open = [...seen];
  for (let id = open.pop(); id !== undefined; id = open.pop()) for (const to of next(id)) if (!seen.has(to)) { seen.add(to); open.push(to); }
  return seen;
}

const pullOf = ({ pulls }: QuestTalkAnswer): string | undefined => pulls === undefined ? undefined : pulls.kind === 'choice' ? `choice ${pulls.choiceId}` : pulls.kind;
const answersOf = (talk: QuestTalk): readonly QuestTalkAnswer[] => talk.pages.flatMap(({ answers }) => answers);
/** One talk: every page is there and can be reached, and every answer does something that can be done where it stands. */
function checkTalk(talk: QuestTalk, stage: QuestStage | undefined, world: QuestCheckWorld, add: Add, baseEffects: EffectCheckContext): void {
  const where = { ...(stage === undefined ? {} : { at: stage.id }), talk: talk.id }, pages = new Map(talk.pages.map((page) => [page.id, page])), [first] = talk.pages;
  if (world.has?.('npc', talk.npcId.toString()) === false) add({ code: 'missing_reference', ...where, message: `is said by person ${talk.npcId}, who is not there` });
  if (first === undefined) { add({ code: 'dead_end', ...where, message: `the talk ${talk.id} has no page` }); return; }
  if (pages.size !== talk.pages.length || talk.pages.some(({ answers }) => new Set(answers.map(({ id }) => id)).size !== answers.length)) add({ code: 'duplicate_id', ...where, message: `the talk ${talk.id} uses a name twice` });
  if (talk.pages.length > MAX_QUEST_PAGES_PER_TALK) add({ code: 'too_many', ...where, message: `the talk ${talk.id} has ${talk.pages.length} pages; ${MAX_QUEST_PAGES_PER_TALK} are allowed` });
  talk.conditions?.forEach((condition) => checkCondition(condition, world, add, where));
  const next = (answers: readonly QuestTalkAnswer[]) => answers.flatMap(({ to }) => to === undefined || to === QUEST_TALK_MENU ? [] : [to]), answers = (id: string) => pages.get(id)?.answers ?? [];
  // After an answer that moves the quest, the talk goes on, but nothing in it counts any more.
  const seen = reach([first.id], (id) => next(answers(id))), counts = reach([first.id], (id) => next(answers(id).filter(({ pulls }) => pulls === undefined)));
  for (const page of talk.pages) {
    if (!seen.has(page.id)) add({ code: 'unreachable', ...where, severity: 'warning', message: `no answer leads to the page ${page.id}` });
    if (page.answers.length > MAX_QUEST_ANSWERS_PER_PAGE) add({ code: 'too_many', ...where, message: `the page ${page.id} has ${page.answers.length} answers; ${MAX_QUEST_ANSWERS_PER_PAGE} are allowed` });
    page.variants?.forEach(({ conditions }) => conditions.forEach((condition) => checkCondition(condition, world, add, where)));
    for (const answer of page.answers) {
      const { pulls, effects = [], to } = answer;
      answer.conditions?.forEach((condition) => checkCondition(condition, world, add, where));
      checkEffects(effects, world, add, where, withRequired(withRequired(baseEffects, talk.conditions), answer.conditions));
      if (to !== undefined && to !== QUEST_TALK_MENU && !pages.has(to)) add({ code: 'missing_target', ...where, message: `the answer ${answer.id} leads to ${to}, which is not there` });
      if (effects.length > MAX_QUEST_EFFECTS_PER_STEP) add({ code: 'too_many', ...where, message: `the answer ${answer.id} does ${effects.length} things at once; ${MAX_QUEST_EFFECTS_PER_STEP} are allowed` });
      const fits = stage === undefined ? effects.length === 0 && (pulls === undefined || pulls.kind === 'accept') : pulls === undefined || stage.lines.some(({ trigger }) => pulls.kind === 'choice' ? trigger.kind === 'choice' && trigger.choiceId === pulls.choiceId : trigger.kind === pulls.kind);
      if (!fits) add({ code: 'choice_unknown', ...where, message: stage === undefined ? `the answer ${answer.id} can only take the quest or lead on, because the quest has not begun` : `the answer ${answer.id} pulls a line that this stage does not have` });
      if ((pulls !== undefined || effects.length > 0) && seen.has(page.id) && !counts.has(page.id)) add({ code: 'never_tried', ...where, severity: 'error', message: `the answer ${answer.id} comes after the quest has moved on, so nobody sees it` });
    }
  }
}

/** Everything that would leave a player stuck, or never be seen. Studio shows it, and publishing refuses the errors. */
export function checkQuestGraph(graph: QuestGraph, world: QuestCheckWorld = {}): readonly QuestIssue[] {
  const issues: QuestIssue[] = [], add: Add = (issue) => { issues.push({ ...issue, severity: issue.severity ?? 'error' }); };
  const stages = new Map(graph.stages.map((stage) => [stage.id, stage])), endings = new Map<string, QuestEnding>(graph.endings.map((ending) => [ending.id, ending]));
  const ids = [...graph.stages, ...graph.endings].map(({ id }) => id);
  if (graph.stages.length > MAX_QUEST_STAGES) add({ code: 'too_many', message: `has ${graph.stages.length} stages; ${MAX_QUEST_STAGES} are allowed` });
  for (const id of new Set(ids.filter((id, index) => ids.indexOf(id) !== index))) add({ code: 'duplicate_id', at: id, message: `the name ${id} is used twice` });
  if (!stages.has(graph.start)) add({ code: 'missing_start', message: `begins at ${graph.start}, which is not a stage` });
  if (!graph.endings.some((ending) => ending.outcome === 'success')) add({ code: 'no_good_ending', message: 'has no ending that is a success' });
  const baseEffects: EffectCheckContext = {
    questId: graph.id,
    requiredQuests: new Set([...(graph.prerequisiteQuestIds ?? []), ...turnedInQuests(graph.offerWhen)]),
    isSuccessEnding: false,
  };
  graph.offerWhen?.forEach((condition) => checkCondition(condition, world, add, {}));
  checkEffects([...graph.onStart ?? [], ...graph.onAbandon ?? []], world, add, {}, baseEffects);

  const talks = [...graph.offer === undefined ? [] : [{ talk: graph.offer, stage: undefined }], ...graph.stages.flatMap((stage) => (stage.talks ?? []).map((talk) => ({ talk, stage })))];
  for (const { talk, stage } of talks) checkTalk(talk, stage, world, add, baseEffects);
  for (const id of new Set(talks.map(({ talk }) => talk.id).filter((id, index, all) => all.indexOf(id) !== index))) add({ code: 'duplicate_id', talk: id, message: `two talks have the name ${id}` });
  if (graph.offer !== undefined && !answersOf(graph.offer).some(({ pulls }) => pulls?.kind === 'accept')) add({ code: 'choice_not_offered', talk: graph.offer.id, message: 'the offer has no answer that takes the quest' });

  const lineIds = new Set<string>(), usedChoices = new Set<string>();
  for (const stage of graph.stages) {
    const at = stage.id, required = stage.goals.filter((goal) => goal.optional !== true);
    if (stage.goals.length > MAX_QUEST_GOALS_PER_STAGE) add({ code: 'too_many', at, message: `has ${stage.goals.length} goals; ${MAX_QUEST_GOALS_PER_STAGE} are allowed` });
    if (stage.lines.length > MAX_QUEST_LINES_PER_STAGE) add({ code: 'too_many', at, message: `has ${stage.lines.length} lines; ${MAX_QUEST_LINES_PER_STAGE} are allowed` });
    if (new Set(stage.goals.map(({ id }) => id)).size !== stage.goals.length) add({ code: 'duplicate_id', at, message: 'has two goals with the same name' });
    if ((stage.talks?.length ?? 0) > MAX_QUEST_TALKS_PER_STAGE) add({ code: 'too_many', at, message: `has ${stage.talks?.length} talks; ${MAX_QUEST_TALKS_PER_STAGE} are allowed` });
    if (stage.need !== undefined && (!Number.isInteger(stage.need) || stage.need < 0 || stage.need > required.length)) add({ code: 'impossible_goal', at, message: `needs ${stage.need} of ${required.length} goals` });
    stage.goals.forEach((goal) => checkGoal(goal, world, add, { at, goal: goal.id }));
    checkEffects([...stage.onEnter ?? [], ...(stage.moments ?? []).flatMap((moment) => moment.effects)], world, add, { at }, baseEffects);
    if (new Set(stage.moments?.map(({ id }) => id)).size !== (stage.moments?.length ?? 0)) add({ code: 'duplicate_id', at, message: 'has two moments with the same name' });
    if (stage.clockTicks !== undefined && (!Number.isSafeInteger(stage.clockTicks) || stage.clockTicks <= 0)) add({ code: 'bad_clock', at, message: 'the clock must run for some time' });
    const timeouts = stage.lines.filter((line) => line.trigger.kind === 'timeout');
    if (stage.clockTicks === undefined && timeouts.length > 0) add({ code: 'bad_clock', at, line: timeouts[0]?.id ?? '', message: 'waits for a clock the stage does not have' });
    if (stage.clockTicks !== undefined && !covers(timeouts)) add({ code: 'bad_clock', at, message: 'the clock can run out with nowhere to go' });
    const after = stage.lines.filter((line) => line.trigger.kind === 'scene'), scene = typeof stage.scene === 'string' ? undefined : stage.scene;
    if (stage.scene === undefined && after.length > 0) add({ code: 'dead_end', at, line: after[0]!.id, message: 'waits for a scene the stage does not have' });
    // A sealed scene was looked at before it was sealed.
    const sceneLeads = scene === undefined ? after.length > 0 : questSceneEnds(scene).every((index) => covers(after.filter(({ trigger }) => trigger.kind === 'scene' && (trigger.ends === undefined || trigger.ends === scene.steps[index]!.ends))));
    if (scene !== undefined) for (const message of questSceneIssues(scene)) add({ code: 'bad_scene', at, message });
    scene?.when?.map(questCondition).forEach((condition) => checkCondition(condition, world, add, { at }));
    if (after.length > 0 && !sceneLeads && !stage.lines.some((line) => falls(stage, line))) add({ code: 'may_stick', at, message: 'the scene can end in a way that leads nowhere' });
    if (stage.lines.length === 0) add({ code: 'dead_end', at, message: 'no line leads on' });
    // A player can always do something only if some way on asks for nothing beyond itself.
    else if (!sceneLeads && !['done', 'handIn', 'timeout', 'choice', 'when'].some((kind) => covers(stage.lines.filter((line) => line.trigger.kind === kind)))) {
      add({ code: 'may_stick', at, severity: 'warning', message: 'every line that leads on has a condition; a player who meets none stays here' });
    }
    const passed: QuestLine[] = [];
    for (const line of stage.lines) {
      const where = { at, line: line.id };
      if (lineIds.has(line.id)) add({ code: 'duplicate_id', ...where, message: `the line name ${line.id} is used twice` });
      lineIds.add(line.id);
      if (!stages.has(line.to) && !endings.has(line.to)) add({ code: 'missing_target', ...where, message: `leads to ${line.to}, which is not there` });
      if (passed.some((earlier) => same(earlier.trigger, line.trigger) && (free(earlier) || same(earlier.conditions, line.conditions)))) add({ code: 'never_tried', ...where, severity: 'warning', message: 'a line above it always comes first' });
      passed.push(line);
      line.conditions?.forEach((condition) => checkCondition(condition, world, add, where));
      const ending = endings.get(line.to), after = stages.get(line.to)?.onEnter ?? ending?.effects ?? [], size = (line.effects?.length ?? 0) + after.length;
      if (size > MAX_QUEST_EFFECTS_PER_STEP) add({ code: 'too_many', ...where, message: `does ${size} things at once; ${MAX_QUEST_EFFECTS_PER_STEP} are allowed` });
      checkEffects(line.effects ?? [], world, add, where, withRequired(baseEffects, line.conditions, ending?.outcome === 'success'));
      if (line.trigger.kind === 'event') {
        if (!Number.isSafeInteger(line.trigger.count) || line.trigger.count <= 0) add({ code: 'impossible_goal', ...where, message: 'must wait for at least one event' });
        if (world.countable?.(line.trigger.counter) === false) add({ code: 'impossible_goal', ...where, severity: 'warning', message: `nothing in the game counts ${line.trigger.counter.statisticKind}` });
      }
      if (line.trigger.kind === 'choice') {
        usedChoices.add(line.trigger.choiceId);
        const pull = `choice ${line.trigger.choiceId}`;
        if (world.offeredChoices?.has(line.trigger.choiceId) === false && !(stage.talks ?? []).flatMap(answersOf).some((answer) => pullOf(answer) === pull)) add({ code: 'choice_not_offered', ...where, message: `waits for the answer ${line.trigger.choiceId}, which no talk offers` });
      }
    }
  }
  for (const choice of world.offeredChoices ?? []) if (!usedChoices.has(choice)) add({ code: 'choice_unknown', message: `a talk offers the answer ${choice}, which no stage waits for` });
  for (const ending of graph.endings) {
    const rewards = [...ending.reward === undefined ? [] : [ending.reward], ...ending.chooseOne?.map(({ reward }) => reward) ?? []];
    checkEffects([...ending.effects ?? [], ...rewards.map((reward) => ({ kind: 'reward', reward } as const))], world, add, { at: ending.id }, { ...baseEffects, isSuccessEnding: ending.outcome === 'success' });
    if (ending.chooseOne !== undefined && (ending.chooseOne.length < 2 || ending.chooseOne.length > 4 || new Set(ending.chooseOne.map(({ id }) => id)).size !== ending.chooseOne.length)) add({ code: 'invalid_reward', at: ending.id, message: 'a choice needs two to four different rewards' });
  }

  const forward = (id: string): string[] => (stages.get(id)?.lines ?? []).map((line) => line.to).filter((to) => stages.has(to) || endings.has(to));
  const reached = reach(stages.has(graph.start) ? [graph.start] : [], forward);
  if (stages.has(graph.start)) for (const id of new Set(ids)) if (!reached.has(id)) add({ code: 'unreachable', at: id, message: 'no line leads here' });
  const leadsHere = new Map<string, string[]>();
  for (const stage of graph.stages) for (const to of forward(stage.id)) leadsHere.set(to, [...leadsHere.get(to) ?? [], stage.id]);
  const canEnd = reach(endings.keys(), (id) => leadsHere.get(id) ?? []);
  for (const stage of graph.stages) if (!canEnd.has(stage.id) && stage.lines.length > 0) add({ code: 'no_way_out', at: stage.id, message: 'no ending can be reached from here' });
  for (const stage of graph.stages) {
    const fall = (id: string): string[] => { const from = stages.get(id); return from === undefined ? [] : from.lines.filter((line) => falls(from, line)).map((line) => line.to); };
    if (reach(fall(stage.id), fall).has(stage.id)) add({ code: 'endless_loop', at: stage.id, message: 'goes round without the player doing anything' });
  }
  return issues;
}

export const questGraphPasses = (issues: readonly QuestIssue[]): boolean => !issues.some((issue) => issue.severity === 'error');

export interface QuestRoad {
  /** Lines in the order they are walked. */
  readonly lines: readonly string[];
  readonly stages: readonly string[];
  /** The ending it reaches, or undefined where it stops. */
  readonly ending?: string;
}
export const MAX_QUEST_ROADS = 500;

/** Every way through the quest, each line walked at most once. For the play-through in Studio. */
export function questRoads(graph: QuestGraph, limit = MAX_QUEST_ROADS): { readonly roads: readonly QuestRoad[]; readonly complete: boolean } {
  const stages = new Map(graph.stages.map((stage) => [stage.id, stage])), endings = new Set(graph.endings.map(({ id }) => id)), roads: QuestRoad[] = [];
  let complete = true;
  const walk = (id: string, lines: readonly string[], seen: readonly string[]): void => {
    if (roads.length >= limit) { complete = false; return; }
    const stage = stages.get(id);
    if (stage === undefined) { roads.push({ lines, stages: seen, ...(endings.has(id) ? { ending: id } : {}) }); return; }
    const open = stage.lines.filter((line) => !lines.includes(line.id));
    if (open.length === 0) roads.push({ lines, stages: [...seen, id] });
    for (const line of open) walk(line.to, [...lines, line.id], [...seen, id]);
  };
  walk(graph.start, [], []);
  return { roads, complete };
}
