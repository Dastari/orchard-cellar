import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';
import { rehearseSupper, type SupperScenario } from './supper.js';
import { rehearseShifts, type WorkplaceShift } from './shifts.js';
import { innFixture } from './towns.js';

const registry = bootstrapContentRegistry();
const plan = innFixture(registry);
const run = (scenario: SupperScenario) => rehearseSupper(registry, plan, scenario);
const atHour = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
const offerTick = atHour(14);
const serviceTick = atHour(18);

describe('Willow Lantern evening deliveries', () => {
  it.each([['normal', 'Wren'], ['tired', 'Otto']] as const)('settles a %s shift with %s once', (scenario, porter) => {
    const result = run(scenario);
    const id = result.bids.find(p => p.name === porter)!.id;
    expect(result).toMatchObject({ selected: porter, landing: 0, remaining: 0, served: 6, cooked: 3,
      receipt: { worker: id, tick: offerTick + 400, wage: 30, quantity: 3, item: 'raw_fish' } });
    expect(result.accounts.filter(a => a.id !== 'inn' && a.bronze > 0)).toEqual([{ id, bronze: 30 }]);
    expect(result.accounts.find(a => a.id === 'inn')?.bronze).toBe(470);
    expect(run(scenario)).toEqual(result);
  });

  it('lets the tired preferred porter choose sleep while a substitute takes the job', () => {
    expect(run('tired').bids[0]).toMatchObject({ name: 'Wren', preferred: 'bed', reason: 'urgent',
      rejected: [{ id: 'supper-fish', reason: 'urgent relief required' }] });
  });

  it('leaves an inaccessible lot unclaimed', () => {
    const result = run('blocked');
    expect(result).toMatchObject({ selected: null, landing: 3, served: 3, receipt: null });
    for (const bid of result.bids) expect(bid.rejected).toContainEqual({ id: 'supper-fish', reason: 'road closed' });
    expect(result.accounts.map(a => a.bronze)).toEqual([500, 0, 0]);
  });

  it('returns the whole lot on an urgent interruption without paying a wage', () => {
    const result = run('interrupted');
    expect(result).toMatchObject({ selected: 'Wren', interruption: 'urgent', landing: 3,
      receipt: null, cooked: 0, served: 3 });
    expect(result.accounts.map(a => a.bronze)).toEqual([500, 0, 0]);
  });

  it('never draws on the second town to fund the inn', () => {
    const short = innFixture(registry);
    short.towns[0]!.shifts = [];
    short.towns[0]!.budgetBronze = 29;
    expect(() => rehearseSupper(registry, short, 'normal')).toThrow('insufficient funds');
    expect(short.towns[1]!.budgetBronze).toBe(100);
  });
});

describe('map-timed supper dispatch', () => {
  const wren = registry.npcs.get('npc:willow_resident_orchard')!.runtimeId;
  const otto = registry.npcs.get('npc:willow_resident_farmer')!.runtimeId;
  const travel = { approach: { [wren]: 646, [otto]: 710 }, toDesk: 118, toKitchen: 268 };

  it('holds the fish at the landing until the worker arrives and pays at the kitchen', () => {
    const report = rehearseSupper(registry, plan, 'normal', travel);
    expect(report.timeline.map(t => [t.event, t.tick, t.landing, t.kitchen])).toEqual([
      ['offer', offerTick, 3, 0], ['claim', offerTick, 3, 0], ['pickup', offerTick + 646, 0, 0],
      ['desk', offerTick + 764, 0, 0], ['deliver', offerTick + 1032, 0, 3],
    ]);
    // 4 slow-day hours (9,200 ticks) leave ample real time after arrival to cook all 3 fish (2,400 ticks).
    expect(report).toMatchObject({ served: 6, remaining: 0, receipt: { tick: offerTick + 1032, wage: 30 } });
  });

  it('plans enough lead time for either porter without speeding up the fire', () => {
    for (const scenario of ['normal', 'tired'] as const) {
      const result = rehearseSupper(registry, plan, scenario, travel, 'planned');
      expect(result).toMatchObject({ start: offerTick, served: 6, remaining: 0, cooked: 3 });
      expect(result.receipt?.tick).toBe(scenario === 'normal' ? offerTick + 1032 : offerTick + 1096);
    }
  });

  it('returns from the fish desk without repeating the home commute', () => {
    const result = rehearseSupper(registry, plan, 'interrupted', travel);
    expect(result.timeline.at(-1)).toEqual({ event: 'return', tick: offerTick + 882, landing: 3, kitchen: 0 });
    expect(result.receipt).toBeNull();
  });

  it('requires workers to be present for both handovers and exits the inn on refusal', () => {
    const station = plan.towns[0]!.sites.find(s => s.id === 'landing')!;
    const shift: WorkplaceShift = { id: 'quay', town: 'willowharbour', station, start: offerTick, end: offerTick + 2000,
      worker: { runtimeId: '123', depart: offerTick - 1, path: [{ ...station, tileX: station.tileX + 1 }, station] } };
    const route = { ...travel, returnFromKitchen: 375 };
    const absent = rehearseSupper(registry, plan, 'normal', route, 'planned', rehearseShifts([], [], serviceTick));
    expect(absent.interruption).toBe('landing vacant');
    expect(absent.timeline.map(t => t.event)).toEqual(['offer', 'claim', 'cancel']);
    const closed = rehearseSupper(registry, plan, 'normal', route, 'planned', rehearseShifts([shift], [], serviceTick));
    expect(closed).toMatchObject({ interruption: 'kitchen vacant', landing: 3, receipt: null, cooked: 0 });
    expect(closed.timeline.at(-1)).toEqual({ tick: offerTick + 1032 + 375, event: 'return', landing: 3, kitchen: 0 });
    expect(closed.accounts.map(a => a.bronze)).toEqual([500, 0, 0]);
  });

  it('offers the job only to reachable workers and refuses invalid durations', () => {
    expect(rehearseSupper(registry, plan, 'normal', null).selected).toBeNull();
    expect(rehearseSupper(registry, plan, 'normal', { ...travel, approach: { [otto]: 710 } }).selected).toBe('Otto');
    expect(rehearseSupper(registry, plan, 'normal', { ...travel, toKitchen: serviceTick - offerTick }).selected).toBeNull();
    expect(() => rehearseSupper(registry, plan, 'normal', { ...travel, toDesk: -1 })).toThrow('travel time');
  });
});
