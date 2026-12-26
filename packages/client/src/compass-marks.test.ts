import {
  AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, BREAD_DAY_EVERY, childHome, childrenOf, dayProgressAtClockTime, personStopAt, runtimeQuestDefinition, TILE_SIZE_FIXED, type QuestDefinition,
} from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { compassMarks, HomeMemory, questGoalPlace, type CompassClock, type CompassView } from './compass-marks.js';

const registry = bootstrapContentRegistry();
const place = (tileX: number, tileY: number, spaceId = 0) => ({ spaceId, tileX, tileY });
/** The clock of the world at an hour of the first day, or of a later one. */
const at = (hour: number, day = 1): CompassClock => { const tick = BigInt((day - 1) * AUTHORITY_TICKS_PER_DAY + Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY)); return { authorityTick: tick + 777n, calendarTick: tick }; };
const noon = at(12);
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
    expect(questGoalPlace({ npcs: new Map() }, quest, false, () => false, live, noon)).toEqual(place(9, 8));
    expect(questGoalPlace({ npcs: new Map() }, quest, false, index => index < 2, live, noon)).toEqual(place(40, 50));
    expect(questGoalPlace({ npcs: new Map() }, quest, true, () => true, live, noon)).toEqual(place(40, 50));
  });
  it('leads to a thing to work on, and to a place to stay at', () => {
    const work = { id: 'cart', kind: 'work', label: 'Mend it', npcId: 77n, steps: [{ does: 'Clear it' }] } as const, stay = { id: 'time', kind: 'stay', label: 'Hold it', place: 'place:field', seconds: 9, spaceId: 0, x: 30 * TILE_SIZE_FIXED, y: 31 * TILE_SIZE_FIXED, radiusFixed: 1 } as const;
    const near = (id: bigint) => id === 77n ? { spaceId: 0, x: 20 * TILE_SIZE_FIXED, y: 21 * TILE_SIZE_FIXED } : undefined, both = { ...quest, objectives: [work, stay] };
    expect(questGoalPlace({ npcs: new Map() }, both, false, () => false, near, noon)).toEqual(place(20, 21)); expect(questGoalPlace({ npcs: new Map() }, both, false, index => index === 0, near, noon)).toEqual(place(30, 31));
  });
  it('has no place for work that can be done anywhere, or for a person nobody knows', () => {
    expect(questGoalPlace({ npcs: new Map() }, { ...quest, objectives: [quest.objectives[0]!] }, false, () => false, live, noon)).toBeNull();
    expect(questGoalPlace({ npcs: new Map() }, quest, true, () => true, () => undefined, noon)).toBeNull();
    // Gone for this player: not even their house is a place to look.
    const [somebody] = [...registry.npcs.values()].filter(({ home, retired }) => home && !retired), asks = { ...quest, giverNpcId: BigInt(somebody!.runtimeId) };
    expect(questGoalPlace(registry, asks, true, () => true, () => undefined, noon)).not.toBeNull(); expect(questGoalPlace(registry, asks, true, () => true, () => null, noon)).toBeNull();
  });
  it('points to the person who waits for news once nothing else is left to do, whoever gave the quest', () => {
    const [giver, waits] = [...registry.npcs.values()].filter(({ home, retired }) => home && !retired), asks = { ...quest, giverNpcId: BigInt(giver!.runtimeId) };
    const leads = (complete: boolean, done: (index: number) => boolean) => questGoalPlace(registry, asks, complete, done, () => undefined, noon, waits!.id as `npc:${string}`);
    expect(leads(true, () => true)).toEqual(waits!.home); expect(leads(false, () => true)).toEqual(waits!.home); expect(leads(false, () => false)).toEqual(place(9, 8));
  });
  it('finds a person far away at the home the content gives them', () => {
    const known = [...registry.npcs.values()].find(row => row.retired !== true && row.home && row.runtimeId)!;
    expect(questGoalPlace(registry, { ...quest, giverNpcId: BigInt(known.runtimeId!) }, true, () => true, () => undefined, noon)).toEqual(known.home);
  });
});

describe('the hours the Pocket Compass knows', () => {
  const gone = () => undefined, open = () => false;
  it('keeps silent about a place where something waits later, and speaks when the hour has come', () => {
    const lamp = runtimeQuestDefinition(registry, 'the_second_watch')!, leads = (hour: number) => questGoalPlace(registry, lamp, false, open, gone, at(hour)) !== null;
    expect(Array.from({ length: 24 }, (_, hour) => hour).filter(leads)).toEqual([0, 1, 2, 3, 4, 21, 22, 23]);
  });
  it('goes on to the next goal while the hour of the first has not come', () => {
    const there = (id: string, tileX: number, hours?: object) => ({ kind: 'location', id, label: id, spaceId: 0, x: tileX * TILE_SIZE_FIXED, y: 0, radiusFixed: 1, ...(hours === undefined ? {} : { hours }) });
    const quest = { giverNpcId: 7n, objectives: [there('late', 3, { from: 20, to: 22 }), there('any', 8)] } as unknown as QuestDefinition;
    expect([19, 20, 21, 22].map(hour => questGoalPlace(registry, quest, false, open, gone, at(hour))?.tileX)).toEqual([8, 3, 3, 8]);
  });
  it('looks for somebody who works at night in the house where they sleep by day', () => {
    const [id, buyer] = [...registry.npcs].find(([, { rounds }]) => rounds?.some(({ spaceId }) => spaceId !== undefined))!, day = buyer.rounds!.find(({ spaceId }) => spaceId !== undefined)!, night = buyer.rounds!.find(({ spaceId }) => spaceId === undefined)!;
    const quest = { giverNpcId: BigInt(buyer.runtimeId), objectives: [] } as unknown as QuestDefinition, find = (hour: number) => questGoalPlace(registry, quest, true, open, gone, at(hour));
    expect(find(12), id).toEqual(place(day.stops[0]!.tileX, day.stops[0]!.tileY, day.spaceId)); expect(find(23), id).toEqual(place(night.stops[0]!.tileX, night.stops[0]!.tileY));
  });
  it('knows where each child plays in the afternoon, and that they are at home before and after', () => {
    for (const child of childrenOf(registry).values()) {
      const id = BigInt(child.runtimeId), dare = { giverNpcId: id, objectives: [] } as unknown as QuestDefinition, find = (clock: CompassClock) => questGoalPlace(registry, dare, true, open, gone, clock);
      for (const hour of [15, 17, 19]) { const clock = at(hour), { stop } = personStopAt(child, id, clock.authorityTick, hour)!; expect(find(clock), child.id).toEqual(place(stop.tileX, stop.tileY)); }
      expect(find(at(11))?.spaceId, child.id).toBe(child.home.spaceId); expect(find(at(23))?.spaceId, child.id).toBe(childHome(child, true));
      // Bread day: outside from the morning on.
      expect(find(at(11, Number(BREAD_DAY_EVERY)))?.spaceId, child.id).toBe(0);
    }
  });
  it('believes its eyes before the clock', () => {
    const child = [...childrenOf(registry).values()][0]!, dare = { giverNpcId: BigInt(child.runtimeId), objectives: [] } as unknown as QuestDefinition;
    expect(questGoalPlace(registry, dare, true, open, () => ({ spaceId: 0, x: 5 * TILE_SIZE_FIXED, y: 6 * TILE_SIZE_FIXED }), at(16))).toEqual(place(5, 6));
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
