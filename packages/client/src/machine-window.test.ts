import { describe, expect, it, vi } from 'vitest';
import { bootstrapMachineCatalogue, createWorks, emptyMachine, mayLoad, strokeTime, workshopAllows, type Site } from '@orchard/sim/automation';
import { uiPoweredCommand } from '@orchard/ui/game';
import { workshopWire } from './industry.js';
import { selectedMachineFacts, workshopSubject } from './machine-window.js';
import { VISITOR_NOTE } from './workshop-panel.js';
import { Workshop } from './workshop.js';

const machines = bootstrapMachineCatalogue();
const site: Site = { actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true, claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: () => 'floor' };

describe('machine window of a selected workshop machine', () => {
  const works = createWorks('a');
  works.revision = 2;
  works.machines = [['sawmill', 2], ['belt_straight', 8]].map(([kind, tileX], at) => emptyMachine({ id: at + 1, kind: String(kind), spaceId: 1, tileX: Number(tileX), tileY: 3, direction: 'east' }));
  const workshop = new Workshop(() => ({ works, site, available: (kind) => kind === 'wood' ? 5 : 0 }), () => {});

  it('reads the simulation view of any machine, from any of its tiles', () => {
    expect(selectedMachineFacts(workshop)).toBeNull();
    workshop.press({ spaceId: 1, tileX: 3, tileY: 2 });
    const facts = selectedMachineFacts(workshop)!;
    expect(facts.view).toMatchObject({ kind: 'sawmill', name: 'Powered Sawmill', state: 'idle', power: { need: 8 } });
    expect(facts.name('plank')).toBe('Wooden Planks');
    expect(facts.clock).toBe(true);
    expect(selectedMachineFacts(workshop, undefined, null, false)?.clock).toBe(false);
    workshop.press({ spaceId: 1, tileX: 8, tileY: 3 });
    expect(selectedMachineFacts(workshop)?.view).toMatchObject({ kind: 'belt_straight', type: 'belt' });
  });
  it('sends what its buttons ask for over the workshop wire', () => {
    workshop.press({ spaceId: 1, tileX: 2, tileY: 3 });
    const command = uiPoweredCommand('load', selectedMachineFacts(workshop)!)!;
    expect(JSON.parse(workshopWire(command, 2))).toEqual({ revision: 2, op: 'deposit', id: 1, kind: 'wood', count: 5, store: 'input' });
    expect(JSON.parse(workshopWire(uiPoweredCommand('change', selectedMachineFacts(workshop)!)!, 2))).toMatchObject({ op: 'choose', id: 1 });
  });
  it('tells a visitor what stays there, and leaves out what they may not do', () => {
    const visiting = new Workshop(() => ({
      works, site, available: (kind) => kind === 'wood' ? 5 : 0, may: (op) => workshopAllows('visitor', op),
      mayLoad: (id, kind, store) => mayLoad('visitor', works, id, kind, machines, store),
    }), () => {});
    visiting.select({ spaceId: 1, tileX: 2, tileY: 3 });
    const facts = selectedMachineFacts(visiting)!;
    expect(facts.note).toBe(VISITOR_NOTE);
    expect(['on', 'off', 'take', 'change'].map((action) => uiPoweredCommand(action, facts))).toEqual([null, null, null, null]);
    expect(uiPoweredCommand('load', facts)).toMatchObject({ op: 'deposit', stack: { kind: 'wood', count: 5 } });
  });
  it('gives a store the backpack beside it for whoever works there, and somebody else only a look', () => {
    const bin = createWorks('a'), bag = [{ itemKind: 'wood', quantity: 5 }, null];
    bin.machines = [emptyMachine({ id: 1, kind: 'bin', spaceId: 1, tileX: 2, tileY: 3, direction: 'east' })];
    const facts = (role: 'owner' | 'visitor') => {
      const seen = new Workshop(() => ({ works: bin, site, bag: () => bag, may: (op) => workshopAllows(role, op), mayLoad: (id, kind, store) => mayLoad(role, bin, id, kind, machines, store) }), () => {});
      seen.select({ spaceId: 1, tileX: 2, tileY: 3 });
      return selectedMachineFacts(seen)!;
    };
    expect(facts('owner').bag).toEqual(bag);
    expect(uiPoweredCommand('put', facts('owner'), bag[0])).toMatchObject({ op: 'deposit', stack: { kind: 'wood', count: 5 } });
    expect(facts('visitor').bag).toBeUndefined();
    expect(facts('visitor').note).toBe('Only the people who work here use it.');
    expect(uiPoweredCommand('put', facts('visitor'), bag[0])).toBeNull();
  });
  it('turns a crank one stroke after the other, however fast it is pressed', async () => {
    vi.useFakeTimers();
    try {
      const mill = createWorks('a');
      mill.machines = [{ ...emptyMachine({ id: 1, kind: 'hand_mill', spaceId: 1, tileX: 2, tileY: 3, direction: 'east' }), input: [{ kind: 'wood', count: 9 }], state: 'idle' }];
      const seen = new Workshop(() => ({ works: mill, site }), () => {});
      seen.select({ spaceId: 1, tileX: 2, tileY: 3 });
      const send = vi.fn(() => Promise.resolve()), takes = strokeTime(machines.machines.get('hand_mill'));
      const subject = workshopSubject(seen, { send, art: () => undefined, staff: () => null, openStaff: () => {}, tools: () => {} });
      expect(takes).toBeGreaterThan(0);
      for (let n = 0; n < 20; n++) subject.act('crank');
      expect(send).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(takes - 1);
      expect(send).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(send).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(10 * takes);
      expect(send).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
