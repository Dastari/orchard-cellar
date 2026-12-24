import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { parseContentDefinition, type ProcessContentDefinition } from '../content/definitions.js';
import type { MachineContentDefinition } from '../content/machine-definition.js';
import type { ContentRegistry } from '../content/registry.js';
import type { ContainerSnapshot } from '../item-containers.js';
import { fuelBurnTicks } from '../station-fire.js';
import {
  STEP_TICKS, bootstrapMachineCatalogue, chargeJar, command, createWorks, emptyMachine, footprint, jobOf, key, machineCatalogue, machineView, missingFor, readWorks, run,
  step, total, writeWorks, type Command, type Direction, type Machine, type Plan, type Site, type Works,
} from './index.js';

/** A furnace with two inputs, fuel and shaft, and a wide saw that lets its shaft through. No code knows either. */
const side = (at: string, flow: string, x = 0, y = 0) => ({ side: at, x, y, flow });
const item = (port: ReturnType<typeof side>) => ({ ...port, medium: 'item' });
const rows = [
  {
    id: 'machine:test_furnace', kind: 'machine', schemaVersion: 1, displayName: 'Test Furnace', order: 900,
    cost: [{ item: 'item:stone', count: 3 }], footprint: [{ x: 0, y: 0, ground: 'floor' }],
    ports: ['north', 'west', 'south'].map((s) => item(side(s, 'in'))).concat(item(side('east', 'out'))),
    stores: [{ role: 'input', medium: 'item', room: 20 }, { role: 'output', medium: 'item', room: 6 }, { role: 'fuel', medium: 'item', room: 5 }],
    engine: { type: 'process', stationTag: 'station.test_furnace', speedPermille: 1000 },
    fuel: { accepts: ['item:coal', 'item:wood'], burnPermille: 1000 },
  },
  {
    id: 'machine:test_saw', kind: 'machine', schemaVersion: 1, displayName: 'Test Saw', order: 910, facings: ['east', 'south'],
    cost: [{ item: 'item:stone', count: 1 }],
    footprint: [{ x: 0, y: 0, ground: 'floor' }, { x: 1, y: 0, ground: 'floor' }, { x: 0, y: -1, ground: 'floor' }, { x: 1, y: -1, ground: 'floor' }],
    ports: [item(side('west', 'in')), item(side('east', 'out', 1))],
    shaft: { ports: [side('west', 'in', 0, -1), side('east', 'out', 1, -1)], through: true },
    stores: [{ role: 'input', medium: 'item', room: 16 }, { role: 'output', medium: 'item', room: 16 }],
    engine: { type: 'process', stationTag: 'station.test_saw', speedPermille: 1000, defaultProcess: 'process:test_plank' },
    power: { need: 12 },
  },
  {
    id: 'process:test_steel', kind: 'process', schemaVersion: 1, stationTag: 'station.test_furnace', ticksPerUnit: 100,
    input: { item: 'item:iron_bar', count: 2 }, moreInputs: [{ item: 'item:coal', count: 1 }],
    outputs: [{ item: 'item:gold_bar', count: 1 }, { item: 'item:stone', count: 1 }],
  },
  {
    id: 'process:test_glass', kind: 'process', schemaVersion: 1, stationTag: 'station.test_furnace', ticksPerUnit: 60,
    input: { item: 'item:sand', count: 2 }, outputs: [{ item: 'item:must', count: 1 }],
  },
  {
    id: 'process:test_beam', kind: 'process', schemaVersion: 1, stationTag: 'station.test_saw', ticksPerUnit: 40,
    input: { item: 'item:wood', count: 2 }, outputs: [{ item: 'item:pomace', count: 1 }],
  },
  {
    id: 'process:test_plank', kind: 'process', schemaVersion: 1, stationTag: 'station.test_saw', ticksPerUnit: 20,
    input: { item: 'item:wood', count: 1 }, outputs: [{ item: 'item:plank', count: 6 }],
  },
].map((row) => parseContentDefinition(row.kind, row));
const base = bootstrapContentRegistry();
const registry: ContentRegistry = {
  ...base,
  machines: new Map([...base.machines, ...rows.filter((r): r is MachineContentDefinition => r.kind === 'machine').map((r) => [r.id, r] as const)]),
  processes: new Map([...base.processes, ...rows.filter((r): r is ProcessContentDefinition => r.kind === 'process').map((r) => [r.id, r] as const)]),
};
const machines = machineCatalogue(registry);
const site: Site = {
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileX }) => (tileX === 0 ? 'water' : 'floor'),
};
const dry: Site = { ...site, terrain: () => 'floor' };

function build(...plans: [kind: string, x: number, y: number, direction?: Direction][]) {
  const works = createWorks('a');
  works.revision = plans.length;
  works.machines = plans.map(([kind, tileX, tileY, direction = 'east'], i) => emptyMachine({ id: i + 1, kind, spaceId: 1, tileX, tileY, direction }));
  return works;
}
const steps = (w: Works, n: number, s = site) => run(w, s, n).works;
const bag = (...slots: [string, number][]): ContainerSnapshot => ({
  id: 'bag', capacity: 12, slots: Array.from({ length: 12 }, (_, i) => (slots[i] ? { itemKind: slots[i][0], quantity: slots[i][1] } : null)),
});
function send(w: Works, c: Command, inventory = bag(['wood', 20], ['coal', 20], ['iron_bar', 20], ['sand', 20], ['stone', 20])) {
  return command(w, w.revision, site, inventory, c);
}
function sent(...args: Parameters<typeof send>) {
  const result = send(...args);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe('machines from content', () => {
  it('takes the inputs of one recipe and waits, by name, for the ones that are missing', () => {
    let w = build(['test_furnace', 2, 2]);
    const spec = machines.machines.get('test_furnace')!;
    const furnace = () => w.machines[0]!;
    expect(missingFor(furnace(), spec)).toEqual(['sand', 'iron_bar', 'coal']);
    w = sent(w, { op: 'deposit', id: 1, stack: { kind: 'iron_bar', count: 4 } }).works;
    w = steps(w, 1);
    expect(furnace()).toMatchObject({ state: 'needs_input', progress: 0 });
    expect(missingFor(furnace(), spec)).toEqual(['coal']);
    // Sand belongs to another recipe: mixed in, neither would ever run.
    expect(send(w, { op: 'deposit', id: 1, stack: { kind: 'sand', count: 1 } })).toEqual({ ok: false, error: 'rejected' });
    // Coal is an input and a fuel. Whoever loads it can say which.
    w = sent(w, { op: 'deposit', id: 1, stack: { kind: 'coal', count: 3 }, store: 'input' }).works;
    expect(jobOf(furnace(), spec)?.id).toBe('process:test_steel');
    expect(steps(w, 1).machines[0]!.state).toBe('no_fuel');
    w = sent(w, { op: 'deposit', id: 1, stack: { kind: 'wood', count: 1 }, store: 'fuel' }).works;
    w = steps(w, 49);
    expect(furnace()).toMatchObject({ state: 'working', progress: 98_000, making: 'process:test_steel', input: [{ kind: 'iron_bar', count: 4 }, { kind: 'coal', count: 3 }] });
    w = steps(w, 1);
    expect(furnace().output).toEqual([{ kind: 'gold_bar', count: 1 }, { kind: 'stone', count: 1 }]);
    expect(furnace().input).toEqual([{ kind: 'iron_bar', count: 2 }, { kind: 'coal', count: 2 }]);
    expect(furnace().burning).toEqual({ kind: 'wood', left: (fuelBurnTicks('wood') - 100) * 1000 });
    w = steps(w, 500);
    expect(furnace()).toMatchObject({ state: 'needs_input', input: [{ kind: 'coal', count: 1 }] });
    expect(missingFor(furnace(), spec)).toEqual(['iron_bar']);
    // The rest of the lit piece waits for the next load.
    expect(furnace().burning!.left).toBe((fuelBurnTicks('wood') - 200) * 1000);
  });

  it('follows a chosen recipe and drops the work begun on another', () => {
    let w = build(['waterwheel', 1, 1], ['test_saw', 2, 2]);
    w = sent(w, { op: 'deposit', id: 2, stack: { kind: 'wood', count: 5 } }).works;
    w = steps(w, 4);
    expect(w.machines[1]).toMatchObject({ making: 'process:test_plank', progress: 8000, state: 'working', power: 12 });
    expect(send(w, { op: 'choose', id: 2, recipe: 'process:test_steel' })).toEqual({ ok: false, error: 'invalid' });
    w = sent(w, { op: 'choose', id: 2, recipe: 'process:test_beam' }).works;
    expect(w.machines[1]).toMatchObject({ making: null, progress: 0 });
    w = steps(w, 100);
    expect(w.machines[1]).toMatchObject({ output: [{ kind: 'pomace', count: 2 }], input: [{ kind: 'wood', count: 1 }], state: 'needs_input' });
    w = sent(w, { op: 'choose', id: 2, recipe: null }).works;
    expect(steps(w, 100).machines[1]!.output).toEqual([{ kind: 'pomace', count: 2 }, { kind: 'plank', count: 6 }]);
  });

  it('lets a shaft through a wide machine, also while that one is turned off', () => {
    let w = build(['waterwheel', 1, 1], ['test_saw', 2, 2], ['test_saw', 4, 2]);
    w.machines[2]!.input = [{ kind: 'wood', count: 1 }];
    w.machines[1]!.enabled = false;
    w = steps(w, 1);
    expect(w.machines.map((m) => m.state)).toEqual(['working', 'off', 'working']);
    expect(footprint({ kind: 'test_saw', spaceId: 1, tileX: 2, tileY: 2, direction: 'south' }, machines).map(key))
      .toEqual(['1/2/2', '1/2/3', '1/3/2', '1/3/3']);
    expect(send(build(), { op: 'place', plan: { kind: 'test_saw', spaceId: 1, tileX: 3, tileY: 3, direction: 'west' } })).toEqual({ ok: false, error: 'invalid' });
  });

  it('has a state of its own for every cause of standing still', () => {
    const state = (w: Works, id: number, s = site) => step(w, s).machines[id - 1]!.state;
    const wood = [{ kind: 'wood', count: 4 }];
    let w = build(['test_saw', 2, 2]);
    expect(state(w, 1)).toBe('needs_input');
    w.machines[0]!.input = wood;
    expect(state(w, 1)).toBe('no_power');
    w = build(['waterwheel', 1, 1], ['test_saw', 2, 2], ['test_saw', 4, 2]);
    w.machines[1]!.input = wood;
    expect(state(w, 2)).toBe('working');
    expect(state(w, 1, dry)).toBe('no_water');
    w.machines[2]!.input = wood;
    expect(state(w, 2)).toBe('low_power'); // 16 for two that need 12 each
    w.machines[1]!.output = [{ kind: 'plank', count: 11 }];
    expect([state(w, 2), state(w, 3)]).toEqual(['output_full', 'working']);
    w.machines[1]!.enabled = false;
    expect(state(w, 2)).toBe('off');
    w.machines[1]!.enabled = true;
    expect(state(w, 2, { ...site, terrain: (t) => (t.tileX === 3 ? 'blocked' : site.terrain(t)) })).toBe('bad_site');
    w = build(['boiler', 1, 5], ['steam_engine', 2, 5], ['mill', 3, 5]);
    w.machines[2]!.input = wood;
    expect([1, 2, 3].map((id) => state(w, id))).toEqual(['no_fuel', 'no_fuel', 'no_power']);
    w.machines[0]!.fuel = [{ kind: 'coal', count: 1 }];
    expect([1, 2, 3].map((id) => state(w, id))).toEqual(['working', 'working', 'working']);
    expect([1, 2, 3].map((id) => state(w, id, dry))).toEqual(['no_water', 'no_water', 'no_power']);
    w = build(['belt_straight', 2, 2]);
    expect(state(w, 1)).toBe('idle');
    w.machines[0]!.input = [{ kind: 'wood', count: 1 }];
    expect(state(w, 1)).toBe('working');
    expect(steps(w, 9).machines[0]!.state).toBe('output_full');
  });

  it('turns a machine out of a storm jar until the charge is used up, and only while it is needed', () => {
    let w = build(['storm_jar', 2, 2], ['mill', 3, 2]);
    const jar = () => w.machines[0]!, mill = () => w.machines[1]!;
    const view = () => { const at = machineView(w, 1, machines); return at && [at.state, at.charge]; };
    w = steps(w, 1);
    expect(view()).toEqual(['no_charge', { leftTicks: 0, totalTicks: 1800 }]);
    w = chargeJar(w, 1, 60, machines)!;
    // Nothing to turn: it keeps what it holds.
    w = steps(w, 50);
    expect(view()?.[1]).toEqual({ leftTicks: 60, totalTicks: 1800 });
    mill().input = [{ kind: 'wood', count: 10 }];
    w = steps(w, 10);
    expect([jar().state, mill().state, mill().power]).toEqual(['working', 'working', 8]);
    expect(view()?.[1]).toEqual({ leftTicks: 60 - 10 * STEP_TICKS, totalTicks: 1800 });
    // A lesser charge changes nothing, a greater one fills it up to what the glass holds.
    expect(chargeJar(w, 1, 20, machines)).toBeNull();
    expect(chargeJar(w, 2, 60, machines)).toBeNull();
    expect(readWorks(writeWorks(chargeJar(w, 1, 5000, machines)!), machines, 0).machines[0]!.burning?.left).toBe(1800 * 1000);
    w = steps(w, 60 / STEP_TICKS);
    expect([jar().state, jar().burning, mill().state]).toEqual(['no_charge', null, 'no_power']);
  });

  it('spares a storm jar as long as a water wheel turns enough', () => {
    let w = build(['waterwheel', 1, 1], ['mill', 2, 1], ['storm_jar', 3, 1]);
    w.machines[1]!.input = [{ kind: 'wood', count: 10 }];
    w = steps(chargeJar(w, 3, 600, machines)!, 20);
    expect([w.machines[1]!.state, w.machines[2]!.burning?.left]).toEqual(['working', 600 * 1000]);
  });

  it('keeps a machine whose row is gone, with everything in it, and lets the goods be taken out', () => {
    const w = build(['lost_machine', 2, 2], ['belt_straight', 3, 2]);
    w.machines[0]!.input = [{ kind: 'wood', count: 3 }];
    const stored = readWorks(writeWorks(steps(w, 50)), machines, 0);
    expect(stored.machines[0]).toMatchObject({ kind: 'lost_machine', state: 'bad_site', input: [{ kind: 'wood', count: 3 }] });
    expect(send(stored, { op: 'remove', id: 1 })).toEqual({ ok: false, error: 'invalid' });
    expect(sent(stored, { op: 'withdraw', id: 1, stack: { kind: 'wood', count: 3 } }).works.machines[0]!.input).toEqual([]);
  });

  it('is not told apart by hand and belt: both fill the same store and empty the same one', () => {
    let w = build(['hopper', 1, 2], ['test_saw', 2, 2], ['belt_straight', 4, 2], ['bin', 5, 2], ['waterwheel', 1, 1]);
    w.machines[0]!.input = [{ kind: 'wood', count: 3 }];
    w = sent(w, { op: 'deposit', id: 2, stack: { kind: 'wood', count: 2 } }).works;
    w = steps(w, 2);
    expect(w.machines[1]!.input).toEqual([{ kind: 'wood', count: 4 }]);
    w = steps(w, 9);
    const taken = sent(w, { op: 'withdraw', id: 2, stack: { kind: 'plank', count: total(w.machines[1]!.output) } });
    expect(taken.works.machines[1]!.output).toEqual([]);
    w = steps(taken.works, 1000);
    expect(total(w.machines[3]!.input) + 1 * total(w.machines[2]!.input) + total(w.machines[1]!.output)
      + taken.inventory.slots.reduce((n, s) => n + (s?.itemKind === 'plank' ? s.quantity : 0), 0)).toBe(30);
  });

  it('refuses a stale window, but not because the workshop ran on', () => {
    const w = build(['hopper', 2, 2]);
    const later = steps(w, 100);
    expect(later.revision).toBe(w.revision);
    const first = command(later, w.revision, site, bag(['wood', 5]), { op: 'deposit', id: 1, stack: { kind: 'wood', count: 5 } });
    if (!first.ok) throw new Error(first.error);
    // The other player still looks at the revision before.
    expect(command(first.works, w.revision, site, bag(['wood', 5]), { op: 'deposit', id: 1, stack: { kind: 'wood', count: 5 } })).toEqual({ ok: false, error: 'stale' });
    expect(command(first.works, first.works.revision, { ...site, actor: 'b' }, bag(), { op: 'withdraw', id: 1, stack: { kind: 'wood', count: 5 } })).toEqual({ ok: false, error: 'access' });
  });
});

describe('stored workshops', () => {
  const plain = { owner: 'a', revision: 40 };
  const old = (id: number, kind: string, rest: object) => ({
    id, kind, spaceId: 1, tileX: 2 + id, tileY: 3, direction: 'east', enabled: true, input: [], output: [], progress: 0, cursor: 0, steam: 0, power: 0, status: 'idle', ...rest,
  });
  it('takes over a workshop from before machines were content, with all goods and work done', () => {
    const w = readWorks(JSON.stringify({ ...plain, machines: [
      old(1, 'mill', { input: [{ kind: 'wood', count: 3 }], output: [{ kind: 'plank', count: 4 }], progress: 7, power: 2, status: 'running' }),
      old(2, 'press', { input: [{ kind: 'apple', count: 2 }], progress: 3000 }),
      old(3, 'hand_mill', { input: [{ kind: 'wood', count: 1 }], progress: 3 }),
      old(4, 'belt_straight', { input: [{ kind: 'stone', count: 1 }], progress: 3 }),
      old(5, 'boiler', { input: [{ kind: 'coal', count: 5 }], steam: 32 }),
      old(6, 'splitter', { cursor: 1, enabled: false, status: 'stopped' }),
    ] }), machines, 777);
    expect(w).toMatchObject({ ...plain, tick: 777 });
    const [mill, press, hand, belt, boiler, splitter] = w.machines as [Machine, Machine, Machine, Machine, Machine, Machine];
    expect(mill).toMatchObject({ progress: 14_000, input: [{ kind: 'wood', count: 3 }], output: [{ kind: 'plank', count: 4 }] });
    expect(press.progress).toBe(3_000_000); // half of 6,000 ticks
    expect([hand.progress, belt.progress]).toEqual([12_000, 6_000]);
    expect(boiler).toMatchObject({ input: [], fuel: [{ kind: 'coal', count: 5 }], burning: { kind: 'coal', left: 192_000 } }); // the 64 ticks of steam it had
    expect(splitter).toMatchObject({ cursor: 1, enabled: false, state: 'off' });
    // One more stroke finishes what was three quarters done; one more step delivers.
    expect(sent(w, { op: 'crank', id: 3 }).works.machines[2]!.output).toEqual([{ kind: 'plank', count: 4 }]);
    expect(readWorks(writeWorks(w), machines, 0)).toEqual(w);
  });
  it('writes only what is not usual, and reads back exactly what ran', () => {
    const w = steps(plant(), 300);
    expect(readWorks(writeWorks(w), machines, 0)).toEqual(w);
    const full = createWorks('a');
    full.machines = Array.from({ length: 128 }, (_, i) => ({
      ...w.machines[2]!, id: 100_000 + i, tileX: -1000 - i, input: ['iron_bar', 'coal', 'sand', 'wood'].map((kind) => ({ kind, count: 32 })),
      output: [{ kind: 'gold_bar', count: 32 }], burning: { kind: 'coal', left: 11_999_000 }, made: { part: 99_999_999, counts: Array<number>(10).fill(88) },
    }));
    expect(writeWorks(full).length).toBeLessThan(131_072 / 2);
    expect(() => readWorks(JSON.stringify({ v: 3, ...plain, machines: [] }), machines, 0)).toThrow('workshop_version_3');
  });
});

/** Water wheel and boiler on one shaft line, two saws, a furnace, belts that split and join. */
function plant() {
  const w = build(
    ['waterwheel', 1, 1], ['hopper', 1, 2], ['test_saw', 2, 2], ['belt_straight', 4, 2], ['test_saw', 4, 6], ['splitter', 5, 2],
    ['belt_straight', 5, 1, 'north'], ['bin', 5, 0], ['belt_straight', 5, 3, 'south'], ['merger', 5, 4], ['bin', 6, 4],
    ['boiler', 1, 5], ['steam_engine', 2, 5], ['shaft', 3, 5], ['hopper', 3, 6], ['test_furnace', 9, 9], ['bin', 10, 9],
  );
  const put = (i: number, store: 'input' | 'fuel', ...goods: [string, number][]) => { w.machines[i]![store] = goods.map(([kind, count]) => ({ kind, count })); };
  put(1, 'input', ['wood', 17], ['stone', 2]);
  put(14, 'input', ['wood', 9]);
  put(11, 'fuel', ['coal', 3]);
  put(15, 'input', ['iron_bar', 9], ['coal', 5]);
  put(15, 'fuel', ['wood', 1]);
  return w;
}
/** Everything counted in the wood, iron and coal it was made from. */
function worth(w: Works) {
  const count: Record<string, number> = {};
  for (const m of w.machines) for (const s of [...m.input, ...m.output, ...m.fuel]) count[s.kind] = (count[s.kind] ?? 0) + s.count;
  const n = (kind: string) => count[kind] ?? 0;
  return { wood: n('wood') + n('plank') / 6, iron: n('iron_bar') + 2 * n('gold_bar'), stone: n('stone') - n('gold_bar') };
}

describe('running without being watched', () => {
  it('gives exactly what single steps give, at any moment, and neither makes nor loses goods', () => {
    let watched = plant();
    const start = worth({ ...watched, machines: watched.machines.filter((m) => m.id !== 16) });
    for (const at of [1, 7, 60, 61, 333, 1200, 3001]) {
      while (watched.tick < at * STEP_TICKS) watched = step(watched, site);
      const away = run(plant(), site, at);
      expect(away.works).toEqual(watched);
      expect(away.steps).toBe(at);
      const now = worth({ ...watched, machines: watched.machines.filter((m) => m.id !== 16) });
      expect(now.wood).toBeCloseTo(start.wood, 6);
      expect(now.stone).toBe(start.stone);
    }
    expect(watched.machines[16]!.input).toEqual([{ kind: 'gold_bar', count: 4 }, { kind: 'stone', count: 4 }]);
  });
  it('gives the same on any jumble of machines', () => {
    let seed = 7;
    const roll = (n: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
    const kinds = [...machines.machines.keys()];
    const goods = ['wood', 'plank', 'apple', 'coal', 'iron_bar', 'sand', 'stone'];
    for (let round = 0; round < 40; round++) {
      const w = build();
      const taken = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const kind = kinds[roll(kinds.length)]!;
        const spec = machines.machines.get(kind)!;
        const m = emptyMachine({ id: i + 1, kind, spaceId: 1, tileX: roll(8), tileY: roll(8), direction: spec.facings[roll(spec.facings.length)]! });
        const tiles = footprint(m, machines).map(key);
        if (tiles.some((t) => taken.has(t))) continue;
        tiles.forEach((t) => taken.add(t));
        if (spec.burns.length) m.fuel = [{ kind: 'coal', count: 1 + roll(2) }];
        const held = spec.engine.type === 'process' ? spec.processes[roll(spec.processes.length)]!.inputs : [{ kind: goods[roll(goods.length)]!, count: 1 }];
        if (spec.room.input > 0) m.input = held.map((s) => ({ kind: s.kind, count: Math.min(spec.room.input, s.count * (1 + roll(6))) }));
        w.machines.push(m);
      }
      let watched = w;
      const wet: Site = { ...site, terrain: (t) => ((t.tileX + t.tileY) % 5 === 0 ? 'water' : 'floor') };
      const any: Site = { ...wet, terrain: (t) => (w.machines.some((m) => m.tileX === t.tileX && m.tileY === t.tileY) ? 'floor' : wet.terrain(t)) };
      for (let i = 0; i < 400; i++) watched = step(watched, any);
      expect(run(w, any, 400).works, `round ${round}`).toEqual(watched);
    }
  });
  it('falls asleep when nothing can happen any more, however long nobody comes', () => {
    const away = run(plant(), site, 10_000_000);
    expect(away).toMatchObject({ asleep: true, steps: 10_000_000 });
    expect(away.works.tick).toBe(20_000_000);
    expect(away.work).toBeLessThan(20_000);
    expect(run(away.works, site, 1).works.machines).toEqual(away.works.machines);
  });
  it('stops at its budget and goes on from there', () => {
    const whole = run(plant(), site, 4000);
    let w = plant(), left = 4000, visits = 0;
    while (left > 0) {
      const part = run(w, site, left, 500);
      expect(part.work).toBeLessThanOrEqual(500 + w.machines.length);
      ({ works: w } = part);
      left -= part.steps;
      visits++;
    }
    expect(visits).toBeGreaterThan(3);
    expect(w).toEqual(whole.works);
  });
});

describe('what a window shows about a machine', () => {
  const view = (w: Works, id: number, now?: number) => machineView(w, id, machines, now)!;
  it('names the recipe, the goods with their belts, the power and who shares it', () => {
    let w = build(['waterwheel', 1, 1], ['hopper', 1, 2], ['belt_straight', 2, 2], ['test_saw', 3, 2], ['belt_straight', 5, 2], ['bin', 6, 2], ['mill', 5, 1], ['shaft', 2, 1]);
    w.machines[1]!.input = [{ kind: 'wood', count: 20 }];
    w.machines[3]!.input = [{ kind: 'wood', count: 10 }];
    w.machines[6]!.input = [{ kind: 'wood', count: 9 }];
    w = steps(w, 20);
    const saw = view(w, 4);
    expect(saw).toMatchObject({ kind: 'test_saw', name: 'Test Saw', state: 'low_power', enabled: true, chosen: null, missing: [], freeInputs: 0, freeOutputs: 0, fuel: null });
    expect(saw.recipe).toEqual({ id: 'process:test_plank', unitTicks: 20, outputs: [{ kind: 'plank', count: 6 }] });
    expect(saw.recipes.map(({ id }) => id)).toEqual(['process:test_plank', 'process:test_beam']);
    expect(saw.inputs).toEqual([{ kind: 'wood', medium: 'item', stock: expect.any(Number), room: 16, perUnit: 1, links: [{ id: 2, kind: 'hopper', name: 'Hopper', stuck: false }] }]);
    expect(saw.outputs).toEqual([{ kind: 'plank', medium: 'item', stock: expect.any(Number), room: 16, perUnit: 6, links: [{ id: 6, kind: 'bin', name: 'Bin', stuck: false }] }]);
    expect(saw.power).toEqual({ need: 12, has: 9.6, gives: 16, others: 8, sources: [{ id: 1, kind: 'waterwheel', name: 'Water Wheel', gives: 16, stuck: false }], users: expect.arrayContaining([{ id: 4, kind: 'test_saw', name: 'Test Saw', need: 12 }, { id: 7, kind: 'mill', name: 'Mill', need: 8 }]) });
    expect(view(w, 1).power).toMatchObject({ need: 0, has: 16, gives: 16, others: 20 });
    // It is done exactly when the window says.
    const { endTick } = saw.work!;
    const before = steps(w, (endTick! - w.tick) / STEP_TICKS - 1), after = steps(before, 1);
    expect(before.machines[3]!.making).toBe('process:test_plank');
    expect(total(after.machines[3]!.output) - total(before.machines[3]!.output)).toBeGreaterThanOrEqual(5);
    expect(saw.production.perMinute).toBe(360);
  });
  it('counts what was made in the last minute and forgets it afterwards', () => {
    let w = build(['waterwheel', 1, 1], ['test_saw', 2, 2]);
    w.machines[1]!.input = [{ kind: 'wood', count: 2 }];
    w = steps(w, 20);
    expect(view(w, 2).production).toMatchObject({ lastMinute: 12, parts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 12] });
    expect(view(w, 2, w.tick + 600).production.parts).toEqual([0, 0, 0, 0, 12, 0, 0, 0, 0, 0]);
    expect(view(w, 2, w.tick + 1300).production.lastMinute).toBe(0);
  });
  it('shows fuel, what it is enough for, and what is missing', () => {
    let w = build(['test_furnace', 2, 2]);
    w.machines[0]!.input = [{ kind: 'iron_bar', count: 2 }];
    w.machines[0]!.fuel = [{ kind: 'wood', count: 2 }];
    w = steps(w, 1);
    expect(view(w, 1)).toMatchObject({
      state: 'needs_input', missing: ['coal'], recipe: { id: 'process:test_steel' }, work: null, power: null, freeInputs: 3, freeOutputs: 1,
      inputs: [{ kind: 'iron_bar', stock: 2, perUnit: 2 }, { kind: 'coal', stock: 0, perUnit: 1 }],
      fuel: { burning: null, stock: [{ kind: 'wood', count: 2 }], room: 5, accepts: ['coal', 'wood'], lastsTicks: 2 * fuelBurnTicks('wood'), forUnits: 120 },
    });
    w.machines[0]!.input.push({ kind: 'coal', count: 1 });
    w = steps(w, 10);
    expect(view(w, 1)).toMatchObject({ state: 'working', work: { done: 20, endTick: w.tick + 80 }, fuel: { burning: { kind: 'wood', leftTicks: fuelBurnTicks('wood') - 20, totalTicks: fuelBurnTicks('wood') } } });
  });
  it('shows a boiler, a store and a lost machine', () => {
    let w = build(['boiler', 1, 5], ['steam_engine', 2, 5], ['mill', 3, 5], ['bin', 8, 8], ['lost_machine', 9, 9]);
    w.machines[0]!.fuel = [{ kind: 'coal', count: 2 }];
    w.machines[2]!.input = w.machines[3]!.input = w.machines[4]!.input = [{ kind: 'wood', count: 4 }];
    w = steps(w, 1);
    expect(view(w, 1)).toMatchObject({ state: 'working', recipe: null, power: null, fuel: { burning: { leftTicks: 3998, totalTicks: 4000 }, forUnits: null } });
    expect(view(w, 3).power).toMatchObject({ need: 8, has: 8, gives: 32, others: 0 });
    expect(view(w, 4)).toMatchObject({ inputs: [], outputs: [{ kind: 'wood', stock: 4, room: 32, links: [] }], freeInputs: 4 });
    expect(view(w, 5)).toMatchObject({ name: 'lost_machine', state: 'bad_site', inputs: [{ kind: 'wood', stock: 4 }] });
    expect(machineView(w, 99, machines)).toBeNull();
  });
  it('shows where a belt, a store and a shaft come from and lead to', () => {
    let w = build(['waterwheel', 1, 1], ['shaft', 2, 1], ['mill', 3, 1], ['hopper', 1, 3], ['belt_straight', 2, 3], ['bin', 3, 3], ['hand_mill', 6, 6]);
    w.machines[2]!.input = [{ kind: 'wood', count: 9 }];
    w.machines[3]!.input = [{ kind: 'wood', count: 9 }];
    w = steps(w, 2);
    const names = (links: readonly { name: string }[]) => links.map(({ name }) => name);
    const belt = view(w, 5), hopper = view(w, 4), shaft = view(w, 2);
    expect([belt.type, names(belt.from), names(belt.to)]).toEqual(['belt', ['Hopper'], ['Bin']]);
    expect([hopper.type, names(hopper.from), names(hopper.to), hopper.room]).toEqual(['store', [], ['Bin'], 32 - total(w.machines[3]!.input)]);
    expect(shaft).toMatchObject({ type: 'shaft', state: 'working', power: { gives: 16, others: 8, sources: [{ name: 'Water Wheel', gives: 16, stuck: false }], users: [{ name: 'Mill', need: 8 }] } });
    expect([view(w, 7).turns, view(w, 3).turns]).toEqual([4, null]);
  });
});

describe('steam is worth its coal (BUG-140)', () => {
  const content = bootstrapMachineCatalogue(), world: Site = { ...site, machines: content };
  /** Coal that is burnt until the press has made one jug of must. */
  const coalForAJug = (link: 'shaft' | 'gearbox') => {
    let w = build(['boiler', 1, 5], ['steam_engine', 2, 5], [link, 3, 5], ['press', 4, 5]);
    w.machines[0]!.fuel = [{ kind: 'coal', count: 32 }];
    w.machines[3]!.input = [{ kind: 'apple', count: 1 }];
    for (let i = 0; i < 100 && !w.machines[3]!.output.length; i++) w = steps(w, 100, world);
    expect(w.machines[3]!.output).toContainEqual({ kind: 'must', count: 1 });
    return 32 - total(w.machines[0]!.fuel);
  };
  it('one jug of must takes two or three pieces of coal', () => {
    expect(coalForAJug('shaft')).toBe(3);
    expect(coalForAJug('gearbox')).toBe(2);
  });
  it('a boiler still burns through its coal, and a waterwheel needs none', () => {
    const boiler = content.machines.get('boiler')!;
    expect(fuelBurnTicks('coal') * 1000 / boiler.burnPermille).toBe(4000); // 200 seconds a piece
    expect(content.machines.get('waterwheel')!.burnPermille).toBe(0);
  });
});

describe('the sawmill and the crusher, which are content rows only', () => {
  const content = bootstrapMachineCatalogue(), world: Site = { ...site, machines: content };
  const made = (kind: string, input: [string, number], recipe: string | null = null, ticks = 1200) => {
    const w = build(['waterwheel', 1, 1], [kind, 2, 2]);
    Object.assign(w.machines[1]!, { input: [{ kind: input[0], count: input[1] }], recipe });
    return steps(w, ticks / STEP_TICKS, world).machines[1]!;
  };
  it('saws planks, beams and stone blocks', () => {
    expect(made('sawmill', ['wood', 3])).toMatchObject({ input: [], output: [{ kind: 'plank', count: 18 }], state: 'needs_input' });
    expect(made('sawmill', ['wood', 3], 'process:saw_beam')).toMatchObject({ input: [{ kind: 'wood', count: 1 }], output: [{ kind: 'beam', count: 1 }] });
    expect(made('sawmill', ['stone', 4])).toMatchObject({ input: [], output: [{ kind: 'cut_stone', count: 2 }] });
  });
  it('crushes stone and gem ore', () => {
    expect(made('crusher', ['stone', 5])).toMatchObject({ input: [], output: [{ kind: 'sand', count: 5 }] });
    for (const gem of ['amethyst', 'emerald', 'ruby', 'sapphire', 'topaz'])
      expect(made('crusher', [`${gem}_ore`, 2])).toMatchObject({ input: [], output: [{ kind: `${gem}_dust`, count: 8 }] });
  });
  it('grinds the raw goods of the spells as the mortar does', () => {
    expect(made('crusher', ['crystal_shard', 25])).toMatchObject({ input: [], output: [{ kind: 'charged_dust', count: 5 }] });
    expect(made('crusher', ['quartz', 2])).toMatchObject({ input: [], output: [{ kind: 'crystal_shard', count: 16 }] });
  });
  it('work in one line: a hopper feeds the crusher, and one shaft turns both', () => {
    let w = build(['waterwheel', 1, 1], ['sawmill', 2, 2], ['hopper', 5, 3, 'north'], ['belt_corner', 5, 2, 'east'], ['shaft', 5, 1], ['crusher', 6, 2], ['belt_straight', 8, 2], ['bin', 9, 2]);
    w.machines[1]!.input = [{ kind: 'wood', count: 1 }];
    w.machines[2]!.input = [{ kind: 'stone', count: 3 }];
    w = steps(w, 10, world);
    // They need 18 together and the wheel gives 16: both run at eight ninths.
    expect(machineView(w, 2, content)).toMatchObject({ state: 'low_power', power: { need: 8, gives: 16, others: 10 }, recipe: { id: 'process:saw_planks' } });
    w = steps(w, 2000, world);
    // The belt corner takes goods from the hopper only, so the planks stay in the sawmill for a hand to fetch.
    expect(w.machines[7]!.input).toEqual([{ kind: 'sand', count: 3 }]);
    expect(w.machines[1]!.output).toEqual([{ kind: 'plank', count: 6 }]);
  });
  it('are placed from their item, and only somebody who has one is offered them', () => {
    expect(content.offered.map(({ kind }) => kind)).not.toContain('sawmill');
    expect(content.offered.map(({ kind }) => kind)).toContain('hopper');
    const plan: Plan = { kind: 'sawmill', spaceId: 1, tileX: 3, tileY: 4, direction: 'east' };
    const place = (inventory: ContainerSnapshot) => command(build(), 0, world, inventory, { op: 'place', plan });
    expect(place(bag(['wood', 20], ['iron_bar', 20]))).toMatchObject({ ok: false });
    const placed = place(bag(['sawmill', 1]));
    if (!placed.ok) throw new Error(placed.error);
    expect(placed.inventory.slots.some(Boolean)).toBe(false);
    const taken = command(placed.works, 1, world, placed.inventory, { op: 'remove', id: 1 });
    expect(taken).toMatchObject({ ok: true, inventory: { slots: expect.arrayContaining([{ itemKind: 'sawmill', quantity: 1 }]) } });
  });
});
