import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { parseContentDefinition } from '../content/definitions.js';
import type { MachineContentDefinition } from '../content/machine-definition.js';
import type { WorkshopRanks } from '../industry-skills.js';
import type { ContainerSnapshot } from '../item-containers.js';
import { evenWay, isLong, movedOn } from './long-belt.js';
import {
  command, createWorks, emptyMachine, footprint, key, machineCatalogue, machineView, preview, readShared, readWorks, roomFor, run, shareLayout, shareStates, step, total,
  writeWorks, type Command, type Direction, type Ground, type Machine, type Plan, type Site, type Works,
} from './index.js';

/** A belt that goes over water. No code knows it by name. */
const base = bootstrapContentRegistry(), straight = base.machines.get('machine:belt_straight')!;
const rows = [['test_long', 4], ['test_very_long', 24]] as const;
const machines = machineCatalogue({ ...base, machines: new Map([...base.machines, ...rows.map(([id, reach]) => {
  const row = parseContentDefinition('machine', {
    ...structuredClone(straight), id: `machine:${id}`, order: 900, engine: { type: 'belt', travelTicks: 8 },
    ports: (['west', 'north', 'south'] as const).map((side): object => ({ side, x: 0, y: 0, flow: 'in', medium: 'item' })).concat({ side: 'east', x: 0, y: 0, flow: 'out', medium: 'item' }),
    cost: [{ item: 'item:beam', count: 2 }], span: { kind: 'trestle', reach, cost: { tiles: 1, items: [{ item: 'item:wood', count: 2 }] } },
  }) as MachineContentDefinition;
  return [row.id, row] as const;
})]) });
const site = (terrain: (x: number, y: number) => Ground = () => 'floor', rest: Partial<Site> = {}): Site => ({
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileX, tileY }) => terrain(tileX, tileY), ...rest,
});
const flat = site();
type Row = [kind: string, x: number, y: number, direction?: Direction, end?: [number, number] | undefined, stores?: Partial<Machine>];
function build(rowsOf: readonly Row[], skills?: WorkshopRanks): Works {
  const works = createWorks('a');
  works.revision = rowsOf.length;
  works.machines = rowsOf.map(([kind, tileX, tileY, direction = 'east', end, stores], i) => ({
    ...emptyMachine({ id: i + 1, kind, spaceId: 1, tileX, tileY, direction, ...(end ? { end } : {}) }, end !== undefined), ...structuredClone(stores ?? {}),
  }));
  return skills ? { ...works, skills: { 0: skills } } : works;
}
const wood = (count: number) => [{ kind: 'wood', count }];
const after = (works: Works, steps: number, where = flat) => run(works, where, steps).works;
const one = (works: Works, kind: string) => works.machines.find((m) => m.kind === kind)!;
const bag = (...slots: [string, number][]): ContainerSnapshot => ({
  id: 'bag', capacity: 12, slots: Array.from({ length: 12 }, (_, i) => (slots[i] ? { itemKind: slots[i][0], quantity: slots[i][1] } : null)),
});
const send = (works: Works, c: Command, inventory = bag(['wood', 20], ['stone', 20]), where = flat) => {
  const result = command(works, works.revision, where, inventory, c);
  if (!result.ok) throw new Error(result.error);
  return result;
};
/** A hopper, a belt of `tiles` in one piece or of single ones, and a bin. */
const line = (tiles: number, whole: boolean, turned: boolean, load = 32): Row[] => {
  const belt: Row[] = whole ? [['test_very_long', 1, 0, 'east', [tiles, 0]]] : Array.from({ length: tiles }, (_, i): Row => ['belt_straight', 1 + i, 0]);
  const all: Row[] = [['hopper', 0, 0, 'east', undefined, { input: wood(load) }], ...belt, ['bin', tiles + 1, 0]];
  return turned ? all.reverse() : all;
};

describe('a belt with two feet', () => {
  it('carries as much as single belts in a row, and as fast, whichever end is worked first', () => {
    for (const tiles of [3, 6, 20]) for (const turned of [false, true]) for (const skills of [undefined, { belt: 3 }]) {
      // Single belts are fastest when the far end is worked first.
      let whole = build(line(tiles, true, turned), skills), single = build(line(tiles, false, turned), skills), best = build(line(tiles, false, true), skills);
      for (let i = 0; i < 260; i++) {
        whole = step(whole, flat);
        single = step(single, flat);
        best = step(best, flat);
        const told = `${tiles} tiles, ${turned ? 'far' : 'near'} end first, step ${i}`;
        expect(total(one(whole, 'bin').input), told).toBeGreaterThanOrEqual(total(one(single, 'bin').input));
        expect(total(one(whole, 'bin').input) - total(one(best, 'bin').input), told).toBeLessThanOrEqual(1);
      }
      expect(total(one(whole, 'bin').input)).toBeGreaterThan(20);
    }
  });
  it('takes as long as its tiles, and holds one piece for each', () => {
    let works = build([['hopper', 0, 0, 'east', undefined, { input: wood(20) }], ['test_long', 1, 0, 'east', [6, 0]]]);
    const belt = () => one(works, 'test_long');
    works = after(works, 5);
    expect([belt().input, belt().places, belt().state]).toEqual([[...wood(1), ...wood(1)], [8000, 0], 'working']);
    works = after(works, 200);
    // Full: every piece waits a tile behind the one before it, and nothing is lost.
    expect([belt().places, belt().state, total(one(works, 'hopper').input)]).toEqual([[48_000, 40_000, 32_000, 24_000, 16_000, 8000], 'output_full', 14]);
    works = { ...works, machines: [...works.machines, emptyMachine({ id: 9, kind: 'bin', spaceId: 1, tileX: 7, tileY: 0, direction: 'east' })] };
    works = after(works, 1000);
    expect([total(one(works, 'bin').input), belt().places, belt().state]).toEqual([20, [], 'idle']);
  });
  it('keeps the order of the goods', () => {
    let works = build([['test_long', 1, 0, 'east', [6, 0]], ['belt_straight', 7, 0]]);
    const kinds = ['wood', 'stone', 'plank', 'wood', 'coal'], came: string[] = [];
    let next = 0;
    for (let i = 0; i < 200; i++) {
      const belt = one(works, 'test_long');
      if (next < kinds.length && roomFor(belt, kinds[next]!, machines)!.count) works = send(works, { op: 'deposit', id: 1, stack: { kind: kinds[next++]!, count: 1 } }, bag(...kinds.map((kind): [string, number] => [kind, 1]))).works;
      works = after(works, 1);
      const out = one(works, 'belt_straight').input[0];
      if (out) { came.push(out.kind); works = send(works, { op: 'withdraw', id: 2, stack: { kind: out.kind, count: 1 } }).works; }
    }
    expect(came).toEqual(kinds);
  });
  it('takes goods at its first foot from three sides, and gives them straight on at its second only', () => {
    for (const [direction, [dx, dy]] of Object.entries({ north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] }) as [Direction, [number, number]][]) {
      const far: [number, number] = [20 + dx * 5, 20 + dy * 5], around: [Direction, number, number][] = [['east', -1, 0], ['west', 1, 0], ['south', 0, -1], ['north', 0, 1]];
      const hoppers = (x: number, y: number) => around.filter(([, ax, ay]) => ax !== dx || ay !== dy).map(([way, ax, ay]): Row => ['hopper', x + ax, y + ay, way, undefined, { input: wood(1) }]);
      const works = after(build([['test_long', 20, 20, direction, far], ...hoppers(20, 20), ['bin', far[0] + dx, far[1] + dy]]), 200);
      expect(total(one(works, 'bin').input), direction).toBe(3);
      // Nothing comes in at the second foot, or on the way.
      const wrong = after(build([['test_long', 20, 20, direction, far], ...hoppers(...far), ['bin', far[0] + dx, far[1] + dy]]), 200);
      expect([total(one(wrong, 'bin').input), wrong.machines.filter((m) => m.kind === 'hopper').map((m) => m.state)], direction).toEqual([0, Array(3).fill('output_full')]);
    }
  });
  it('is loaded and emptied by hand, and gives everything back when it is taken down', () => {
    let works = build([['test_long', 1, 0, 'east', [6, 0]]]), hands = bag(['wood', 3], ['stone', 1]);
    const act = (c: Command) => { const done = send(works, c, hands); works = done.works; hands = done.inventory; };
    act({ op: 'deposit', id: 1, stack: { kind: 'wood', count: 1 } });
    expect(command(works, works.revision, flat, hands, { op: 'deposit', id: 1, stack: { kind: 'wood', count: 1 } })).toEqual({ ok: false, error: 'rejected' });
    works = after(works, 8);
    act({ op: 'deposit', id: 1, stack: { kind: 'stone', count: 1 } });
    works = after(works, 8);
    act({ op: 'deposit', id: 1, stack: { kind: 'wood', count: 1 } });
    // The foremost goes first; the others keep their places.
    act({ op: 'withdraw', id: 1, stack: { kind: 'wood', count: 1 } });
    expect([works.machines[0]!.input, works.machines[0]!.places]).toEqual([[{ kind: 'stone', count: 1 }, { kind: 'wood', count: 1 }], [16_000, 0]]);
    expect(command(works, works.revision, flat, hands, { op: 'withdraw', id: 1, stack: { kind: 'wood', count: 2 } })).toEqual({ ok: false, error: 'missing' });
    act({ op: 'remove', id: 1 });
    const held = Object.fromEntries(hands.slots.flatMap((s) => (s ? [[s.itemKind, s.quantity]] : [])));
    // Four tiles of water lie between its feet.
    expect([works.machines, held]).toEqual([[], { wood: 3 + 8, stone: 1, beam: 2 }]);
  });
  it('is placed over open water from bank to bank, with its price', () => {
    const river = site((x) => (x >= 2 && x <= 5 ? 'water' : 'floor')), plan: Plan = { kind: 'test_long', spaceId: 1, tileX: 1, tileY: 0, direction: 'east', end: [6, 0] };
    const placed = send(build([]), { op: 'place', plan }, bag(['beam', 2], ['wood', 8]), river);
    expect(placed.works.machines[0]).toMatchObject({ end: [6, 0], places: [] });
    expect(placed.inventory.slots.every((slot) => slot === null)).toBe(true);
    expect(preview(build([]), flat, plan).error).toBe('no_open_water');
    expect(preview(build([]), river, { ...plan, end: [6, 1] }).error).toBe('crooked');
    // A single belt has no such field, and its saved row stays as it was.
    expect(writeWorks(build([['belt_straight', 1, 0]]))).not.toContain('places');
  });
  it('stands still when it is turned off, and goes on from there', () => {
    let works = after(build(line(6, true, false, 5)), 10);
    const { places } = one(works, 'test_very_long');
    works = after(send(works, { op: 'stop', id: 2 }).works, 50);
    expect([one(works, 'test_very_long').places, one(works, 'test_very_long').state]).toEqual([places, 'off']);
    works = after(send(works, { op: 'start', id: 2 }).works, 200);
    expect(total(one(works, 'bin').input)).toBe(5);
  });
  it('tells its window what it holds and where that goes', () => {
    const works = after(build([...line(6, true, false, 20).slice(0, 2)]), 100), view = machineView(works, 2, machines)!;
    expect(view).toMatchObject({ type: 'belt', state: 'output_full', room: 0, freeOutputs: 1, outputs: [{ kind: 'wood', stock: 6, room: 6 }], from: [{ kind: 'hopper' }], to: [] });
    expect(machineView(after(build(line(6, true, false)), 1), 2, machines)!.to).toMatchObject([{ kind: 'bin', stuck: false }]);
  });
});

describe('a row of goods', () => {
  it('is where single steps bring it, and moves evenly as long as it says', () => {
    let seed = 5;
    const roll = (n: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
    for (let round = 0; round < 500; round++) {
      const tiles = 2 + roll(7), tile = 8000, end = tiles * tile;
      const start: number[] = [];
      for (let limit = end, left = roll(tiles + 1); left > 0 && limit >= 0; left--) {
        start.push(Math.max(0, limit - [0, 0, 500, 2000, 9000][roll(5)]!));
        limit = start.at(-1)! - tile;
      }
      const stepped = [start];
      for (let i = 0; i < 60; i++) stepped.push(movedOn(stepped[i]!, end, tile, 2000));
      stepped.forEach((places, i) => expect(movedOn(start, end, tile, i * 2000)).toEqual(places));
      // Until then every piece either stands still or goes a whole step.
      const way = evenWay(start, tiles, tile);
      const gone = (i: number) => stepped[i]!.map((place, at) => place - start[at]!);
      if (way === 0) expect(stepped[60]).toEqual(start);
      for (let i = 1; i * 2000 <= way; i++) expect(gone(i).every((by, at) => by === 0 || (by === i * 2000 && gone(1)[at] === 2000))).toBe(true);
    }
  });
});

describe('long belts in a workshop nobody watches', () => {
  let seed = 31;
  const roll = (n: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
  const kinds = ['test_long', 'test_long', 'test_long', 'hopper', 'hopper', 'hopper', 'belt_straight', 'belt_corner', 'splitter', 'merger', 'bin', 'mill', 'waterwheel', 'storm_jar'];
  const jumble = (skills?: WorkshopRanks) => {
    const plans: Row[] = [], taken = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const kind = kinds[roll(kinds.length)]!, x = roll(9), y = roll(9), spec = machines.machines.get(kind)!, direction = spec.facings[roll(spec.facings.length)]!, far = 2 + roll(4);
      const end: [number, number] | undefined = spec.span && [x + (direction === 'east' ? far : direction === 'west' ? -far : 0), y + (direction === 'south' ? far : direction === 'north' ? -far : 0)];
      const load = kind === 'hopper' ? ['wood', 'stone'].slice(0, 1 + roll(2)).map((goods) => ({ kind: goods, count: 1 + roll(20) })) : [];
      const plan: Row = [kind, x, y, direction, end, { ...(load.length ? { input: load } : {}), ...(kind === 'storm_jar' ? { burning: { kind: 'storm', left: 1_800_000 } } : {}) }];
      const tiles = footprint(build([plan]).machines[0]!, machines).map(key);
      if (tiles.some((tile) => taken.has(tile))) continue;
      tiles.forEach((tile) => taken.add(tile));
      plans.push(plan);
    }
    return build(plans, skills);
  };
  const goods = (works: Works) => works.machines.reduce((sum, m) => sum + total(m.input) + (m.kind === 'mill' ? total(m.output) / 4 : 0), 0);
  it('do at once what they do step by step, lose nothing, and are saved as they are', () => {
    let carried = 0, full = 0;
    for (let round = 0; round < 60; round++) {
      const start = jumble(round % 2 ? { belt: 1 + round % 5 } : undefined), before = goods(start);
      let watched = start;
      for (const steps of [1, 6, 33, 260]) {
        for (let i = 0; i < steps; i++) {
          watched = step(watched, flat);
          for (const m of watched.machines) if (isLong(m)) {
            expect(m.places).toHaveLength(m.input.length);
            if (m.input.length > 1) carried++;
            if (m.state === 'output_full') full++;
          }
        }
        expect(run(start, flat, watched.tick / 2).works, `round ${round}`).toEqual(watched);
        expect(goods(watched)).toBeCloseTo(before, 6);
        expect(readWorks(writeWorks(watched), machines, 0)).toEqual(watched);
      }
      // Cut into pieces anywhere, also by a save in between.
      let cut = start;
      while (cut.tick < watched.tick) cut = readWorks(writeWorks(run(cut, flat, Math.min(1 + roll(40), (watched.tick - cut.tick) / 2)).works), machines, 0);
      expect(cut, `round ${round}`).toEqual(watched);
    }
    expect([carried > 1000, full > 1000]).toEqual([true, true]);
  });
  it('look the same to visitors at every step, though a line is only sent again when something happened', () => {
    for (let round = 0; round < 24; round++) {
      let works = jumble(round % 2 ? { belt: 1 + round % 5 } : undefined);
      const share = (w: Works) => ({ owner: 'a', spaceId: 1, revision: w.revision, layoutJson: shareLayout(w), states: shareStates(w, machines) });
      let sent = share(works), read = readShared(sent, machines);
      for (let i = 0; i < 200; i++) {
        works = step(works, flat);
        const now = share(works);
        if (works.machines.some(({ id }) => now.states.get(id) !== sent.states.get(id))) { sent = now; read = readShared(sent, machines); }
        const shown = read(works.tick).machines;
        for (const [at, m] of works.machines.entries()) if (isLong(m)) {
          expect([shown[at]!.places, shown[at]!.input, shown[at]!.state], `round ${round}, step ${i}`).toEqual([m.places, m.input, m.state]);
        }
      }
    }
    // A single piece on its way over a long belt is told once.
    let works = build([['test_very_long', 1, 0, 'east', [20, 0], { input: wood(1), places: [0] }]]);
    const lines = new Set<string>();
    for (let i = 0; i < 79; i++) { works = step(works, flat); lines.add(shareStates(works, machines).get(1)!); }
    expect(lines.size).toBe(1);
  });
  it('fall asleep when nothing can move any more', () => {
    for (const plans of [line(20, true, false), line(20, true, false, 200).slice(0, 2)]) {
      const away = run(build(plans), flat, 10_000_000);
      expect(away).toMatchObject({ asleep: true, steps: 10_000_000 });
      expect(away.work).toBeLessThan(3000);
      expect(run(away.works, flat, 50).works.machines).toEqual(away.works.machines);
    }
  });
  it('are refused when their pieces and places do not fit together', () => {
    const saved = JSON.parse(writeWorks(after(build(line(6, true, false)), 20)));
    const broken = (places: unknown) => () => readWorks(JSON.stringify({ ...saved, machines: saved.machines.map((m: Machine) => (m.places ? { ...m, places } : m)) }), machines, 0);
    expect(saved.machines[1].places.length).toBeGreaterThan(2);
    for (const places of [[0], 'none', saved.machines[1].places.toReversed(), saved.machines[1].places.map(() => -1)]) expect(broken(places)).toThrow('workshop_places');
  });
});
