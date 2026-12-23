import type { DialogueChoiceContentDefinition, DialogueContentDefinition, DialogueNodeContentDefinition, NpcContentDefinition, QuestContentDefinition } from '@orchard/sim';
import { ContentSession, freshWord, without } from './content-session.js';

type Talk = DialogueContentDefinition; type Letter = DialogueNodeContentDefinition; type Answer = DialogueChoiceContentDefinition;
export type TalkQuest = NonNullable<Answer['quest']>; export type TalkQuestState = TalkQuest['requires'];

/** Work on people and on what they say. */
export class TalkSession extends ContentSession {
  /** Everybody who says something, by name. */
  people(): readonly NpcContentDefinition[] { return this.all().list.filter((entry): entry is NpcContentDefinition => entry.kind === 'npc' && entry.retired !== true && entry.dialogue !== undefined && this.talk(entry.dialogue) !== null).sort((a, b) => a.displayName.localeCompare(b.displayName)); }
  person(id: string): NpcContentDefinition | null { const found = this.definitions.get(id); return found?.kind === 'npc' ? found : null; }
  talk(id: string | undefined): Talk | null { const found = id === undefined ? undefined : this.definitions.get(id); return found?.kind === 'dialogue' ? found : null; }
  quest(id: string): QuestContentDefinition | null { const found = this.definitions.get(id); return found?.kind === 'quest' ? found : null; }
  /** The quests this person gives, and every other one the talk speaks of. */
  questsOf(person: NpcContentDefinition, talk: Talk): readonly QuestContentDefinition[] { return [...new Set([...person.questGiver, ...talk.nodes.flatMap(({ choices }) => choices.flatMap(({ quest }) => quest?.quest ?? []))])].flatMap(id => this.quest(id) ?? []); }
}

// ---------- changing a talk; each gives a new one ----------
export const letterOf = (talk: Talk, id: string | null): Letter | null => talk.nodes.find(node => node.id === id) ?? null;
/** A letter by its first words. */
export const letterName = (letter: Letter): string => { const words = letter.body.trim().split(/\s+/u); let name = ''; for (const word of words) { if (`${name} ${word}`.length > 34) return `${name.trim()}…`; name += ` ${word}`; } return name.trim() || 'Nothing written yet'; };
export const withLetter = (talk: Talk, id: string, next: Partial<Letter>): Talk => ({ ...talk, nodes: talk.nodes.map(node => node.id === id ? { ...node, ...next } : node) });
/** Whether the shop opens beside this letter. The window for it belongs to it. */
export function withShopLetter(talk: Talk, id: string, opens: boolean): Talk {
  return { ...talk, nodes: talk.nodes.map(node => { if (node.id !== id) return node; const rest = without(node, 'frameId') as unknown as Letter; return opens ? { ...rest, mode: 'shop', frameId: 'frame:shop' } : { ...rest, mode: 'dialogue' }; }) };
}
export function newLetter(talk: Talk, speaker: string, body: string, stem = 'letter'): { readonly talk: Talk; readonly id: string } {
  const id = freshWord(stem, word => talk.nodes.some(node => node.id === word)); return { id, talk: { ...talk, nodes: [...talk.nodes, { id, speaker, body, mode: 'dialogue', choices: [] }] } };
}
/** Takes a letter away. Answers that led to it end the talk. The first letter stays. */
export const withoutLetter = (talk: Talk, id: string): Talk => id === talk.initialNodeId ? talk : { ...talk, nodes: talk.nodes.filter(node => node.id !== id).map(node => ({ ...node, choices: node.choices.map(choice => choice.nextNodeId === id ? { ...choice, nextNodeId: null } : choice) })) };
export const leadsTo = (talk: Talk, id: string): number => talk.nodes.reduce((sum, { choices }) => sum + choices.filter(({ nextNodeId }) => nextNodeId === id).length, 0);
export function newAnswer(talk: Talk, letter: string, label: string, facts: Partial<Answer> = {}): { readonly talk: Talk; readonly id: string } {
  const old = letterOf(talk, letter)!, id = freshWord(label, word => old.choices.some(choice => choice.id === word)), made: Answer = { nextNodeId: null, ...facts, id, label };
  // The answer that ends the talk stays the last one.
  const last = old.choices.at(-1), at = made.nextNodeId !== null && last?.nextNodeId === null && !last.quest ? old.choices.length - 1 : old.choices.length;
  return { id, talk: withLetter(talk, letter, { choices: [...old.choices.slice(0, at), made, ...old.choices.slice(at)] }) };
}
/** An answer with other facts. A fact that is undefined goes. */
export function withAnswer(talk: Talk, letter: string, id: string, next: { readonly [K in keyof Answer]?: Answer[K] | undefined }): Talk {
  const old = letterOf(talk, letter)!; return withLetter(talk, letter, { choices: old.choices.map(choice => choice.id === id ? Object.fromEntries(Object.entries({ ...choice, ...next }).filter(([, value]) => value !== undefined)) as unknown as Answer : choice) });
}
export function withoutAnswer(talk: Talk, letter: string, id: string): Talk { return withLetter(talk, letter, { choices: letterOf(talk, letter)!.choices.filter(choice => choice.id !== id) }); }
export function movedAnswer(talk: Talk, letter: string, id: string, by: -1 | 1): Talk {
  const all = [...letterOf(talk, letter)!.choices], at = all.findIndex(choice => choice.id === id), to = at + by; if (at < 0 || to < 0 || to >= all.length) return talk;
  [all[at], all[to]] = [all[to]!, all[at]!]; return withLetter(talk, letter, { choices: all });
}
/** When an answer about a quest shows. What it does and the sign beside it follow from that. */
export function questAnswer(quest: TalkQuest['quest'], requires: TalkQuestState, acts: boolean, sign: boolean): Pick<Answer, 'quest'> & { readonly questMarker: Answer['questMarker'] | undefined } {
  const action = !acts ? undefined : requires === 'available' ? 'accept' as const : requires === 'complete' ? 'turn_in' as const : undefined;
  return { quest: { quest, requires, ...(action ? { action } : {}) }, questMarker: !sign ? undefined : requires === 'available' ? 'offer' : requires === 'complete' ? 'complete' : undefined };
}

/** Writes a quest into a talk the way every quest stands in one: asked for, taken, reminded of and handed in. The words are a beginning. */
export function withQuest(talk: Talk, quest: QuestContentDefinition, speaker: string): Talk {
  const stem = quest.id.replace(/^quest:/u, ''); let next = talk; const letter = (part: string, body: string): string => { const made = newLetter(next, speaker, body, `${stem}_${part}`); next = made.talk; return made.id; }, answer = (from: string, label: string, facts: Partial<Answer>) => { next = newAnswer(next, from, label, facts).talk; };
  const start = talk.initialNodeId, asks = letter('request', quest.summary), taken = letter('accepted', 'Thank you. Come back when it is done.'), reminds = letter('reminder', quest.summary), thanks = letter('rewarded', 'You did it. Thank you!');
  answer(asks, 'I will do it.', { nextNodeId: taken, tone: 'accept', ...questAnswer(quest.id, 'available', true, false) as Partial<Answer> }); answer(asks, 'Not just now.', { nextNodeId: start, tone: 'decline' });
  for (const id of [taken, reminds, thanks]) { answer(id, 'Something else.', { nextNodeId: start }); answer(id, 'Goodbye.', {}); }
  answer(start, `${quest.title}: it is done.`, { nextNodeId: thanks, ...questAnswer(quest.id, 'complete', true, true) as Partial<Answer> }); answer(start, `${quest.title}: do you need help?`, { nextNodeId: asks, ...questAnswer(quest.id, 'available', false, true) as Partial<Answer> }); answer(start, `${quest.title}: tell me again.`, { nextNodeId: reminds, ...questAnswer(quest.id, 'active', false, false) as Partial<Answer> });
  // A mark that is undefined is a mark that is not there.
  return { ...next, nodes: next.nodes.map(node => ({ ...node, choices: node.choices.map(choice => Object.fromEntries(Object.entries(choice).filter(([, value]) => value !== undefined)) as unknown as Answer) })) };
}

// ---------- looking at a talk ----------
/** Every letter in the order one comes to it, and how many answers lie before it. Letters that nothing leads to stand at the end without a number. */
export function talkTree(talk: Talk): readonly { readonly letter: Letter; readonly deep: number | null }[] {
  const seen = new Set<string>(), all: { letter: Letter; deep: number | null }[] = [], walk = (id: string, deep: number): void => { const letter = letterOf(talk, id); if (!letter || seen.has(id)) return; seen.add(id); all.push({ letter, deep }); for (const { nextNodeId } of letter.choices) if (nextNodeId !== null) walk(nextNodeId, deep + 1); };
  walk(talk.initialNodeId, 0); return [...all, ...talk.nodes.filter(({ id }) => !seen.has(id)).map(letter => ({ letter, deep: null }))];
}
/** What a quest finds in a talk. */
export const questInTalk = (talk: Talk, quest: string): { readonly begins: boolean; readonly ends: boolean } => { const all = talk.nodes.flatMap(({ choices }) => choices.flatMap(choice => choice.quest?.quest === quest ? choice.quest.action ?? [] : [])); return { begins: all.includes('accept'), ends: all.includes('turn_in') }; };
export interface TalkFault { readonly letter: string | null; readonly words: string }
/** What a player would stumble over. The world takes a talk with these; they are said, not forbidden. */
export function talkFaults(talk: Talk, person: NpcContentDefinition, quests: readonly QuestContentDefinition[]): readonly TalkFault[] {
  const faults: TalkFault[] = [];
  for (const { letter, deep } of talkTree(talk)) {
    const name = letterName(letter); if (deep === null) faults.push({ letter: letter.id, words: `Nothing leads to "${name}"` }); if (letter.body.trim() === '') faults.push({ letter: letter.id, words: 'A letter has no words' });
    if (letter.choices.some(({ label }) => label.trim() === '')) faults.push({ letter: letter.id, words: `An answer without words at "${name}"` });
    const said = letter.choices.map(({ label, quest }) => `${label} ${quest?.quest ?? ''} ${quest?.requires ?? ''}`); if (new Set(said).size < said.length) faults.push({ letter: letter.id, words: `The same answer twice at "${name}"` });
  }
  if (talk.shop !== person.shop) faults.push({ letter: null, words: person.shop === undefined ? 'The talk names a shop, but this person has none' : 'The talk opens another shop than the one this person has' });
  if (person.shop !== undefined && !talk.nodes.some(({ mode }) => mode === 'shop')) faults.push({ letter: null, words: 'This person has a shop that no letter opens' });
  for (const quest of quests) { const { begins, ends } = questInTalk(talk, quest.id); if (person.questGiver.includes(quest.id) && !begins && !ends) faults.push({ letter: null, words: `"${quest.title}" is not in the talk` }); }
  return faults;
}

// ---------- trying it out ----------
export interface TalkTry { readonly letter: string | null; readonly quests: Readonly<Record<string, TalkQuestState>>; readonly heard: readonly string[] }
export const tryTalk = (talk: Talk, quests: TalkTry['quests'] = {}): TalkTry => ({ letter: talk.initialNodeId, quests, heard: [talk.initialNodeId] });
/** The answers a player would see: those about a quest only while the quest stands that way. */
export const answersNow = (talk: Talk, now: TalkTry): readonly Answer[] => letterOf(talk, now.letter)?.choices.filter(({ quest }) => !quest || (now.quests[quest.quest] ?? 'available') === quest.requires) ?? [];
export function answerWith(talk: Talk, now: TalkTry, id: string): TalkTry {
  const choice = answersNow(talk, now).find(entry => entry.id === id); if (!choice) return now;
  const quests = choice.quest?.action ? { ...now.quests, [choice.quest.quest]: choice.quest.action === 'accept' ? 'active' as const : 'turned_in' as const } : now.quests;
  return { letter: choice.nextNodeId, quests, heard: choice.nextNodeId === null ? now.heard : [...new Set([...now.heard, choice.nextNodeId])] };
}
