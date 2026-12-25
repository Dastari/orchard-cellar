import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import type { MachineContentDefinition } from '../content/machine-definition.js';
import type { WorkshopRanks } from '../industry-skills.js';
import {
  chargeJar, createWorks, emptyMachine, footprint, key, machineCatalogue, machineView, run,
  type Direction, type Ground, type Machine, type MachineCatalogue, type Site, type Works,
} from './index.js';

/** The numbers of turning power as they were until 0.105.0. Nobody's workshop may run slower than it did with them. */
const BEFORE: Readonly<Record<string, number>> = { storm_jar: 2, waterwheel: 4, steam_engine: 8, mill: 2, sawmill: 2, press: 2, crusher: 4 };
const registry = bootstrapContentRegistry(), now = machineCatalogue(registry);
const before = machineCatalogue({
  ...registry, machines: new Map([...registry.machines].map(([id, row]) => {
    const number = BEFORE[id.slice(8)];
    if (number === undefined) return [id, row];
    return [id, (row.power ? { ...row, power: { ...row.power, need: number } } : { ...row, engine: { ...row.engine, gives: number } }) as MachineContentDefinition];
  })),
});

type Place = readonly [kind: string, x: number, y: number, direction?: Direction, stores?: Partial<Machine>];
interface Layout { readonly places: readonly Place[]; readonly water?: (x: number, y: number) => boolean }
const some = (kind: string, count: number) => [{ kind, count }];
const river = (x: number) => x === 0;
const site = (machines: MachineCatalogue, water: (x: number, y: number) => boolean): Site => ({
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true, claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }),
  terrain: ({ tileX, tileY }): Ground => (water(tileX, tileY) ? 'water' : 'floor'),
});
function build(places: readonly Place[], skills?: WorkshopRanks): Works {
  const works = createWorks('a');
  works.machines = places.map(([kind, tileX, tileY, direction = 'east', stores], i) => {
    const m = { ...emptyMachine({ id: i + 1, kind, spaceId: 1, tileX, tileY, direction }), ...structuredClone(stores ?? {}) };
    return kind === 'storm_jar' && !m.burning ? { ...m, burning: { kind: 'storm', left: 1_800_000 } } : m;
  });
  return skills ? { ...works, skills: { 0: skills } } : works;
}
/** How fast every machine that takes turning power runs in this step: 1 is as fast as it can. */
const speeds = (works: Works, machines: MachineCatalogue) => works.machines.flatMap((m) => {
  const power = machines.machines.get(m.kind)!.power > 0 ? machineView(works, m.id, machines)!.power : null;
  return power && m.power > 0 ? [[m.id, m.power / power.need] as const] : [];
});

/** The workshops our tests, measurements and pictures are made with. */
const LAYOUTS: Record<string, Layout> = {
  'a wheel and a mill': { places: [['waterwheel', 1, 1], ['mill', 2, 1, 'east', { input: some('wood', 32) }]], water: river },
  'a wheel, a shaft and a mill': { places: [['waterwheel', 1, 1], ['shaft', 2, 1], ['mill', 3, 1, 'east', { input: some('wood', 20) }]], water: river },
  'a wheel for two mills round a gearbox': {
    places: [['waterwheel', 1, 1], ['shaft', 2, 1], ['gearbox', 3, 1], ['mill', 4, 1, 'east', { input: some('wood', 30) }], ['mill', 3, 2, 'east', { input: some('wood', 30) }]], water: river,
  },
  'a wheel and a press': { places: [['waterwheel', 1, 1], ['press', 2, 1, 'east', { input: some('apple', 5) }]], water: river },
  'a sawmill and a crusher on one wheel': {
    places: [
      ['waterwheel', 1, 1], ['sawmill', 2, 2, 'east', { input: some('wood', 12) }], ['hopper', 5, 3, 'north', { input: some('stone', 24) }], ['belt_corner', 5, 2],
      ['shaft', 5, 1], ['crusher', 6, 2], ['belt_straight', 8, 2], ['bin', 9, 2],
    ], water: river,
  },
  'a steam sawmill with hopper, belts and bin': {
    places: [
      ['boiler', 0, -1, 'east', { fuel: some('coal', 20) }], ['steam_engine', 1, -1], ['hopper', 0, 0, 'east', { input: some('wood', 28) }], ['belt_straight', 1, 0],
      ['sawmill', 2, 0], ['belt_straight', 5, 0], ['bin', 6, 0],
    ], water: (x) => x < 0,
  },
  'an engine for a sawmill and four crushers': {
    places: [
      ['boiler', 0, -1, 'east', { fuel: some('coal', 20) }], ['steam_engine', 1, -1], ['sawmill', 2, 0, 'east', { input: some('wood', 12) }],
      ...[5, 7, 9, 11].map((x): Place => ['crusher', x, 0, 'east', { input: some('stone', 20) }]),
    ], water: (x) => x < 0,
  },
  'a steam press beside a mill on a wheel': {
    places: [
      ['boiler', 1, 5, 'east', { fuel: some('coal', 32) }], ['steam_engine', 2, 5], ['shaft', 3, 5], ['press', 4, 5, 'east', { input: some('apple', 4) }],
      ['waterwheel', 1, 2], ['shaft', 2, 2], ['mill', 3, 2], ['hopper', 3, 1, 'south', { input: some('wood', 32) }], ['belt_straight', 4, 2], ['belt_straight', 5, 2],
      ['belt_straight', 6, 2], ['bin', 7, 2],
    ], water: river,
  },
  'a steam press whose belt has a bin': {
    places: [
      ['boiler', 1, 3, 'east', { fuel: some('coal', 10) }], ['steam_engine', 2, 3], ['shaft', 3, 3], ['press', 4, 3, 'east', { input: some('apple', 8) }], ['belt_straight', 5, 3],
      ['belt_straight', 6, 3], ['bin', 7, 3],
    ], water: river,
  },
  'a wheel and an engine that want the same water': {
    places: [
      ['waterwheel', 1, 0], ['mill', 2, 0, 'east', { input: some('wood', 6) }], ['boiler', 0, 1, 'south', { fuel: some('coal', 3) }], ['steam_engine', 0, 2, 'south'],
      ['mill', 0, 3, 'south', { input: some('wood', 6) }],
    ], water: (x, y) => x === 0 && y === 0,
  },
  'two wheels, an engine and a jar on one line that is too long for them': {
    places: [
      ['waterwheel', 1, 1], ['gearbox', 2, 1], ['waterwheel', 1, 2], ['gearbox', 2, 2], ['boiler', 1, 5, 'east', { fuel: some('coal', 20) }], ['steam_engine', 2, 5],
      ['gearbox', 3, 5], ['shaft', 3, 4, 'north'], ['gearbox', 3, 3], ['shaft', 2, 3, 'north'], ['storm_jar', 4, 3], ['shaft', 3, 2],
      ...[4, 6, 8, 10].map((x): Place => ['crusher', x, 6, 'east', { input: some('stone', 24) }]), ['mill', 3, 1, 'east', { input: some('wood', 30) }],
      ...[4, 7].map((x): Place => ['sawmill', x, 2, 'east', { input: some('wood', 24) }]),
    ], water: river,
  },
  'eight lines of a wheel, a mill and belts into a bin': {
    places: Array.from({ length: 8 }, (_, line): Place[] => {
      const y = line * 4 + 2;
      return [
        ['waterwheel', 1, y], ['shaft', 2, y], ['mill', 3, y], ['hopper', 3, y - 1, 'south', { input: some('wood', 32) }],
        ...Array.from({ length: 11 }, (_, x): Place => ['belt_straight', 4 + x, y]), ['bin', 15, y],
      ];
    }).flat(), water: river,
  },
  'five lines with a splitter': {
    places: Array.from({ length: 5 }, (_, line): Place[] => {
      const y = line * 4 + 2;
      return [
        ['waterwheel', 1, y], ['shaft', 2, y], ['mill', 3, y], ['hopper', 3, y - 1, 'south', { input: some('wood', 32) }],
        ...[4, 5, 6, 7].map((x): Place => ['belt_straight', x, y]), ['splitter', 8, y], ['bin', 8, y + 1],
      ];
    }).flat(), water: river,
  },
};
// Every recipe of every machine on a shaft: one to six of them on one engine, on a shaft and on a gearbox.
for (const spec of now.machines.values()) {
  if (spec.engine.type !== 'process' || spec.power === 0) continue;
  const width = Math.max(...spec.at.east!.cells.map(({ x }) => x)) + 1, row = -Math.min(...spec.at.east!.shaftIn.map(({ y }) => y));
  for (const { id, inputs, ticks } of spec.processes) for (const link of ['shaft', 'gearbox']) for (const many of spec.throughShaft ? [1, 3, 6] : [1]) {
    LAYOUTS[`${many} × ${spec.kind} on a ${link}, ${id.slice(8)}`] = {
      places: [
        // Six drums that share an engine need hours for one hide.
        ['boiler', 0, 0, 'east', { fuel: some('coal', ticks > 10_000 ? 99 : 32) }], ['steam_engine', 1, 0], [link, 2, 0],
        ...Array.from({ length: many }, (_, i): Place => [spec.kind, 3 + i * width, row, 'east', { recipe: id, input: inputs.map((s) => ({ kind: s.kind, count: s.count * 4 })), ...(spec.burns[0] ? { fuel: some(spec.burns[0], 8) } : {}) }]),
      ], water: (_, y) => y === -1,
    };
  }
}

describe('the raised numbers of turning power', () => {
  it('are four times what they were, and a crusher asks for less than that', () => {
    const number = (catalogue: MachineCatalogue, kind: string) => { const { engine, power } = catalogue.machines.get(kind)!; return 'gives' in engine ? engine.gives : power; };
    expect(Object.fromEntries(Object.keys(BEFORE).map((kind) => [kind, number(before, kind)]))).toEqual(BEFORE);
    expect(Object.fromEntries(Object.keys(BEFORE).map((kind) => [kind, number(now, kind)])))
      .toEqual({ storm_jar: 8, waterwheel: 16, steam_engine: 32, mill: 8, sawmill: 8, press: 8, crusher: 10 });
    // What came later is measured by them: a lift takes as much as a mill, a horse gives as much as a jar, and a hand the least.
    const later = { bucket_lift: 8, millstone: 8, juice_press: 8, essence_still: 8, packing_table: 4, spinning_frame: 4, power_loom: 8, paper_mill: 4, power_lathe: 4, power_mixer: 4, fed_furnace: 4, drum_tannery: 8, foundry: 4, tunnel_kiln: 4, trip_hammer: 8, water_pump: 4, crane_arm: 2, barrel_filler: 2, hand_crank: 2, horse_walk: 8, windmill: 24 };
    expect([...now.machines.values()].filter(({ engine, power }) => 'gives' in engine || power > 0).map(({ kind }) => kind).sort()).toEqual([...Object.keys(BEFORE), ...Object.keys(later)].sort());
    expect(Object.fromEntries(Object.keys(later).map((kind) => [kind, number(now, kind)]))).toEqual(later);
    // One rope carries a water wheel and a half.
    expect(now.machines.get('rope_drive')!.engine).toMatchObject({ carries: 24 });
  });
  it.each(Object.entries(LAYOUTS))('make nothing slower: %s', (_, { places, water = () => false }) => {
    for (const skills of [undefined, { wind: 2, gears: 1, belt: 1, stoker: 2, steam: 1 }]) {
      const at = [before, now].map((machines) => ({ machines, site: site(machines, water), works: build(places, skills), made: new Map<string, number>() }));
      const [old, raised] = at as [typeof at[0], typeof at[0]];
      let some = 0;
      for (const steps of [1, 9, 90, 400, 1500, 6000, 24_000, 200_000]) {
        for (const side of at) {
          const done = run(side.works, side.site, steps);
          side.works = done.works;
          for (const { process, units } of done.made) side.made.set(process, (side.made.get(process) ?? 0) + units);
        }
        if (steps === 1) {
          const fast = new Map(speeds(raised.works, now));
          for (const [id, speed] of speeds(old.works, before)) expect(fast.get(id), `machine ${id}`).toBeGreaterThanOrEqual(speed - 0.001);
        }
        for (const [process, units] of old.made) { some += units; expect(raised.made.get(process), `${process} after ${steps} more steps`).toBeGreaterThanOrEqual(units); }
      }
      expect(some).toBeGreaterThan(0);
      // The same goods for the same coal, or for less.
      const coal = (works: Works) => works.machines.reduce((sum, m) => sum + m.fuel.reduce((n, s) => n + s.count, 0) + (m.burning ? m.burning.left / 1e9 : 0), 0);
      expect(coal(raised.works)).toBeGreaterThanOrEqual(coal(old.works));
    }
  });
  it('slow no machine down in any jumble of machines', () => {
    let seed = 23, driven = 0, faster = 0;
    const roll = (n: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
    const kinds = ['waterwheel', 'waterwheel', 'boiler', 'steam_engine', 'storm_jar', 'gearbox', 'gearbox', 'gearbox', 'gearbox', 'shaft', 'mill', 'sawmill', 'press', 'crusher', 'crusher'];
    for (let round = 0; round < 400; round++) {
      const places: Place[] = [], taken = new Set<string>();
      const add = (...place: Place) => {
        const tiles = footprint(build([place]).machines[0]!, now).map(key);
        if (tiles.some((tile) => taken.has(tile))) return;
        tiles.forEach((tile) => taken.add(tile));
        places.push(place);
      };
      for (let i = 0; i < 70; i++) {
        const kind = kinds[roll(kinds.length)]!, spec = now.machines.get(kind)!, x = roll(9), y = roll(9), direction = spec.facings[roll(spec.facings.length)]!;
        if (kind === 'boiler') { // with the engine it belongs to
          add('boiler', x, y, 'east', { fuel: some('coal', 5) });
          add('steam_engine', x + 1, y, 'east');
        } else add(kind, x, y, direction, spec.processes[0] ? { input: spec.processes[0].inputs.map((s) => ({ kind: s.kind, count: s.count })) } : {});
      }
      // Every place without a machine is water.
      const water = (x: number, y: number) => !taken.has(key({ spaceId: 1, tileX: x, tileY: y }));
      const [old, raised] = [before, now].map((machines) => new Map(speeds(run(build(places), site(machines, water), 1).works, machines))) as [Map<number, number>, Map<number, number>];
      for (const [id, speed] of old) {
        driven++;
        expect(raised.get(id), `round ${round}, machine ${id}`).toBeGreaterThanOrEqual(speed - 0.002);
        if (raised.get(id)! > speed + 0.01) faster++;
      }
    }
    expect([driven > 300, faster > 25]).toEqual([true, true]);
  });
  it('leave a storm jar and the steam put by as long as they lasted', () => {
    const lasts = (machines: MachineCatalogue, kind: string) => {
      let works = build([['storm_jar', 0, 0], ['gearbox', 1, 0], [kind, 2, -Math.min(...machines.machines.get(kind)!.at.east!.shaftIn.map(({ y }) => y))]]);
      works.machines[0]!.burning = null;
      works = chargeJar(works, 1, 1800, machines)!;
      let steps = 0;
      for (; works.machines[0]!.burning && steps < 5000; steps++) {
        Object.assign(works.machines[2]!, { input: some(kind === 'press' ? 'apple' : kind === 'crusher' ? 'stone' : 'wood', 8), output: [] });
        works = run(works, site(machines, () => false), 1).works;
      }
      return steps;
    };
    for (const kind of ['mill', 'sawmill', 'press', 'crusher']) expect([lasts(now, kind), lasts(before, kind)], kind).toEqual([900, 900]);
    const steam = (machines: MachineCatalogue) => {
      let works = build([['boiler', 1, 1], ['steam_engine', 2, 1], ['press', 3, 1, 'east', { input: some('apple', 5) }]], { steam: 1 });
      works.machines[0]!.steam = 2_400_000;
      let steps = 0;
      for (; works.machines[0]!.steam && steps < 5000; steps++) works = run(works, site(machines, river), 1).works;
      return steps;
    };
    expect([steam(now), steam(before)]).toEqual([1200, 1200]);
  });
});
