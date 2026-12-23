import { describe, expect, it } from 'vitest';
import { createWorks } from '@orchard/sim/automation';
import { createEnterprise } from '../../sim/src/living/enterprise.js';
import { enterpriseMachineStaffSummary, enterpriseTriggerSummary } from './enterprise.js';
import { railwayToolCost, railwayToolHint } from './railway.js';
import { workshopCost } from './workshop-panel.js';

describe('industry panel costs', () => {
  it('distinguishes missing materials from the total and handles unknown stock', () => {
    const items = [
      { kind: 'plank', count: 4 },
      { kind: 'iron_bar', count: 2 },
    ];
    const price = 'Cost · 4 × Plank, 2 × Iron bar';
    expect(workshopCost(items)).toBe(price);
    expect(workshopCost(items, () => 5)).toBe(price);
    expect(workshopCost(items, () => 2)).toBe(price + ' · Missing 2 × Plank');
  });

  it('describes placement and the cost of each rail tool', () => {
    const cost = (tool: Parameters<typeof railwayToolCost>[0]) => workshopCost(railwayToolCost(tool));
    expect(cost('track')).toBe('Cost · 1 × Iron bar, 1 × Wood');
    for (const tool of ['station', 'signal', 'buffer_stop'] as const) expect(cost(tool)).toBe('Cost · 2 × Iron bar, 1 × Wood');
    expect(cost('locomotive')).toBe('Cost · 8 × Iron bar');
    for (const tool of ['minecart', 'passenger_car', 'freight_car'] as const) expect(cost(tool)).toBe('Cost · 3 × Iron bar');
    for (const tool of ['minecart', 'locomotive'] as const) expect(railwayToolHint(tool)).toContain('on track');
    for (const tool of ['passenger_car', 'freight_car'] as const) expect(railwayToolHint(tool)).toContain('behind the selected train');
  });

  it('summarizes workshop staffing status for staffable machines and workshop menu trigger', () => {
    const state = createEnterprise('owner', 10002, { tick: 10 });
    state.operatingBronze = 30;
    state.contracts.push({
      id: 'emp:1',
      residentId: '1009',
      residentName: 'Rowan',
      role: 'carpenter',
      householdId: 'npc:willow_carpenter',
      machineId: 1,
      shiftStartTick: 9375,
      shiftEndTick: 10875,
      commuteTicks: 10,
      wageBronze: 12,
      targetWorkUnits: 8,
      workCadenceTicks: 20,
      status: 'active',
      attendance: 'working',
      blocker: null,
      commuteProgress: 0,
      lastWorkTick: 10,
      shiftSequence: 1,
      lastSettledSequence: 0,
      lastShiftCalendarDay: 0,
      currentShift: null,
      totalPaidBronze: 0,
      totalWorkUnits: 0,
      totalItemsProduced: 0,
    });
    const snapshot = {
      state,
      works: createWorks('owner'),
      walletBronze: 100,
      tick: 10,
      candidates: [],
    };
    expect(enterpriseTriggerSummary(snapshot)).toBe('Staff (1) · 30b');
    expect(enterpriseMachineStaffSummary(snapshot, { id: 1, kind: 'hand_mill' })).toEqual({
      supported: true,
      staffed: true,
      detailLine: 'Staff · Rowan (On site - working)',
      buttonLabel: 'Manage Staff',
    });
    expect(enterpriseMachineStaffSummary(snapshot, { id: 2, kind: 'mill' })).toEqual({
      supported: true,
      staffed: false,
      detailLine: 'Staff · Unassigned',
      buttonLabel: 'Hire Staff',
    });
    expect(enterpriseMachineStaffSummary(snapshot, { id: 3, kind: 'belt_straight' }).supported).toBe(false);
  });
});
