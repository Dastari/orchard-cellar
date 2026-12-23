import type { ContentRegistry, DialogueContentDefinition, NpcContentDefinition } from '@orchard/sim';
import type { QuestContentDefinition } from '@orchard/sim/quest-engine';

/** The talk that belongs to a quest: letters of the people who offer it, remind of it and thank for it. They live in the talk of each person. */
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

/** What the talk must offer, or the quest can never be taken or handed in. */
export function talkGaps(registry: Registry, quest: QuestContentDefinition): readonly ('accept' | 'turn_in')[] {
  const actions = new Set([...registry.npcs.values()].flatMap(npc => (npc.dialogue ? registry.dialogues.get(npc.dialogue)?.nodes ?? [] : []).flatMap(node => node.choices.filter(choice => choice.quest?.quest === quest.id).map(choice => choice.quest!.action))));
  return (['accept', 'turn_in'] as const).filter(action => !actions.has(action) && (action === 'accept' || quest.stages.some(stage => stage.lines.some(line => line.trigger.kind === 'handIn'))));
}

/** Writes the four letters of a quest into the talk of the person who asks. Null when this person has no talk to write in. */
export function writeTalk(registry: Registry, quest: QuestContentDefinition): { readonly dialogue: DialogueContentDefinition; readonly npc: NpcContentDefinition } | null {
  const npc = registry.npcs.get(quest.giver), dialogue = npc?.dialogue ? registry.dialogues.get(npc.dialogue) : undefined; if (!npc || !dialogue) return null;
  const base = quest.id.slice('quest:'.length), ids = { request: `${base}_request`, accepted: `${base}_accepted`, reminder: `${base}_reminder`, rewarded: `${base}_rewarded` }, first = dialogue.nodes.find(({ id }) => id === dialogue.initialNodeId)!, missing = new Set(talkGaps(registry, quest));
  if (missing.size === 0) return { dialogue, npc };
  const asked = { quest: quest.id }, back: Choice = { id: 'back', label: 'Let us talk about something else.', nextNodeId: first.id }, bye: Choice = { id: 'goodbye', label: 'Goodbye.', nextNodeId: null };
  const have = new Set(dialogue.nodes.map(({ id }) => id)), letter = (id: string, body: string, choices: readonly Choice[]) => have.has(id) ? [] : [{ id, speaker: npc.displayName, body, mode: 'dialogue' as const, choices }];
  const opening: Choice[] = [
    ...(missing.has('turn_in') ? [{ id: `${base}_complete`, label: `It is done: ${quest.title}`, nextNodeId: ids.rewarded, quest: { ...asked, requires: 'complete', action: 'turn_in' } } as const] : []),
    ...(missing.has('accept') ? [{ id: `${base}_offer`, label: quest.title, nextNodeId: ids.request, quest: { ...asked, requires: 'available' } } as const, { id: `${base}_active`, label: `Remind me: ${quest.title}`, nextNodeId: ids.reminder, quest: { ...asked, requires: 'active' } } as const] : []),
  ];
  return {
    npc: npc.questGiver.includes(quest.id) ? npc : { ...npc, questGiver: [...npc.questGiver, quest.id] },
    dialogue: { ...dialogue, nodes: [
      ...dialogue.nodes.map(node => node.id === first.id ? { ...node, choices: [...opening, ...node.choices] } : node),
      ...(missing.has('accept') ? [...letter(ids.request, quest.summary, [{ id: 'accept', label: 'I would like to do that.', nextNodeId: ids.accepted, quest: { ...asked, requires: 'available', action: 'accept' } }, back]), ...letter(ids.accepted, 'Good. Come back to me when it is done.', [back, bye]), ...letter(ids.reminder, quest.summary, [back, bye])] : []),
      ...(missing.has('turn_in') ? letter(ids.rewarded, 'Thank you. This is for you.', [back, bye]) : []),
    ] },
  };
}
/** Takes the letters of a quest out of a talk, and nothing else. */
export function removeTalk(dialogue: DialogueContentDefinition, quest: string): DialogueContentDefinition {
  const reached = (nodes: DialogueContentDefinition['nodes']): ReadonlySet<string> => { const seen = new Set([dialogue.initialNodeId]), open = [dialogue.initialNodeId]; for (let id = open.pop(); id !== undefined; id = open.pop()) for (const { nextNodeId } of nodes.find(node => node.id === id)?.choices ?? []) if (nextNodeId !== null && !seen.has(nextNodeId)) { seen.add(nextNodeId); open.push(nextNodeId); } return seen; };
  const nodes = dialogue.nodes.map(node => ({ ...node, choices: node.choices.filter(choice => choice.quest?.quest !== quest) })), before = reached(dialogue.nodes), after = reached(nodes);
  return { ...dialogue, nodes: nodes.filter(({ id }) => after.has(id) || !before.has(id)) };
}
