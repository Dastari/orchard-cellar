import { questOwnNpcId } from '../content/quest-shown.js';

/** A made-up errand with somebody and something that only its player sees. No quest of the game is told here. */
const outfit = { looks: { hairKind: 'short', shirtKind: 'shirt', pantsKind: 'pants', shoesKind: 'shoes', hairColour: 'brown', skin: 'light', eyes: 'brown', beard: 'none' } };
export const ownErrand = {
  id: 'quest:own_errand', kind: 'quest', schemaVersion: 1, title: 'A Sample Errand', summary: 'Look at the crate.', giver: 'npc:marlow', start: 'find',
  stages: [
    {
      id: 'find', goals: [{ id: 'look', kind: 'talk', label: 'Look at the crate', npcs: ['own:crate'], count: 1 }],
      shows: [
        { id: 'crate', kind: 'thing', name: 'A sample crate', line: 'Open the crate', spaceId: 0, tileX: 10, tileY: 12, look: { item: 'item:wood' }, until: 'quest' },
        { id: 'post', kind: 'thing', name: 'A sample post', spaceId: 0, tileX: 11, tileY: 12, look: { item: 'item:stone' } },
      ],
      talks: [{ id: 'crate', npc: 'own:crate', pages: [{ id: 'one', body: 'Sample: it is empty.', answers: [{ id: 'on', label: 'Sample: go on', pulls: { kind: 'handIn' }, to: 'two' }] }, { id: 'two', body: 'Sample: somebody is coming.' }] }],
      lines: [{ id: 'seen', to: 'meet', trigger: { kind: 'handIn' } }],
    },
    {
      id: 'meet', goals: [{ id: 'wood', kind: 'give', label: 'Bring wood', npcs: ['own:helper'], item: 'item:wood', count: 2 }],
      shows: [
        { id: 'helper', kind: 'person', name: 'Sample Helper', facing: 'left', outfit, greeting: 'Sample: good day.', spaceId: 0, tileX: 12, tileY: 12 },
        { id: 'mark', kind: 'thing', name: 'A sample mark', spaceId: 0, tileX: 13, tileY: 12, look: { item: 'item:stone' }, until: 'ever' },
        { id: 'crate', kind: 'thing', name: 'A sample crate', spaceId: 0, tileX: 14, tileY: 12, look: { item: 'item:wood' }, until: 'quest' },
      ],
      talks: [{ id: 'thanks', npc: 'own:helper', label: 'Sample: that is all of it', goals: 'done', pages: [{ id: 'one', body: 'Sample: thank you.', answers: [{ id: 'end', label: 'Sample: farewell', pulls: { kind: 'handIn' }, to: 'last' }] }, { id: 'last', body: 'Sample: I am off.' }] }],
      lines: [{ id: 'done', to: 'over', trigger: { kind: 'handIn' } }],
    },
  ],
  endings: [{ id: 'over', outcome: 'success', reward: { bronze: 5, experience: [], items: [] } }],
};
export const [ownCrate, ownPost, ownHelper] = ['crate', 'post', 'helper'].map((id) => questOwnNpcId('own_errand', id)) as [bigint, bigint, bigint];

/** A made-up errand after which the world is different for its player: somebody goes, somebody else keeps their shop. */
export const awayErrand = {
  id: 'quest:away_errand', kind: 'quest', schemaVersion: 1, title: 'Another Sample Errand', summary: 'Ask about the shop.', giver: 'npc:willow_furnisher', start: 'ask',
  stages: [
    {
      id: 'ask', goals: [{ id: 'talk', kind: 'talk', label: 'Ask about the shop', npcs: ['npc:willow_furnisher'], count: 1 }],
      shows: [{ id: 'other', kind: 'npc', npc: 'npc:willow_resident_reader', greeting: 'Sample: have you heard?', until: 'quest' }] as Record<string, unknown>[],
      talks: [{ id: 'leave', npc: 'npc:willow_furnisher', label: 'Sample: the shop', pages: [{ id: 'one', body: 'Sample: I am leaving.', answers: [{ id: 'on', label: 'Sample: farewell', pulls: { kind: 'handIn' }, to: 'two' }] }, { id: 'two', body: 'Sample: and be well.', answers: [{ id: 'end', label: 'Sample: goodbye' }, { id: 'back', label: 'Sample: one more thing', to: 'menu' }] }] }],
      lines: [{ id: 'asked', to: 'look', trigger: { kind: 'handIn' } }],
    },
    {
      id: 'look', goals: [{ id: 'talk', kind: 'talk', label: 'Look into the shop', npcs: ['npc:willow_furnisher'], count: 1 }],
      shows: [
        { id: 'keeper', kind: 'npc', npc: 'npc:willow_furnisher', gone: true, until: 'ever' },
        { id: 'helper', kind: 'person', name: 'Sample Helper', facing: 'down', outfit, greeting: 'Sample: I keep the shop now.', standsFor: 'npc:willow_furnisher', spaceId: 0, tileX: 12, tileY: 12, until: 'ever' },
        { id: 'lamp', kind: 'object', object: 'object:willow_street_lamp', spaceId: 0, tileX: 20, tileY: 21, look: { object: 'object:willow_street_lamp', lit: false }, until: 'ever' },
      ] as Record<string, unknown>[],
      talks: [{ id: 'thanks', npc: 'npc:willow_furnisher', label: 'Sample: all is well', goals: 'done', pages: [{ id: 'one', body: 'Sample: then all is well.', answers: [{ id: 'end', label: 'Sample: yes', pulls: { kind: 'handIn' } }] }] }],
      lines: [{ id: 'looked', to: 'over', trigger: { kind: 'handIn' } }],
    },
  ],
  endings: [{ id: 'over', outcome: 'success', reward: { bronze: 5, experience: [], items: [] } }],
};
