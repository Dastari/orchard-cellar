import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { parseContentDefinition } from '../content/definitions.js';
import type { MachineContentDefinition } from '../content/machine-definition.js';
import type { WorkshopRanks } from '../industry-skills.js';
import type { ContainerSnapshot } from '../item-containers.js';
import type { CollisionMap } from '../state.js';
import { isLong } from './long-belt.js';
import {
  cliffFall, command, createWorks, emptyMachine, footprint, key, landHeights, machineCatalogue, machineObstacles, machineView, offset, preview, priceOf, readShared, readWorks,
  rotate, run, shareLayout, shareStates, step, total, writeWorks, type Direction, type Machine, type Plan, type Site, type Works,
} from './index.js';

/** Goods down and up a cliff, a shaft that goes both ways, and sources of any strength. No code knows them by name. */
const base = bootstrapContentRegistry(), straight = base.machines.get('machine:belt_straight')!, sides = ['west', 'north', 'south'] as const;
const row = (id: string, rest: object) => parseContentDefinition('machine', {
  id: `machine:${id}`, kind: 'machine', schemaVersion: 1, displayName: id, order: 900, footprint: [{ x: 0, y: 0, ground: 'floor' }],
  ports: [], stores: [], cost: [{ item: 'item:beam', count: 2 }], ...rest,
}) as MachineContentDefinition;
const goods = {
  engine: { type: 'belt', travelTicks: 8 }, stores: structuredClone(straight.stores),
  ports: [...sides.map((side) => ({ side, x: 0, y: 0, flow: 'in', medium: 'item' })), { side: 'east', x: 0, y: 0, flow: 'out', medium: 'item' }],
};
const source = (gives: number) => row(`test_source_${gives}`, { shaft: { ports: [{ side: 'east', x: 0, y: 0, flow: 'out' }] }, engine: { type: 'jar', gives, holdsTicks: 1_000_000 } });
const rows = [
  row('test_down', { ...goods, span: { kind: 'cliff', reach: 8, cost: { tiles: 1, items: [{ item: 'item:plank', count: 2 }] } } }),
  row('test_up', {
    ...goods, shaft: { ports: sides.map((side) => ({ side, x: 0, y: 0, flow: 'in' })) }, power: { need: 8 },
    span: { kind: 'cliff', up: true, reach: 8, cost: { tiles: 1, items: [{ item: 'item:rope', count: 1 }] } },
  }),
  row('test_drive', {
    shaft: { ports: sides.flatMap((side) => ['in', 'out'].map((flow) => ({ side, x: 0, y: 0, flow }))) }, engine: { type: 'shaft', speed: 1 },
    span: { kind: 'cliff', reach: 8, cost: { tiles: 1, items: [{ item: 'item:iron_rod', count: 1 }] } },
  }),
  ...[3, 4, 8, 60].map(source),
];
const machines = machineCatalogue({ ...base, machines: new Map([...base.machines, ...rows.map((r) => [r.id, r] as const)]) });
const steps = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] } as const, all = Object.entries(steps) as [Direction, readonly [number, number]][];
/** High ground from (10, 10) to (20, 20), three levels up; everything else is low. */
const hill = (x: number, y: number) => (x >= 10 && x <= 20 && y >= 10 && y <= 20 ? 3 : 0);
const site = (level: (x: number, y: number) => number = hill, rest: Partial<Site> = {}): Site => ({
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true, terrain: () => 'floor',
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }),
  fall: (tile, side) => { const next = offset(tile, side); return Math.max(0, level(tile.tileX, tile.tileY) - level(next.tileX, next.tileY)); }, ...rest,
});
const land = site();
type Row = [kind: string, x: number, y: number, direction?: Direction, drop?: number | undefined, stores?: Partial<Machine>];
function build(plans: readonly Row[], skills?: WorkshopRanks): Works {
  const works = createWorks('a');
  works.revision = plans.length;
  works.machines = plans.map(([kind, tileX, tileY, direction = 'east', drop, stores], i) => {
    const next = offset({ spaceId: 1, tileX, tileY }, direction), { engine } = machines.machines.get(kind)!;
    return {
      ...emptyMachine({ id: i + 1, kind, spaceId: 1, tileX, tileY, direction, ...(drop ? { end: [next.tileX, next.tileY] as const, drop } : {}) }, drop !== undefined && engine.type === 'belt'),
      ...(engine.type === 'jar' ? { burning: { kind: 'storm', left: 1_000_000_000 } } : {}), ...structuredClone(stores ?? {}),
    };
  });
  return skills ? { ...works, skills: { 0: skills } } : works;
}
const wood = (count: number) => [{ kind: 'wood', count }];
const after = (works: Works, count: number, where = land) => run(works, where, count).works;
const one = (works: Works, kind: string) => works.machines.find((m) => m.kind === kind)!;
const bag = (...slots: [string, number][]): ContainerSnapshot => ({
  id: 'bag', capacity: 12, slots: Array.from({ length: 12 }, (_, i) => (slots[i] ? { itemKind: slots[i][0], quantity: slots[i][1] } : null)),
});
const plan = (kind: string, tileX: number, tileY: number, direction: Direction): Plan => {
  const { tileX: x, tileY: y } = offset({ spaceId: 1, tileX, tileY }, direction);
  return { kind, spaceId: 1, tileX, tileY, direction, end: [x, y] };
};
const error = (p: Plan, where = land, works = build([])) => preview(works, where, p).error;
/** The middle of each edge of the hill, with the side it falls to. */
const edges: Record<Direction, [number, number]> = { north: [15, 10], east: [20, 15], south: [15, 20], west: [10, 15] };

describe('a machine on a cliff', () => {
  it('goes from the edge to the ground beside it, on every side, and pays for the height', () => {
    for (const [side, [dx, dy]] of all) {
      const [x, y] = edges[side], down = preview(build([]), land, plan('test_down', x, y, side));
      expect(down, side).toMatchObject({ error: null, plan: { drop: 3, end: [x + dx, y + dy] }, cost: [{ kind: 'beam', count: 2 }, { kind: 'plank', count: 6 }] });
      expect(down.tiles.map(key)).toEqual([`1/${x}/${y}`, `1/${x + dx}/${y + dy}`]);
      // The lift starts below and faces the rock.
      expect(preview(build([]), land, plan('test_up', x + dx, y + dy, rotate(side, 2)))).toMatchObject({ error: null, plan: { drop: 3, end: [x, y] } });
      expect(error(plan('test_drive', x, y, side)), side).toBeNull();
      // Each the wrong way round.
      expect(error(plan('test_down', x + dx, y + dy, rotate(side, 2))), side).toBe('no_cliff');
      expect(error(plan('test_up', x, y, side)), side).toBe('no_cliff');
    }
  });
  it('says why it does not fit', () => {
    expect(error(plan('test_down', 15, 15, 'south'))).toBe('no_cliff');
    expect(error(plan('test_down', 15, 20, 'east'))).toBe('no_cliff');
    expect(error({ ...plan('test_down', 15, 20, 'south'), end: [15, 22] })).toBe('crooked');
    const single = plan('test_down', 15, 20, 'south'), flat = site();
    delete single.end;
    expect(error(single)).toBe('invalid');
    expect(error(plan('test_down', 15, 20, 'south'), site((x, y) => hill(x, y) * 3))).toBe('too_high');
    expect(error(plan('test_down', 15, 20, 'south'), site(hill, { terrain: ({ tileY }) => (tileY === 21 ? 'water' : 'floor') }))).toBe('blocked');
    expect(error(plan('test_down', 15, 20, 'south'), land, build([['bin', 15, 21]]))).toBe('occupied');
    // Where nobody says how high the land is, it is flat.
    delete flat.fall;
    expect(error(plan('test_down', 15, 20, 'south'), flat)).toBe('no_cliff');
    // A corner falls to two sides, and each will do.
    expect([error(plan('test_down', 20, 20, 'south')), error(plan('test_down', 20, 20, 'east')), error(plan('test_down', 20, 20, 'north'))]).toEqual([null, null, 'no_cliff']);
  });
  it('measures the height itself, whatever a command says', () => {
    const placed = command(build([]), 0, land, bag(['beam', 2], ['plank', 6]), { op: 'place', plan: { ...plan('test_down', 15, 20, 'south'), drop: 1 } });
    expect(placed.ok && [placed.works.machines[0], placed.inventory.slots.every((slot) => slot === null)]).toMatchObject([{ drop: 3, places: [] }, true]);
    expect(command(build([]), 0, land, bag(['beam', 2], ['plank', 5]), { op: 'place', plan: plan('test_down', 15, 20, 'south') })).toEqual({ ok: false, error: 'materials' });
    // Anything else has no height at all.
    expect(preview(build([]), land, { ...plan('shaft', 15, 15, 'south'), end: undefined, drop: 4 } as unknown as Plan).plan).not.toHaveProperty('drop');
  });
  it('gives everything back, and blocks at its two feet only', () => {
    const works = build([['test_down', 15, 20, 'south', 3, { input: wood(1), places: [5000] }]]);
    const gone = command(works, 1, land, bag(), { op: 'remove', id: 1 });
    expect(gone.ok && Object.fromEntries(gone.inventory.slots.flatMap((s) => (s ? [[s.itemKind, s.quantity]] : [])))).toEqual({ beam: 2, plank: 6, wood: 1 });
    expect(priceOf(works.machines[0]!, machines)).toEqual([{ kind: 'beam', count: 2 }, { kind: 'plank', count: 6 }]);
    for (const kind of ['test_down', 'test_up', 'test_drive']) expect(machineObstacles(build([[kind, 15, 20, 'south', 3]]).machines, machines)).toHaveLength(2);
    expect(machineObstacles(build([['belt_straight', 15, 20]]).machines, machines)).toEqual([]);
  });
  it('is saved and shown to visitors with its height', () => {
    const works = build([['test_up', 15, 21, 'north', 3, { input: wood(1), places: [5000] }], ['test_drive', 12, 20, 'south', 3], ['bin', 1, 1]]);
    expect(readWorks(writeWorks(works), machines, 0)).toEqual(works);
    const shown = readShared({ owner: 'a', spaceId: 1, revision: 3, layoutJson: shareLayout(works), states: shareStates(works, machines) }, machines)(0);
    expect(shown.machines.map(({ end, drop }) => [end, drop])).toEqual([[[15, 20], 3], [[12, 21], 3], [undefined, undefined]]);
  });
  it('carries turning power down and up', () => {
    for (const [side, [dx, dy]] of all) {
      const [x, y] = edges[side], back = rotate(side, 2);
      const down = after(build([['test_source_60', x - dx, y - dy, side], ['test_drive', x, y, side, 3], ['mill', x + 2 * dx, y + 2 * dy, 'east', undefined, { input: wood(9) }]]), 1);
      const up = after(build([['test_source_60', x + 2 * dx, y + 2 * dy, back], ['test_drive', x, y, side, 3], ['mill', x - dx, y - dy, 'east', undefined, { input: wood(9) }]]), 1);
      expect([one(down, 'mill').power, one(up, 'mill').power], side).toEqual([machines.machines.get('mill')!.power, machines.machines.get('mill')!.power]);
    }
  });
});

const sender = (x: number, y: number, way: Direction, count = 5): Row => ['hopper', x, y, way, undefined, { input: wood(count) }];

describe('goods over a cliff', () => {
  /** A hopper, a lift at the south of the hill, a bin above, and something that turns it from the west. */
  const lift = (gives?: 3 | 4 | 8 | 60, count = 5): Row[] => [
    sender(15, 22, 'north', count), ['test_up', 15, 21, 'north', 3], ['bin', 15, 19], ...(gives ? [[`test_source_${gives}`, 14, 21, 'east'] as Row] : [])];
  const arrived = (works: Works) => total(one(works, 'bin').input);

  it('go down by themselves, from three sides, and leave straight on', () => {
    for (const [side, [dx, dy]] of all) {
      const [x, y] = edges[side], around = all.filter(([way]) => way !== rotate(side, 2)).map(([way, [ax, ay]]) => sender(x - ax, y - ay, way, 1));
      const works = after(build([['test_down', x, y, side, 3], ...around, ['bin', x + 2 * dx, y + 2 * dy]]), 200);
      expect([arrived(works), one(works, 'test_down').state], side).toEqual([3, 'idle']);
    }
  });
  it('take as long as on a belt over two feet and every level', () => {
    const cliff = build([['test_down', 15, 20, 'south', 3], sender(15, 19, 'south', 20), ['bin', 15, 22]]);
    const belts = build([sender(30, 29, 'south', 20), ...Array.from({ length: 5 }, (_, i): Row => ['belt_straight', 30, 30 + i, 'south']), ['bin', 30, 35]].reverse() as Row[]);
    for (let count = 1; count < 120; count++) expect(Math.abs(arrived(after(cliff, count)) - arrived(after(belts, count)))).toBeLessThanOrEqual(1);
    const full = after(build([['test_down', 15, 20, 'south', 3], sender(15, 19, 'south', 20)]), 500);
    expect([one(full, 'test_down').input.length, one(full, 'test_down').state]).toEqual([5, 'output_full']);
  });
  it('go up on every side as fast as down, with enough turning power', () => {
    for (const [side, [dx, dy]] of all) {
      const [x, y] = edges[side], back = rotate(side, 2), turn = rotate(side), [tx, ty] = steps[turn];
      const works = build([sender(x + 2 * dx, y + 2 * dy, back, 20), ['test_up', x + dx, y + dy, back, 3], ['bin', x - dx, y - dy], ['test_source_8', x + dx - tx, y + dy - ty, turn]]);
      const down = build([sender(x - dx, y - dy, side, 20), ['test_down', x, y, side, 3], ['bin', x + 2 * dx, y + 2 * dy]]);
      for (const count of [10, 25, 60, 120]) expect(arrived(after(works, count)), `${side}, ${count}`).toBe(arrived(after(down, count)));
      expect(arrived(after(works, 120))).toBeGreaterThan(20 - 1);
    }
  });
  it('stand still without turning power and stay where they are', () => {
    const start = build(lift(undefined)), works = after(start, 500), up = one(works, 'test_up');
    expect([up.state, up.power, up.places, total(one(works, 'hopper').input)]).toEqual(['no_power', 0, [0], 4]);
    expect(run(works, land, 100_000)).toMatchObject({ asleep: true });
    // With a source beside it they go on from there.
    const turned = after({ ...works, machines: [...works.machines, ...build(lift(8)).machines.slice(3)] }, 300);
    expect([arrived(turned), one(turned, 'test_up').state]).toEqual([5, 'idle']);
  });
  it('go up more slowly with too little, and twice as fast behind a gearbox', () => {
    const first = (rowsOf: Row[]) => { let works = build(rowsOf), count = 0; while (arrived(works) === 0 && count < 1000) { works = step(works, land); count++; } return count; };
    const full = first(lift(8)), half = first(lift(4));
    expect(half).toBeGreaterThan(full * 1.8);
    expect(half).toBeLessThan(full * 2.2);
    expect(one(after(build(lift(4)), 5), 'test_up')).toMatchObject({ state: 'low_power', power: 4 });
    const fast = first([...lift(undefined), ['gearbox', 14, 21], ['test_source_60', 13, 21]]);
    expect(fast).toBeLessThan(full * .6);
  });
  it('take turning power only while they go on', () => {
    // Nothing to lift, and nowhere to put it.
    expect(one(after(build(lift(8, 1).slice(1)), 20), 'test_source_8').power).toBe(0);
    const stuck = after(build(lift(8, 20).filter(([kind]) => kind !== 'bin')), 500);
    expect([one(stuck, 'test_up').state, one(stuck, 'test_up').input.length, one(stuck, 'test_source_8').power]).toEqual(['output_full', 5, 0]);
    const shared = after(build(lift(8)), 3);
    expect(machineView(shared, 2, machines)).toMatchObject({ type: 'belt', state: 'working', power: { need: 8, has: 8, gives: 8 }, outputs: [{ kind: 'wood', room: 5 }] });
  });
});

describe('chute and bucket lift of the game', () => {
  it('carry goods down without power, and up with that of a mill', () => {
    const down = after(build([sender(15, 19, 'south'), ['chute', 15, 20, 'south', 3], ['bin', 15, 22]]), 200);
    expect(total(one(down, 'bin').input)).toBe(5);
    const up = (...turned: Row[]) => after(build([sender(15, 22, 'north'), ['bucket_lift', 15, 21, 'north', 3], ['bin', 15, 19], ...turned]), 200);
    expect([total(one(up(), 'bin').input), one(up(), 'bucket_lift').state]).toEqual([0, 'no_power']);
    expect(total(one(up(['test_source_8', 14, 21, 'east']), 'bin').input)).toBe(5);
    expect(machines.machines.get('bucket_lift')!.power).toBe(machines.machines.get('mill')!.power);
  });
  it('cost what the owner agreed to, and reach over eight steps', () => {
    const price = (kind: string, drop: number) => Object.fromEntries(priceOf({ ...plan(kind, 15, 20, 'south'), drop }, machines).map((s) => [s.kind, s.count]));
    expect(price('chute', 3)).toEqual({ beam: 2, iron_bar: 1, plank: 6 });
    expect(price('bucket_lift', 3)).toEqual({ beam: 2, iron_bar: 2, copper_plate: 4, rope: 3 });
    const cliff = (height: number) => site((x, y) => (hill(x, y) ? height : 0));
    expect([8, 9].map((height) => error(plan('chute', 15, 20, 'south'), cliff(height)))).toEqual([null, 'too_high']);
  });
});

describe('cliffs in a workshop nobody watches', () => {
  let seed = 77;
  const roll = (n: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
  const kinds = ['test_down', 'test_up', 'test_up', 'test_up', 'test_drive', 'hopper', 'hopper', 'hopper', 'belt_straight', 'gearbox', 'gearbox', 'shaft', 'bin', 'mill', 'test_source_3', 'test_source_4', 'test_source_8', 'test_source_60'];
  const jumble = (skills?: WorkshopRanks) => {
    const plans: Row[] = [], taken = new Set<string>();
    const put = (at: Row) => {
      const tiles = footprint(build([at]).machines[0]!, machines).map(key);
      if (tiles.some((tile) => taken.has(tile))) return false;
      tiles.forEach((tile) => taken.add(tile));
      plans.push(at);
      return true;
    };
    for (let i = 0; i < 60; i++) {
      const kind = kinds[roll(kinds.length)]!, spec = machines.machines.get(kind)!, x = roll(9), y = roll(9), direction = spec.facings[roll(spec.facings.length)]!;
      const at: Row = [kind, x, y, direction, spec.span ? 1 + roll(5) : undefined, kind === 'hopper' ? { input: wood(1 + roll(20)) } : {}];
      // Most lifts get goods from the front and a source on their right, often a weak one.
      if (!put(at) || kind !== 'test_up' || roll(4) === 0) continue;
      const [fx, fy] = steps[direction], right = rotate(direction), [rx, ry] = steps[right];
      put(['hopper', x - fx, y - fy, direction, undefined, { input: wood(1 + roll(20)) }]);
      put([['test_source_3', 'test_source_4', 'test_source_8'][roll(3)]!, x + rx, y + ry, rotate(right, 2)]);
    }
    return build(plans, skills);
  };
  /** In wood: a mill saws four planks from one. */
  const held = (works: Works) => works.machines.flatMap((m) => [...m.input, ...m.output]).reduce((sum, { kind, count }) => sum + (kind === 'wood' ? count : count / 4), 0);
  it('do at once what they do step by step, and lose nothing', () => {
    let slow = 0, lifted = 0;
    for (let round = 0; round < 80; round++) {
      const start = jumble(round % 2 ? { belt: 1 + round % 5 } : undefined);
      let watched = start;
      for (const count of [1, 7, 40, 200]) {
        for (let i = 0; i < count; i++) {
          watched = step(watched, land);
          for (const m of watched.machines) if (m.kind === 'test_up' && m.input.length) { lifted++; if (m.state === 'low_power') slow++; }
        }
        expect(run(start, land, watched.tick / 2).works, `round ${round}`).toEqual(watched);
        expect(held(watched)).toBeCloseTo(held(start), 6);
        expect(readWorks(writeWorks(watched), machines, 0)).toEqual(watched);
      }
    }
    expect([lifted > 1000, slow > 200]).toEqual([true, true]);
  });
  it('look the same to visitors at every step', () => {
    for (let round = 0; round < 40; round++) {
      let works = jumble(round % 2 ? { belt: 1 + round % 5 } : undefined);
      const share = (w: Works) => ({ owner: 'a', spaceId: 1, revision: w.revision, layoutJson: shareLayout(w), states: shareStates(w, machines) });
      let sent = share(works), read = readShared(sent, machines);
      for (let i = 0; i < 150; i++) {
        works = step(works, land);
        const now = share(works);
        if (works.machines.some(({ id }) => now.states.get(id) !== sent.states.get(id))) { sent = now; read = readShared(sent, machines); }
        const shown = read(works.tick).machines;
        for (const [at, m] of works.machines.entries()) if (isLong(m)) expect([shown[at]!.places, shown[at]!.state], `round ${round}, step ${i}`).toEqual([m.places, m.state]);
      }
    }
    // A piece that is lifted slowly is told once.
    let works = build([['test_up', 15, 21, 'north', 5, { input: wood(1), places: [0] }], ['test_source_3', 14, 21]]);
    const lines = new Set<string>();
    for (let i = 0; i < 60; i++) { works = step(works, land); lines.add(shareStates(works, machines).get(1)!); }
    expect(lines.size).toBe(1);
  });
});

describe('the height of a cliff, from the map', () => {
  const map = (rest: Partial<CollisionMap> = {}): CollisionMap => ({ width: 3, height: 2, originX: 40, originY: 7, blocked: new Uint8Array(6), elevations: Int16Array.from([3, 1, 1, 3, 3, -1]), ...rest });
  const at = (tileX: number, tileY: number) => ({ tileX, tileY });
  it('is what the ground falls to the next tile', () => {
    expect([cliffFall(map(), at(40, 7), 'east'), cliffFall(map(), at(41, 7), 'west'), cliffFall(map(), at(41, 7), 'east'), cliffFall(map(), at(41, 8), 'east')]).toEqual([2, 0, 0, 4]);
    expect([cliffFall(map(), at(41, 8), 'north'), cliffFall(map(), at(40, 7), 'north'), cliffFall(map(), at(39, 7), 'east')]).toEqual([2, 0, 0]);
  });
  it('is known for every tile, and left out where all land is flat', () => {
    const land = landHeights(map())!;
    expect([land.top, land.level(at(40, 7)), land.level(at(42, 8)), land.level(at(39, 7)), land.level(at(43, 7))]).toEqual([3, 3, 0, 0, 0]);
    expect([landHeights(map({ elevations: new Int16Array(6) })), landHeights(map({ fixedTerrainPlane: 0 }))]).toEqual([null, null]);
  });
  it('is nothing at a stair, in a cellar and on a map without heights', () => {
    const stair = { kind: 'stairs', contourLevel: 2, lowerTileX: 41, lowerTileY: 7, upperTileX: 41, upperTileY: 8, direction: 'south' } as unknown as NonNullable<CollisionMap['terrainTransitions']>[number];
    expect([cliffFall(map({ terrainTransitions: [stair] }), at(41, 8), 'north'), cliffFall(map({ terrainTransitions: [stair] }), at(41, 8), 'east')]).toEqual([0, 0]);
    expect(cliffFall(map({ fixedTerrainPlane: 0 }), at(40, 7), 'east')).toBe(0);
    expect(cliffFall({ width: 3, height: 2, originX: 40, originY: 7, blocked: new Uint8Array(6) }, at(40, 7), 'east')).toBe(0);
  });
});
