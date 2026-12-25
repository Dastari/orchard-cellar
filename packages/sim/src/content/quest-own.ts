import { questContentGoals, questContentTalks, type QuestContentDefinition } from './quest-definition.js';
import { isQuestFigure, isQuestOwn, QUEST_OWN, type QuestShown, type QuestShownFigure, type QuestShownPerson } from './quest-shown.js';

/** Speaking to a stand-in is speaking to the one they stand in for. */
const standsIn = (entry: QuestShownFigure): entry is QuestShownPerson & { readonly standsFor: `npc:${string}` } => entry.kind === 'person' && entry.standsFor !== undefined;
export interface QuestOwnIssue { readonly message: string; readonly path: string }
/**
 * What is wrong with the people and things of a quest's own, as far as the quest itself tells. It needs the open list.
 * A sealed list was looked at before it was sealed: a quest with one of these is never sealed.
 */
export function questOwnIssues(quest: QuestContentDefinition): readonly QuestOwnIssue[] {
  const issues: QuestOwnIssue[] = [], add = (message: string, path: string) => { issues.push({ message, path }); };
  const lists = new Map<string, readonly QuestShown[]>();
  let sealed = false;
  quest.stages.forEach(({ id, shows }, s) => {
    if (shows === undefined) return;
    if (typeof shows === 'string') { sealed = true; return; }
    lists.set(id, shows);
    shows.forEach((entry, index) => {
      if (shows.findIndex((other) => other.id === entry.id) !== index) add(`${entry.id} stands twice in the same stage`, `stages[${s}].shows[${index}].id`);
      if (entry.kind === 'person' && entry.follows === true && entry.standsFor !== undefined) add(`${entry.name} cannot walk along and do somebody's work`, `stages[${s}].shows[${index}].follows`);
      if (entry.kind === 'person' && entry.follows === true && entry.until === 'ever') add(`${entry.name} cannot walk along when the quest is over`, `stages[${s}].shows[${index}].until`);
    });
  });
  const lasting = [...lists.values()].flat().filter(isQuestFigure).filter(({ until }) => until !== undefined);
  /** Who is meant in a stage: somebody of the stage itself, or somebody of another who stays. */
  const meant = (ref: string, stage: string): QuestShownFigure | undefined => {
    const id = ref.slice(QUEST_OWN.length), here = (entry: QuestShownFigure) => entry.id === id;
    return lists.get(stage)?.filter(isQuestFigure).find(here) ?? lasting.find(here);
  };
  for (const { talk, path, stage } of questContentTalks(quest)) {
    if (!isQuestOwn(talk.npc)) continue;
    if (stage === undefined) add('only somebody whom everybody sees can offer a quest', `${path}.npc`);
    else if (!sealed) {
      const entry = meant(talk.npc, stage);
      if (entry === undefined) add(`nobody called ${talk.npc} is shown in this stage`, `${path}.npc`);
      else if (standsIn(entry)) add(`${entry.name} stands in for somebody: write this talk for ${entry.standsFor}`, `${path}.npc`);
    }
  }
  if (sealed) return issues;
  for (const { goal, path } of questContentGoals(quest)) {
    if (goal.kind === 'work') {
      const entry = meant(goal.thing, quest.stages.find(({ goals }) => goals.includes(goal))!.id);
      if (entry === undefined) add(`nothing called ${goal.thing} is shown in this stage`, `${path}.thing`);
      else if (entry.kind !== 'thing') add(`${entry.name} is a person, and nobody works on people`, `${path}.thing`);
      continue;
    }
    if (goal.kind !== 'talk' && goal.kind !== 'give') continue;
    const stage = quest.stages.find(({ goals }) => goals.includes(goal))!.id;
    goal.npcs.forEach((npc, index) => {
      if (!isQuestOwn(npc)) return;
      const entry = meant(npc, stage), at = `${path}.npcs[${index}]`;
      if (entry === undefined) add(`nobody called ${npc} is shown in this stage`, at);
      else if (standsIn(entry)) add(`${entry.name} stands in for somebody: ask for ${entry.standsFor}`, at);
      else if (goal.kind === 'give' && (entry.kind !== 'person' || entry.greeting === undefined)) add(`${entry.name} needs a greeting, so that something can be given to them`, at);
    });
  }
  return issues;
}
