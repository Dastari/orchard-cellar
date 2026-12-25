import { bootstrapContentRegistry, TILE_SIZE_FIXED, type QuestDefinition } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { compassMarks, HomeMemory, questGoalPlace, type CompassView } from './compass-marks.js';

const registry = bootstrapContentRegistry();
const place = (tileX: number, tileY: number, spaceId = 0) => ({ spaceId, tileX, tileY });
const view = (more: Partial<CompassView>): CompassView => ({ registry, here: place(100, 100), outdoors: true, goals: [], home: null, doors: [], ...more });

describe('what the Pocket Compass points at', () => {
  it('points to the followed quests in order and to the own farm, in tiles from the player', () => {
    expect(compassMarks(view({ goals: [place(130, 90), place(100, 160)], home: place(80, 100) }))).toEqual([{ sign: 'quest', x: 30, y: -10 }, { sign: 'quest', x: 0, y: 60 }, { sign: 'home', x: -20, y: 0 }]);
  });
  it('is silent at the place itself and never puts two marks on one spot', () => {
    expect(compassMarks(view({ goals: [place(101, 100), place(130, 90)], home: place(130, 90) }))).toEqual([{ sign: 'quest', x: 30, y: -10 }]);
  });
  it('points to the cross on a treasure map, in the land it lies in', () => {
    expect(compassMarks(view({ treasure: place(100, 160), home: place(80, 100) }))).toEqual([{ sign: 'treasure', x: 0, y: 60 }, { sign: 'home', x: -20, y: 0 }]);
    expect(compassMarks(view({ treasure: place(100, 160, 987_654) }))).toEqual([]); expect(compassMarks(view({ treasure: null }))).toEqual([]);
  });
  it('says nothing of a goal in a land no door here leads to, nor of a farm in another one', () => {
    expect(compassMarks(view({ goals: [place(5, 5, 987_654)], home: place(5, 5, 987_654) }))).toEqual([]);
  });
});

describe('where a quest wants its player', () => {
  const person = { id: 7n, spaceId: 0, x: 40 * TILE_SIZE_FIXED + 5, y: 50 * TILE_SIZE_FIXED };
  const live = (id: bigint) => id === 7n ? person : undefined;
  const quest = { giverNpcId: 7n, objectives: [{ kind: 'collect', id: 'wood' }, { kind: 'location', id: 'there', spaceId: 0, x: 9 * TILE_SIZE_FIXED, y: 8 * TILE_SIZE_FIXED }, { kind: 'talk', id: 'talk', npcIds: [7n] }] } as unknown as QuestDefinition;
  it('takes the first open goal that has a place, then the giver', () => {
    expect(questGoalPlace({ npcs: new Map() }, quest, false, () => false, live)).toEqual(place(9, 8));
    expect(questGoalPlace({ npcs: new Map() }, quest, false, index => index < 2, live)).toEqual(place(40, 50));
    expect(questGoalPlace({ npcs: new Map() }, quest, true, () => true, live)).toEqual(place(40, 50));
  });
  it('leads to a thing to work on, and to a place to stay at', () => {
    const work = { id: 'cart', kind: 'work', label: 'Mend it', npcId: 77n, steps: [{ does: 'Clear it' }] } as const, stay = { id: 'time', kind: 'stay', label: 'Hold it', place: 'place:field', seconds: 9, spaceId: 0, x: 30 * TILE_SIZE_FIXED, y: 31 * TILE_SIZE_FIXED, radiusFixed: 1 } as const;
    const near = (id: bigint) => id === 77n ? { spaceId: 0, x: 20 * TILE_SIZE_FIXED, y: 21 * TILE_SIZE_FIXED } : undefined, both = { ...quest, objectives: [work, stay] };
    expect(questGoalPlace({ npcs: new Map() }, both, false, () => false, near)).toEqual(place(20, 21)); expect(questGoalPlace({ npcs: new Map() }, both, false, index => index === 0, near)).toEqual(place(30, 31));
  });
  it('has no place for work that can be done anywhere, or for a person nobody knows', () => {
    expect(questGoalPlace({ npcs: new Map() }, { ...quest, objectives: [quest.objectives[0]!] }, false, () => false, live)).toBeNull();
    expect(questGoalPlace({ npcs: new Map() }, quest, true, () => true, () => undefined)).toBeNull();
    // Gone for this player: not even their house is a place to look.
    const [somebody] = [...registry.npcs.values()].filter(({ home, retired }) => home && !retired), asks = { ...quest, giverNpcId: BigInt(somebody!.runtimeId) };
    expect(questGoalPlace(registry, asks, true, () => true, () => undefined)).not.toBeNull(); expect(questGoalPlace(registry, asks, true, () => true, () => null)).toBeNull();
  });
  it('points to the person who waits for news once nothing else is left to do, whoever gave the quest', () => {
    const [giver, waits] = [...registry.npcs.values()].filter(({ home, retired }) => home && !retired), asks = { ...quest, giverNpcId: BigInt(giver!.runtimeId) };
    const at = (complete: boolean, done: (index: number) => boolean) => questGoalPlace(registry, asks, complete, done, () => undefined, waits!.id as `npc:${string}`);
    expect(at(true, () => true)).toEqual(waits!.home); expect(at(false, () => true)).toEqual(waits!.home); expect(at(false, () => false)).toEqual(place(9, 8));
  });
  it('finds a person far away at the home the content gives them', () => {
    const known = [...registry.npcs.values()].find(row => row.retired !== true && row.home && row.runtimeId)!;
    expect(questGoalPlace(registry, { ...quest, giverNpcId: BigInt(known.runtimeId!) }, true, () => true, () => undefined)).toEqual(known.home);
  });
});

describe('the memory of the own farm', () => {
  it('keeps the place for the way back, apart for every account and world', () => {
    const kept = new Map<string, string>(), storage = () => ({ getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } });
    const memory = new HomeMemory('w', storage); expect(memory.at('a', undefined)).toBeNull(); expect(memory.at('a', place(3, 4))).toEqual(place(3, 4)); expect(memory.at('a', undefined)).toEqual(place(3, 4));
    expect(memory.at('b', undefined)).toBeNull(); expect(memory.at(null, place(1, 1))).toBeNull();
    expect(new HomeMemory('w', storage).at('a', undefined)).toEqual(place(3, 4)); expect(new HomeMemory('other', storage).at('a', undefined)).toBeNull();
  });
  it('lives without storage and shrugs off a broken note', () => {
    expect(new HomeMemory('w', () => undefined).at('a', place(3, 4))).toEqual(place(3, 4)); expect(new HomeMemory('w', () => ({ getItem: () => '{oops', setItem: () => { throw new Error('full'); } })).at('a', undefined)).toBeNull();
  });
});
