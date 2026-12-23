import { describe, it, expect } from 'vitest';
import { bootstrapDefinitionsOfKind } from '../content/bootstrap-pack-loader.js';
import { RECIPES } from '../recipes.js';
import type { ContainerSnapshot } from '../item-containers.js';
import type { CollisionMap } from '../state.js';
import {
  bootstrapMachineCatalogue,
  command,
  createWorks,
  step,
  visual,
  preview,
  handoff,
  groundAt,
  total,
  type Site,
  type Direction,
  type Machine,
  type RailBin,
  STEP_TICKS,
  type Works,
} from './index.js';
const machines = bootstrapMachineCatalogue();
const site: Site = {
  machines,
  actor: 'a',
  automated: true,
  loaded: () => true,
  reachable: () => true,
  claim: ({ spaceId, tileX }) =>
    tileX < 0 ? null : { owner: 'a', type: spaceId === 1 ? 'plot' : 'mine', id: 'lot' },
  terrain: ({ tileX, tileY }) => (tileX === 0 && tileY === 0 ? 'water' : 'floor'),
};
function plan(kind: string, tileX: number, tileY = 0, direction: Direction = 'east', spaceId = 1) {
  return { kind, tileX, tileY, direction, spaceId };
}
function run(w: Works, n: number, s = site) {
  for (let i = 0; i < n; i++) w = step(w, s);
  return w;
}
function setup() {
  let w = createWorks('a');
  let bag: ContainerSnapshot = {
    id: 'bag',
    capacity: 18,
    slots: ['wood', 'plank', 'iron_bar', 'apple', 'coal', 'stone'].flatMap((itemKind) =>
      Array.from({ length: 3 }, () => ({ itemKind, quantity: 20 })),
    ),
  };
  function send(c: Parameters<typeof command>[4]) {
    const result = command(w, w.revision, site, bag, c);
    if (!result.ok) throw Error(result.error);
    w = result.works;
    bag = result.inventory;
  }
  function put(...args: Parameters<typeof plan>) {
    send({ op: 'place', plan: plan(...args) });
    return w.revision;
  }
  function feed(id: number, kind: string, count = 1) {
    send({ op: 'deposit', id, stack: { kind, count } });
  }
  return {
    send,
    put,
    feed,
    get w() {
      return w;
    },
    get bag() {
      return bag;
    },
    tick(n = 1, s = site) {
      w = run(w, n, s);
    },
    get(id: number) {
      return w.machines.find((m) => m.id === id)!;
    },
  };
}
/** Steps of work the lit piece is still good for. */
const steam = (m: Machine) => m.burning!.left / (STEP_TICKS * machines.machines.get(m.kind)!.burnPermille);
describe('estate workshops', () => {
  it('snaps, rotates and checks every occupied tile, reach, terrain and claims', () => {
    const f = setup();
    expect(preview(f.w, site, plan('waterwheel', 1.9, 0, 'north'), 1)).toMatchObject({
      plan: { direction: 'east', tileX: 1 },
      error: null,
      tiles: [{ tileX: 1 }, { tileX: 0 }],
    });
    expect(preview(f.w, site, plan('waterwheel', 2)).error).toBe('dry');
    expect(
      preview(f.w, { ...site, claim: (t) => (t.tileX ? site.claim(t) : null) }, plan('waterwheel', 1)).error,
    ).toBe('outside');
    f.put('waterwheel', 1);
    expect(preview(f.w, site, plan('shaft', 1)).error).toBe('occupied');
    expect(preview(f.w, { ...site, actor: 'b' }, plan('mill', 2)).error).toBe('access');
    expect(preview(f.w, { ...site, reachable: () => false }, plan('mill', 2)).error).toBe('access');
    expect(preview(f.w, { ...site, automated: false }, plan('mill', 2)).error).toBe('locked');
    expect(preview(f.w, { ...site, terrain: () => 'blocked' }, plan('shaft', 2)).error).toBe('blocked');
    f.put('shaft', 1, 0, 'east', 2);
  });
  it('turns a water wheel in shallows, which people also build on', () => {
    const f = setup();
    const bank: Site = { ...site, terrain: ({ tileX }) => (tileX === 2 ? 'shallows' : 'floor') };
    expect(preview(f.w, bank, plan('waterwheel', 3))).toMatchObject({ error: null, tiles: [{ tileX: 3 }, { tileX: 2 }] });
    expect(preview(f.w, bank, plan('waterwheel', 4)).error).toBe('dry');
    expect(preview(f.w, bank, plan('mill', 2)).error).toBeNull();
  });
  it('knows water by the map of the land, not by where people are stopped', () => {
    const map = (blocked: number[], media: number[] = [0, 0, 0, 0, 0]) => ({
      width: 5, height: 1, blocked: Uint8Array.from(blocked),
      traversalChannels: { width: 5, height: 1, medium: Uint8Array.from(media), solidBlocked: new Uint8Array(5) },
    });
    // Land, a brook to wade through, a lake, rock and a boat's water.
    const land = map([0, 0, 0, 1, 1], [0, 1, 2, 0, 2]), boats = map([1, 1, 1, 1, 0]);
    const read = (water: CollisionMap | null) => [0, 1, 2, 3, 4].map((tileX) => groundAt(land, () => water, { tileX, tileY: 0 }));
    expect(read(boats)).toEqual(['floor', 'shallows', 'shallows', 'blocked', 'water']);
    expect(read(null)).toEqual(['floor', 'shallows', 'shallows', 'blocked', 'blocked']);
    const plain = { width: 5, height: 1, blocked: land.blocked };
    expect(groundAt(plain, () => null, { tileX: 1, tileY: 0 })).toBe('floor');
  });
  it('requires inventory and explicit strokes and rolls back a failed salvage', () => {
    const f = setup(),
      id = f.put('hand_mill', 3);
    const empty = { id: 'bag', capacity: 0, slots: [] };
    expect(command(f.w, f.w.revision, site, empty, { op: 'place', plan: plan('mill', 4) }).ok).toBe(false);
    f.feed(id, 'wood', 2);
    f.tick(30);
    expect(f.get(id).progress).toBe(0);
    for (let i = 0; i < 4; i++) f.send({ op: 'crank', id });
    expect(RECIPES.planks).toMatchObject({ inputs: { wood: 1 }, output: { itemKind: 'plank', quantity: 4 } });
    expect(f.get(id).output).toEqual([{ kind: 'plank', count: 4 }]);
    expect(command(f.w, f.w.revision, site, empty, { op: 'remove', id }).ok).toBe(false);
    f.send({ op: 'remove', id });
    expect(f.w.machines).toEqual([]);
    for (const [k, n] of [
      ['wood', 59],
      ['plank', 64],
    ])
      expect(f.bag.slots.reduce((a, s) => a + (s && s.itemKind === k ? s.quantity : 0), 0)).toBe(n);
  });
  it('shares limited wheel torque fairly, pauses a shaft and resumes without losing work', () => {
    const f = setup();
    f.put('waterwheel', 1);
    const shaft = f.put('shaft', 2);
    f.put('gearbox', 3);
    const a = f.put('mill', 4),
      b = f.put('mill', 3, 1);
    f.feed(a, 'wood', 2);
    f.feed(b, 'wood', 2);
    f.tick(2);
    expect([f.get(a).progress, f.get(b).progress]).toEqual([4000, 4000]);
    f.send({ op: 'stop', id: shaft });
    f.tick(5);
    expect(f.get(a).state).toBe('no_power');
    f.send({ op: 'start', id: shaft });
    f.tick(1, { ...site, terrain: () => 'floor' });
    expect(f.get(a).progress).toBe(4000);
    f.tick(6);
    expect([total(f.get(a).output), total(f.get(b).output)]).toEqual([4, 4]);
  });
  it('uses coal and water only on demand, stalls on exhaustion and restarts', () => {
    const f = setup(),
      boiler = f.put('boiler', 1);
    f.put('steam_engine', 2);
    const mill = f.put('mill', 3);
    f.put('bin', 4);
    f.feed(mill, 'wood', 9);
    f.tick();
    expect(f.get(boiler).state).toBe('no_fuel');
    f.feed(boiler, 'coal');
    f.tick(5, { ...site, terrain: () => 'floor' });
    expect(f.get(boiler).state).toBe('no_water');
    f.tick(1);
    // One piece lasts 200 seconds. Leave this one 63 steps.
    expect(steam(f.get(boiler))).toBe(1999);
    f.get(boiler).burning!.left = 63 * STEP_TICKS * machines.machines.get('boiler')!.burnPermille;
    f.tick(64);
    expect(f.get(mill).input[0]?.count).toBe(1);
    expect(f.get(boiler).burning).toBeNull();
    f.feed(boiler, 'coal');
    f.tick(100);
    expect(steam(f.get(boiler))).toBe(1992);
  });
  it('matches the press process, preserves both products across replay and freezes unloaded mines', () => {
    expect(bootstrapDefinitionsOfKind('process').find((p) => p.id === 'process:press_apple')).toMatchObject({
      ticksPerUnit: 6000,
      input: { item: 'item:apple', count: 1 },
      outputs: [
        { item: 'item:must', count: 1 },
        { item: 'item:pomace', count: 1 },
      ],
    });
    const f = setup();
    f.put('waterwheel', 1, 0, 'east', 2);
    const id = f.put('press', 2, 0, 'east', 2);
    f.feed(id, 'apple', 2);
    f.tick(400);
    const snap = JSON.parse(JSON.stringify(f.w));
    f.tick(500, { ...site, loaded: (space) => space === 1 });
    expect(f.w.machines).toEqual(snap.machines);
    snap.tick = f.w.tick;
    f.tick(11600);
    expect(run(snap, 11600).machines).toEqual(f.w.machines);
    expect(f.get(id).output).toEqual([
      { kind: 'must', count: 2 },
      { kind: 'pomace', count: 2 },
    ]);
  });
  it('merges two feeds, turns, splits, jams, drains and conserves stock across 20k ticks', () => {
    const f = setup(),
      a = f.put('hopper', 1),
      b = f.put('hopper', 2, -1, 'south');
    f.put('merger', 2);
    f.put('belt_corner', 3, 0, 'south');
    f.put('splitter', 3, 1, 'south');
    const left = f.put('bin', 2, 1),
      right = f.put('bin', 4, 1);
    f.feed(a, 'wood', 32);
    f.feed(b, 'stone', 32);
    f.feed(left, 'apple', 16);
    f.feed(right, 'apple', 16);
    f.tick(10000);
    expect(f.w.machines.some((m) => m.state === 'output_full')).toBe(true);
    for (const id of [left, right]) f.send({ op: 'withdraw', id, stack: { kind: 'apple', count: 16 } });
    f.tick(10000);
    for (const id of [left, right]) expect(total(f.get(id).input)).toBe(32);
    for (const kind of ['wood', 'stone'])
      expect(
        f.w.machines.flatMap((m) => m.input).reduce((n, s) => n + (s.kind === kind ? s.count : 0), 0),
      ).toBe(32);
  });
  it('runs a hopper through a mill and belt into a capacity checked, idempotent rail transaction', () => {
    const f = setup();
    f.put('waterwheel', 1);
    f.put('mill', 2);
    const hopper = f.put('hopper', 2, -1, 'south'),
      belt = f.put('belt_straight', 3),
      loader = f.put('loader', 4);
    f.feed(hopper, 'wood', 2);
    f.tick(10);
    expect(visual(f.get(belt), machines)).toMatchObject({ item: 'plank', progressFraction: 0.25 });
    f.tick(100);
    const bin: RailBin = {
      owner: 'a',
      port: plan('bin', 5, 0, 'west'),
      stacks: [],
      capacity: 8,
      revision: 0,
      receipts: [],
    };
    const s = { kind: 'plank', count: 8 },
      r = f.w.revision;
    expect(handoff(f.w, { ...bin, capacity: 7 }, site, r, 0, loader, 't', s)).toBeNull();
    const result = handoff(f.w, bin, site, r, 0, loader, 't', s)!;
    expect(result.bin.stacks).toEqual([s]);
    expect(result.works.machines.at(-1)?.input).toEqual([]);
    expect(handoff(result.works, result.bin, site, r, 0, loader, 't', s)).toEqual({
      ...result,
      duplicate: true,
    });
    expect(handoff(result.works, result.bin, site, r, 0, loader, 'race', s)).toBeNull();
    expect(command(result.works, r, site, f.bag, { op: 'withdraw', id: loader, stack: s })).toMatchObject({
      ok: false,
      error: 'stale',
    });
    expect(f.get(loader).input).toEqual([s]);
    expect(bin.stacks).toEqual([]);
  });

  it('allocates a shared water tile once per tick and stores remaining steam', () => {
    const f = setup();
    const wheel = f.put('waterwheel', 1),
      mill = f.put('mill', 2);
    const boiler = f.put('boiler', 0, 1, 'south');
    f.put('steam_engine', 0, 2, 'south');
    const other = f.put('mill', 0, 3, 'south');
    f.feed(boiler, 'coal');
    f.feed(mill, 'wood');
    f.feed(other, 'wood');
    f.tick();
    expect(f.get(boiler).state).toBe('no_water');
    expect(f.get(boiler).fuel).toEqual([{ kind: 'coal', count: 1 }]);
    f.send({ op: 'stop', id: wheel });
    f.tick();
    expect(steam(f.get(boiler))).toBe(1999);
    f.tick(7, { ...site, terrain: () => 'floor' });
    expect(total(f.get(other).output)).toBe(4);
  });
  it('returns an in-flight parcel and building materials exactly once', () => {
    const f = setup(),
      id = f.put('belt_straight', 1);
    f.feed(id, 'stone');
    f.tick(2);
    const r = f.w.revision;
    f.send({ op: 'remove', id });
    expect(command(f.w, r, site, f.bag, { op: 'remove', id }).ok).toBe(false);
    for (const kind of ['wood', 'stone'])
      expect(f.bag.slots.reduce((a, s) => a + (s?.itemKind === kind ? s.quantity : 0), 0)).toBe(60);
  });
});
