import type { QuestContentDefinition } from '../content/quest-definition.js';

/**
 * A quest that needs no line in anybody's own talk: Ada asks, Bram decides something with the player, and either of
 * them takes what is handed in. For tests only.
 */
export const sealedLetter: QuestContentDefinition = {
  id: 'quest:letter', kind: 'quest', schemaVersion: 1, title: 'The Letter', summary: 'Bring the letter to Bram.', giver: 'npc:ada',
  offer: { id: 'ask', npc: 'npc:ada', pages: [
    { id: 'request', body: 'Would you take this to Bram?', answers: [{ id: 'yes', label: 'I will.', to: 'thanks', tone: 'accept', pulls: { kind: 'accept' } }, { id: 'no', label: 'Not now.', to: 'menu', tone: 'decline' }] },
    { id: 'thanks', body: 'Do not read it.' },
  ] },
  start: 'bring',
  stages: [
    {
      id: 'bring', title: 'Bring it', goals: [],
      talks: [
        { id: 'at_bram', npc: 'npc:bram', label: 'I have a letter', pages: [
          { id: 'first', body: 'From Ada?', variants: [{ conditions: [{ hasItem: { item: 'item:rose', count: 1 } }], body: 'From Ada? And a rose!' }], answers: [
            { id: 'coins', label: 'She said you would pay me.', to: 'first', effects: [{ kind: 'giveItems', items: [{ item: 'item:coin', count: 3 }] }] },
            { id: 'sealed', label: 'Here it is, unread.', to: 'read', pulls: { kind: 'choice', choice: 'give' } },
            { id: 'open', label: 'I have read it.', lacks: 'You cannot read', conditions: [{ skillRank: { skill: 'reading', atLeast: 1 } }], pulls: { kind: 'choice', choice: 'confess' } },
          ] },
          { id: 'read', speaker: 'Bram, quietly', body: 'So that is what she thinks.', answers: [{ id: 'bye', label: 'Goodbye.' }] },
        ] },
        { id: 'at_ada', npc: 'npc:ada', pages: [{ id: 'hurry', body: 'Is it there yet?' }] },
      ],
      lines: [{ id: 'gave', to: 'flowers', trigger: { kind: 'choice', choice: 'give' } }, { id: 'confessed', to: 'answer', trigger: { kind: 'choice', choice: 'confess' } }],
    },
    {
      id: 'flowers', title: 'Three roses', goals: [{ id: 'roses', kind: 'collect', label: 'Pick three roses', items: [{ item: 'item:rose', count: 3 }] }],
      talks: [
        { id: 'waiting', npc: 'npc:bram', goals: 'open', pages: [{ id: 'reminder', body: 'Three roses, please.' }] },
        { id: 'roses_done', npc: 'npc:bram', goals: 'done', pages: [{ id: 'here', body: 'They are beautiful.', answers: [{ id: 'give', label: 'Here you are.', to: 'gone', pulls: { kind: 'handIn' } }] }, { id: 'gone', body: 'Thank you.' }] },
      ],
      lines: [{ id: 'roses_given', to: 'done', trigger: { kind: 'handIn' }, effects: [{ kind: 'takeItems', items: [{ item: 'item:rose', count: 3 }] }] }],
    },
    {
      id: 'answer', title: 'An answer for Ada', goals: [],
      talks: [{ id: 'answer_ada', npc: 'npc:ada', pages: [{ id: 'told', body: 'You read it?', answers: [{ id: 'sorry', label: 'I am sorry.', pulls: { kind: 'handIn' } }] }] }],
      lines: [{ id: 'told_ada', to: 'known', trigger: { kind: 'handIn' } }],
    },
  ],
  endings: [
    { id: 'done', title: 'Three roses for Ada', outcome: 'success', reward: { bronze: 50, experience: [], items: [] } },
    { id: 'known', title: 'She knows', outcome: 'success', reward: { bronze: 5, experience: [], items: [] } },
  ],
};
