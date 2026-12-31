import { describe, expect, it } from 'vitest';
import { waitingOn } from './embedded-tools.js';

describe('the numbers on the tools', () => {
  it('stand on the page that shows the changed thing, also when several pages write in one draft', () => {
    const of = (kind: string) => ({ before: { kind }, after: { kind } });
    const changes = [of('dialogue'), of('dialogue'), of('quest'), of('npc'), { after: { kind: 'space' } }, { before: { kind: 'quest' } }];
    expect(Object.fromEntries(['people', 'talk', 'quests', 'rooms'].map(id => [id, waitingOn(id, changes)]))).toEqual({ people: 1, talk: 2, quests: 2, rooms: 1 });
  });
});
