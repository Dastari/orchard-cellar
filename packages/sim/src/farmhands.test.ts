import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import {
  basketWith, basketWithout, errandOf, farmHour, farmhandDayWage, farmhandHours, farmhandRules, FARMHAND_JOBS, INSIDE_HUT, newFarmhand, nextErrand, nextFarmhandJob, paidDays, pursePaid,
  stepFarmhand, type Errand, type FarmhandState, type FarmhandWalker, type FarmWork,
} from './farmhands.js';
import { TILE_SIZE_FIXED, type CollisionMap } from './state.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from './time.js';

const rules = farmhandRules(bootstrapContentRegistry())!, T = TILE_SIZE_FIXED, hourTick = (hour: number) => BigInt(Math.ceil(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY)) + 1n;
const open: CollisionMap = { width: 64, height: 64, blocked: new Uint8Array(64 * 64) } as unknown as CollisionMap;
const none: FarmWork = { dry: [], ripe: [], dropped: [], nests: [], racks: [], hay: [], chests: [], anyChest: true };
const at = (kind: Errand['kind'], id: string, x: number, y = 10): Errand => ({ kind, id, x: x * T, y: y * T });
const goods = (kind: Errand['kind'], id: string, x: number, item: string, label = '') => ({ ...at(kind, id, x), item, label });
const hand = (change: Partial<FarmhandState> = {}): FarmhandState => ({ ...newFarmhand(), ...change });
const door = { x: 10 * T, y: 10 * T }, walker = (change: Partial<FarmhandWalker> = {}): FarmhandWalker => ({ id: 5n, position: door, facing: 'down', moving: false, activity: 'stand', nextDecisionTick: 0, ...change });

describe('what a farmhand does next', () => {
  const next = (state: Partial<FarmhandState>, work: Partial<FarmWork>) => { const { errand, why } = nextErrand(rules, hand(state), door, { ...none, ...work }); return errand === null ? why : `${errand.kind}:${errand.id}`; };
  it('goes to the nearest place of its work, and says why when there is none', () => {
    expect(next({ job: 'water' }, { dry: [at('crop', 'far', 20), at('crop', 'near', 12)] })).toBe('crop:near');
    expect(next({ job: 'water' }, {})).toBe('nothing_to_do'); expect(next({ job: 'rest' }, { dry: [at('crop', 'near', 12)] })).toBe('no_job');
    expect(next({ job: 'pick' }, { ripe: [goods('crop', 'a', 12, 'carrot')] })).toBe('crop:a'); expect(next({ job: 'carry' }, { ripe: [goods('crop', 'a', 12, 'carrot')] })).toBe('nothing_to_do');
    expect(next({ job: 'carry' }, { dropped: [goods('drop', 'b', 12, 'wood')] })).toBe('drop:b');
  });
  it('carries one sort at a time, with the same stars, and brings it to a chest with room', () => {
    const holds = { job: 'pick', carryKind: 'carrot', carryCount: 3, carryLabel: '2' }, chests = [at('chest', 'c', 9)];
    expect(next(holds, { chests, ripe: [goods('crop', 'a', 11, 'wheat'), goods('crop', 'b', 12, 'carrot', '3'), goods('crop', 'd', 14, 'carrot', '2')] })).toBe('crop:d');
    expect(next(holds, { chests, ripe: [goods('crop', 'a', 11, 'wheat')] })).toBe('chest:c');
    expect(next({ ...holds, carryCount: rules.basket }, { chests, ripe: [goods('crop', 'd', 14, 'carrot', '2')] })).toBe('chest:c');
    expect(next(holds, {})).toBe('chest_full'); expect(next(holds, { anyChest: false })).toBe('no_chest');
    // Without a chest nothing is picked at all: it would only lie in somebody's arms.
    expect(next({ job: 'pick' }, { anyChest: false, ripe: [goods('crop', 'a', 11, 'wheat')] })).toBe('no_chest');
    expect(next({ ...holds, job: 'water' }, { chests, dry: [at('crop', 'near', 12)] })).toBe('chest:c');
  });
  it('feeds: hay from the chest into the racks first, then the eggs', () => {
    const racks = [at('rack', 'r', 14)], hay = [at('hay', 'c', 9)], nests = [goods('nest', 'n', 12, 'egg', '2')], chests = [at('chest', 'c', 9)];
    expect(next({ job: 'feed' }, { racks, hay, nests })).toBe('hay:c'); expect(next({ job: 'feed', carryKind: 'hay', carryCount: 9 }, { racks, hay, nests, chests })).toBe('rack:r');
    expect(next({ job: 'feed', carryKind: 'hay', carryCount: 9 }, { chests })).toBe('chest:c');
    expect(next({ job: 'feed' }, { racks, nests })).toBe('nest:n'); expect(next({ job: 'feed' }, { racks })).toBe('no_hay'); expect(next({ job: 'feed' }, {})).toBe('nothing_to_do');
  });
});

describe('the wage', () => {
  it('is a day at a time, for at most a week', () => {
    expect(farmhandDayWage(rules)).toBe(rules.wagePerHour * (rules.untilHour - rules.fromHour));
    let purse: number | null = 0; for (let day = 0; day < rules.mostDays; day += 1) purse = pursePaid(rules, purse!);
    expect(purse).toBe(farmhandDayWage(rules) * rules.mostDays); expect(pursePaid(rules, purse!)).toBeNull(); expect(paidDays(rules, purse!)).toBe(rules.mostDays);
  });
  it('goes by real time on a longer day: the same pay for the same work, and a box that holds three such days', () => {
    // An hour of a day of 200 minutes is four hours and more of the old one: the steady clock counts them all.
    const work: FarmWork = { ...none, dry: [at('crop', 'a', 30)] }, minutes = 10, start = hourTick(9), paid = (long: boolean) => {
      let state = hand({ job: 'water', purse: 2_000 });
      for (let tick = 0; tick < minutes * 1_200; tick += 1) {
        const step = stepFarmhand(rules, state, walker(), { authorityTick: tick, calendarTick: start + BigInt(Math.floor(long ? tick * 46 / 200 : tick)), ...(long ? { wageTick: start + BigInt(tick) } : {}), door, collision: open, work: () => work });
        state = step.hand;
      }
      return 2_000 - state.purse;
    };
    expect(paid(true)).toBe(paid(false)); expect(paid(true)).toBe(6 * rules.wagePerHour);
    let purse: number | null = 0, presses = 0; while (purse !== null) { purse = pursePaid(rules, purse, 200); if (purse !== null) presses += 1; }
    expect(presses * farmhandDayWage(rules)).toBe(2_145);
  });
  it('is taken once an hour, in the hours of work, and only from somebody who has work', () => {
    const step = (state: FarmhandState, hour: number) => stepFarmhand(rules, state, walker(), { authorityTick: 100, calendarTick: hourTick(hour), door, collision: open, work: () => none }).hand;
    const first = step(hand({ job: 'water', purse: 100 }), rules.fromHour); expect(first.purse).toBe(100 - rules.wagePerHour); expect(step(first, rules.fromHour + .5).purse).toBe(first.purse);
    expect(step(first, rules.fromHour + 1).purse).toBe(100 - 2 * rules.wagePerHour); expect(step(hand({ purse: 100 }), 12)).toMatchObject({ purse: 100, why: 'no_job' });
    expect(step(hand({ job: 'water', purse: 100 }), rules.untilHour)).toMatchObject({ purse: 100, why: 'night' }); expect(step(hand({ job: 'water', purse: rules.wagePerHour - 1 }), 12)).toMatchObject({ purse: rules.wagePerHour - 1, why: 'no_pay' });
    expect([5, 7, 17, 18, 31].map((hour) => farmhandHours(rules, hour))).toEqual([false, true, true, false, true]); expect(farmHour(-5n)).toBe(6);
    // The hours are those on the clock of the game, whose day begins at six and not at midnight.
    expect([6, 7, 12, 17.5, 18, 23, 2].map((hour) => farmHour(hourTick(hour)) % 24)).toEqual([6, 7, 12, 17, 18, 23, 2]);
    expect([6.5, 7, 17.5, 18, 23].map((hour) => step(hand({ job: 'water', purse: 100 }), hour).why)).toEqual(['night', 'nothing_to_do', 'nothing_to_do', 'night', 'night']);
  });
});

describe('the day of a farmhand', () => {
  /** Walks through a stretch of time and says what was finished on the way. */
  const live = (state: FarmhandState, who: FarmhandWalker, ticks: number, hour: number, work: (state: FarmhandState) => Partial<FarmWork>, collision = open) => {
    const done: string[] = [], seen = new Set<string>(); let current = state, body = who;
    for (let tick = 1; tick <= ticks; tick += 1) {
      const next = stepFarmhand(rules, current, body, { authorityTick: tick, calendarTick: hourTick(hour), door, collision, work: () => ({ ...none, ...work(current) }) });
      current = next.hand; body = next.walker; seen.add(body.activity); if (next.done !== null) done.push(`${next.done.kind}:${next.done.id}@${tick}`);
    }
    return { done, seen, hand: current, walker: body };
  };
  it('walks to a place, works there for a while, and only then is it done', () => {
    const day = live(hand({ job: 'water', purse: 500 }), walker(), 400, 9, () => ({ dry: [at('crop', 'a', 13)] }));
    expect(day.done.length).toBeGreaterThan(1); expect(Number(day.done[0]!.split('@')[1])).toBeGreaterThan(rules.workTicks); expect([...day.seen]).toEqual(expect.arrayContaining(['walk', 'work_water', 'stand']));
  });
  it('sleeps in the hut and comes out for its hours', () => {
    const evening = live(hand({ job: 'water', purse: 500 }), walker({ position: { x: 13 * T, y: 10 * T } }), 600, 20, () => ({}));
    expect(evening.walker).toMatchObject({ activity: INSIDE_HUT, position: door }); expect(evening.hand).toMatchObject({ why: 'night', errand: '', purse: 500 });
    const still = stepFarmhand(rules, evening.hand, evening.walker, { authorityTick: 900, calendarTick: hourTick(21), door, collision: open, work: () => none });
    expect(still.hand).toBe(evening.hand); expect(still.walker).toBe(evening.walker);
    expect(live(evening.hand, evening.walker, 3, 8, () => ({})).walker.activity).toBe('stand');
  });
  it('finds a way round what stands between, and never waits for ever', () => {
    const blocked = new Uint8Array(64 * 64); for (let y = 0; y < 64; y += 1) blocked[y * 64 + 12] = 1;
    const day = live(hand({ job: 'water', purse: 500 }), walker(), rules.lostTicks + rules.lookTicks * 4 + rules.workTicks + 60, 9, () => ({ dry: [at('crop', 'a', 15)] }), { width: 64, height: 64, blocked } as unknown as CollisionMap);
    expect(day.done.map((one) => one.split('@')[0])).toContain('crop:a');
  });
  it('keeps what it carries through the night', () => {
    expect(live(hand({ job: 'pick', purse: 0, carryKind: 'carrot', carryCount: 4 }), walker(), 50, 12, () => ({})).hand).toMatchObject({ carryKind: 'carrot', carryCount: 4, why: 'no_pay' });
  });
});

it('one basket holds one sort', () => {
  const some = basketWith(hand(), 'egg', 2, '3')!; expect(some).toMatchObject({ carryKind: 'egg', carryCount: 2, carryLabel: '3' }); expect(basketWith(some, 'egg', 1, '2')).toBeNull(); expect(basketWith(some, 'milk', 1, '3')).toBeNull();
  expect(basketWith(some, 'egg', 3, '3')!.carryCount).toBe(5); expect(basketWithout(some, 1).carryCount).toBe(1); expect(basketWithout(some, 2)).toMatchObject({ carryKind: '', carryCount: 0, carryLabel: '' });
  expect(errandOf(hand({ errand: 'crop:10:4:5', errandX: 3, errandY: 4 }))).toEqual({ kind: 'crop', id: '10:4:5', x: 3, y: 4 }); expect(errandOf(hand())).toBeNull();
  expect(FARMHAND_JOBS.map(nextFarmhandJob)).toEqual(['water', 'pick', 'carry', 'feed', 'rest']);
});
