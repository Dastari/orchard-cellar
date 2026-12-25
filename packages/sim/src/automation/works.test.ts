import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { AUTHORITY_HZ } from '../net-timing.js';
import type { ContainerSnapshot } from '../item-containers.js';
import {
  GAUGE_OVER, STEP_TICKS, WIND_HOLDS_TICKS, bootstrapMachineCatalogue, command, createWorks, nextWind, roomFor, run, windStrength,
  type Direction, type Machine, type Site, type Works,
} from './index.js';
import { writeWorks as storedWorks } from './stored.js';

const machines = bootstrapMachineCatalogue();
const WET = new Set<string>();
const site: Site = {
  machines, actor: 'a', automated: true, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }),
  terrain: ({ tileX, tileY }) => (WET.has(`${tileX}/${tileY}`) ? 'water' : 'floor'),
};
/** A workshop whose owner has everything. */
function shop(...water: string[]) {
  WET.clear();
  for (const tile of water) WET.add(tile);
  let works: Works = createWorks('a');
  let bag: ContainerSnapshot = { id: 'bag', capacity: 0, slots: [] };
  const send = (c: Parameters<typeof command>[4], wanted: readonly string[] = []) => {
    bag = { id: 'bag', capacity: 80, slots: Array.from({ length: 80 }, (_, i) => (wanted[i % (wanted.length + 1)] ? { itemKind: wanted[i % (wanted.length + 1)]!, quantity: 99 } : null)) };
    const result = command(works, works.revision, site, bag, c);
    if (!result.ok) throw new Error(`${c.op}: ${result.error} ${JSON.stringify(c)}`);
    works = result.works;
    return result;
  };
  const put = (kind: string, tileX: number, tileY: number, direction: Direction = 'east') => {
    send({ op: 'place', plan: { kind, tileX, tileY, direction, spaceId: 1 } }, machines.machines.get(kind)!.cost.map((s) => s.kind));
    return works.revision;
  };
  return {
    put, send,
    feed: (id: number, kind: string, count: number) => send({ op: 'deposit', id, stack: { kind, count } }, [kind]),
    run: (steps: number) => { works = run(works, site, steps).works; },
    at: (id: number): Machine => works.machines.find((m) => m.id === id)!,
    edit: (id: number, change: Partial<Machine>) => { works = { ...works, machines: works.machines.map((m) => (m.id === id ? { ...m, ...change } : m)) }; },
    get works() { return works; },
  };
}
const held = (m: Machine, kind: string) => [...m.input, ...m.output].filter((s) => s.kind === kind).reduce((n, s) => n + s.count, 0);
/** The result of taking every step alone is that of taking them all at once. */
function exact(works: Works, steps: number) {
  let alone = works;
  for (let i = 0; i < steps; i++) alone = run(alone, site, 1).works;
  const once = run(works, site, steps);
  let left = works;
  for (let done = 0; done < steps;) { const part = Math.min(steps - done, 1 + (done * 7) % 97); left = run(left, site, part).works; done += part; }
  expect(storedWorks(once.works)).toEqual(storedWorks(alone));
  expect(storedWorks(left)).toEqual(storedWorks(alone));
  return { works: once.works, work: once.work };
}

describe('wind', () => {
  it('stays between its ends, holds for a while and never jumps', () => {
    let low = 1000, high = 0;
    for (let n = 0; n < 2000; n++) {
      const tick = n * WIND_HOLDS_TICKS, wind = windStrength(tick);
      low = Math.min(low, wind); high = Math.max(high, wind);
      expect(windStrength(nextWind(tick) - 1)).toBe(wind);
      expect(Math.abs(windStrength(nextWind(tick)) - wind)).toBeLessThanOrEqual(334);
    }
    expect(low).toBeGreaterThanOrEqual(0);
    expect(low).toBeLessThan(150);
    expect(high).toBeGreaterThan(850);
    expect(high).toBeLessThanOrEqual(1000);
  });
  it('turns a windmill as hard as it blows', () => {
    const s = shop(), mill = s.put('windmill', 0, 0), box = s.put('gearbox', 2, 0), saw = ([[3, 0], [2, -1], [2, 1]] as const).map(([x, y]) => s.put('mill', x, y));
    for (const id of saw) s.feed(id, 'wood', 32);
    s.run(1);
    expect(s.at(mill).power).toBeCloseTo(4 + 20 * windStrength(STEP_TICKS) / 1000, 1);
    expect(s.at(box).state).toBe('working');
  });
});

describe('several kinds of power on one shaft', () => {
  it('add up behind a joining gear', () => {
    const s = shop('-3/0'), wheel = s.put('waterwheel', -2, 0), joint = s.put('power_joint', -1, 0), crank = s.put('hand_crank', -1, 1, 'north'), gauge = s.put('power_gauge', 0, 0);
    const mills = [1, 2, 3].map((x) => { s.put('power_joint', x, 0); const id = s.put('mill', x, x % 2 ? -1 : 1); s.feed(id, 'wood', 32); return id; });
    for (let i = 0; i < 4; i++) s.send({ op: 'crank', id: crank });
    s.run(1);
    // Joints let power in from their sides and out in front only: the mills beside them get nothing.
    expect(mills.map((id) => s.at(id).state)).toEqual(['no_power', 'no_power', 'no_power']);
    s.feed(s.put('mill', 4, 0), 'wood', 32);
    s.run(1);
    expect(s.at(wheel).power + s.at(crank).power).toBeCloseTo(8, 2);
    expect(s.at(joint).state).toBe('working');
    expect(s.at(gauge).cursor).toBe(Math.round(8 * (GAUGE_OVER - 1) / 18));
  });
  it('shows on the gauge when more is wanted than there is', () => {
    const s = shop(), crank = s.put('hand_crank', 0, 0), gauge = s.put('power_gauge', 1, 0), mill = s.put('mill', 2, 0);
    s.feed(mill, 'wood', 32);
    s.run(1);
    expect(s.at(crank).state).toBe('no_charge');
    expect(s.at(mill).state).toBe('no_power');
    s.send({ op: 'crank', id: crank });
    s.run(1);
    expect(s.at(gauge)).toMatchObject({ cursor: GAUGE_OVER, state: 'overloaded' });
    expect(s.at(mill)).toMatchObject({ state: 'low_power', power: 2 });
  });
  it('a crank goes on for as long as it was turned, and stores no more than its row says', () => {
    const s = shop(), crank = s.put('hand_crank', 0, 0), stone = s.put('millstone', 1, 1);
    s.feed(stone, 'wheat', 32);
    let strokes = 0;
    try { for (;;) { s.send({ op: 'crank', id: crank }); strokes++; } } catch { /* full */ }
    expect(strokes).toBe(30);
    s.run(1200 / STEP_TICKS - 1);
    expect(s.at(crank).state).toBe('working');
    s.run(1);
    s.run(1);
    expect(s.at(crank).state).toBe('no_charge');
  });
  it('a horse eats only while something uses its power', () => {
    const s = shop(), horse = s.put('horse_walk', 0, 0), mill = s.put('mill', 0, 1, 'east');
    s.run(50);
    expect(s.at(horse).state).toBe('no_fuel');
    s.feed(horse, 'wheat', 2);
    s.run(500);
    expect(held(s.at(horse), 'wheat') + s.at(horse).fuel[0]!.count).toBe(2);
    s.feed(mill, 'wood', 32);
    s.run(1);
    expect(s.at(horse)).toMatchObject({ state: 'working', power: 8 });
    expect(s.at(horse).fuel).toEqual([{ kind: 'wheat', count: 1 }]);
  });
  it('a clutch that is turned off lets nothing through', () => {
    const s = shop('-1/0'), wheel = s.put('waterwheel', 0, 0), clutch = s.put('clutch', 1, 0), mill = s.put('mill', 2, 0);
    s.feed(mill, 'wood', 32);
    s.run(1);
    expect(s.at(mill).state).toBe('working');
    s.send({ op: 'stop', id: clutch });
    s.run(1);
    expect(s.at(mill).state).toBe('no_power');
    expect(s.at(wheel).power).toBe(0);
  });
});

describe('sorter', () => {
  it('sends what somebody chose straight on and the rest to the sides', () => {
    const s = shop(), chest = s.put('hopper', 0, 0), sorter = s.put('sorter', 1, 0), front = s.put('bin', 2, 0), left = s.put('bin', 1, -1), right = s.put('bin', 1, 1);
    s.send({ op: 'pick', id: sorter, pick: ['tag:material.metal', 'apple'] });
    s.feed(chest, 'stone', 4); s.feed(chest, 'iron_bar', 3); s.feed(chest, 'apple', 2);
    s.run(400);
    expect(s.at(front).input.map(({ kind, count }) => [kind, count]).sort()).toEqual([['apple', 2], ['iron_bar', 3]]);
    expect(held(s.at(left), 'stone') + held(s.at(right), 'stone')).toBe(4);
    expect(held(s.at(left), 'stone')).toBe(2);
    expect(() => s.send({ op: 'pick', id: front, pick: ['apple'] })).toThrow('invalid');
    expect(() => s.send({ op: 'pick', id: sorter, pick: ['water'] })).toThrow('invalid');
  });
  it('waits when there is no room for what it holds', () => {
    const s = shop(), chest = s.put('hopper', 0, 0), sorter = s.put('sorter', 1, 0);
    s.put('bin', 2, 0);
    s.feed(chest, 'stone', 2);
    s.run(50);
    expect(s.at(sorter).state).toBe('output_full');
  });
});

describe('crane arm', () => {
  function line() {
    const s = shop('-1/1'), from = s.put('bin', 0, 0), arm = s.put('crane_arm', 1, 0), to = s.put('mill', 2, 0);
    s.put('waterwheel', 0, 1); s.put('power_joint', 1, 1, 'north');
    return { s, from, arm, to };
  }
  it('takes only what the machine in front has room for', () => {
    const { s, from, arm, to } = line();
    s.feed(from, 'stone', 5); s.feed(from, 'wood', 3);
    s.run(11);
    expect(held(s.at(arm), 'wood')).toBe(1);
    expect(s.at(arm)).toMatchObject({ state: 'working', power: 2 });
    s.run(200);
    expect(held(s.at(from), 'stone')).toBe(5);
    expect(held(s.at(from), 'wood')).toBe(0);
    expect(held(s.at(to), 'wood')).toBe(3);
  });
  it('stands still without power, with what it holds', () => {
    const { s, from, arm } = line();
    s.feed(from, 'wood', 3);
    s.run(3);
    s.send({ op: 'stop', id: s.works.machines.find(({ kind }) => kind === 'waterwheel')!.id });
    s.run(100);
    expect(s.at(arm)).toMatchObject({ state: 'no_power', input: [{ kind: 'wood', count: 1 }] });
  });
});

describe('spinning and weaving', () => {
  it('turns fibre into string and string into cloth, on the wheel that also packs', () => {
    const s = shop('-2/-1', '-2/-2'), wheel = s.put('waterwheel', -1, -1), frame = s.put('spinning_frame', 0, 0); s.put('belt_straight', 2, 0); s.put('shaft', 2, -1);
    const loom = s.put('power_loom', 3, 0); s.put('belt_straight', 5, 0); s.put('shaft', 5, -1);
    const table = s.put('packing_table', 6, 0), out = s.put('bin', 8, 0);
    s.feed(frame, 'fiber', 24); s.feed(table, 'flour', 20);
    s.run(260);
    expect(s.at(wheel).power).toBe(12);
    s.run(3000);
    expect(held(s.at(out), 'flour_sack')).toBe(2);
    expect([held(s.at(frame), 'fiber'), held(s.at(loom), 'string'), held(s.at(table), 'linen_cloth')]).toEqual([0, 0, 0]);
  });
  it('makes thread for canvas when somebody chooses it, and yarn from wool', () => {
    const s = shop('-2/-1', '-2/-2'); s.put('waterwheel', -1, -1); const frame = s.put('spinning_frame', 0, 0);
    s.send({ op: 'choose', id: frame, recipe: 'process:spin_linen_thread' }); s.feed(frame, 'fiber', 3); s.run(60);
    expect(held(s.at(frame), 'linen_thread')).toBe(1);
    s.send({ op: 'choose', id: frame, recipe: null }); s.feed(frame, 'wool', 4); s.run(100);
    expect(held(s.at(frame), 'yarn')).toBe(2);
  });
  it('is no better than a hand at the wheel and the loom: the same goods, no faster', () => {
    const recipes = [...bootstrapContentRegistry().recipes.values()];
    for (const [kind, tag] of [['spinning_frame', 'station.spin'], ['power_loom', 'station.loom'], ['paper_mill', 'station.bookbinding'], ['power_lathe', 'station.lathe'], ['power_mixer', 'station.mixer']] as const) for (const { id, inputs, outputs, ticks } of machines.machines.get(kind)!.processes) {
      const hand = recipes.find((one) => one.stationRequirement?.objectTag === tag && one.output.item === `item:${outputs[0]!.kind}`)!;
      expect(hand, id).toMatchObject({ output: { count: outputs[0]!.count }, inputs: inputs.map((s) => ({ item: `item:${s.kind}`, count: s.count })) });
      expect(ticks, id).toBeGreaterThanOrEqual((hand.workSeconds ?? 0) * AUTHORITY_HZ);
    }
  });
});

describe('a lathe, a mixer and a paper mill', () => {
  it('saws beams when somebody asks for them, and planks as before when nobody does', () => {
    const s = shop('-2/-1', '-2/0'); s.put('waterwheel', -1, 0); const mill = s.put('mill', 0, 0);
    s.feed(mill, 'wood', 1); s.run(60); expect(held(s.at(mill), 'plank')).toBe(4);
    s.send({ op: 'choose', id: mill, recipe: 'process:mill_beams' }); s.feed(mill, 'wood', 4); s.run(120);
    expect([held(s.at(mill), 'beam'), held(s.at(mill), 'plank'), held(s.at(mill), 'wood')]).toEqual([2, 4, 0]);
  });
  it('grinds bark and stirs it into tanning liquor on one shaft', () => {
    const s = shop('-2/-1', '-2/-2'); s.put('waterwheel', -1, -1); const stone = s.put('millstone', 0, 0); s.put('belt_straight', 2, 0); s.put('shaft', 2, -1);
    const mixer = s.put('power_mixer', 3, 0), out = s.put('bin', 5, 0);
    s.feed(stone, 'bark', 12); s.run(1200);
    expect([held(s.at(out), 'tan_liquor'), held(s.at(stone), 'bark'), held(s.at(mixer), 'tannin')]).toEqual([16, 0, 0]);
  });
  it('mixes a dye only with its salt, and turns what somebody chose', () => {
    const s = shop('-2/-1', '-2/-2'); s.put('waterwheel', -1, -1); const mixer = s.put('power_mixer', 0, 0), lathe = s.put('power_lathe', 2, 0), mill = s.put('paper_mill', 4, 0);
    s.feed(mixer, 'beetroot', 4); s.feed(mixer, 'salt', 1); s.send({ op: 'choose', id: lathe, recipe: 'process:turn_bowls' }); s.feed(lathe, 'wood', 6); s.feed(mill, 'fiber', 6); s.run(1000);
    expect([held(s.at(mixer), 'red_dye'), held(s.at(lathe), 'turned_bowl'), held(s.at(mill), 'paper')]).toEqual([4, 2, 4]);
    expect(held(s.at(mixer), 'beetroot')).toBe(2);
  });
});

describe('a belt furnace and a drum tannery', () => {
  it('smelts what a hand furnace smelts, as fast, and burns as much', () => {
    const s = shop('-2/-1', '-2/-2'); s.put('waterwheel', -1, -1); const fire = s.put('fed_furnace', 0, 0); s.put('belt_straight', 2, 0); const out = s.put('bin', 3, 0);
    s.feed(fire, 'iron_ore', 3); s.feed(fire, 'coal', 1); s.run(6200);
    expect([held(s.at(out), 'iron_bar'), held(s.at(fire), 'iron_ore'), s.at(fire).state]).toEqual([2, 1, 'no_fuel']);
    s.feed(fire, 'wood', 1); s.run(3100);
    expect(held(s.at(out), 'iron_bar')).toBe(3);
  });
  it('tans four hides in the time a vat takes for its four', () => {
    const s = shop('-2/-1', '-2/-2'); s.put('waterwheel', -1, -1); const drum = s.put('drum_tannery', 0, 0);
    s.feed(drum, 'raw_hide', 4); s.feed(drum, 'tan_liquor', 8); s.run(17_900);
    expect(held(s.at(drum), 'leather')).toBe(0);
    s.run(200); expect(held(s.at(drum), 'leather')).toBe(4);
    const vat = [...bootstrapContentRegistry().recipes.values()].find(({ id }) => id === 'recipe:leather_vat')!;
    expect(machines.machines.get('drum_tannery')!.processes[0]!.ticks).toBe(vat.waitSeconds! * AUTHORITY_HZ);
  });
});

describe('a foundry, a tunnel kiln and a trip hammer', () => {
  it('pours the bronze of a crucible, as fast', () => {
    const s = shop('-2/-1', '-2/-2'); s.put('waterwheel', -1, -1); const pot = s.put('foundry', 0, 0);
    s.feed(pot, 'copper_bar', 6); s.feed(pot, 'tin_bar', 1); s.feed(pot, 'coal', 1); s.run(1300);
    expect([held(s.at(pot), 'bronze_bar'), held(s.at(pot), 'copper_bar'), s.at(pot).state]).toEqual([4, 3, 'needs_input']);
  });
  it('burns three bricks in the time and with the coal of three furnaces', () => {
    const made = (kind: string, many: number) => {
      const s = shop('-2/-1', '-2/-2'); s.put('waterwheel', -1, -1); const fire = s.put(kind, 0, 0);
      s.feed(fire, 'clay', many * 4); s.feed(fire, 'coal', many); s.run(40_000);
      return [held(s.at(fire), 'brick') / many, s.at(fire).state];
    };
    expect(made('tunnel_kiln', 3)).toEqual(made('fed_furnace', 1));
    const ticks = (kind: string, id: string) => machines.machines.get(kind)!.processes.find((p) => p.id === `process:${id}`)!.ticks;
    expect(ticks('tunnel_kiln', 'burn_bricks')).toBe(ticks('fed_furnace', 'smelt_clay'));
  });
  it('beats out of a bar exactly what the anvil makes of it, whatever is chosen', () => {
    const registry = bootstrapContentRegistry(), pieces = (list: readonly { item: string; count: number }[]) => Object.fromEntries(list.map(({ item, count }) => [item, count]));
    for (const [process, good] of [['beat_iron_plate', 'iron_plate'], ['beat_copper_plate', 'copper_plate'], ['beat_iron_rods', 'iron_rod'], ['beat_chain_links', 'chain_links'], ['beat_nails', 'nails']] as const) {
      const beat = registry.processes.get(`process:${process}`)!, hand = registry.recipes.get(`recipe:${good}`)!, needs: Record<string, number> = {};
      for (const cell of hand.recipeKind === 'shaped' ? hand.pattern.flat() : []) if (typeof cell === 'string') needs[cell] = (needs[cell] ?? 0) + 1;
      expect([pieces([beat.input]), pieces(beat.outputs)], process).toEqual([needs, pieces([hand.output])]);
    }
    const s = shop('-2/-1', '-2/-2'); s.put('waterwheel', -1, -1); const hammer = s.put('trip_hammer', 0, 0);
    s.feed(hammer, 'iron_piece', 2); s.feed(hammer, 'iron_bar', 1); s.run(500);
    expect([held(s.at(hammer), 'nails'), held(s.at(hammer), 'iron_plate')]).toEqual([4, 1]);
  });
});

describe('packing and grinding', () => {
  it('turns grain into flour and flour into sacks, and loses nothing', () => {
    const s = shop('-2/-1', '-2/-2'), wheel = s.put('waterwheel', -1, -1), stone = s.put('millstone', 0, 0), belt = s.put('belt_straight', 2, 0), table = s.put('packing_table', 3, 0), out = s.put('bin', 5, 0);
    s.put('shaft', 2, -1);
    s.feed(stone, 'wheat', 32);
    s.feed(table, 'linen_cloth', 1);
    s.run(1);
    expect(s.at(wheel).power).toBe(8);
    expect(s.at(table).state).toBe('needs_input');
    s.run(1400);
    expect(held(s.at(out), 'flour_sack')).toBe(1);
    expect(held(s.at(table), 'flour') + held(s.at(stone), 'flour') + held(s.at(belt), 'flour')).toBe(6);
  });
});

describe('liquids', () => {
  /** A pump at a pond, two pipes round a corner, a tank, a pipe and a barrel filler. */
  function line() {
    const s = shop('-1/0', '-2/1'), pump = s.put('water_pump', 0, 0), wheel = s.put('waterwheel', -1, 1);
    s.put('power_joint', 0, 1, 'north');
    const pipes = [s.put('pipe', 1, 0), s.put('pipe', 2, 0)], tank = s.put('liquid_tank', 3, 0), last = s.put('pipe', 5, 0);
    return { s, pump, wheel, pipes, tank, last };
  }
  it('go from the pump through the pipes into a tank', () => {
    const { s, pump, pipes, tank } = line();
    s.run(1);
    expect(s.at(pump)).toMatchObject({ state: 'working', power: 4 });
    s.run(200);
    expect(held(s.at(tank), 'water')).toBeGreaterThan(15);
    expect(pipes.map((id) => s.at(id).liquid)).toEqual(['water', 'water']);
    s.run(4000);
    expect(held(s.at(tank), 'water')).toBe(80);
    expect(s.at(pump).state).toBe('output_full');
  });
  it('bring a boiler its water where no water is near, one for every piece of coal', () => {
    const s = shop('-1/0', '-2/1'), pump = s.put('water_pump', 0, 0);
    s.put('waterwheel', -1, 1); s.put('power_joint', 0, 1, 'north'); s.put('pipe', 1, 0); s.put('pipe', 2, 0);
    const boiler = s.put('boiler', 3, 0), engine = s.put('steam_engine', 4, 0), mill = s.put('mill', 5, 0); s.put('bin', 6, 0);
    s.feed(boiler, 'coal', 3); s.feed(mill, 'wood', 32);
    s.run(1);
    expect(s.at(boiler).state).toBe('no_water');
    s.run(100);
    expect(s.at(boiler)).toMatchObject({ state: 'working', input: [{ kind: 'water', count: 8 }], fuel: [{ kind: 'coal', count: 2 }] });
    expect(s.at(engine).state).toBe('working');
    expect(s.at(mill).progress + s.at(mill).output.length).toBeGreaterThan(0);
    s.send({ op: 'stop', id: pump });
    s.edit(boiler, { input: [{ kind: 'water', count: 1 }], burning: { kind: 'coal', left: 9000 } });
    exact(s.works, 400);
    s.run(10);
    expect(s.at(boiler)).toMatchObject({ state: 'working', input: [], fuel: [{ kind: 'coal', count: 1 }] });
    s.edit(boiler, { burning: null });
    s.run(1);
    expect(s.at(boiler)).toMatchObject({ state: 'no_water', fuel: [{ kind: 'coal', count: 1 }] });
  });
  it('are left alone by a boiler that stands beside water, and it takes no other liquid', () => {
    const s = shop('0/1'), boiler = s.put('boiler', 0, 0); s.put('steam_engine', 1, 0); const mill = s.put('mill', 2, 0);
    s.feed(boiler, 'coal', 1); s.feed(mill, 'wood', 32); s.edit(boiler, { input: [{ kind: 'water', count: 3 }] });
    s.run(5);
    expect(s.at(boiler)).toMatchObject({ state: 'working', input: [{ kind: 'water', count: 3 }] });
    expect([roomFor(s.at(boiler), 'water', machines), roomFor(s.at(boiler), 'fruit_juice', machines)]).toEqual([{ store: 'input', count: 5 }, null]);
  });
  it('are seen in a pipe for as long as the pump works, and rest in a tank without a warning', () => {
    const s = shop('-1/0', '-2/1');
    s.put('water_pump', 0, 0); s.put('waterwheel', -1, 1); s.put('power_joint', 0, 1, 'north');
    const pipe = s.put('pipe', 1, 0), tank = s.put('liquid_tank', 2, 0), next = s.put('pipe', 4, 0), last = s.put('liquid_tank', 5, 0);
    s.run(60);
    // The first tank passes on all it gets, so that at most moments nothing stands beside the pipe.
    for (let i = 0; i < 30; i++) { s.run(1); expect(s.at(pipe).liquid).toBe('water'); }
    expect([s.at(next).liquid, s.at(last).state]).toEqual(['water', 'idle']);
    s.run(4000);
    expect(s.at(tank)).toMatchObject({ state: 'output_full', input: [{ kind: 'water', count: 80 }] });
    // Two tanks even out to within one, so that they never pass the last bit back and forth.
    expect(held(s.at(last), 'water')).toBe(79);
  });
  it('never mix in one line', () => {
    const s = shop(), first = s.put('liquid_tank', 0, 0), second = s.put('liquid_tank', 4, 0), press = s.put('juice_press', 2, -1), pipes = [s.put('pipe', 2, 0), s.put('pipe', 3, 0)];
    s.edit(first, { input: [{ kind: 'water', count: 10 }] });
    s.edit(press, { output: [{ kind: 'fruit_juice', count: 5 }] });
    s.run(200);
    // Two tanks even out. The juice waits for as long as there is water beside the pipes.
    expect([held(s.at(first), 'water'), held(s.at(second), 'water')]).toEqual([5, 5]);
    expect(held(s.at(press), 'fruit_juice')).toBe(5);
    expect(pipes.map((id) => s.at(id).liquid)).toEqual(['water', 'water']);
    s.edit(first, { input: [] }); s.edit(second, { input: [] });
    s.run(200);
    expect(held(s.at(second), 'fruit_juice')).toBe(5);
    expect(pipes.map((id) => s.at(id).liquid)).toEqual(['fruit_juice', 'fruit_juice']);
  });
  it('cannot be carried by hand, and run into the ground when a tank is taken down', () => {
    const { s, tank } = line();
    s.run(200);
    expect(() => s.send({ op: 'withdraw', id: tank, stack: { kind: 'water', count: 1 } })).toThrow('needs_pipe');
    expect(() => s.feed(tank, 'water', 1)).toThrow('needs_pipe');
    const { inventory } = s.send({ op: 'remove', id: tank });
    expect(inventory.slots.some((slot) => slot?.itemKind === 'water')).toBe(false);
    expect(inventory.slots.some((slot) => slot?.itemKind === 'copper_plate')).toBe(true);
  });
  it('do not flow through a line that is too long', () => {
    const s = shop('-1/0', '-2/1'), pump = s.put('water_pump', 0, 0);
    s.put('waterwheel', -1, 1); s.put('power_joint', 0, 1, 'north');
    const pipes = Array.from({ length: 25 }, (_, i) => s.put('pipe', 1 + i, 0)), tank = s.put('liquid_tank', 26, 0);
    s.run(300);
    expect(held(s.at(tank), 'water')).toBe(0);
    expect(s.at(pipes[0]!).state).toBe('overloaded');
    s.send({ op: 'remove', id: pipes[12]! });
    expect(s.at(pump).state).toBe('output_full');
  });
});

describe('a large works', () => {
  it('makes up for lost time exactly, with every kind of machine in it', () => {
    const s = shop('-1/0', '-2/1', '-1/20');
    s.put('water_pump', 0, 0); s.put('waterwheel', -1, 1); s.put('power_joint', 0, 1, 'north'); s.put('pipe', 1, 0); s.put('liquid_tank', 2, 0);
    s.put('windmill', 0, 10); s.put('power_gauge', 2, 10);
    const grind = s.put('millstone', 3, 11); s.put('belt_straight', 5, 11); s.put('shaft', 5, 10); const pack = s.put('packing_table', 6, 11); s.put('belt_straight', 8, 11);
    const sorter = s.put('sorter', 9, 11); s.put('bin', 10, 11); s.put('bin', 9, 10); s.put('bin', 9, 12);
    s.feed(grind, 'wheat', 32); s.feed(pack, 'linen_cloth', 3);
    s.send({ op: 'pick', id: sorter, pick: ['flour_sack'] });
    s.put('waterwheel', 0, 20); s.put('shaft', 1, 20); const bin = s.put('bin', 1, 21), arm = s.put('crane_arm', 2, 21);
    s.put('power_joint', 2, 20, 'south'); s.put('bin', 3, 21);
    s.feed(bin, 'wood', 30);
    const horse = s.put('horse_walk', 20, 0), mill = s.put('mill', 20, 1);
    s.feed(horse, 'carrot', 3); s.feed(mill, 'wood', 32);
    const { works, work } = exact(s.works, 4000);
    expect(works.machines.find(({ id }) => id === arm)!.state).not.toBe('no_power');
    expect(work).toBeLessThan(4000 * works.machines.length / 3);
  });
});
