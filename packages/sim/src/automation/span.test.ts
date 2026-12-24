import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { parseContentDefinition } from '../content/definitions.js';
import type { MachineContentDefinition } from '../content/machine-definition.js';
import type { ContainerSnapshot } from '../item-containers.js';
import {
  STEP_TICKS, command, createWorks, emptyMachine, footprint, key, machineCatalogue, machineObstacles, machineView, preview, priceOf, readShared, readWorks, run,
  shareLayout, shareStates, step, writeWorks, type Direction, type Ground, type Plan, type Site, type Works,
} from './index.js';

/** A rope, a trestle, a shaft that carries little and a hungry machine. No code knows any of them by name. */
const both = (...sides: Direction[]) => ({ ports: sides.flatMap((side) => ['in', 'out'].map((flow) => ({ side, x: 0, y: 0, flow }))) });
const row = (id: string, rest: object) => parseContentDefinition('machine', {
  id: `machine:${id}`, kind: 'machine', schemaVersion: 1, displayName: id, order: 900, footprint: [{ x: 0, y: 0, ground: 'floor' }],
  ports: [], stores: [], cost: [{ item: 'item:wood', count: 2 }], ...rest,
}) as MachineContentDefinition;
const base = bootstrapContentRegistry(), mill = base.machines.get('machine:mill')!;
const rows = [
  row('test_rope', {
    facings: ['east'], shaft: both('north', 'east', 'south', 'west'), engine: { type: 'shaft', speed: 1, carries: 96 },
    span: { kind: 'rope', reach: 24, cost: { tiles: 4, items: [{ item: 'item:rope', count: 1 }] } },
  }),
  row('test_thin_rope', { facings: ['east'], shaft: both('north', 'east', 'south', 'west'), engine: { type: 'shaft', speed: 1, carries: 20 }, span: { kind: 'rope', reach: 24 } }),
  row('test_trestle', {
    shaft: both('west'), engine: { type: 'shaft', speed: 1 },
    span: { kind: 'trestle', reach: 4, cost: { tiles: 1, items: [{ item: 'item:wood', count: 1 }] } },
  }),
  row('test_weak', { shaft: { ports: [{ side: 'west', x: 0, y: 0, flow: 'in' }, { side: 'east', x: 0, y: 0, flow: 'out' }] }, engine: { type: 'shaft', speed: 1, carries: 12 } }),
  row('test_wheel', { shaft: { ports: [{ side: 'east', x: 0, y: 0, flow: 'out' }] }, engine: { type: 'jar', gives: 240, holdsTicks: 100_000 } }),
  row('test_hungry', { ...structuredClone(mill), id: 'machine:test_hungry', power: { need: 64 } }),
];
const machines = machineCatalogue({ ...base, machines: new Map([...base.machines, ...rows.map((r) => [r.id, r] as const)]) });
const site = (terrain: (x: number, y: number) => Ground = () => 'floor', rest: Partial<Site> = {}): Site => ({
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileX, tileY }) => terrain(tileX, tileY), ...rest,
});
const flat = site();

type Row = [kind: string, x: number, y: number, direction?: Direction, end?: [number, number] | undefined];
function build(...plans: Row[]): Works {
  const works = createWorks('a');
  works.revision = plans.length;
  works.machines = plans.map(([kind, tileX, tileY, direction = 'east', end], i) => {
    const m = emptyMachine({ id: i + 1, kind, spaceId: 1, tileX, tileY, direction, ...(end ? { end } : {}) });
    const engine = machines.machines.get(kind)!.engine;
    if (engine.type === 'process') m.input = [{ kind: 'wood', count: 30 }];
    if (engine.type === 'jar') m.burning = { kind: 'storm', left: engine.holdsTicks * 1000 };
    return m;
  });
  return works;
}
const after = (works: Works, steps = 1, where = flat) => run(works, where, steps).works;
const powers = (works: Works, kind: string) => works.machines.filter((m) => m.kind === kind).map((m) => m.power);
const one = (works: Works, kind: string) => works.machines.find((m) => m.kind === kind)!;
const bag = (...slots: [string, number][]): ContainerSnapshot => ({
  id: 'bag', capacity: 12, slots: Array.from({ length: 12 }, (_, i) => (slots[i] ? { itemKind: slots[i][0], quantity: slots[i][1] } : null)),
});
const rope = (x: number, y: number, endX: number, endY: number): Row => ['test_rope', x, y, 'east', [endX, endY]];

describe('turning power over a distance', () => {
  it('goes over a rope at any angle, whichever wheel it comes in by', () => {
    for (const [x, y] of [[20, 0], [-14, 9], [0, -24], [3, 17], [-2, 0]] as const) for (const back of [false, true]) {
      const at: Row = back ? rope(30 + x, 30 + y, 30, 30) : rope(30, 30, 30 + x, 30 + y);
      const works = after(build(['test_wheel', 30, 31, 'north'], at, ['mill', 30 + x, 29 + y]));
      expect(powers(works, 'mill'), `${x}, ${y}`).toEqual([8]);
      expect(one(works, 'test_rope')).toMatchObject({ state: 'working', power: 8 });
    }
  });
  it('goes over a trestle in all four directions, and from either bank', () => {
    const steps = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] } as const, turned = { north: 'south', south: 'north', east: 'west', west: 'east' } as const;
    for (const [direction, [dx, dy]] of Object.entries(steps) as [Direction, readonly [number, number]][]) for (const back of [false, true]) {
      const far: [number, number] = [20 + dx * 5, 20 + dy * 5];
      const at: Row = back ? ['test_trestle', ...far, turned[direction], [20, 20]] : ['test_trestle', 20, 20, direction, far];
      const works = after(build(['test_wheel', 20 - dx, 20 - dy, direction], at, ['mill', far[0] + dx, far[1] + dy]));
      expect(powers(works, 'mill'), direction).toEqual([8]);
    }
  });
  it('goes on through several, one behind the other, and through shafts and gears between them', () => {
    const works = after(build(['test_wheel', 0, 0], ['shaft', 1, 0], rope(2, 0, 10, 6), ['gearbox', 11, 6], ['test_trestle', 12, 6, 'east', [15, 6]], ['mill', 16, 6]));
    expect(works.machines.map((m) => m.state)).toEqual(Array(6).fill('working'));
    expect(powers(works, 'mill')).toEqual([16]);
  });
  it('is shared once, however many ropes and sources there are', () => {
    // Two wheels of 16 on two lines that meet over two ropes: 32 for a need of 64.
    const wet = site((x) => (x === 0 ? 'water' : 'floor'));
    const works = after(build(
      ['waterwheel', 1, 0], rope(2, 0, 10, 0), ['waterwheel', 1, 4], rope(2, 4, 10, 4), ['shaft', 10, 1, 'south'], ['test_hungry', 10, 2],
      ['shaft', 10, 3, 'north'],
    ), 1, wet);
    expect(powers(works, 'waterwheel')).toEqual([16, 16]);
    expect(powers(works, 'test_hungry')).toEqual([32]);
  });
  it('drives nothing by itself, also in a ring', () => {
    const ring = build(rope(0, 0, 10, 0), ['shaft', 10, 1, 'south'], rope(10, 2, 0, 2), ['shaft', 0, 1, 'north'], ['mill', 11, 0]);
    const still = after(ring, 50);
    expect(still.machines.map((m) => m.power)).toEqual([0, 0, 0, 0, 0]);
    expect(one(still, 'mill').state).toBe('no_power');
    // With a wheel in it the ring turns, and gives the machine exactly what it needs.
    const turning = after(build(['test_wheel', -1, 0], rope(0, 0, 10, 0), ['shaft', 10, 1, 'south'], rope(10, 2, 0, 2), ['shaft', 0, 1, 'north'], ['mill', 11, 0]));
    expect([one(turning, 'test_wheel').power, one(turning, 'mill').power]).toEqual([8, 8]);
  });
  it('stops when it is turned off, taken down, or loses the ground below either foot', () => {
    const works = build(['test_wheel', 0, 0], rope(1, 0, 12, 0), ['mill', 13, 0]);
    const off = structuredClone(works);
    off.machines[1]!.enabled = false;
    expect(powers(after(off), 'mill')).toEqual([0]);
    for (const lost of [1, 12]) {
      const gone = after(works, 1, site((x) => (x === lost ? 'blocked' : 'floor')));
      expect([one(gone, 'test_rope').state, one(gone, 'mill').state]).toEqual(['bad_site', 'no_power']);
    }
    // There is one machine, whichever foot somebody points at.
    const hit = (x: number) => works.machines.find((m) => footprint(m, machines).some((t) => key(t) === `1/${x}/0`))!.id;
    expect(hit(1)).toBe(hit(12));
    for (const near of [1, 12]) {
      const result = command(works, works.revision, site(undefined, { reachable: (t) => t.tileX === near }), bag(), { op: 'remove', id: hit(near) });
      if (!result.ok) throw new Error(result.error);
      // 11 tiles are three pieces of rope.
      expect(result.inventory.slots.slice(0, 3)).toMatchObject([{ itemKind: 'wood', quantity: 2 }, { itemKind: 'rope', quantity: 3 }, null]);
      expect(result.works.machines.some((m) => m.kind === 'test_rope')).toBe(false);
      expect(powers(after(result.works), 'mill')).toEqual([0]);
    }
  });
});

describe('the most a piece carries', () => {
  it('holds for one rope; two between the same lines carry together', () => {
    const line = (...ropes: Row[]) => after(build(
      ['test_wheel', 0, 0], ['gearbox', 1, 0], ...ropes, ['gearbox', 9, 0, 'west'], ['test_hungry', 9, 1], ['test_hungry', 9, -1],
      ['test_hungry', 1, -1],
    ));
    // Behind a gearbox every machine needs twice as much: 128 for each.
    const single = line(rope(2, 0, 10, 0));
    expect(powers(single, 'test_hungry')).toEqual([48, 48, 128]);
    expect(one(single, 'test_rope')).toMatchObject({ state: 'overloaded', power: 96 });
    expect(powers(single, 'test_wheel')).toEqual([224]);
    const pair = after(build(
      ['test_wheel', 0, 0], ['gearbox', 1, 0], rope(2, 0, 10, 0), ['shaft', 1, 1, 'south'], rope(1, 2, 10, 2), ['shaft', 10, 1, 'north'],
      ['gearbox', 9, 0, 'west'], ['test_hungry', 8, 0], ['test_hungry', 9, 1],
    ));
    // The wheel gives 240 and both ropes 192: the ropes are the limit now.
    expect(powers(pair, 'test_hungry')).toEqual([96, 96]);
    expect(pair.machines.filter((m) => m.kind === 'test_rope').map((m) => [m.state, m.power])).toEqual([['overloaded', 96], ['overloaded', 96]]);
  });
  it('is a number any shaft may have: the weakest piece on the way counts for what lies behind it', () => {
    const works = after(build(
      ['test_wheel', 0, 0], ['gearbox', 1, 0], ['test_hungry', 1, 1], ['shaft', 2, 0], rope(3, 0, 9, 0), ['test_weak', 10, 0], ['test_hungry', 11, 0],
    ));
    expect(powers(works, 'test_hungry')).toEqual([128, 12]);
    expect([one(works, 'test_weak').state, one(works, 'test_rope').state, one(works, 'shaft').state]).toEqual(['overloaded', 'working', 'working']);
    expect(one(works, 'test_rope').power).toBe(12);
    // The weak piece in front of the rope is the same limit.
    const front = after(build(['test_wheel', 0, 0], ['test_weak', 1, 0], rope(2, 0, 9, 0), ['test_hungry', 10, 0]));
    expect(powers(front, 'test_hungry')).toEqual([12]);
  });
  it('counts for all sources together, and only for what goes over', () => {
    const jars = after(build(['storm_jar', 1, 0], ['storm_jar', 1, 1], ['test_weak', 2, 0], ['test_weak', 2, 1], ['test_hungry', 3, 0], ['mill', 3, 1]));
    expect(powers(jars, 'test_hungry')).toEqual([8]);
    const shared = after(build(['storm_jar', 1, 0], rope(2, 0, 9, 0), ['storm_jar', 2, 1], ['test_weak', 10, 0], ['test_hungry', 11, 0]));
    expect(powers(shared, 'test_hungry')).toEqual([12]);
    expect(powers(shared, 'storm_jar')).toEqual([8, 4]);
    // What leaves by the first wheel again never was on the rope.
    const before = after(build(['test_wheel', 0, 0], rope(1, 0, 9, 0), ['test_hungry', 1, 1], ['test_hungry', 1, -1], ['mill', 10, 0]));
    expect(powers(before, 'test_hungry')).toEqual([64, 64]);
    expect(one(before, 'test_rope')).toMatchObject({ state: 'working', power: 8 });
  });
  it('leaves everything without that number as it was', () => {
    const works = after(build(['test_wheel', 0, 0], ['shaft', 1, 0], ['test_trestle', 2, 0, 'east', [5, 0]], ['gearbox', 6, 0], ['test_hungry', 7, 0]));
    expect(powers(works, 'test_hungry')).toEqual([128]);
  });
});

describe('placing a machine with two feet', () => {
  const plan = (kind: string, x: number, y: number, direction: Direction, ...end: number[]): Plan => ({ kind, spaceId: 1, tileX: x, tileY: y, direction, ...(end.length ? { end: end as unknown as [number, number] } : {}) });
  const river = site((x) => (x >= 10 && x < 14 ? 'water' : 'floor'));
  const error = (p: Plan, where = river, works = build()) => preview(works, where, p).error;

  it('says why a rope does not fit', () => {
    expect(error(plan('test_rope', 5, 5, 'east', 29, 5))).toBeNull();
    expect(error(plan('test_rope', 5, 5, 'east', 30, 5))).toBe('too_far');
    // 17 and 17 are 24.04 tiles.
    expect(error(plan('test_rope', 15, 5, 'east', 32, 22))).toBe('too_far');
    expect(error(plan('test_rope', 5, 5, 'east', 6, 6))).toBe('too_close');
    expect(error(plan('test_rope', 5, 5, 'east'))).toBe('invalid');
    expect(error(plan('mill', 5, 5, 'east', 9, 9))).toBe('invalid');
    expect(error(plan('test_rope', 5, 5, 'east', 11, 5))).toBe('blocked');
    const standing = build(['mill', 20, 5], rope(5, 9, 20, 9));
    expect(error(plan('test_rope', 5, 5, 'east', 20, 5), river, standing)).toBe('occupied');
    expect(error(plan('test_rope', 6, 8, 'east', 20, 3), river, standing)).toBe('too_close');
    expect(error(plan('mill', 6, 8, 'east'), river, standing)).toBeNull();
  });
  it('says why a trestle does not fit', () => {
    expect(error(plan('test_trestle', 9, 5, 'east', 14, 5))).toBeNull();
    expect(error(plan('test_trestle', 14, 5, 'west', 9, 5))).toBeNull();
    expect(error(plan('test_trestle', 9, 5, 'west', 14, 5))).toBe('crooked');
    expect(error(plan('test_trestle', 9, 5, 'east', 14, 6))).toBe('crooked');
    expect(error(plan('test_trestle', 13, 5, 'east', 14, 5))).toBe('too_close');
    expect(error(plan('test_trestle', 8, 5, 'east', 14, 5))).toBe('too_far');
    expect(error(plan('test_trestle', 9, 5, 'east', 13, 5))).toBe('blocked');
    // A dry tile between the banks, and a brook people wade through.
    expect(error(plan('test_trestle', 9, 5, 'east', 14, 5), site((x) => (x === 12 ? 'floor' : x >= 10 && x < 14 ? 'water' : 'floor')))).toBe('no_open_water');
    expect(error(plan('test_trestle', 9, 5, 'east', 14, 5), site((x) => (x >= 10 && x < 14 ? 'shallows' : 'floor')))).toBeNull();
    // Nothing else is built on its water, but a rope may hang over it.
    const standing = build(['test_trestle', 9, 5, 'east', [14, 5]]);
    expect(error(plan('test_trestle', 9, 5, 'east', 14, 5), river, standing)).toBe('occupied');
    expect(error(plan('waterwheel', 11, 5, 'east'), site(() => 'shallows'), standing)).toBe('occupied');
    expect(error(plan('test_rope', 9, 3, 'east', 15, 8), river, standing)).toBeNull();
  });
  it('needs both feet on one land of the same player, and for a trestle the water too', () => {
    const land = (own: (x: number) => string | null) => site((x) => (x >= 10 && x < 14 ? 'water' : 'floor'), {
      claim: ({ tileX }) => { const id = own(tileX); return id === null ? null : { owner: id === 'theirs' ? 'b' : 'a', type: 'plot', id }; },
    });
    const at = [plan('test_rope', 9, 5, 'east', 14, 5), plan('test_trestle', 9, 5, 'east', 14, 5)];
    for (const p of at) {
      expect(error(p, land((x) => (x > 12 ? 'theirs' : 'lot')))).toBe('outside');
      expect(error(p, land((x) => (x > 12 ? 'second' : 'lot')))).toBe('outside');
      expect(error(p, land((x) => (x > 12 ? null : 'lot')))).toBe('outside');
    }
    const gap = land((x) => (x === 12 ? null : 'lot'));
    expect(at.map((p) => error(p, gap))).toEqual([null, 'outside']);
  });
  it('is built from either bank and paid once, with its length', () => {
    const near = (x: number) => site((tx) => (tx >= 10 && tx < 14 ? 'water' : 'floor'), { reachable: (t) => t.tileX === x });
    const p = plan('test_trestle', 9, 5, 'east', 14, 5);
    expect(priceOf(p, machines)).toEqual([{ kind: 'wood', count: 6 }]);
    expect(error(p, near(20))).toBe('access');
    for (const x of [9, 14]) {
      const poor = command(build(), 0, near(x), bag(['wood', 5]), { op: 'place', plan: p });
      expect(poor).toEqual({ ok: false, error: 'materials' });
      const done = command(build(), 0, near(x), bag(['wood', 7]), { op: 'place', plan: p });
      if (!done.ok) throw new Error(done.error);
      expect(done.inventory.slots[0]).toMatchObject({ itemKind: 'wood', quantity: 1 });
      expect(done.works.machines).toMatchObject([{ kind: 'test_trestle', end: [14, 5] }]);
    }
  });
  it('blocks with its feet and nothing between them', () => {
    const boxes = (r: Row) => machineObstacles(build(r).machines, machines).map((box) => [box.left / 256, box.top / 256]);
    const [first] = machineObstacles([emptyMachine({ id: 1, kind: 'gone', spaceId: 1, tileX: 1, tileY: 0, direction: 'east' })], machines);
    const scale = first!.left / 256;
    expect(boxes(rope(5, 5, 20, 9))).toEqual([[5 * scale, 5 * scale], [20 * scale, 9 * scale]]);
    expect(boxes(['test_trestle', 9, 5, 'east', [14, 5]])).toEqual([[9 * scale, 5 * scale], [14 * scale, 5 * scale]]);
  });
});

describe('keeping and showing a machine with two feet', () => {
  const busy = () => build(['test_wheel', 0, 0], ['gearbox', 1, 0], rope(2, 0, 10, 0), ['test_hungry', 11, 0], ['test_weak', 1, 1, 'south'], ['test_hungry', 1, 2], ['shaft', 1, -1, 'north'], ['test_trestle', 1, -2, 'north', [1, -6]], ['mill', 1, -7]);
  it('reads back what it wrote, and a save without a second foot as before', () => {
    const works = after(busy(), 9);
    expect(readWorks(writeWorks(works), machines, 0)).toEqual(works);
    expect(writeWorks(build(['mill', 1, 1]))).not.toContain('end');
  });
  it('tells visitors the same, with and without skills', () => {
    for (const skills of [undefined, { 0: { gears: 2 } }]) {
      const works = after({ ...busy(), ...(skills ? { skills } : {}) }, 9);
      const seen = readShared({ owner: 'a', spaceId: 1, revision: works.revision, layoutJson: shareLayout(works), states: shareStates(works, machines) }, machines)(works.tick);
      expect(seen.machines.map((m) => [m.end, m.state, m.power])).toEqual(works.machines.map((m) => [m.end, m.state, m.power]));
      for (const { id } of works.machines) expect(machineView(seen, id, machines)?.power).toEqual(machineView(works, id, machines)?.power);
    }
  });
  it('gives the same worked out at once as step by step, on any jumble of ropes', () => {
    let seed = 11;
    const roll = (n: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
    const kinds = ['test_rope', 'test_thin_rope', 'test_thin_rope', 'test_trestle', 'test_weak', 'shaft', 'gearbox', 'gearbox', 'test_wheel', 'test_wheel', 'storm_jar', 'mill', 'test_hungry', 'press'];
    const sides = ['north', 'east', 'south', 'west'] as const;
    let over = 0, crossed = 0;
    for (let round = 0; round < 40; round++) {
      const plans: Row[] = [], taken = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const kind = kinds[roll(kinds.length)]!, x = roll(9), y = roll(9), spec = machines.machines.get(kind)!;
        const direction = spec.facings.length === 1 ? spec.facings[0]! : sides[roll(4)]!, long = 2 + roll(3);
        const end: [number, number] | undefined = spec.span?.kind === 'rope' ? [roll(9), roll(9)]
          : spec.span ? [x + (direction === 'east' ? long : direction === 'west' ? -long : 0), y + (direction === 'south' ? long : direction === 'north' ? -long : 0)] : undefined;
        if (spec.span?.kind === 'rope' && Math.max(Math.abs(end![0] - x), Math.abs(end![1] - y)) < 2) continue;
        const [m] = build([kind, x, y, direction, end]).machines;
        const tiles = footprint(m!, machines).map(key);
        if (tiles.some((t) => taken.has(t))) continue;
        tiles.forEach((t) => taken.add(t));
        plans.push([kind, x, y, direction, end]);
      }
      const start = build(...plans);
      let watched = start;
      for (let i = 0; i < 150; i++) {
        watched = step(watched, flat);
        const gives = watched.machines.reduce((sum, m) => sum + (machines.machines.get(m.kind)!.engine.type === 'jar' ? m.power : 0), 0);
        const takes = watched.machines.reduce((sum, m) => sum + (machines.machines.get(m.kind)!.engine.type === 'process' ? m.power : 0), 0);
        // Shares are rounded down, and shown to a hundredth.
        expect(takes, `round ${round}`).toBeLessThanOrEqual(gives + 0.005 * watched.machines.length);
        for (const m of watched.machines) {
          const engine = machines.machines.get(m.kind)!.engine;
          if (engine.type === 'shaft' && engine.carries) { expect(m.power).toBeLessThanOrEqual(engine.carries); if (m.power > 0) crossed++; }
          if (m.state === 'overloaded') over++;
        }
      }
      expect(run(start, flat, 150).works, `round ${round}`).toEqual(watched);
      expect(watched.tick).toBe(150 * STEP_TICKS);
    }
    // The jumble does try what it is there for.
    expect([over > 100, crossed > 100]).toEqual([true, true]);
  });
});

describe('the two machines of the game', () => {
  const lake = site((x) => (x >= 3 && x <= 6 ? 'water' : 'floor'));
  it('carry a water wheel over four tiles of water, and over a whole farm by rope', () => {
    const trestle: Row[] = [['waterwheel', 1, 5], ['shaft_trestle', 2, 5, 'east', [7, 5]], ['mill', 8, 5]];
    const where = site((x) => (x === 0 || x >= 3 && x <= 6 ? 'water' : 'floor'));
    expect(powers(after(build(...trestle), 1, where), 'mill')).toEqual([8]);
    const rope: Row[] = [['waterwheel', 1, 5], ['rope_drive', 2, 5, 'east', [20, 17]], ['mill', 21, 17]];
    expect(powers(after(build(...rope), 1, where), 'mill')).toEqual([8]);
  });
  it('cost what the plan says', () => {
    const price = (kind: string, end: [number, number]) => Object.fromEntries(priceOf({ kind, spaceId: 1, tileX: 2, tileY: 5, direction: 'east', end }, machines).map((s) => [s.kind, s.count]));
    expect(price('shaft_trestle', [7, 5])).toEqual({ beam: 2, iron_bar: 2, wood: 4 });
    expect(price('rope_drive', [11, 5])).toEqual({ beam: 4, iron_bar: 4, copper_plate: 2, rope: 3 });
  });
  it('may show their first foot before the second is chosen, but are only built with both', () => {
    const first: Plan = { kind: 'shaft_trestle', spaceId: 1, tileX: 2, tileY: 5, direction: 'east' }, works = createWorks('a');
    expect(preview(works, lake, first, 0, true).error).toBeNull();
    expect(preview(works, lake, first).error).toBe('invalid');
    expect(preview(works, lake, { ...first, tileX: 4 }, 0, true).error).toBe('blocked');
    expect(preview(build(['mill', 2, 5]), lake, first, 0, true).error).toBe('occupied');
    expect(preview(build(['rope_drive', 2, 5, 'east', [12, 5]]), flat, { ...first, kind: 'rope_drive', tileX: 13 }, 0, true).error).toBe('too_close');
    expect(preview(works, site(undefined, { actor: 'b' }), first, 0, true).error).toBe('access');
  });
});
