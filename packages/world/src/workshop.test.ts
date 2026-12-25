import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, parseContentDefinition } from '@orchard/sim';
import { bootstrapMachineCatalogue, machineCatalogue, writeWorks } from '@orchard/sim/automation';
import type { ContainerSnapshot } from '@orchard/sim/item-containers';
import {
  applyWorkshopCommand,
  fillJars,
  automationUnlocked,
  workshopTerrain,
  applyPlayerWorkshopCommand,
  loadWorkshop,
  stepWorkshop,
  stepWorkshops,
  workshopVisuals,
  type WorkshopPlayer,
} from './workshop.js';

function fixture(type: 'plot' | 'mine' = 'plot') {
  let bag: ContainerSnapshot = {
    id: 'carried',
    capacity: 4,
    slots: [
      { itemKind: 'wood', quantity: 10 },
      { itemKind: 'plank', quantity: 4 },
      { itemKind: 'iron_bar', quantity: 2 },
      null,
    ],
  };
  let writes = 0;
  const claim = { owner: 'owner', type, id: 'private' };
  const store: WorkshopPlayer = {
    claim,
    spaceId: type === 'plot' ? 1 : 42,
    tick: 1n,
    row: null,
    machines: bootstrapMachineCatalogue(),
    site: {
      actor: 'owner',
      automated: true,
      loaded: () => true,
      reachable: () => true,
      claim: () => claim,
      terrain: (t) => (t.tileX === 0 ? 'water' : t.tileX < 0 ? 'blocked' : 'floor'),
    },
    loadCarried: () => bag,
    commit(row, _works, inventory) {
      writes++;
      store.row = row;
      if (inventory) bag = inventory;
    },
  };
  const works = () => loadWorkshop(store);
  const send = (op: string, params: object = {}) =>
    applyWorkshopCommand(store, JSON.stringify({ op, revision: works().revision, ...params }));
  const place = (kind: string, tileX = 1) => send('place', { kind, tileX, tileY: 0, direction: 'east' });
  function run(n = 1) {
    for (let i = 0; i < n; i++) {
      store.tick += 2n;
      stepWorkshop(store);
    }
  }
  return {
    store,
    send,
    place,
    works,
    run,
    get writes() {
      return writes;
    },
    get bag() {
      return bag;
    },
    set bag(v: ContainerSnapshot) {
      bag = v;
    },
  };
}

describe('workshop reducer adapter', () => {
  it('pays, cranks, withdraws and dismantles exactly once, retaining the empty revision', () => {
    const f = fixture();
    f.store.site.automated = false;
    expect(() => f.place('hopper')).toThrow('locked');
    f.place('hand_mill');
    f.send('deposit', { id: 1, kind: 'wood', count: 1 });
    expect(f.bag.slots[0]?.quantity).toBe(6);
    for (let i = 0; i < 4; i++) f.send('crank', { id: 1 });
    const withdraw = { id: 1, kind: 'plank', count: 4, revision: 6 };
    f.send('withdraw', withdraw);
    expect(f.send('withdraw', withdraw).duplicate).toBe(true);
    expect(f.bag.slots[1]?.quantity).toBe(8);
    f.send('remove', { id: 1 });
    expect(f.bag.slots[0]?.quantity).toBe(9);
    expect(f.works()).toMatchObject({ revision: 8, machines: [] });
    expect(() => f.send('withdraw', withdraw)).toThrow('refresh');
    expect(f.writes).toBe(8);
  });

  it('makes up for an absence with the same result as being there, up to the longest one', () => {
    const f = fixture('mine');
    expect(() => f.place('mill', -1)).toThrow('blocked');
    f.place('waterwheel');
    f.place('mill', 2);
    f.send('deposit', { id: 2, kind: 'wood', count: 3 });
    f.run(6);
    const saved = { ...f.store.row! };
    const away = (tick: bigint, budget?: number) => {
      const g = fixture('mine');
      g.store.row = { ...saved };
      g.store.tick = tick;
      let calls = 0;
      while (!g.store.row!.sleeping && Number(g.store.row!.lastTick) < Number(tick) - 1) { stepWorkshop(g.store, false, budget); calls++; }
      return { works: g.works(), row: g.store.row!, calls };
    };
    f.run(8);
    expect(away(f.store.tick).works).toEqual(f.works());
    expect(f.works().machines[1]).toMatchObject({ spaceId: 42, output: [{ kind: 'plank', count: 4 }], input: [{ kind: 'wood', count: 2 }] });
    // A small budget takes more ticks to the same end.
    const slow = away(f.store.tick, 1);
    expect(slow.calls).toBeGreaterThan(1);
    expect(slow.works).toEqual(f.works());
    f.run(100);
    const long = away(90_000n);
    expect(long.row.sleeping).toBe(true);
    expect(long.works.machines).toEqual(f.works().machines.map((m) => ({ ...m, made: null })));
    // The longest absence is content: with none, only the present step counts.
    const g = fixture('mine');
    g.store.machines = { ...g.store.machines, awayTicks: 0 };
    g.store.row = { ...saved };
    g.store.tick = 90_000n;
    stepWorkshop(g.store);
    expect(g.store.row.lastTick).toBe(90_000n);
    expect(g.works().machines[1]?.output).toEqual([]);
  });

  it('catches up before a command, so that goods put in now do not count for the time before', () => {
    const start = () => {
      const f = fixture('mine');
      f.place('waterwheel');
      f.place('mill', 2);
      f.send('deposit', { id: 2, kind: 'wood', count: 2 });
      f.run(3);
      return f;
    };
    const f = start(), watched = start();
    // Back after a minute, and quicker than the next beat.
    f.store.tick += 1200n;
    watched.run(600);
    for (const each of [f, watched]) each.send('deposit', { id: 2, kind: 'wood', count: 5 });
    expect(f.works().machines[1]).toMatchObject({ input: [{ kind: 'wood', count: 5 }], output: [{ kind: 'plank', count: 8 }] });
    expect(f.works()).toEqual(watched.works());
    f.run(8);
    expect(f.works().machines[1]).toMatchObject({ input: [{ kind: 'wood', count: 4 }], output: [{ kind: 'plank', count: 12 }] });
  });

  it('shares a budget over many workshops: the one furthest behind goes first and none loses time', () => {
    const shops = Array.from({ length: 6 }, (_, i) => {
      const f = fixture('mine');
      f.store.spaceId = i;
      f.place('waterwheel');
      f.place('mill', 2);
      f.send('deposit', { id: 2, kind: 'wood', count: 6 });
      return f;
    });
    const alone = fixture('mine');
    alone.place('waterwheel');
    alone.place('mill', 2);
    alone.send('deposit', { id: 2, kind: 'wood', count: 6 });
    const lag = () => Math.max(...shops.map((f) => Number(alone.store.tick - f.store.row!.lastTick)));
    for (let beat = 0; beat < 30; beat++) {
      alone.run();
      for (const f of shops) f.store.tick = alone.store.tick;
      const turns: number[] = [];
      const rows = shops.map((f) => ({ ...f.store.row!, spaceId: f.store.spaceId }));
      // One or two workshops of two machines spend this budget.
      expect(stepWorkshops(rows, (id) => { turns.push(id); return shops[id]!.store; }, 40)).toBeLessThan(100);
      expect(turns.length).toBeLessThan(3);
      expect(lag()).toBeLessThanOrEqual(12);
    }
    // With room to spare, all of them are where the one that never waited is.
    stepWorkshops(shops.map((f) => ({ ...f.store.row!, spaceId: f.store.spaceId })), (id) => shops[id]!.store);
    expect(lag()).toBe(0);
    for (const f of shops) expect(f.works().machines).toEqual(alone.works().machines.map((m) => ({ ...m, spaceId: f.store.spaceId })));
    // A workshop that left the world is passed over.
    expect(stepWorkshops([{ ...shops[0]!.store.row!, spaceId: 0 }], () => null)).toBe(0);
  });

  it('takes over a row from before machines were content at its next step, without making up time', () => {
    const f = fixture();
    const old = (id: number, kind: string, tileX: number, rest: object) => ({
      id, kind, spaceId: 1, tileX, tileY: 0, direction: 'east', enabled: true, input: [], output: [], progress: 0, cursor: 0, steam: 0, power: 0, status: 'idle', ...rest,
    });
    f.store.row = {
      receipt: '', lastTick: 5n, sleeping: false,
      stateJson: JSON.stringify({ owner: 'owner', revision: 9, machines: [
        old(1, 'waterwheel', 1, {}), old(2, 'mill', 2, { input: [{ kind: 'wood', count: 5 }], progress: 6 }),
      ] }),
    };
    f.store.tick = 500_000n;
    stepWorkshop(f.store);
    expect(f.works()).toMatchObject({ revision: 9, tick: 500_000, machines: [{}, { progress: 14_000, input: [{ kind: 'wood', count: 5 }] }] });
    f.run();
    expect(f.works().machines[1]).toMatchObject({ progress: 0, input: [{ kind: 'wood', count: 4 }], output: [{ kind: 'plank', count: 4 }] });
  });

  it('sleeps when jammed or stopped, wakes on edits and limits public cargo to its visual item', () => {
    const f = fixture();
    f.place('belt_straight');
    f.send('deposit', { id: 1, kind: 'wood', count: 1 });
    f.run(5);
    expect(f.store.row?.sleeping).toBe(true);
    const writes = f.writes;
    f.run(100);
    expect(f.writes).toBe(writes);
    const [view] = workshopVisuals(f.works(), f.store.machines);
    expect(view).toMatchObject({ state: 'output_full', item: 'wood' });
    for (const field of ['input', 'output', 'owner', 'fuel', 'cursor', 'receipt'])
      expect(view).not.toHaveProperty(field);
    f.send('stop', { id: 1 });
    f.run(10);
    expect(f.writes).toBe(writes + 1);
    f.place('bin', 2);
    f.send('start', { id: 1 });
    f.run();
    expect(f.works().machines[1]?.input).toEqual([{ kind: 'wood', count: 1 }]);
  });

  it('rejects mismatched claims, unloaded sites, dry wheels, strangers and remote operations', () => {
    const f = fixture();
    const site = f.store.site;
    expect(() => f.place('waterwheel', 2)).toThrow('dry');
    site.claim = (t) => ({ ...f.store.claim, id: t.tileX === 0 ? 'other' : 'private' });
    expect(() => f.place('waterwheel')).toThrow('outside');
    site.loaded = () => false;
    expect(() => f.place('bin')).toThrow('access');
    site.loaded = () => true;
    site.actor = 'visitor';
    expect(() => f.place('bin')).toThrow('access');
    site.actor = 'owner';
    site.reachable = () => false;
    expect(() => f.place('bin')).toThrow('access');
    expect(f.writes).toBe(0);
  });

  it('does not commit a partial payment or partial refund when the carried bag cannot settle', () => {
    const f = fixture();
    f.bag = { id: 'carried', capacity: 1, slots: [{ itemKind: 'plank', quantity: 4 }] };
    expect(() => f.place('mill')).toThrow('materials');
    expect(f.bag.slots[0]?.quantity).toBe(4);
    f.bag = { ...f.bag, slots: [{ itemKind: 'wood', quantity: 3 }] };
    f.place('hand_mill');
    f.bag = { ...f.bag, slots: [{ itemKind: 'stone', quantity: 1 }] };
    const saved = f.store.row;
    expect(() => f.send('remove', { id: 1 })).toThrow();
    expect(f.store.row).toBe(saved);
    expect(f.writes).toBe(1);
  });

  it('tells a sorter kinds and groups, keeps them, and refuses anything else', () => {
    const f = fixture();
    const cost = bootstrapMachineCatalogue().machines.get('sorter')!.cost;
    f.bag = { ...f.bag, capacity: cost.length + 1, slots: [...cost.map(({ kind, count }) => ({ itemKind: kind, quantity: count })), null] };
    f.place('sorter');
    f.send('pick', { id: 1, pick: ['wood', 'tag:material.ore'] });
    expect(f.works().machines[0]).toMatchObject({ kind: 'sorter', pick: ['wood', 'tag:material.ore'] });
    for (const pick of ['wood', [1], ['Wood!'], ['tag:'], ['tag:Ore'], Array.from({ length: 9 }, (_, at) => `kind_${at}`)])
      expect(() => f.send('pick', { id: 1, pick }), JSON.stringify(pick)).toThrow('sorter');
    const whole = JSON.parse(f.store.row!.stateJson) as { machines: object[] };
    f.store.row!.stateJson = JSON.stringify({ ...whole, machines: [{ ...whole.machines[0], pick: ['Wood!'] }] });
    expect(() => f.send('pick', { id: 1, pick: [] })).toThrow('Invalid saved');
  });

  it('fails closed on invalid JSON, authority injection, malformed stock and corrupt saves', () => {
    const f = fixture();
    for (const json of ['{', 'null', ' '.repeat(513)])
      expect(() => applyWorkshopCommand(f.store, json)).toThrow();
    for (const extra of [
      { actor: 'owner' },
      { spaceId: 2 },
      { automated: true },
      { tileX: 1.2 },
      { kind: 'unknown' },
      { direction: 'up' },
    ])
      expect(() =>
        f.send('place', { kind: 'bin', tileX: 1, tileY: 0, direction: 'east', ...extra }),
      ).toThrow();
    f.place('bin');
    for (const count of [-1, 0, 1.5, 10_001, '1'])
      expect(() => f.send('deposit', { id: 1, kind: 'wood', count })).toThrow('quantity');
    const w = f.works();
    const whole = f.store.row!.stateJson;
    for (const input of [[{ kind: 'gold', count: -1 }], [{ kind: 'Gold!', count: 1 }], 'wood']) {
      f.store.row!.stateJson = JSON.stringify({ ...JSON.parse(whole), machines: [{ ...w.machines[0], input }] });
      expect(() => f.send('remove', { id: 1 })).toThrow('Invalid saved');
    }
    expect(f.writes).toBe(1);
  });
});

describe('a machine with two feet', () => {
  const registry = bootstrapContentRegistry(), shaft = registry.machines.get('machine:shaft')!;
  const rope = parseContentDefinition('machine', {
    ...shaft, id: 'machine:test_rope', facings: ['east'], span: { kind: 'rope', reach: 24, cost: { tiles: 4, items: [{ item: 'item:wood', count: 1 }] } },
  }) as typeof shaft;
  const machines = machineCatalogue({ ...registry, machines: new Map([...registry.machines, [rope.id, rope]]) });
  const at = { kind: 'test_rope', tileX: 2, tileY: 0, direction: 'east', endX: 12, endY: 3 };
  const wood = (f: ReturnType<typeof fixture>) => f.bag.slots.reduce((sum, item) => sum + (item?.itemKind === 'wood' ? item.quantity : 0), 0);

  it('is built, saved, shown and taken down as one', () => {
    const f = fixture(), asked: unknown[] = [];
    f.store.machines = machines;
    f.store.inTheWay = ({ end }) => { asked.push(end); return null; };
    f.store.site.reachable = ({ tileX }) => tileX === 12;
    f.send('place', at);
    // One for the shaft, and one for every four of its 10.4 tiles.
    expect(wood(f)).toBe(6);
    expect(asked).toEqual([[12, 3]]);
    expect(f.works().machines).toMatchObject([{ id: 1, kind: 'test_rope', tileX: 2, tileY: 0, end: [12, 3] }]);
    expect(workshopVisuals(f.works(), machines)).toMatchObject([{ kind: 'test_rope', end: [12, 3] }]);
    f.send('remove', { id: 1 });
    expect([f.works().machines, wood(f)]).toEqual([[], 10]);
  });
  it('is refused whole when one half is wrong, and costs nothing then', () => {
    const f = fixture();
    f.store.machines = machines;
    for (const wrong of [{ endY: undefined }, { endX: 1.5 }, { endX: '12' }, { end: [12, 3] }]) expect(() => f.send('place', { ...at, ...wrong })).toThrow('Invalid workshop');
    expect(() => f.send('place', { ...at, endX: 27 })).toThrow('too_far');
    expect(() => f.send('place', { ...at, endX: 0 })).toThrow('blocked');
    f.store.site.claim = ({ tileX }) => ({ ...f.store.claim, id: tileX === 12 ? 'other' : 'private' });
    expect(() => f.send('place', at)).toThrow('outside');
    expect([f.writes, wood(f)]).toEqual([0, 10]);
  });
  it('stands on a cliff as high as the ground says, not as a command says', () => {
    const f = fixture();
    const chute = parseContentDefinition('machine', {
      ...registry.machines.get('machine:belt_straight')!, id: 'machine:test_chute', engine: { type: 'belt', travelTicks: 8 }, cost: [{ item: 'item:wood', count: 1 }],
      span: { kind: 'cliff', reach: 8, cost: { tiles: 1, items: [{ item: 'item:wood', count: 2 }] } },
    }) as typeof shaft;
    f.store.machines = machineCatalogue({ ...registry, machines: new Map([...registry.machines, [chute.id, chute]]) });
    const edge = { kind: 'test_chute', tileX: 2, tileY: 0, direction: 'south', endX: 2, endY: 1 };
    // Land of which nobody knows the height is flat.
    expect(() => f.send('place', edge)).toThrow('no_cliff');
    f.store.site.fall = ({ tileY }, side) => (tileY === 0 && side === 'south' ? 3 : 0);
    expect(() => f.send('place', { ...edge, drop: 1 })).toThrow('Invalid workshop');
    f.send('place', edge);
    expect(wood(f)).toBe(3);
    expect(workshopVisuals(f.works(), f.store.machines)).toMatchObject([{ kind: 'test_chute', end: [2, 1], drop: 3 }]);
    const saved = JSON.parse(f.store.row!.stateJson) as { machines: object[] };
    for (const drop of [-1, 1.5, 'high']) {
      const stateJson = JSON.stringify({ ...saved, machines: [{ ...saved.machines[0], drop }] });
      expect(() => loadWorkshop({ ...f.store, row: { ...f.store.row!, stateJson } })).toThrow('Invalid saved');
    }
    f.send('remove', { id: 1 });
    expect(wood(f)).toBe(10);
  });
  it('does not read a save whose second foot makes no sense', () => {
    const f = fixture();
    f.store.machines = machines;
    f.send('place', at);
    const saved = JSON.parse(f.store.row!.stateJson) as { machines: object[] };
    for (const end of [[1], [1, 2.5], 'near']) {
      f.store.row!.stateJson = JSON.stringify({ ...saved, machines: [{ ...saved.machines[0], end }] });
      expect(() => f.works()).toThrow('Invalid saved');
    }
  });
});

it('uses the sender’s carried cells and propagates writer failure before saving the receipt', () => {
  const f = fixture();
  const ctx = { sender: 'owner' };
  const inventory = { carried: f.bag };
  const json = JSON.stringify({
    op: 'place',
    kind: 'bin',
    revision: 0,
    tileX: 1,
    tileY: 1,
    direction: 'east',
  });
  let locked = true;
  const apply = () =>
    applyPlayerWorkshopCommand(ctx, f.store, json, {
      requirePersistentInventoryAvailable() {
        if (locked) throw Error('locked');
      },
      loadPlayerInventory(_, identity) {
        expect(identity).toBe(ctx.sender);
        return inventory;
      },
      carriedPickupContainer: (i) => i.carried,
      writeCarriedPickupContainer(_, i, before, after) {
        expect(i).toBe(inventory);
        expect(before).toBe(f.bag);
        expect(after.slots[0]?.quantity).toBe(9);
        throw Error('write failed');
      },
    });
  expect(apply).toThrow('locked');
  locked = false;
  expect(apply).toThrow('write failed');
  expect(f.store.row).toBeNull();
  expect(f.bag.slots[0]?.quantity).toBe(10);
});

it('pays with sparse stock and retains the first completed hand batch unlock after dismantling', () => {
  const f = fixture();
  f.store.site.automated = false;
  const carried = { ...f.bag, slots: [{ itemKind: 'wood', quantity: 5, lit: true }, null, null, null] };
  applyPlayerWorkshopCommand({ sender: 'owner' }, f.store, JSON.stringify({
    op: 'place', revision: 0, kind: 'hand_mill', tileX: 1, tileY: 0, direction: 'east',
  }), {
    requirePersistentInventoryAvailable() {},
    loadPlayerInventory: () => carried,
    carriedPickupContainer: () => carried,
    writeCarriedPickupContainer(_, _inventory, before, after) {
      expect(before).toBe(carried);
      f.bag = after;
    },
  });
  expect(f.bag.slots[0]?.quantity).toBe(2);
  f.send('deposit', { id: 1, kind: 'wood', count: 1 });
  for (let i = 0; i < 3; i++) f.send('crank', { id: 1 });
  expect(automationUnlocked(false, f.works(), f.store.machines)).toBe(false);
  f.send('crank', { id: 1 });
  const unlocked = automationUnlocked(false, f.works(), f.store.machines);
  expect(unlocked).toBe(true);
  f.send('remove', { id: 1 });
  expect(automationUnlocked(unlocked, f.works(), f.store.machines)).toBe(true);
});

describe('the hand of somebody else', () => {
  function visited() {
    const f = fixture();
    f.place('hand_mill');
    const news: unknown[] = [], commit = f.store.commit.bind(f.store);
    f.store.commit = (row, works, inventory, told) => { news.push(told); commit(row, works, inventory, told); };
    return { f, news };
  }
  it('is refused without a role, and with a role that does not fit', () => {
    const { f } = visited();
    f.store.site.actor = 'visitor';
    expect(() => f.send('crank', { id: 1 })).toThrow('access denied');
    f.store.role = 'owner';
    expect(() => f.send('crank', { id: 1 })).toThrow('access denied');
    f.store.site.actor = 'owner';
    f.store.role = 'worker';
    expect(() => f.send('crank', { id: 1 })).toThrow('access denied');
  });
  it('earns the experience of its own strokes, and leaves the revision and the receipt to the owner', () => {
    const { f, news } = visited();
    const { revision } = f.works(), { receipt } = f.store.row!;
    Object.assign(f.store.site, { actor: 'visitor' });
    f.store.role = 'visitor';
    f.send('deposit', { id: 1, kind: 'wood', count: 1 });
    for (let i = 0; i < 4; i++) f.send('crank', { id: 1, revision: 0 });
    expect(news.at(-1)).toMatchObject({ made: [], byVisitor: [{ process: 'process:mill_planks', units: 1 }] });
    expect(f.works().revision).toBe(revision);
    expect(f.store.row!.receipt).toBe(receipt);
    expect(() => f.send('withdraw', { id: 1, kind: 'plank', count: 4 })).toThrow('rights');
    // The owner's next command is not refused because of it.
    f.store.site.actor = 'owner';
    f.store.role = 'owner';
    f.send('withdraw', { id: 1, kind: 'plank', count: 4, revision });
  });
  it('does not build where people stand or would be shut in', () => {
    const f = fixture(), asked: string[] = [];
    f.store.inTheWay = ({ kind }) => { asked.push(kind); return 'closes_way_out'; };
    expect(() => f.place('hand_mill')).toThrow('Workshop place failed: closes_way_out');
    expect(f.writes).toBe(0);
    expect(asked).toEqual(['hand_mill']);
  });
});

it('runs a paid boiler, engine and mill off station water in a dry mine without allowing wheel overlap', () => {
  const f = fixture('mine');
  f.bag = { ...f.bag, slots: [
    { itemKind: 'plank', quantity: 12 }, { itemKind: 'iron_bar', quantity: 6 },
    { itemKind: 'coal', quantity: 1 }, { itemKind: 'wood', quantity: 1 },
  ] };
  let simulation = false;
  f.store.site.terrain = t => workshopTerrain(
    t.tileX === 0 && t.tileY === 0 ? 'station' : undefined, simulation, () => 'floor');
  expect(() => f.place('waterwheel')).toThrow('dry');
  f.place('boiler');
  f.place('steam_engine', 2);
  f.place('mill', 3);
  f.send('deposit', { id: 1, kind: 'coal', count: 1 });
  f.send('deposit', { id: 3, kind: 'wood', count: 1 });
  simulation = true;
  f.run(8);
  expect(f.works().machines[0]).toMatchObject({ burning: { kind: 'coal', left: 1992 * 6_000 }, fuel: [] });
  expect(f.works().machines[2]?.output).toEqual([{ kind: 'plank', count: 4 }]);
});

it('fills the storm jars nearest to a spell and wakes the workshop, and says when there is none', () => {
  const f = fixture(), at = { tileX: 2, tileY: 0 }, one = { reach: 0, jars: 1, ticks: 1200, apply: true };
  f.bag = { ...f.bag, slots: [{ itemKind: 'glass_pane', quantity: 6 }, { itemKind: 'copper_plate', quantity: 3 }, { itemKind: 'iron_bar', quantity: 3 }, null] };
  expect(fillJars(f.store, at, one)).toEqual({ standing: 0, filled: [] });
  for (const x of [2, 3, 5]) f.place('storm_jar', x);
  const { writes } = f;
  expect(fillJars(f.store, at, { ...one, apply: false })).toEqual({ standing: 1, filled: [1] });
  expect(f.writes).toBe(writes);
  expect(fillJars(f.store, at, one).filled).toEqual([1]);
  expect(f.writes).toBe(writes + 1);
  expect(f.works().machines[0]!.burning).toEqual({ kind: 'storm', left: 1_200_000 });
  // Full: none is wasted on it. A storm fills the others in its reach, the nearest first.
  expect(fillJars(f.store, at, one)).toEqual({ standing: 1, filled: [] });
  expect(fillJars(f.store, at, { ...one, reach: 4, jars: 1 })).toEqual({ standing: 3, filled: [2] });
  f.store.site.loaded = () => false;
  expect(fillJars(f.store, at, { ...one, reach: 4, jars: 2 })).toEqual({ standing: 0, filled: [] });
});

import { readFileSync } from 'node:fs';
import { membershipRejection } from './auth-policy.js';
import ts from 'typescript';
import { createWorks } from '@orchard/sim/automation';

it('projects empty and saved workshops only to the member owning the current plot or mine', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  const view = source.slice(source.indexOf('export const ownWorkshop'), source.indexOf('function requireIndustrialClear'))
    .replace('export const', 'const');
  const gate = source.slice(source.indexOf('function railMember('), source.indexOf('export const activeRailway'));
  let production = true;
  const js = ts.transpileModule(gate + view, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const sender = { toHexString: () => 'owner' };
  const deps = {
    t: new Proxy({}, { get: () => () => null }),
    spacetimedb: { view: (_name: unknown, _type: unknown, callback: unknown) => callback },
    membershipRejection, productionAuthEnabled: () => production, createWorks, writeWorks,
    // Everybody here plays as the first character of their account.
    accountOf: (identity: typeof sender) => identity, sameAccount: (one: typeof sender, other: typeof sender) => one.toHexString() === other.toHexString(),
    homesteadForSpace: () => ({ spaceId: 7, residenceSpaceId: 8, owner: sender }),
  };
  const read = new Function(...Object.keys(deps), js + '\nreturn ownWorkshop')(...Object.values(deps));
  const saved = { stateJson: JSON.stringify({ ...createWorks('owner'), revision: 9 }), automated: true, receipt: 'private' };
  const owner = { role: 'friend', blocked: false, revokedAt: undefined as bigint | undefined };
  const snapshot = (spaceId: number, identity = sender, member: typeof owner | null = owner) => read({
    sender: identity, db: {
      player_position: { identity: { find: () => ({ spaceId }) } },
      membership: { identity: { find: () => member } },
      workshop: { spaceId: { find: (id: number) => id === 9 ? saved : null } },
    },
  });
  expect(snapshot(7)).toEqual([{ spaceId: 7, stateJson: writeWorks(createWorks('owner')), automated: false }]);
  expect(snapshot(9)).toEqual([{ spaceId: 9, stateJson: saved.stateJson, automated: true }]);
  expect(snapshot(8)).toEqual([]);
  expect(snapshot(9, { toHexString: () => 'visitor' })).toEqual([]);
  for (production of [true, false]) {
    expect(snapshot(9, sender, null)).toHaveLength(production ? 0 : 1);
    expect(snapshot(9, { toHexString: () => 'visitor' }, null)).toEqual([]);
    expect(snapshot(9, sender, { ...owner, blocked: true })).toEqual([]);
    expect(snapshot(9, sender, { ...owner, revokedAt: 1n })).toEqual([]);
    expect(snapshot(9, sender, { ...owner, role: 'invalid' })).toEqual([]);
  }
});
