import { describe, expect, it } from 'vitest';
import type { ContainerSnapshot } from '../item-containers.js';
import {
  bootstrapMachineCatalogue, command, createWorks, machineObstacles, preview, run, total,
  type Direction, type Ground, type Plan, type Site, type Works,
} from './index.js';
import { writeWorks } from './stored.js';

const machines = bootstrapMachineCatalogue();
const land = (terrain: (x: number, y: number) => Ground = () => 'floor'): Site => ({
  machines, actor: 'a', automated: true, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileX, tileY }) => terrain(tileX, tileY),
});
const site = land();
const plan = (kind: string, tileX: number, tileY: number, direction: Direction = 'east', rest: Partial<Plan> = {}): Plan => ({ kind, spaceId: 1, tileX, tileY, direction, ...rest });
const bag = (...kinds: string[]): ContainerSnapshot => ({ id: 'bag', capacity: 40, slots: Array.from({ length: 40 }, (_, i) => (kinds[i] ? { itemKind: kinds[i]!, quantity: 99 } : null)) });
function build(...plans: Plan[]): Works {
  return plans.reduce<Works>((works, one) => {
    const result = command(works, works.revision, site, bag(...machines.machines.get(one.kind)!.cost.map(({ kind }) => kind)), { op: 'place', plan: one });
    if (!result.ok) throw new Error(`${one.kind}: ${result.error}`);
    return result.works;
  }, createWorks('a'));
}
const load = (works: Works, at: number, kind: string, count: number): Works => ({ ...works, machines: works.machines.map((m, i) => (i === at ? { ...m, input: [{ kind, count }] } : m)) });
const why = (works: Works, one: Plan, where = site) => preview(works, where, one).error;

/** Wood goes east over the bridge, stone goes south below it. */
const crossing = () => load(load(build(
  plan('hopper', 0, 5), plan('belt_bridge', 1, 5), plan('bin', 4, 5),
  plan('hopper', 2, 3, 'south'), plan('belt_straight', 2, 4, 'south'), plan('belt_straight', 2, 5, 'south'), plan('belt_straight', 2, 6, 'south'), plan('bin', 2, 7),
), 0, 'wood', 20), 3, 'stone', 20);

describe('a belt bridge', () => {
  it('takes goods over a belt that crosses, and neither line gets anything of the other', () => {
    const { machines: all } = run(crossing(), site, 200).works;
    expect([all[2]!.input, all[7]!.input]).toEqual([[{ kind: 'wood', count: 20 }], [{ kind: 'stone', count: 20 }]]);
  });
  it('carries as much as the belts beside it', () => {
    const over = run(crossing(), site, 60).works, flat = run(load(build(
      plan('hopper', 0, 5), plan('belt_straight', 1, 5), plan('belt_straight', 2, 5), plan('belt_straight', 3, 5), plan('bin', 4, 5),
    ), 0, 'wood', 20), site, 60).works;
    expect(total(flat.machines[4]!.input)).toBeGreaterThan(5);
    expect(total(over.machines[2]!.input)).toBeGreaterThanOrEqual(total(flat.machines[4]!.input));
  });
  it('makes up for time away exactly', () => {
    const works = crossing();
    let alone = works;
    for (let i = 0; i < 90; i++) alone = run(alone, site, 1).works;
    expect(writeWorks(run(works, site, 90).works)).toEqual(writeWorks(alone));
  });
  it('comes down two tiles on in every direction, whatever a command says', () => {
    const ends = (['north', 'east', 'south', 'west'] as const).map((direction) => preview(createWorks('a'), site, plan('belt_bridge', 5, 5, direction, { end: [40, 40] })).plan.end);
    expect(ends).toEqual([[5, 3], [7, 5], [5, 7], [3, 5]]);
  });
  it('goes over what lies low only, and nothing tall is put under it later', () => {
    const under = (kind: string, direction: Direction = 'south') => why(build(plan(kind, 2, 5, direction)), plan('belt_bridge', 1, 5));
    expect(['belt_straight', 'belt_corner', 'shaft'].map((kind) => under(kind))).toEqual([null, null, null]);
    expect(under('pipe', 'east')).toBeNull();
    expect(['bin', 'hopper', 'sorter'].map((kind) => under(kind, 'east'))).toEqual(Array(3).fill('under_bridge'));
    const bridge = build(plan('belt_bridge', 1, 5));
    expect([why(bridge, plan('belt_straight', 2, 5, 'south')), why(bridge, plan('bin', 2, 5)), why(bridge, plan('belt_straight', 1, 5))]).toEqual([null, 'under_bridge', 'occupied']);
    // Two bridges would go through each other.
    expect(why(bridge, plan('belt_bridge', 2, 4, 'south'))).toBe('under_bridge');
    expect(why(createWorks('a'), plan('belt_bridge', 1, 5), land((x) => (x === 2 ? 'blocked' : 'floor')))).toBe('under_bridge');
  });
  it('goes over a brook of one tile, and is stepped over like any belt', () => {
    expect(why(createWorks('a'), plan('belt_bridge', 1, 5), land((x) => (x === 2 ? 'water' : 'floor')))).toBeNull();
    expect(machineObstacles(build(plan('belt_bridge', 1, 5)).machines, machines)).toEqual([]);
  });
});
