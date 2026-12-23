import type { ContentRegistry, DialogueContentDefinition, NpcContentDefinition } from '@orchard/sim';
import type { QuestContentDefinition } from '@orchard/sim/quest-engine';
import { answersOf, silentLines } from './own-talk.js';

/** Letters about a quest that stand in the talk of a person: those who offer it, remind of it and thank for it. The first ten quests are written this way; others have a talk of their own (`own-talk.ts`). */
export type LetterMoment = 'asks' | 'accepted' | 'reminds' | 'thanks';
export interface QuestLetter { readonly moment: LetterMoment; readonly npc: NpcContentDefinition; readonly dialogue: DialogueContentDefinition; readonly node: DialogueContentDefinition['nodes'][number]; /** What a player says to get here: the answer, and the letter it stands in. */ readonly from: readonly { readonly node: string; readonly choice: string; readonly label: string }[] }
const ORDER: readonly LetterMoment[] = ['asks', 'accepted', 'reminds', 'thanks'];
type Registry = Pick<ContentRegistry, 'npcs' | 'dialogues'>;
type Choice = DialogueContentDefinition['nodes'][number]['choices'][number];

export function questLetters(registry: Registry, quest: string): readonly QuestLetter[] {
  const letters: QuestLetter[] = [], seen = new Set<string>();
  for (const npc of registry.npcs.values()) {
    const dialogue = npc.dialogue ? registry.dialogues.get(npc.dialogue) : undefined; if (!dialogue || seen.has(dialogue.id)) continue; seen.add(dialogue.id);
    const found = new Map<string, { moment: LetterMoment; from: { node: string; choice: string; label: string }[] }>();
    const reach = (moment: LetterMoment, node: string, choice: Choice): void => { if (choice.nextNodeId === null) return; const known = found.get(choice.nextNodeId) ?? { moment, from: [] }; known.from.push({ node, choice: choice.id, label: choice.label }); found.set(choice.nextNodeId, known); };
    for (const node of dialogue.nodes) for (const choice of node.choices) if (choice.quest?.quest === quest) reach(choice.quest.action === 'accept' ? 'accepted' : choice.quest.action === 'turn_in' ? 'thanks' : choice.quest.requires === 'available' ? 'asks' : 'reminds', node.id, choice);
    // A letter that asks the same thing in other words is reached by an answer that names no quest.
    for (const node of dialogue.nodes) if (!found.has(node.id) && node.id !== dialogue.initialNodeId && node.choices.some(choice => choice.quest?.quest === quest && choice.quest.action === 'accept')) { found.set(node.id, { moment: 'asks', from: dialogue.nodes.flatMap(other => other.choices.filter(choice => choice.nextNodeId === node.id).map(choice => ({ node: other.id, choice: choice.id, label: choice.label }))) }); }
    for (const [id, { moment, from }] of found) { const node = dialogue.nodes.find(entry => entry.id === id); if (node) letters.push({ moment, npc, dialogue, node, from }); }
  }
  return letters.sort((a, b) => ORDER.indexOf(a.moment) - ORDER.indexOf(b.moment));
}
export const changeLetter = (dialogue: DialogueContentDefinition, node: string, body: string): DialogueContentDefinition => ({ ...dialogue, nodes: dialogue.nodes.map(entry => entry.id === node ? { ...entry, body } : entry) });
export const changeAnswer = (dialogue: DialogueContentDefinition, node: string, choice: string, label: string): DialogueContentDefinition => ({ ...dialogue, nodes: dialogue.nodes.map(entry => entry.id === node ? { ...entry, choices: entry.choices.map(one => one.id === choice ? { ...one, label } : one) } : entry) });

/** What somebody must say, in the quest's own talk or in theirs, or the quest can never be taken or handed in. */
export function talkGaps(registry: Registry, quest: QuestContentDefinition): readonly ('accept' | 'turn_in')[] {
  const actions = new Set([...registry.npcs.values()].flatMap(npc => (npc.dialogue ? registry.dialogues.get(npc.dialogue)?.nodes ?? [] : []).flatMap(node => node.choices.filter(choice => choice.quest?.quest === quest.id).map(choice => choice.quest!.action))));
  if (quest.offer && answersOf(quest.offer).some(({ pulls }) => pulls?.kind === 'accept')) actions.add('accept');
  return (['accept', 'turn_in'] as const).filter(action => !actions.has(action) && (action === 'accept' || quest.stages.some(stage => silentLines(stage).some(({ trigger }) => trigger.kind === 'handIn'))));
}

/** Takes the letters of a quest out of a talk, and nothing else. */
export function removeTalk(dialogue: DialogueContentDefinition, quest: string): DialogueContentDefinition {
  const reached = (nodes: DialogueContentDefinition['nodes']): ReadonlySet<string> => { const seen = new Set([dialogue.initialNodeId]), open = [dialogue.initialNodeId]; for (let id = open.pop(); id !== undefined; id = open.pop()) for (const { nextNodeId } of nodes.find(node => node.id === id)?.choices ?? []) if (nextNodeId !== null && !seen.has(nextNodeId)) { seen.add(nextNodeId); open.push(nextNodeId); } return seen; };
  const nodes = dialogue.nodes.map(node => ({ ...node, choices: node.choices.filter(choice => choice.quest?.quest !== quest) })), before = reached(dialogue.nodes), after = reached(nodes);
  return { ...dialogue, nodes: nodes.filter(({ id }) => after.has(id) || !before.has(id)) };
}
