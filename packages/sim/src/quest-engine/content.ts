import type {
  QuestConditionContent, QuestContentDefinition, QuestEffectContent, QuestGoalContent, QuestItemAmountContent, QuestLineContent, QuestRewardContent, QuestStageContent, QuestTalkContent,
} from '../content/quest-definition.js';
import { isQuestOwn, QUEST_OWN, questOwnNpcId } from '../content/quest-shown.js';
import type { PlaceArea } from '../content/place-definition.js';
import type { QuestItemRequirement, QuestRewardDefinition } from '../quests.js';
import type { QuestCondition, QuestEffect, QuestGoal, QuestGraph, QuestLine, QuestLineTrigger, QuestStage, QuestTalk } from './model.js';

/** Who a written person is in the world. */
export type QuestPeople = (npcId: string) => bigint;
/** Where a named place is. */
export type QuestPlaces = (placeId: string) => PlaceArea | undefined;
/** A place that is not in the content: nobody can stand there. The check names it, `quest-check.ts`. */
const NOWHERE: PlaceArea = { spaceId: 0xffff, x: 0, y: 0, radiusFixed: 1 };
const kindOf = (item: string): string => item.slice('item:'.length);
const questOf = (quest: string): string => quest.slice('quest:'.length);
const amount = ({ item, count }: QuestItemAmountContent): QuestItemRequirement => ({ itemKind: kindOf(item), count });
const reward = ({ bronze, experience, items, homesteadSizeTier }: QuestRewardContent): QuestRewardDefinition => ({
  bronze: BigInt(bronze), experience: experience.map((entry) => ({ track: entry.skill, amount: BigInt(entry.amount) })), items: items.map(amount),
  ...(homesteadSizeTier === undefined ? {} : { homesteadSizeTier }),
});

export function questCondition(written: QuestConditionContent): QuestCondition {
  if ('allOf' in written) return { allOf: written.allOf.map(questCondition) };
  if ('anyOf' in written) return { anyOf: written.anyOf.map(questCondition) };
  if ('not' in written) return { not: questCondition(written.not) };
  if ('questState' in written) return { questState: { questId: questOf(written.questState.quest), state: written.questState.state } };
  if ('questEnding' in written) return { questEnding: { questId: questOf(written.questEnding.quest), endingId: written.questEnding.ending } };
  if ('wears' in written) return { wears: kindOf(written.wears) };
  if ('hasItem' in written) return { hasItem: amount(written.hasItem) };
  if ('storeHolds' in written) return { storeHolds: { store: written.storeHolds.store, itemKind: kindOf(written.storeHolds.item), atLeast: written.storeHolds.atLeast } };
  if ('skillRank' in written) return { skillRank: { skillId: written.skillRank.skill, atLeast: written.skillRank.atLeast } };
  return written;
}

function effect(written: QuestEffectContent): QuestEffect {
  switch (written.kind) {
    case 'giveItems': case 'takeItems': case 'removeQuestItems': return { kind: written.kind, items: written.items.map(amount) };
    case 'placeSurfaceItem': return { kind: written.kind, goalId: written.goal, surfaceId: BigInt(written.surfaceId), slot: written.slot, itemKind: kindOf(written.item) };
    case 'reward': return { kind: written.kind, reward: reward(written.reward) };
    case 'joinGuild': case 'leaveGuild': case 'finishGuild': return { kind: written.kind, guildId: written.guild };
    case 'setGuildRank': return { kind: written.kind, guildId: written.guild, rank: written.rank };
    case 'learnSpell': return { kind: written.kind, spellId: written.spell };
    case 'learnRecipe': return { kind: written.kind, recipeId: written.recipe };
    case 'learnMixture': return written;
    default: return written;
  }
}

function goal(written: QuestGoalContent, people: QuestPeople, places: QuestPlaces): QuestGoal {
  switch (written.kind) {
    case 'location': { if (!('place' in written)) return written; const { place, ...rest } = written; return { ...rest, ...places(place) ?? NOWHERE }; }
    case 'collect': return { ...written, items: written.items.map(amount) };
    case 'talk': { const { npcs, ...rest } = written; return { ...rest, npcIds: npcs.map(people) }; }
    case 'give': { const { npcs, item, ...rest } = written; return { ...rest, npcIds: npcs.map(people), itemKind: kindOf(item) }; }
    case 'work': { const { thing, steps, ...rest } = written; return { ...rest, npcId: people(thing), steps: steps.map(({ takes, ...step }) => ({ ...step, ...(takes === undefined ? {} : { takes: takes.map(amount) }) })) }; }
    case 'stay': return { ...written, ...places(written.place) ?? NOWHERE };
    case 'condition': return { ...written, when: questCondition(written.when) };
    case 'statistic': {
      const { ownResource, count, ...rest } = written;
      return { ...rest, count: BigInt(count), ...(ownResource === undefined ? {} : { ownResource: {
        resourceId: BigInt(ownResource.resourceId), resourceKind: ownResource.resourceKind, spaceId: ownResource.spaceId,
        tileX: ownResource.tileX, tileY: ownResource.tileY, itemKind: kindOf(ownResource.item),
      } }) };
    }
    default: return written;
  }
}

const trigger = (written: QuestLineContent['trigger']): QuestLineTrigger => (
  written.kind === 'choice' ? { kind: 'choice', choiceId: written.choice, ...(written.needsGoals === undefined ? {} : { needsGoals: written.needsGoals }) } : written
);
const line = ({ id, to, trigger: pulled, conditions, effects }: QuestLineContent): QuestLine => ({
  id, to, trigger: trigger(pulled), ...(conditions === undefined ? {} : { conditions: conditions.map(questCondition) }), ...(effects === undefined ? {} : { effects: effects.map(effect) }),
});
const talk = ({ npc, conditions, pages, ...rest }: QuestTalkContent, people: QuestPeople): QuestTalk => ({
  ...rest, npcId: people(npc), ...(conditions === undefined ? {} : { conditions: conditions.map(questCondition) }),
  pages: pages.map(({ variants, answers = [], ...page }) => ({
    ...page, ...(variants === undefined ? {} : { variants: variants.map(({ conditions: when, body }) => ({ conditions: when.map(questCondition), body })) }),
    answers: answers.map(({ conditions: when, effects, pulls, ...answer }) => ({
      ...answer, ...(when === undefined ? {} : { conditions: when.map(questCondition) }), ...(effects === undefined ? {} : { effects: effects.map(effect) }),
      ...(pulls === undefined ? {} : { pulls: pulls.kind === 'choice' ? { kind: pulls.kind, choiceId: pulls.choice } : pulls }),
    })),
  })),
});
function stage(written: QuestStageContent, quest: QuestContentDefinition, people: QuestPeople, places: QuestPlaces): QuestStage {
  const { goals, onEnter, moments, talks, lines, title = quest.title, text, ...rest } = written, words = text ?? (written.title === undefined ? quest.summary : undefined);
  return {
    ...rest, title, ...(words === undefined ? {} : { text: words }), goals: goals.map((entry) => goal(entry, people, places)),
    ...(onEnter === undefined ? {} : { onEnter: onEnter.map(effect) }), ...(moments === undefined ? {} : { moments: moments.map((moment) => ({ ...moment, effects: moment.effects.map(effect) })) }),
    ...(talks === undefined ? {} : { talks: talks.map((entry) => talk(entry, people)) }), lines: lines.map(line),
  };
}

/** Reads a quest as it is written in the content. */
export function questGraphFromContent(quest: QuestContentDefinition, everybody: QuestPeople, places: QuestPlaces = () => undefined): QuestGraph {
  const people: QuestPeople = (id) => isQuestOwn(id) ? questOwnNpcId(questOf(quest.id), id.slice(QUEST_OWN.length)) : everybody(id);
  return {
    id: questOf(quest.id), title: quest.title, summary: quest.summary, giverNpcId: people(quest.giver),
    ...(quest.prerequisites === undefined ? {} : { prerequisiteQuestIds: quest.prerequisites.map(questOf) }),
    ...(quest.offerWhen === undefined ? {} : { offerWhen: quest.offerWhen.map(questCondition) }), ...(quest.offer === undefined ? {} : { offer: talk(quest.offer, people) }), ...(quest.repeat === undefined ? {} : { repeat: quest.repeat }),
    start: quest.start, ...(quest.onStart === undefined ? {} : { onStart: quest.onStart.map(effect) }), ...(quest.onAbandon === undefined ? {} : { onAbandon: quest.onAbandon.map(effect) }),
    stages: quest.stages.map((entry) => stage(entry, quest, people, places)),
    endings: quest.endings.map(({ title = quest.title, reward: pays, chooseOne, effects, ...rest }) => ({
      ...rest, title, ...(pays === undefined ? {} : { reward: reward(pays) }),
      ...(chooseOne === undefined ? {} : { chooseOne: chooseOne.map((option) => ({ ...option, reward: reward(option.reward) })) }), ...(effects === undefined ? {} : { effects: effects.map(effect) }),
    })),
  };
}
