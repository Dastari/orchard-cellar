import { describe, expect, it } from 'vitest';
import {
  bootstrapMachineCatalogue, command, createWorks, emptyMachine, machineView, readWorks, run, writeWorks,
  STEP_TICKS, WORK_PER_TICK, type Direction, type Site, type Works,
} from './automation/index.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import {
  ENGINEER_BOOST_TICKS, STEAM_RESERVE_TICKS, cleanPourPercent, cooperedBatch, fireRates, industrySkillEffects, pressTicks,
  stacksPerStop, type WorkshopRanks,
} from './industry-skills.js';
import type { ContainerSnapshot } from './item-containers.js';
import { newStationFire, settleStationFire, stationFireView, type StationFireRules, type StationFireState } from './station-fire.js';

const registry = bootstrapContentRegistry();
const machines = bootstrapMachineCatalogue();
const site: Site = {
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileX }) => (tileX === 0 ? 'water' : 'floor'),
};
const bag: ContainerSnapshot = { id: 'bag', capacity: 8, slots: Array.from({ length: 8 }, () => null) };
function build(skills: WorkshopRanks, ...plans: [kind: string, x: number, y: number, direction?: Direction][]): Works {
  return {
    ...createWorks('a'), revision: plans.length, skills: { 0: skills },
    machines: plans.map(([kind, tileX, tileY, direction = 'east'], i) => emptyMachine({ id: i + 1, kind, spaceId: 1, tileX, tileY, direction })),
  };
}
const named = (w: Works, kind: string) => w.machines.find((m) => m.kind === kind)!;
const pieces = (w: Works, kind: string, store: 'input' | 'output' = 'output') => named(w, kind)[store].reduce((n, s) => n + s.count, 0);

describe('workshop skills', () => {
  it.each([[0, 1], [1, 1.05], [3, 1.15]])('Belt Layer rank %i: a long line carries %f times the goods, whichever end is worked first', (rank, factor) => {
    for (const reversed of [false, true]) {
      const line: [string, number, number][] = [['hopper', 1, 1], ...Array.from({ length: 12 }, (_, i): [string, number, number] => ['belt_straight', 2 + i, 1]), ['bin', 14, 1]];
      const carried = (belt: number) => {
        let w = build(belt ? { belt } : {}, ...(reversed ? [...line].reverse() : line)), count = 0;
        for (let i = 0; i < 40; i++) {
          named(w, 'hopper').input = [{ kind: 'wood', count: 32 }];
          if (i >= 5) count += pieces(w, 'bin', 'input');
          named(w, 'bin').input = [];
          w = run(w, site, 100).works;
        }
        return count;
      };
      expect(carried(rank) / carried(0)).toBeCloseTo(factor, 1);
    }
  });

  it.each([[0, 4 / 4], [1, 1.04], [5, 1.2]])('Crank Arm rank %i: strokes do %f times the work, and what is over goes into the next unit', (rank, factor) => {
    let w = build(rank ? { crank: rank } : {}, ['hand_mill', 1, 1]);
    named(w, 'hand_mill').input = [{ kind: 'wood', count: 32 }];
    let made = 0;
    for (let i = 0; i < 100; i++) {
      named(w, 'hand_mill').output = [];
      named(w, 'hand_mill').input = [{ kind: 'wood', count: 32 }];
      const result = command(w, w.revision, site, bag, { op: 'crank', id: 1 });
      if (!result.ok) throw new Error(result.error);
      w = result.works;
      made += result.made.reduce((n, { units }) => n + units, 0);
    }
    expect(made).toBe(Math.floor(25 * factor));
  });

  it('Wind and Water and Gear Train: a wheel gives more and a mill needs less', () => {
    const plans: [string, number, number, Direction?][] = [['waterwheel', 1, 1], ['mill', 2, 1]];
    const at = (skills: WorkshopRanks) => {
      const w = build(skills, ...plans);
      named(w, 'mill').input = [{ kind: 'wood', count: 32 }];
      return machineView(run(w, site, 1).works, 2, machines)!.power!;
    };
    expect(at({})).toMatchObject({ need: 2, gives: 4 });
    expect(at({ wind: 1, gears: 1 })).toMatchObject({ need: 1.92, gives: 4.2 });
    expect(at({ wind: 3, gears: 3 })).toMatchObject({ need: 1.76, gives: 4.6, has: 1.76 });
  });

  const steam = (skills: WorkshopRanks, coal: number) => {
    // The boiler stands beside the water at x 0.
    const w = build(skills, ['boiler', 1, 1], ['steam_engine', 2, 1], ['mill', 3, 1]);
    named(w, 'boiler').fuel = [{ kind: 'coal', count: coal }];
    named(w, 'mill').input = [{ kind: 'wood', count: 32 }];
    return w;
  };
  /** Runs with wood that never ends, and returns the goods made. */
  function millOn(w: Works, steps: number) {
    let made = 0;
    for (let i = 0; i < steps; i += 10) {
      const m = named(w, 'mill');
      m.input = [{ kind: 'wood', count: 32 }];
      m.output = [];
      const result = run(w, site, 10);
      made += result.made.reduce((n, { units }) => n + units, 0);
      w = result.works;
    }
    return { w, made };
  }

  it.each([[0, 1], [1, 1.04], [5, 1.2]])('Thrifty Stoker rank %i: coal in a boiler lasts %f times as long', (rank, factor) => {
    const plain = millOn(steam({}, 10), 3000).made;
    expect(millOn(steam(rank ? { stoker: rank } : {}, 10), 3000).made / plain).toBeCloseTo(factor, 1);
  });

  it('Full Steam: a boiler puts a fifth of its steam by, at most two minutes, and runs on it once the fire is out', () => {
    const plain = millOn(steam({}, 10), 3000);
    expect(named(plain.w, 'boiler').steam).toBeUndefined();
    const kept = millOn(steam({ steam: 1 }, 10), 3000);
    expect(kept.made / plain.made).toBeCloseTo(1.2, 1);
    expect(named(kept.w, 'boiler').steam).toBeUndefined();
    expect(named(kept.w, 'steam_engine').state).toBe('no_fuel');
    let w = steam({ steam: 1 }, 32);
    for (let i = 0; i < 6; i++) {
      named(w, 'boiler').fuel = [{ kind: 'coal', count: 32 }];
      w = millOn(w, 2000).w;
    }
    expect(named(w, 'boiler').steam).toBe(STEAM_RESERVE_TICKS * WORK_PER_TICK);
  });

  it('Master Engineer: one machine at double speed for ten minutes, once a day, only when trained', () => {
    const w = millOn(steam({ engineer: 1 }, 32), 10).w;
    const boost = (works: Works, s: Site) => command(works, works.revision, s, bag, { op: 'boost', id: 3 });
    expect(boost({ ...w, skills: {} }, { ...site, boostReady: true })).toMatchObject({ ok: false, error: 'engineer_untrained' });
    expect(boost(w, site)).toMatchObject({ ok: false, error: 'engineer_used_today' });
    const result = boost(w, { ...site, boostReady: true });
    if (!result.ok) throw new Error(result.error);
    expect(machineView(result.works, 3, machines)!.production.perMinute).toBe(2 * machineView(w, 3, machines)!.production.perMinute);
    expect(millOn(result.works, 500).made / millOn(w, 500).made).toBeCloseTo(2, 1);
    const later = { ...result.works, tick: result.works.tick + ENGINEER_BOOST_TICKS };
    expect(millOn(later, 500).made).toBe(millOn({ ...w, tick: later.tick }, 500).made);
  });

  it('gives the same result in one go, in parts and step by step, with every skill', () => {
    const ranks = { belt: 3, crank: 5, wind: 3, stoker: 5, steam: 1, gears: 3, timetable: 1, engineer: 1 };
    const w: Works = { ...steam(ranks, 3), tick: 997 };
    w.machines.push(...[4, 5, 6].map((tileX, i) => emptyMachine({ id: 4 + i, kind: i < 2 ? 'belt_straight' : 'bin', spaceId: 1, tileX, tileY: 1, direction: 'east' })));
    named(w, 'mill').boostUntil = 997 + 301;
    const once = run(w, site, 1500);
    let parts = w, single = w;
    const units = new Map<string, number>();
    for (let done = 0; done < 1500;) { const n = Math.min(37, 1500 - done); parts = readWorks(writeWorks(run(parts, site, n).works), machines, 0); done += n; }
    for (let i = 0; i < 1500; i++) {
      const next = run(single, site, 1);
      single = next.works;
      for (const { process, units: n } of next.made) units.set(process, (units.get(process) ?? 0) + n);
    }
    const goods = (works: Works) => works.machines.map(({ input, output, fuel, burning, progress, steam: held }) => ({ input, output, fuel, burning, progress, held }));
    expect(goods(single)).toEqual(goods(once.works));
    expect(goods(parts)).toEqual(goods(once.works));
    // Every unit is reported once, however the time is cut.
    expect([...units]).toEqual(once.made.map(({ process, units: n }) => [process, n]));
    expect(once.works.tick).toBe(997 + 1500 * STEP_TICKS);
  });

  it('counts for the character who built a machine, and keeps their skills with the workshop', () => {
    const w = build({}, ['waterwheel', 1, 1], ['mill', 2, 1]);
    const paid = { ...bag, slots: bag.slots.map((_, i) => (i < 6 ? { itemKind: ['iron_bar', 'plank', 'wood', 'stone', 'copper_bar', 'iron_ingot'][i]!, quantity: 60 } : null)) };
    const placed = command(w, w.revision, { ...site, character: 2 }, paid, { op: 'place', plan: { kind: 'belt_straight', spaceId: 1, tileX: 9, tileY: 9, direction: 'east' } });
    if (!placed.ok) throw new Error(placed.error);
    expect(named(placed.works, 'belt_straight').by).toBe(2);
    named(w, 'mill').by = 2;
    named(w, 'mill').input = [{ kind: 'wood', count: 4 }];
    const saved = readWorks(writeWorks({ ...w, skills: { 0: {}, 2: { gears: 3 } } }), machines, 0);
    expect(saved.skills).toEqual({ 0: {}, 2: { gears: 3 } });
    expect(named(saved, 'mill').by).toBe(2);
    expect(machineView(run(saved, site, 1).works, 2, machines)!.power!.need).toBe(1.76);
    expect(run(saved, site, 200).made).toEqual([{ by: 2, process: 'process:mill_planks', units: 4 }]);
  });
});

describe('furnace skills', () => {
  const definitions = [...registry.processes.values()].filter(({ adapter }) => adapter === 'smelting');
  const base: StationFireRules = { kind: 'furnace', definitions, inputSlot: 0, fuelSlot: 1, outputSlots: [2], maxStackForItem: () => 64 };
  const skills = (bellows: number, stoker: number) => fireRates('furnace', { bellows, stoker });
  const start = (rules: StationFireRules, ore = 60, coal = 60) => settleStationFire(rules, {
    slots: [{ itemKind: 'iron_ore', quantity: ore }, { itemKind: 'coal', quantity: coal }, null], fire: newStationFire('furnace', 0n), startTick: undefined, lit: true,
  }, 0n);
  const later = (rules: StationFireRules, from: { slots: StationFireStateSlots; fire: StationFireState }, tick: number) => (
    settleStationFire(rules, { slots: from.slots, fire: from.fire, startTick: undefined, lit: true }, BigInt(tick)));
  type StationFireStateSlots = ReturnType<typeof start>['slots'];

  it.each([[0, 6000, 12_000], [1, 5770, 12_480], [3, 5358, 12_480]])('Bellows rank %i: a bar takes %i ticks', (rank, unit) => {
    const rules = { ...base, rates: skills(rank, 0) };
    const lit = start(rules);
    expect(later(rules, lit, unit - 1).completed).toBe(0);
    expect(later(rules, lit, unit).completed).toBe(1);
    const view = stationFireView(base, 1n, { slots: lit.slots, fire: lit.fire, startTick: undefined, lit: true }, 100n);
    expect(view.recipe!.unitTicks).toBe(unit);
    expect(view.work.endTick).toBe(BigInt(unit));
  });

  it.each([[0, 12_000], [1, 12_480], [5, 14_400]])('Thrifty Stoker rank %i: a piece of coal burns %i ticks', (rank, burns) => {
    const rules = { ...base, rates: skills(0, rank) };
    const lit = start(rules, 60, 1);
    expect(lit.fire.burnTicksLeft).toBe(burns);
    expect(later(rules, lit, burns - 1).status).toBe('working');
    expect(later(rules, lit, burns).status).toBe('no_fuel');
  });

  it('keeps work and fire when the skill changes in the middle of a bar, and time already passed counts at the old speed', () => {
    const lit = start(base);
    const faster = later({ ...base, rates: skills(3, 5) }, lit, 3000);
    expect(faster).toMatchObject({ completed: 0, fire: { workTicks: Math.floor(3000 * 1000 / 1120), burnTicksLeft: Math.round(9000 * 1.2), speedPermille: 1120 } });
    expect(later({ ...base, rates: skills(3, 5) }, faster, 3000 + 5358 - 2678).completed).toBe(1);
    const back = later({ ...base, rates: skills(0, 0) }, faster, 3000);
    expect(back.fire).toMatchObject({ burnTicksLeft: 9000, speedPermille: 1000 });
    expect(back.fire.workTicks).toBeGreaterThan(2990);
    expect(back.fire.workTicks).toBeLessThanOrEqual(3000);
    // Nothing is written for somebody without the skills.
    expect(later({ ...base, rates: skills(0, 0) }, lit, 100).fire).toBe(lit.fire);
  });

  it('Clean Pour: a free bar leaves its ore in the furnace, and the furnace goes on with it', () => {
    expect([0, 1, 3].map(cleanPourPercent)).toEqual([0, 3, 9]);
    const lit = start(base, 3);
    expect(later(base, lit, 18_000)).toMatchObject({ completed: 3, slots: [null, expect.anything(), { itemKind: 'iron_bar', quantity: 3 }] });
    const lucky = later({ ...base, freeUnits: () => 1 }, lit, 18_000);
    expect(lucky).toMatchObject({ completed: 3, status: 'working', slots: [{ itemKind: 'iron_ore', quantity: 1 }, expect.anything(), { itemKind: 'iron_bar', quantity: 3 }] });
  });
});

it('Cooper, Crank Arm on the press and Timetable at the first and last rank', () => {
  expect([0, 1, 3].map((rank) => cooperedBatch(24, rank))).toEqual([24, 26, 31]);
  expect([0, 1, 5].map((rank) => pressTicks(6000n, rank))).toEqual([6000n, 5769n, 5000n]);
  expect([stacksPerStop({}), stacksPerStop({ timetable: 1 })]).toEqual([1, 2]);
});

it('reads its ranks from the trained nodes, and skills that wait for their subject give nothing', () => {
  expect(industrySkillEffects(registry, {})).toEqual({
    workshop: {}, crank: 0, stoker: 0, bellows: 0, cooper: 0, pour: 0, eye: false, flow: false, engineer: false,
  });
  expect(industrySkillEffects(registry, { ind_belt: 3, ind_crank: 5, ind_bellows: 2, ind_eye: 1, ind_engineer: 1, ind_oil: 3, ind_foundry: 1 }))
    .toEqual({ workshop: { belt: 3, crank: 5, engineer: 1 }, crank: 5, stoker: 0, bellows: 2, cooper: 0, pour: 0, eye: true, flow: false, engineer: true });
});
