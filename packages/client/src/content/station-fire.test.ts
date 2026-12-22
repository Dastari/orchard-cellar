import { bootstrapContentRegistry } from '@orchard/sim';
import type { StationFire, WorldPlaceable } from '@orchard/world-bindings/types';
import { describe, expect, it } from 'vitest';
import { projectProcessorTiming, projectStationFire, type ProcessorTimingContext } from './processor-timing.js';
import { ActivePlaceableSession } from '../net/active-placeable-session.js';
import { KeyedStore } from '../net/keyed-store.js';

const registry = bootstrapContentRegistry();
const furnace = { id: 1n, kind: 'furnace', definitionId: 'object:furnace', smeltStartTick: 1_000n, lit: true } as WorldPlaceable;
const fire: StationFire = { placeableId: 1n, status: 'working', burningKind: 'coal', burnTicksLeft: 12_000,
  workKind: 'iron_ore', workTicks: 0, working: true, anchorTick: 1_000n, speedPermille: 1000, fuelPermille: 1000 };
const items = new Map([[0, { itemKind: 'iron_ore', quantity: 5 }], [1, { itemKind: 'coal', quantity: 2 }]]);
const context: ProcessorTimingContext = { registry, slots: items, fire, barrelRank: 0, vintageRank: 0, barrelingRank: 0 };

describe('an open station fire', () => {
  it('moves from the last server row without a new answer', () => {
    expect(projectStationFire(furnace, 4_000n, context)).toMatchObject({ stationId: 1n, kind: 'furnace', status: 'working',
      recipe: { outputKind: 'iron_bar', unitTicks: 6_000 }, work: { doneTicks: 3_000, startTick: 1_000n, endTick: 7_000n },
      burning: { itemKind: 'coal', totalTicks: 12_000, leftTicks: 9_000, endTick: 13_000n },
      fuel: { itemKind: 'coal', quantity: 2 }, fuelForUnits: 6 });
    expect(projectProcessorTiming(furnace, 4_000n, context)?.timing).toMatchObject({ status: 'running', progress: 0.5,
      remainingActiveTicks: 3_000n, fuel: { leftTicks: 9_000, burning: true } });
  });

  it('says why it waits', () => {
    const cold = { ...fire, status: 'no_fuel', burningKind: undefined, burnTicksLeft: 0, workTicks: 3_000, working: false };
    const empty = { ...context, fire: cold, slots: new Map([[0, { itemKind: 'iron_ore', quantity: 5 }]]) };
    const row = { ...furnace, smeltStartTick: undefined };
    expect(projectStationFire(row, 90_000n, empty)).toMatchObject({ status: 'no_fuel', work: { doneTicks: 3_000, startTick: null } });
    expect(projectProcessorTiming(row, 90_000n, empty)?.timing).toMatchObject({ status: 'blocked', reason: 'no-fuel', progress: 0.5 });
    expect(projectStationFire({ ...row, definitionId: 'object:fruit_press', kind: 'fruit_press' }, 1n, empty)).toBeNull();
  });

  it('belongs to the station that is open, whatever order the rows arrive in', () => {
    const session = new ActivePlaceableSession(new KeyedStore(), new KeyedStore(), {
      isChest: () => false, toChest: (row) => row, toChestSlot: (row) => row });
    session.setStationFire(fire);
    expect(session.stationFire).toBeNull();
    session.setActive(furnace);
    expect(session.stationFire).toBe(fire);
    // An update can arrive as the new row followed by the removal of the old one.
    const next = { ...fire, anchorTick: 7_000n };
    session.setStationFire(next); session.deleteStationFire(fire);
    expect(session.stationFire).toBe(next);
    session.deleteStationFire(next);
    expect(session.stationFire).toBeNull();
    session.hydrate(furnace, [], next);
    expect(session.stationFire).toBe(next);
    session.reset();
    expect(session.stationFire).toBeNull();
  });
});
