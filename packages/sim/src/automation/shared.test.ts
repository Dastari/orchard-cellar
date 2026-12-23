import { describe, expect, it } from 'vitest';
import {
  STEP_TICKS, bootstrapMachineCatalogue, command, createWorks, emptyMachine, machineView, mayLoad, readShared, run, shareLayout, shareStates,
  workshopAllows, workshopRefusal, type Direction, type Machine, type Site, type SharedWorkshop, type WorkshopOp, type Works,
} from './index.js';
import { fullProgress } from './step.js';

const machines = bootstrapMachineCatalogue();
const site: Site = {
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileX }) => (tileX === 0 ? 'water' : 'floor'),
};
type Row = [kind: string, x: number, y: number, direction?: Direction, rest?: Partial<Machine>];
function build(...rows: Row[]): Works {
  const works = createWorks('a', 1_000_000);
  works.revision = rows.length;
  works.machines = rows.map(([kind, tileX, tileY, direction = 'east', rest], i) => ({ ...emptyMachine({ id: i + 1, kind, spaceId: 1, tileX, tileY, direction }), ...rest }));
  return works;
}
const share = (works: Works): SharedWorkshop => ({
  owner: works.owner, spaceId: 1, revision: works.revision, layoutJson: shareLayout(works), states: shareStates(works, machines),
});
/** A steam press, a mill on a wheel, a hopper, belts and a bin: everything that goes on evenly. */
const busy = () => build(
  ['boiler', 1, 5, 'east', { fuel: [{ kind: 'coal', count: 5 }] }], ['steam_engine', 2, 5], ['shaft', 3, 5],
  ['press', 4, 5, 'east', { input: [{ kind: 'apple', count: 4 }] }],
  ['waterwheel', 1, 2], ['shaft', 2, 2], ['mill', 3, 2], ['hopper', 3, 1, 'south', { input: [{ kind: 'wood', count: 32 }] }],
  ['belt_straight', 4, 2], ['belt_straight', 5, 2], ['belt_straight', 6, 2], ['bin', 7, 2],
);

describe('a workshop as visitors get it', () => {
  it('says at every step what the owner sees, though a line is only sent again when something happened', () => {
    for (const skills of [undefined, { 0: { belt: 2, stoker: 3, gears: 2 } }]) {
      let works: Works = { ...busy(), ...(skills ? { skills } : {}) };
      let sent = share(works), read = readShared(sent, machines), lines = 0;
      for (let i = 0; i < 600; i++) {
        works = run(works, site, 1).works;
        const now = share(works);
        const changed = works.machines.filter(({ id }) => now.states.get(id) !== sent.states.get(id)).length;
        if (changed) { lines += changed; sent = now; read = readShared(sent, machines); }
        const seen = read(works.tick);
        for (const m of works.machines) {
          const other = seen.machines.find(({ id }) => id === m.id)!;
          expect({ ...other, made: null, by: 0, steam: 0 }, `${m.kind} at step ${i}`).toEqual({ ...m, made: null, by: 0, steam: 0,
            progress: Math.min(m.progress, fullProgress(m, machines) || m.progress) });
        }
      }
      // The owner's row carries all 12 machines at each of the 600 steps.
      expect(lines).toBeLessThan(12 * 600 / 4);
    }
  });
  it('gives a window the same numbers', () => {
    const works = run(busy(), site, 333).works, seen = readShared(share(works), machines)(works.tick);
    for (const { id, kind } of works.machines) {
      if (kind.startsWith('belt')) continue; // what a belt carried in the last minute is left out
      expect(machineView(seen, id, machines), kind).toEqual(machineView(works, id, machines));
    }
  });
  it('goes on by itself between two lines, and stops where the work is done', () => {
    const works = run(busy(), site, 10).works, press = (w: Works) => w.machines[3]!, read = readShared(share(works), machines);
    expect(press(read(works.tick + 100 * STEP_TICKS)).progress).toBeGreaterThan(press(works).progress);
    expect(press(read(works.tick + 1_000_000)).progress).toBe(fullProgress(press(works), machines));
    expect(read(works.tick + 1_000_000).machines[0]!.burning!.left).toBe(1);
  });
  it('carries no account and no character', () => {
    const works = busy();
    works.owner = 'c200secretaccount';
    works.machines[3]!.by = 7;
    works.skills = { 7: { gears: 2 } };
    const { layoutJson, states } = share(works), wire = layoutJson + [...states.values()].join('');
    expect(wire).not.toContain('secret');
    expect(wire).not.toContain('by');
    expect(JSON.parse(layoutJson).m[3]).toEqual([4, 'press', 4, 5, 1, 0]);
    expect(readShared(share(works), machines)(works.tick).skills).toEqual({ 1: { gears: 2 } });
  });
});

describe('who may do what in a workshop', () => {
  const ops: WorkshopOp[] = ['crank', 'deposit', 'withdraw', 'start', 'stop', 'choose', 'place', 'belts', 'remove', 'boost'];
  it('follows the roles of the homestead', () => {
    const allowed = (role: Parameters<typeof workshopAllows>[0]) => ops.filter((op) => workshopAllows(role, op));
    expect(allowed('visitor')).toEqual(['crank', 'deposit']);
    expect(allowed('guest')).toEqual(['crank', 'deposit']);
    expect(allowed('worker')).toEqual(['crank', 'deposit', 'withdraw', 'start', 'stop', 'choose']);
    expect(allowed('builder')).toEqual(ops.filter((op) => op !== 'boost'));
    expect(allowed('owner')).toEqual(ops);
  });
  it('refuses a visitor everything that empties, stops or takes down a workshop', () => {
    const works = busy();
    for (const c of [
      { op: 'withdraw', id: 12, stack: { kind: 'plank', count: 1 } }, { op: 'withdraw', id: 1, stack: { kind: 'coal', count: 1 }, store: 'fuel' },
      { op: 'remove', id: 4 }, { op: 'stop', id: 4 }, { op: 'choose', id: 4, recipe: null },
      { op: 'place', plan: { kind: 'bin', spaceId: 1, tileX: 9, tileY: 9, direction: 'east' } },
    ] as const) expect(workshopRefusal('visitor', works, c, machines), c.op).toBe('rights');
  });
  it('lets a visitor feed machines and fires, but nothing that would jam the line', () => {
    const works = build(['sawmill', 2, 5], ['belt_straight', 5, 5], ['press', 6, 5], ['boiler', 9, 9], ['bin', 12, 5], ['hand_mill', 14, 5]);
    // The belt leads to a press, which takes neither planks nor cut stone.
    expect(mayLoad('visitor', works, 1, 'wood', machines)).toBe(false);
    expect(mayLoad('worker', works, 1, 'wood', machines)).toBe(true);
    works.machines[2] = { ...emptyMachine({ ...works.machines[2]!, kind: 'bin' }) };
    expect(mayLoad('visitor', works, 1, 'wood', machines)).toBe(true);
    expect(mayLoad('visitor', works, 4, 'coal', machines)).toBe(true);
    expect(mayLoad('visitor', works, 4, 'wood', machines)).toBe(false);
    expect(mayLoad('visitor', works, 5, 'wood', machines)).toBe(false);
    expect(mayLoad('visitor', works, 2, 'wood', machines)).toBe(false);
    expect(mayLoad('visitor', works, 6, 'wood', machines)).toBe(true);
    expect(mayLoad('visitor', works, 99, 'wood', machines)).toBe(false);
  });
  it('still works for the owner by the same command', () => {
    const bag = { id: 'bag', capacity: 1, slots: [{ itemKind: 'apple', quantity: 3 }] };
    expect(command(busy(), 12, site, bag, { op: 'deposit', id: 4, stack: { kind: 'apple', count: 1 } }).ok).toBe(true);
  });
});
