import { questContentTalks, QUEST_TALK_MENU, type QuestContentDefinition, type QuestLineContent, type QuestStageContent, type QuestTalkAnswerContent, type QuestTalkContent, type QuestTalkPageContent } from '@orchard/sim/quest-engine';
import { changeLine, changeQuest, changeStage, freeName, joinStages, tidy } from './edit.js';
import { stageTitle } from './words.js';

/** The talk that is written in the quest itself: its offer, and what people say in each stage. Nobody's own talk is changed for it. */
type Quest = QuestContentDefinition;
type Rewrite<T> = (was: T) => T;
export interface OwnTalk { readonly talk: QuestTalkContent; /** Absent for the offer. */ readonly stage?: string }
export interface TalkAnswerPlace { readonly talk: string; readonly page: string; readonly answer: string }
export const ownTalks = (quest: Quest): readonly OwnTalk[] => questContentTalks(quest);
export const ownTalk = (quest: Quest, id: string): OwnTalk | undefined => ownTalks(quest).find(({ talk }) => talk.id === id);
export const answersOf = (talk: QuestTalkContent): readonly QuestTalkAnswerContent[] => talk.pages.flatMap(({ answers = [] }) => answers);

/** `null` takes it away. */
export function changeTalk(quest: Quest, id: string, make: Rewrite<QuestTalkContent> | null): Quest {
  if (quest.offer?.id === id) return tidy({ ...quest, offer: make === null ? undefined as never : tidy(make(quest.offer)) });
  return { ...quest, stages: quest.stages.map(stage => !stage.talks?.some(talk => talk.id === id) ? stage : tidyStage({ ...stage, talks: stage.talks.flatMap(talk => talk.id !== id ? [talk] : make === null ? [] : [tidy(make(talk))]) })) };
}
/** A stage keeps its empty goals and ways, and loses an empty list of talks. */
const tidyStage = (stage: QuestStageContent): QuestStageContent => { const { talks, ...rest } = stage; return talks?.length ? { ...rest, talks } : rest; };
export const changePage = (quest: Quest, talk: string, page: string, make: Rewrite<QuestTalkPageContent>): Quest => changeTalk(quest, talk, was => ({ ...was, pages: was.pages.map(entry => entry.id === page ? tidy(make(entry)) : entry) }));
export const changeAnswerOf = (quest: Quest, { talk, page, answer }: TalkAnswerPlace, make: Rewrite<QuestTalkAnswerContent>): Quest => changePage(quest, talk, page, was => ({ ...was, answers: (was.answers ?? []).map(entry => entry.id === answer ? tidy(make(entry)) : entry) }));

function free(used: readonly string[], wish: string): string { const base = wish.toLowerCase().replace(/[^a-z0-9]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 28).replace(/_+$/u, '') || 'part'; for (let next = 1; ; next += 1) { const id = next === 1 ? base : `${base}_${next}`; if (!used.includes(id) && id !== QUEST_TALK_MENU) return id; } }
export function addTalk(quest: Quest, stage: string, npc: QuestTalkContent['npc'], facts: Partial<QuestTalkContent> = {}): { readonly quest: Quest; readonly id: string } {
  const id = freeName(quest, `${stage}_${npc.slice('npc:'.length)}`), talk: QuestTalkContent = { pages: [{ id: 'first', body: 'What do they say?' }], ...facts, id, npc };
  return { id, quest: changeStage(quest, stage, was => ({ ...was, talks: [...was.talks ?? [], talk] })) };
}
/** A letter that this answer leads to. */
export function addPage(quest: Quest, place: TalkAnswerPlace): { readonly quest: Quest; readonly id: string } {
  const talk = ownTalk(quest, place.talk)!.talk, id = free(talk.pages.map(page => page.id), answersOf(talk).find(({ id: answer }) => answer === place.answer)?.label ?? 'letter');
  return { id, quest: changeAnswerOf(changeTalk(quest, place.talk, was => ({ ...was, pages: [...was.pages, { id, body: 'What do they say then?' }] })), place, was => ({ ...was, to: id })) };
}
/** Answers that led to it end the talk. The first letter goes only with the whole talk. */
export const removePage = (quest: Quest, talk: string, page: string): Quest => changeTalk(quest, talk, was => was.pages[0]!.id === page ? was : { ...was, pages: was.pages.filter(({ id }) => id !== page).map(entry => entry.answers === undefined ? entry : { ...entry, answers: entry.answers.map(answer => answer.to === page ? tidy({ ...answer, to: undefined as never }) : answer) }) });
export function addAnswer(quest: Quest, talk: string, page: string, label: string): { readonly quest: Quest; readonly id: string } {
  const old = ownTalk(quest, talk)!.talk.pages.find(({ id }) => id === page)?.answers ?? [], id = free(old.map(answer => answer.id), label);
  return { id, quest: changePage(quest, talk, page, was => ({ ...was, answers: [...was.answers ?? [], { id, label }] })) };
}
export const removeAnswer = (quest: Quest, { talk, page, answer }: TalkAnswerPlace): Quest => changePage(quest, talk, page, was => ({ ...was, answers: was.answers?.filter(({ id }) => id !== answer) ?? [] }));

/** The line an answer takes. */
export const lineOfAnswer = (stage: QuestStageContent | undefined, { pulls }: QuestTalkAnswerContent): QuestLineContent | undefined => stage?.lines.find(({ trigger }) => pulls?.kind === 'choice' ? trigger.kind === 'choice' && trigger.choice === pulls.choice : trigger.kind === pulls?.kind);
/** Lets an answer take a way of its stage. A way that opened by itself waits for the answer from now on, and still asks for the goals. */
export function pullLine(quest: Quest, place: TalkAnswerPlace, line: string | null): Quest {
  const stage = quest.stages.find(({ id }) => id === ownTalk(quest, place.talk)?.stage), way = stage?.lines.find(({ id }) => id === line);
  if (line === null || !stage || !way) return changeAnswerOf(quest, place, was => tidy({ ...was, pulls: undefined as never }));
  if (way.trigger.kind === 'handIn') return changeAnswerOf(quest, place, was => ({ ...was, pulls: { kind: 'handIn' } }));
  const choice = way.trigger.kind === 'choice' ? way.trigger.choice : way.id, made = way.trigger.kind === 'choice' ? quest : changeLine(quest, way.id, was => ({ ...was, trigger: { kind: 'choice', choice, ...(was.trigger.kind === 'done' && stage.goals.length > 0 ? { needsGoals: true } : {}) } }));
  return changeAnswerOf(made, place, was => ({ ...was, pulls: { kind: 'choice', choice } }));
}

/** What makes a way be taken. An answer that took it keeps its words and does no more, unless it can still take it. */
export function changeWhen(quest: Quest, line: string, kind: 'done' | 'handIn' | 'choice'): Quest {
  const stage = quest.stages.find(({ lines }) => lines.some(({ id }) => id === line)), was = stage?.lines.find(({ id }) => id === line); if (!stage || !was || was.trigger.kind === kind) return quest;
  const next = changeLine(quest, line, old => ({ ...old, trigger: kind === 'choice' ? { kind, choice: line, ...(stage.goals.length ? { needsGoals: true } : {}) } : { kind } })), now = next.stages.find(({ id }) => id === stage.id)!;
  const pulls = (answer: QuestTalkAnswerContent) => lineOfAnswer({ ...stage, lines: [was] }, answer) !== undefined && lineOfAnswer(now, answer) === undefined;
  return changeStage(next, stage.id, old => ({ ...old, ...(old.talks ? { talks: old.talks.map(talk => ({ ...talk, pages: talk.pages.map(page => page.answers ? { ...page, answers: page.answers.map(answer => pulls(answer) ? tidy({ ...answer, pulls: kind === 'done' ? undefined as never : kind === 'handIn' ? { kind } : { kind, choice: line } }) : answer) } : page) })) } : {}) }));
}
/** One more way out of a stage, and the player says which. Ways that opened by themselves wait for an answer too, or they would be taken before anybody is asked. */
export function joinByWord(quest: Quest, from: string, to: string): { readonly quest: Quest; readonly line: string; readonly talk?: string } | null {
  const made = joinStages(quest, from, to, { bronzeAtLeast: 1 }), stage = made?.quest.stages.find(({ id }) => id === from); if (!made || !stage) return null;
  let next = changeLine(made.quest, made.line, was => ({ ...was, conditions: [] })); for (const { id, trigger } of stage.lines) if (id === made.line || trigger.kind === 'done') next = changeWhen(next, id, 'choice');
  const before = new Set(ownTalks(next).map(({ talk }) => talk.id)), written = writeOwnTalk(next, { offer: false, handIn: false }), talk = ownTalks(written).filter(entry => entry.stage === from && !before.has(entry.talk.id)).at(-1)?.talk.id;
  return { quest: written, line: made.line, ...(talk === undefined ? {} : { talk }) };
}
/** Whoever asks now also says the offer. */
export const changeGiver = (quest: Quest, giver: Quest['giver']): Quest => { const next = changeQuest(quest, { giver }); return next.offer?.npc === quest.giver ? { ...next, offer: { ...next.offer, npc: giver } } : next; };

/** Ways that wait for somebody to say something, and nobody does. */
export const silentLines = (stage: QuestStageContent): readonly QuestLineContent[] => { const said = (stage.talks ?? []).flatMap(answersOf); return stage.lines.filter(({ trigger }) => trigger.kind === 'handIn' || trigger.kind === 'choice').filter(line => !said.some(answer => lineOfAnswer({ ...stage, lines: [line] }, answer))); };
/** Writes the letters that a quest still needs: the offer, and one for each way that waits for an answer. The words are a beginning. */
export function writeOwnTalk(quest: Quest, needs: { readonly offer: boolean; readonly handIn: boolean }): Quest {
  let next = quest;
  if (needs.offer) next = { ...next, offer: { id: freeName(next, 'offer'), npc: quest.giver, pages: [
    { id: 'request', body: quest.summary, answers: [{ id: 'yes', label: 'I would like to do that.', to: 'accepted', tone: 'accept', pulls: { kind: 'accept' } }, { id: 'no', label: 'Not now.', to: QUEST_TALK_MENU, tone: 'decline' }] },
    { id: 'accepted', body: 'Good. Come back to me when it is done.' }] } };
  for (const stage of quest.stages) {
    const silent = silentLines(stage).filter(({ trigger }) => trigger.kind === 'choice' || needs.handIn); if (silent.length === 0) continue;
    const waits = stage.goals.length > 0 && silent.every(({ trigger }) => trigger.kind === 'handIn' || trigger.kind === 'choice' && trigger.needsGoals === true), hands = silent.some(({ trigger }) => trigger.kind === 'handIn');
    if (waits) next = addTalk(next, stage.id, quest.giver, { goals: 'open', pages: [{ id: 'first', body: stage.text ?? quest.summary }] }).quest;
    next = addTalk(next, stage.id, quest.giver, { ...(waits ? { goals: 'done' } : {}), pages: [
      { id: 'first', body: hands ? 'Is it done?' : 'What do you say?', answers: silent.filter(({ trigger }, index) => trigger.kind === 'choice' || silent.findIndex(other => other.trigger.kind === 'handIn') === index).map(({ id, trigger, to }): QuestTalkAnswerContent => trigger.kind === 'choice' ? { id, label: `${stageTitle(quest, to)}.`, to: 'thanks', pulls: { kind: 'choice', choice: trigger.choice } } : { id: 'hand_in', label: 'Yes, it is done.', to: 'thanks', pulls: { kind: 'handIn' } }) },
      { id: 'thanks', body: 'Thank you.' }] }).quest;
  }
  return next;
}
