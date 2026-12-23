import { describe, expect, it } from 'vitest';
import { bootstrapMachineCatalogue, createWorks, emptyMachine, run, type Site, type Works } from '@orchard/sim/automation';
import { WorkshopLabels, labelledMachine, machineLabel } from './workshop-labels.js';
import { refusal } from './workshop.js';

const machines = bootstrapMachineCatalogue();
const site: Site = { actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileX }) => (tileX === 0 ? 'water' : 'floor') };
const at = (tileX: number, tileY: number) => ({ spaceId: 1, tileX, tileY });
function works(wood: number, steps: number): Works {
  const plans = [['waterwheel', 1, 0], ['mill', 2, 0], ['belt_straight', 2, 3]] as const;
  const list = plans.map(([kind, x, y], i) => emptyMachine({ ...at(x, y), kind, direction: 'east', id: i + 1 }));
  if (wood) list[1]!.input = [{ kind: 'wood', count: wood }];
  return run({ ...createWorks('a'), revision: 3, machines: list }, site, steps).works;
}
const all = { eye: true, flow: true };

describe('machine labels', () => {
  it('shows speed, queue and idle time with Workshop Eye, and belts and turning power with Flow Reader', () => {
    const busy = works(6, 10), [wheel, mill, belt] = busy.machines;
    const eye = machineLabel(busy, mill!, machines, { eye: true, flow: false }, busy.tick)!;
    expect(eye).toMatch(/^.*ill · [\d.]+ a minute · \d waiting$/);
    expect(eye).not.toContain('Power');
    expect(machineLabel(busy, wheel!, machines, { eye: true, flow: false }, busy.tick)).toBeNull();
    expect(machineLabel(busy, belt!, machines, { eye: true, flow: false }, busy.tick)).toBeNull();
    expect(machineLabel(busy, wheel!, machines, { eye: false, flow: true }, busy.tick)).toMatch(/· Power [\d.]+ of [\d.]+$/);
    expect(machineLabel(busy, belt!, machines, { eye: false, flow: true }, busy.tick)).toMatch(/· [\d.]+ a minute$/);
    expect(machineLabel(busy, mill!, machines, { eye: false, flow: false }, busy.tick)).toBeNull();
  });

  it('says how long a machine has stood still', () => {
    const empty = works(0, 5);
    expect(machineLabel(empty, empty.machines[1]!, machines, all, empty.tick)).toContain('0 waiting · Idle for over a minute');
    const done = works(1, 40);
    expect(machineLabel(done, done.machines[1]!, machines, all, done.tick)).toMatch(/Idle for \d+ seconds/);
  });

  it('speaks for the machine under the pointer, or else the nearest one, without working it out every frame', () => {
    const w = works(6, 10);
    expect(labelledMachine(w, machines, at(2, 3), at(1, 1))?.kind).toBe('belt_straight');
    expect(labelledMachine(w, machines, null, { tileX: 2.5, tileY: 1 })?.kind).toBe('mill');
    expect(labelledMachine(w, machines, at(9, 9), at(20, 20))).toBeUndefined();
    const labels = new WorkshopLabels();
    const first = labels.read(w, machines, all, null, { tileX: 2.5, tileY: 1 }, w.tick);
    expect(first).toMatchObject({ x: 40, y: -4 });
    expect(labels.read(w, machines, { eye: false, flow: false }, null, { tileX: 2.5, tileY: 1 }, w.tick)).toBeNull();
    expect(labels.read(w, machines, all, null, { tileX: 40, tileY: 1 }, w.tick)).toBeNull();
  });

  it('puts a refused double speed in plain words and leaves other answers alone', () => {
    expect(refusal('Workshop boost failed: engineer_used_today')).toBe('You have used your double speed for today. It is back tomorrow.');
    expect(refusal('Workshop boost failed: engineer_untrained')).toBe('Learn Master Engineer first.');
    expect(refusal('Workshop withdraw failed: rights')).toBe('Only the people who work here may do that.');
    expect(refusal('Workshop place failed: closes_way_out')).toBe('That would close somebody in.');
    expect(refusal('Workshop changed, refresh and retry')).toBe('Workshop changed, refresh and retry');
  });
});
