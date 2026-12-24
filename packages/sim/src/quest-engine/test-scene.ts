import type { QuestScene } from '../content/quest-scene.js';

/**
 * A plain scene that tries everything a scene can do, for people who test the game. It tells no story and belongs to no
 * quest. It plays around the tester: a lamp goes out, a door of light opens, somebody comes out, says that this is a
 * test, asks one thing and leaves, and the light comes back.
 */
export function testScene(spaceId: number, tileX: number, tileY: number): QuestScene {
  const door = { tileX: tileX + 4, tileY: tileY - 1 }, near = { tileX: tileX + 2, tileY }, lamp = { tileX: tileX - 2, tileY: tileY - 1 };
  return {
    spaceId, tileX, tileY, withinTiles: 6,
    cast: [
      { id: 'lamp', kind: 'thing', name: 'A test lamp', spaceId, ...lamp, look: { object: 'object:village_lamp_garden', lit: true } },
      {
        id: 'tester', kind: 'person', name: 'A test figure', spaceId, ...door, facing: 'left',
        outfit: { looks: { hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_blue', shoesKind: 'red', hairColour: 'brown', skin: 'light', eyes: 'brown', beard: 'none' } },
      },
    ],
    steps: [
      { ticks: 40, does: [{ kind: 'show', who: 'lamp' }] },
      { ticks: 60, does: [{ kind: 'set', who: 'lamp', lit: false }, { kind: 'light', level: 45 }] },
      { ticks: 40, does: [{ kind: 'door', id: 'door', open: true, ...door }] },
      { ticks: 50, does: [{ kind: 'show', who: 'tester' }, { kind: 'walk', who: 'tester', ...near }] },
      { ticks: 60, mark: true, does: [{ kind: 'say', who: 'tester', body: 'This is a test.' }] },
      {
        ticks: 200, does: [],
        ask: { who: 'tester', body: 'Did the lamp go out?', answers: [{ id: 'yes', label: 'Yes', to: 'good' }, { id: 'no', label: 'No', to: 'bad' }], silence: { to: 'quiet' } },
      },
      { id: 'good', ticks: 50, does: [{ kind: 'say', who: 'tester', body: 'Good. The test goes on.' }], next: 'leave' },
      { id: 'bad', ticks: 50, does: [{ kind: 'say', who: 'tester', body: 'Then please report it.' }], next: 'leave' },
      { id: 'quiet', ticks: 50, does: [{ kind: 'say', who: 'tester', body: 'No answer is an answer too.' }], next: 'leave' },
      { id: 'leave', ticks: 50, does: [{ kind: 'walk', who: 'tester', ...door }] },
      { ticks: 30, does: [{ kind: 'hide', who: 'tester' }, { kind: 'door', id: 'door', open: false }] },
      { ticks: 60, does: [{ kind: 'set', who: 'lamp', lit: true }, { kind: 'light', level: 100 }] },
      { ticks: 20, does: [{ kind: 'hide', who: 'lamp' }] },
    ],
  };
}
