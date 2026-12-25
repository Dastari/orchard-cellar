import { describe, expect, it } from 'vitest';
import { GAUGE_OVER, WIND_HOLDS_TICKS, bootstrapMachineCatalogue, emptyMachine, windStrength, type Direction, type Machine } from '@orchard/sim/automation';
import { ARM_POSES, armPose, partAsset, partOf, pipeJoins, sailsFrame, sorterFrame, sorterSide } from './workshop-parts.js';
import { cargo } from './workshop-render.js';
import { machineGrid } from './workshop.js';

const machines = bootstrapMachineCatalogue(), spec = (kind: string) => machines.machines.get(kind)!;
let last = 0;
const at = (kind: string, tileX: number, tileY: number, direction: Direction = 'east', over: Partial<Machine> = {}): Machine => ({ ...emptyMachine({ id: ++last, kind, spaceId: 1, tileX, tileY, direction }), ...over });
/** How far along its way the goods on a belt are. */
const along = (kind: string, way: number) => { const { engine } = spec(kind); return { input: [{ kind: 'wood', count: 1 }], state: 'working' as const, progress: engine.type === 'belt' ? Math.round(engine.travelTicks * 1000 * way) : 0 }; };

describe('what moves on a machine', () => {
  it('has a sheet of its own for a gauge, an arm, a pipe and a tank only', () => {
    expect([...machines.machines].flatMap(([kind, one]) => (partAsset(one) ? [kind] : [])).sort()).toEqual(['crane_arm', 'liquid_tank', 'pipe', 'power_gauge']);
  });
  it('joins a pipe to pipes and to the ports of machines, on every side', () => {
    const middle = at('pipe', 4, 4), joins = (...others: Machine[]) => pipeJoins(middle, machineGrid([middle, ...others], machines), machines);
    expect(joins()).toBe(0);
    expect([joins(at('pipe', 4, 3)), joins(at('pipe', 5, 4)), joins(at('pipe', 4, 5)), joins(at('pipe', 3, 4))]).toEqual([1, 2, 4, 8]);
    // The left of a tank takes a pipe on its lower half, its right lets one out there.
    expect([joins(at('liquid_tank', 5, 4)), joins(at('liquid_tank', 5, 5)), joins(at('liquid_tank', 2, 4))]).toEqual([2, 0, 8]);
    expect(joins(at('belt_straight', 5, 4), at('shaft', 3, 4))).toBe(0);
  });
  it('puts the needle of a gauge where the simulation says, and at nothing when it is off', () => {
    const over = at('power_gauge', 0, 0, 'east', { state: 'overloaded', cursor: GAUGE_OVER });
    expect(partOf(over, over, spec('power_gauge'), machines)).toMatchObject({ animation: `at_${GAUGE_OVER}` });
    expect(partOf(over, { ...over, state: 'off' }, spec('power_gauge'), machines)).toMatchObject({ animation: 'at_0' });
  });
  it('turns the sails faster the harder the wind blows', () => {
    const winds = Array.from({ length: 200 }, (_, n) => n * WIND_HOLDS_TICKS).sort((a, b) => windStrength(a) - windStrength(b)), turned = winds.map(tick => sailsFrame(10_000, tick));
    expect(turned).toEqual([...turned].sort((a, b) => a - b));
    expect(turned.at(-1)! / turned[0]!).toBeGreaterThan(1.5);
    expect(turned[0]).toBeGreaterThanOrEqual(50);
  });
  it('fills a tank and a pipe with what is in them', () => {
    const tank = (count: number) => at('liquid_tank', 0, 0, 'east', { input: count ? [{ kind: 'water', count }] : [] }), part = (m: Machine) => partOf(m, m, spec(m.kind), machines);
    expect(part(tank(0))).toBeNull();
    // A drop is seen as well.
    expect([part(tank(1)), part(tank(40)), part(tank(80))].map((one) => [one?.animation, one?.frame])).toEqual([['water', 1], ['water', 4], ['water', 8]]);
    expect(part(at('pipe', 0, 0))).toBeNull();
    expect(part(at('pipe', 0, 0, 'east', { liquid: 'fruit_juice' }))?.animation).toBe('fruit_juice');
  });
  it('lets an arm go back empty, bring the goods over, and hold them itself', () => {
    const pose = (way: number, direction: Direction = 'east') => armPose(at('crane_arm', 0, 0, direction, along('crane_arm', way)), machines);
    expect(armPose(at('crane_arm', 0, 0), machines)).toMatchObject({ frame: ARM_POSES - 1, holds: null });
    expect(pose(0.1).holds).toBeNull();
    expect(pose(0.34)).toMatchObject({ frame: 0, holds: 'wood' });
    expect(pose(1)).toMatchObject({ frame: ARM_POSES - 1, holds: 'wood' });
    expect(pose(0.34).x).toBeCloseTo(-15); expect(pose(1).x).toBeCloseTo(15); expect(pose(1, 'west').x).toBeCloseTo(-15);
    // Highest half way over.
    expect(pose(0.667).y).toBeLessThan(pose(0.34).y);
    const arm = at('crane_arm', 0, 0, 'east', along('crane_arm', 0.5));
    expect(cargo(arm, machineGrid([arm], machines), machines)).toBeNull();
  });
  it('shows which way a sorter sends what is on it', () => {
    const sorter = (way: number, over: Partial<Machine> = {}) => at('sorter', 0, 0, 'east', { ...along('sorter', way), ...over }), kind = spec('sorter');
    expect(sorterFrame(sorter(0.2), kind, machines)).toBeUndefined();
    expect(sorterFrame(sorter(0.8, { pick: ['wood'] }), kind, machines)).toBe(0);
    expect(sorterFrame(sorter(0.8, { pick: ['tag:material.wood'] }), kind, machines)).toBe(0);
    const sides = [0, 1].map((cursor) => sorterSide(sorter(0.8, { cursor }), kind, machines, 'wood'));
    expect([...sides].sort()).toEqual(['north', 'south']);
    expect(sides.map((side, cursor) => [side, sorterFrame(sorter(0.8, { cursor }), kind, machines)]).sort()).toEqual([['north', 3], ['south', 1]]);
    // The goods lie on the same side.
    const one = sorter(1, { cursor: 0 }), lies = cargo(one, machineGrid([one], machines), machines)!;
    expect(Math.sign(lies.y - 8)).toBe(sides[0] === 'south' ? 1 : -1);
  });
});
