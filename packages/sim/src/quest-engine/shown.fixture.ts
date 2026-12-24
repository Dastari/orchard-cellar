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
