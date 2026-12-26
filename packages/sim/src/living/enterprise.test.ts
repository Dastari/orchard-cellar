import { describe, expect, it } from 'vitest';
import { bootstrapMachineCatalogue, command as workshopCommand, createWorks, type Site, type Works } from '../automation/index.js';
import type { ContainerSnapshot } from '../item-containers.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';
import { initialWellbeing } from './needs.js';
import {
  ENTERPRISE_LIMITS,
  applyEnterpriseCommand,
  availableOperatingBronze,
  createEnterprise,
  earnedWageForWork,
  enterpriseIsSleeping,
  enterprisePublicSummary,
  evaluateEnterpriseOffer,
  parseEnterpriseCommand,
  stepEnterprise,
  type EnterpriseCandidate,
  type EnterpriseState,
} from './enterprise.js';

const machines = bootstrapMachineCatalogue();
const atHour = (hour: number, minute = 0) => Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY);

function makeSite(owner = 'player-a', spaceId = 10000): Site {
  const claim = { type: 'plot' as const, owner, id: String(spaceId) };
  return {
    actor: owner,
    automated: true,
    machines,
    loaded: (id) => id === spaceId,
    claim: (t) => (t.spaceId === spaceId ? claim : null),
    terrain: () => 'floor',
    reachable: (t) => t.spaceId === spaceId,
  };
}

function makeWorkshopWithHandMill(owner = 'player-a', spaceId = 10000, woodInMill = 4, woodInBin = 0): Works {
  const site = makeSite(owner, spaceId);
  let bag: ContainerSnapshot = {
    id: 'carried',
    capacity: 8,
    slots: [
      { itemKind: 'wood', quantity: 32 },
      { itemKind: 'wood', quantity: 32 },
      null,
      null,
      null,
      null,
      null,
      null,
    ],
  };
  let works = createWorks(owner);
  const place = workshopCommand(works, works.revision, site, bag, {
    op: 'place',
    plan: { spaceId, kind: 'hand_mill', tileX: 4, tileY: 4, direction: 'east' },
  });
  expect(place.ok).toBe(true);
  if (!place.ok) throw new Error(place.error);
  works = place.works;
  bag = place.inventory;

  if (woodInMill > 0) {
    const dep = workshopCommand(works, works.revision, site, bag, {
      op: 'deposit',
      id: 1,
      stack: { kind: 'wood', count: woodInMill },
    });
    expect(dep.ok).toBe(true);
    if (!dep.ok) throw new Error(dep.error);
    works = dep.works;
    bag = dep.inventory;
  }

  if (woodInBin > 0) {
    const placeBin = workshopCommand(works, works.revision, site, bag, {
      op: 'place',
      plan: { spaceId, kind: 'bin', tileX: 5, tileY: 4, direction: 'east' },
    });
    expect(placeBin.ok).toBe(true);
    if (!placeBin.ok) throw new Error(placeBin.error);
    works = placeBin.works;
    bag = placeBin.inventory;
    const binId = works.machines.find((m) => m.kind === 'bin')!.id;
    const depBin = workshopCommand(works, works.revision, site, bag, {
      op: 'deposit',
      id: binId,
      stack: { kind: 'wood', count: woodInBin },
    });
    expect(depBin.ok).toBe(true);
    if (!depBin.ok) throw new Error(depBin.error);
    works = depBin.works;
  }

  return works;
}

function makeCandidate(overrides: Partial<EnterpriseCandidate> = {}): EnterpriseCandidate {
  return {
    residentId: '1009',
    definitionId: 'npc:willow_carpenter',
    name: 'Rowan',
    role: 'carpenter',
    householdId: 'npc:willow_carpenter',
    villageDuty: { startTick: atHour(8), endTick: atHour(18) },
    wageFloorBronze: 10,
    craftFit: 85,
    commuteTicks: 10,
    routeReachable: true,
    alreadyEmployedElsewhere: false,
    wellbeing: initialWellbeing(),
    seed: 1009,
    ...overrides,
  };
}

describe('player workshop enterprise simulation', () => {
  it('evaluates willing resident acceptance and rejects village-duty, sleep, low-wage, urgent-need and unfunded offers', () => {
    const works = makeWorkshopWithHandMill();
    let state = createEnterprise('player-a', 10000, { tick: 100 });
    const rowan = makeCandidate();
    const eveningTerms = {
      residentId: rowan.residentId,
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 12,
      targetWorkUnits: 8,
    };

    // Unfunded offer rejected before reservation.
    expect(evaluateEnterpriseOffer(state, works, rowan, eveningTerms, 100, machines)).toMatchObject({
      accepted: false,
      reason: 'unfunded_offer',
    });

    // Fund the operating treasury from player wallet.
    const funded = applyEnterpriseCommand(
      state,
      { requestId: 'req-fund', revision: state.revision, op: 'fund', amountBronze: 40 },
      { actor: 'player-a', tick: 100, walletBronze: 100, machines, works },
    );
    state = funded.state;
    expect(funded.walletDeltaBronze).toBe(-40);
    expect(state.operatingBronze).toBe(40);

    // Overlapping village duty (08:00-18:00) is refused.
    expect(
      evaluateEnterpriseOffer(
        state,
        works,
        rowan,
        { ...eveningTerms, shiftStartTick: atHour(10), shiftEndTick: atHour(12) },
        100,
        machines,
      ),
    ).toMatchObject({ accepted: false, reason: 'village_duty_overlap' });

    // Commute buffer touching village duty (18:00 end with 10 tick commute -> 18:00 start overlaps) is refused.
    expect(
      evaluateEnterpriseOffer(
        state,
        works,
        rowan,
        { ...eveningTerms, shiftStartTick: atHour(18), shiftEndTick: atHour(20) },
        100,
        machines,
      ),
    ).toMatchObject({ accepted: false, reason: 'village_duty_overlap' });

    // Night sleep window overlap (22:00-06:00) is refused.
    expect(
      evaluateEnterpriseOffer(
        state,
        works,
        rowan,
        { ...eveningTerms, shiftStartTick: atHour(21), shiftEndTick: atHour(23) },
        100,
        machines,
      ),
    ).toMatchObject({ accepted: false, reason: 'sleep_window_overlap' });

    // Below wage floor is refused with clear minimum.
    expect(
      evaluateEnterpriseOffer(state, works, rowan, { ...eveningTerms, wageBronze: 6 }, 100, machines),
    ).toMatchObject({ accepted: false, reason: 'wage_below_floor', minimumWageBronze: 10 });

    // Urgent unmet need is refused.
    expect(
      evaluateEnterpriseOffer(
        state,
        works,
        makeCandidate({ wellbeing: { ...initialWellbeing(), urgent: ['satiety'] } }),
        eveningTerms,
        100,
        machines,
      ),
    ).toMatchObject({ accepted: false, reason: 'urgent_need' });

    // Unreachable route is refused.
    expect(
      evaluateEnterpriseOffer(state, works, makeCandidate({ routeReachable: false }), eveningTerms, 100, machines),
    ).toMatchObject({ accepted: false, reason: 'route_unreachable' });

    // Already employed elsewhere is refused.
    expect(
      evaluateEnterpriseOffer(state, works, makeCandidate({ alreadyEmployedElsewhere: true }), eveningTerms, 100, machines),
    ).toMatchObject({ accepted: false, reason: 'already_employed' });

    // Non-overlapping evening funded offer is accepted.
    expect(evaluateEnterpriseOffer(state, works, rowan, eveningTerms, 100, machines)).toMatchObject({
      accepted: true,
      reason: 'accepted',
    });
  });

  it('requires physical attendance and produces real planks from supplied wood with exact wage settlement', () => {
    const site = makeSite();
    let works = makeWorkshopWithHandMill('player-a', 10000, 1, 2); // 1 wood in mill, 2 wood in bin
    let state = createEnterprise('player-a', 10000, { tick: 0 });
    let playerWallet = 100;
    let rowanWallet = 0;
    const totalInitialBronze = playerWallet;
    const rowan = makeCandidate({ commuteTicks: 3 });

    const fund = applyEnterpriseCommand(
      state,
      { requestId: 'fund-1', revision: state.revision, op: 'fund', amountBronze: 30 },
      { actor: 'player-a', tick: 10, walletBronze: playerWallet, machines, works },
    );
    state = fund.state;
    playerWallet += fund.walletDeltaBronze;

    const hire = applyEnterpriseCommand(
      state,
      {
        requestId: 'hire-1',
        revision: state.revision,
        op: 'offer_shift',
        residentId: rowan.residentId,
        machineId: 1,
        shiftStartTick: atHour(18, 30),
        shiftEndTick: atHour(20, 30),
        wageBronze: 12,
        targetWorkUnits: 8, // 8 cranks = 2 wood -> 8 planks
        workCadenceTicks: 1,
      },
      { actor: 'player-a', tick: 11, walletBronze: playerWallet, machines, works, candidates: [rowan] },
    );
    expect(hire.decision?.accepted).toBe(true);
    state = hire.state;
    expect(state.reservedBronze).toBe(12);
    expect(availableOperatingBronze(state)).toBe(18);

    // Cannot withdraw reserved wages.
    expect(() =>
      applyEnterpriseCommand(
        state,
        { requestId: 'wd-bad', revision: state.revision, op: 'withdraw_funds', amountBronze: 19 },
        { actor: 'player-a', tick: 12, walletBronze: playerWallet, machines, works },
      ),
    ).toThrow('Insufficient unencumbered');

    // During shift window, if resident is NOT physically at workstation, zero work and zero pay accrue!
    const shiftStart = atHour(18, 30);
    const away = stepEnterprise(state, works, site, {
      tick: 50,
      calendarTick: shiftStart,
      presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: false } },
    });
    state = away.state;
    works = away.works;
    expect(state.contracts[0]!.attendance).toBe('commuting_to_work');
    expect(state.contracts[0]!.currentShift?.workUnits).toBe(0);
    expect(state.contracts[0]!.currentShift?.accruedBronze).toBe(0);
    expect(works.machines[0]!.output).toEqual([]);

    // Now resident arrives physically at the workstation and works 8 ticks -> consumes 1 wood from mill + 1 wood from bin -> produces 8 planks!
    const tick = 51;
    let settledCount = 0;
    for (let i = 0; i < 8; i++) {
      const res = stepEnterprise(state, works, site, {
        tick: tick + i,
        calendarTick: shiftStart + 1 + i,
        presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: true } },
      });
      state = res.state;
      works = res.works;
      for (const s of res.settlements) {
        rowanWallet += s.paidBronze;
        settledCount++;
      }
      // Bronze conservation holds at every single tick!
      expect(playerWallet + state.operatingBronze + rowanWallet).toBe(totalInitialBronze);
    }

    expect(settledCount).toBe(1);
    expect(rowanWallet).toBe(12);
    expect(state.operatingBronze).toBe(18);
    expect(state.reservedBronze).toBe(0);
    expect(state.spentBronze).toBe(12);
    expect(works.machines[0]!.output).toEqual([{ kind: 'plank', count: 8 }]);
    // 1 wood was consumed from mill, 1 wood moved from bin and consumed, 1 wood remains in bin.
    expect(works.machines[0]!.input).toEqual([]);
    expect(works.machines[1]!.input).toEqual([{ kind: 'wood', count: 1 }]);

    // Receipt records actual work, stock consumed/produced and payment.
    const rcpt = state.receipts.at(-1)!;
    expect(rcpt).toMatchObject({
      residentId: rowan.residentId,
      householdId: rowan.householdId,
      workUnits: 8,
      targetWorkUnits: 8,
      itemsConsumed: { wood: 2 },
      itemsProduced: { plank: 8 },
      paidBronze: 12,
      releasedReserveBronze: 0,
      reason: 'target_complete',
    });

    // Calendar rewind back to earlier on the same day must NEVER reopen or double-pay!
    const rewind = stepEnterprise(state, works, site, {
      tick: tick + 20,
      calendarTick: shiftStart + 2,
      presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: true } },
    });
    expect(rewind.settlements).toEqual([]);
    expect(rewind.state.contracts[0]!.currentShift).toBeNull();
    expect(rewind.state.spentBronze).toBe(12);
  });

  it('pays a round of work after the other in the shift of a longer day, as much in real time as before, and once a day as it was', () => {
    const site = makeSite(), rowan = makeCandidate({ commuteTicks: 100 }), start = atHour(18, 30), end = atHour(20, 30);
    const daysOf = (dayMinutes: number | undefined, days: number) => {
      const works = makeWorkshopWithHandMill('player-a', 10000, 4);
      const fresh = createEnterprise('player-a', 10000, { tick: 0 });
      let state = applyEnterpriseCommand(fresh, { requestId: 'f', revision: fresh.revision, op: 'fund', amountBronze: 400 }, { actor: 'player-a', tick: 1, walletBronze: 400, machines, works }).state;
      state = applyEnterpriseCommand(state, { requestId: 'h', revision: state.revision, op: 'offer_shift', residentId: rowan.residentId, machineId: 1, shiftStartTick: start, shiftEndTick: end, wageBronze: 12, targetWorkUnits: 8, workCadenceTicks: 10 },
        { actor: 'player-a', tick: 2, walletBronze: 0, machines, works, candidates: [rowan] }).state;
      const paid: number[] = [], opened = new Set<number>(), length = (dayMinutes ?? 46) / 46;
      for (let day = 0; day < days; day += 1) for (let calendarTick = start - 200; calendarTick < end + 200; calendarTick += 20 / length) {
        const calendar = Math.floor(day * AUTHORITY_TICKS_PER_DAY + calendarTick), tick = Math.round((day * AUTHORITY_TICKS_PER_DAY + calendarTick) * length);
        // The mill is filled again for each step: this is about pay, not wood.
        const step = stepEnterprise(state, works, site, { tick, calendarTick: calendar, ...(dayMinutes === undefined ? {} : { dayMinutes }), presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: true } } });
        state = step.state; paid.push(...step.settlements.map(({ paidBronze }) => paidBronze)); if (state.contracts[0]!.roundTick !== undefined) opened.add(state.contracts[0]!.roundTick);
      }
      return { paid, rounds: opened.size, state };
    };
    expect(daysOf(undefined, 2)).toMatchObject({ paid: [12, 12], rounds: 0 }); expect(daysOf(46, 2)).toEqual(daysOf(undefined, 2));
    const long = daysOf(200, 2); expect(long.paid).toEqual(Array(10).fill(12)); expect(long.rounds).toBe(10); expect(long.state.operatingBronze).toBe(400 - 120);
  });

  it('blocks honestly on out_of_stock and output_full without fabricating goods or unearned pay', () => {
    const site = makeSite();
    let works = makeWorkshopWithHandMill('player-a', 10000, 0, 0); // NO wood supplied!
    let state = createEnterprise('player-a', 10000, { tick: 0 });
    const rowan = makeCandidate();

    state = applyEnterpriseCommand(
      state,
      { requestId: 'f', revision: state.revision, op: 'fund', amountBronze: 20 },
      { actor: 'player-a', tick: 1, walletBronze: 50, machines, works },
    ).state;
    state = applyEnterpriseCommand(
      state,
      {
        requestId: 'h',
        revision: state.revision,
        op: 'offer_shift',
        residentId: rowan.residentId,
        machineId: 1,
        shiftStartTick: atHour(18, 30),
        shiftEndTick: atHour(20, 30),
        wageBronze: 12,
        targetWorkUnits: 8,
        workCadenceTicks: 1,
      },
      { actor: 'player-a', tick: 2, walletBronze: 30, machines, works, candidates: [rowan] },
    ).state;

    const blocked = stepEnterprise(state, works, site, {
      tick: 10,
      calendarTick: atHour(18, 30),
      presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: true } },
    });
    expect(blocked.workshopChanged).toBe(false);
    expect(blocked.state.contracts[0]!.blocker).toBe('out_of_stock');
    expect(blocked.state.contracts[0]!.currentShift?.workUnits).toBe(0);
    expect(blocked.state.contracts[0]!.currentShift?.accruedBronze).toBe(0);

    // Fill output to 32 planks and add 1 wood -> should report output_full with zero phantom work.
    works = makeWorkshopWithHandMill('player-a', 10000, 1, 0);
    works.machines[0]!.output = [{ kind: 'plank', count: 32 }];
    const full = stepEnterprise(blocked.state, works, site, {
      tick: 11,
      calendarTick: atHour(18, 30) + 1,
      presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: true } },
    });
    expect(full.state.contracts[0]!.blocker).toBe('output_full');
    expect(full.state.contracts[0]!.currentShift?.workUnits).toBe(0);
  });

  it('settles exact pro-rata pay on pause and dismissal without lost pay or duplicate charges', () => {
    const site = makeSite();
    let works = makeWorkshopWithHandMill('player-a', 10000, 4, 0);
    let state = createEnterprise('player-a', 10000, { tick: 0 });
    let playerWallet = 100;
    let rowanWallet = 0;
    const rowan = makeCandidate();

    const fund = applyEnterpriseCommand(
      state,
      { requestId: 'f1', revision: state.revision, op: 'fund', amountBronze: 40 },
      { actor: 'player-a', tick: 1, walletBronze: playerWallet, machines, works },
    );
    state = fund.state;
    playerWallet += fund.walletDeltaBronze;

    const hire = applyEnterpriseCommand(
      state,
      {
        requestId: 'h1',
        revision: state.revision,
        op: 'offer_shift',
        residentId: rowan.residentId,
        machineId: 1,
        shiftStartTick: atHour(18, 30),
        shiftEndTick: atHour(20, 30),
        wageBronze: 12,
        targetWorkUnits: 8,
        workCadenceTicks: 1,
      },
      { actor: 'player-a', tick: 2, walletBronze: playerWallet, machines, works, candidates: [rowan] },
    );
    state = hire.state;
    const contractId = state.contracts[0]!.id;

    // Worker completes 4 of 8 cranks (1 wood -> 4 planks, earned = floor(4 * 12 / 8) = 6b).
    const shiftStart = atHour(18, 30);
    for (let i = 0; i < 4; i++) {
      const step = stepEnterprise(state, works, site, {
        tick: 10 + i,
        calendarTick: shiftStart + i,
        presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: true } },
      });
      state = step.state;
      works = step.works;
    }
    expect(state.contracts[0]!.currentShift?.workUnits).toBe(4);
    expect(state.contracts[0]!.currentShift?.accruedBronze).toBe(6);

    // Pause mid-shift: worker receives exact 6b earned, unearned 6b reserve returns to available!
    const paused = applyEnterpriseCommand(
      state,
      { requestId: 'pause-1', revision: state.revision, op: 'pause_contract', contractId },
      { actor: 'player-a', tick: 20, walletBronze: playerWallet, machines, works },
    );
    expect(paused.settlements).toHaveLength(1);
    expect(paused.settlements[0]!.paidBronze).toBe(6);
    expect(paused.settlements[0]!.releasedReserveBronze).toBe(6);
    rowanWallet += paused.settlements[0]!.paidBronze;
    state = paused.state;
    expect(state.operatingBronze).toBe(34);
    expect(state.reservedBronze).toBe(0);
    expect(availableOperatingBronze(state)).toBe(34);
    expect(playerWallet + state.operatingBronze + rowanWallet).toBe(100);

    // Replay the exact same pause command -> idempotent duplicate, ZERO extra pay or charges!
    const pauseReplay = applyEnterpriseCommand(
      state,
      { requestId: 'pause-1', revision: state.revision - 1, op: 'pause_contract', contractId },
      { actor: 'player-a', tick: 21, walletBronze: playerWallet, machines, works },
    );
    expect(pauseReplay.duplicate).toBe(true);
    expect(pauseReplay.state).toBe(state);
    expect(pauseReplay.settlements[0]!.paidBronze).toBe(6); // returns original receipt only

    // Dismissing while already paused must NOT pay or charge again!
    const dismissed = applyEnterpriseCommand(
      state,
      { requestId: 'dismiss-1', revision: state.revision, op: 'dismiss_worker', contractId },
      { actor: 'player-a', tick: 22, walletBronze: playerWallet, machines, works },
    );
    expect(dismissed.settlements).toEqual([]);
    state = dismissed.state;
    expect(state.contracts[0]!.status).toBe('dismissed');
    expect(state.operatingBronze).toBe(34);
    expect(state.reservedBronze).toBe(0);
    expect(playerWallet + state.operatingBronze + rowanWallet).toBe(100);

    // Second dismiss with new requestId is rejected cleanly.
    expect(() =>
      applyEnterpriseCommand(
        state,
        { requestId: 'dismiss-2', revision: state.revision, op: 'dismiss_worker', contractId },
        { actor: 'player-a', tick: 23, walletBronze: playerWallet, machines, works },
      ),
    ).toThrow('already dismissed');

    // Owner can withdraw all remaining 34b back to personal wallet cleanly.
    const withdraw = applyEnterpriseCommand(
      state,
      { requestId: 'wd-all', revision: state.revision, op: 'withdraw_funds', amountBronze: 34 },
      { actor: 'player-a', tick: 24, walletBronze: playerWallet, machines, works },
    );
    state = withdraw.state;
    playerWallet += withdraw.walletDeltaBronze;
    expect(playerWallet).toBe(94);
    expect(rowanWallet).toBe(6);
    expect(state.operatingBronze).toBe(0);
    expect(enterpriseIsSleeping(state, 24)).toBe(true);
  });

  it('settles mid-shift dismissal directly without losing accrued pay and rejects cross-player access or payload tampering', () => {
    const site = makeSite('owner-1', 10001);
    let works = makeWorkshopWithHandMill('owner-1', 10001, 4, 0);
    let state: EnterpriseState = createEnterprise('owner-1', 10001, { tick: 0 });
    const rowan = makeCandidate();

    // Another player is strictly denied.
    expect(() =>
      applyEnterpriseCommand(
        state,
        { requestId: 'intruder', revision: 0, op: 'fund', amountBronze: 10 },
        { actor: 'owner-2', tick: 1, walletBronze: 100, machines, works },
      ),
    ).toThrow('Enterprise access denied');

    state = applyEnterpriseCommand(
      state,
      { requestId: 'f', revision: state.revision, op: 'fund', amountBronze: 25 },
      { actor: 'owner-1', tick: 1, walletBronze: 100, machines, works },
    ).state;

    // Reusing requestId with altered payload fails.
    expect(() =>
      applyEnterpriseCommand(
        state,
        { requestId: 'f', revision: 0, op: 'fund', amountBronze: 99 },
        { actor: 'owner-1', tick: 2, walletBronze: 100, machines, works },
      ),
    ).toThrow('Request ID reused with altered payload');

    state = applyEnterpriseCommand(
      state,
      {
        requestId: 'h',
        revision: state.revision,
        op: 'offer_shift',
        residentId: rowan.residentId,
        machineId: 1,
        shiftStartTick: atHour(18, 30),
        shiftEndTick: atHour(20, 30),
        wageBronze: 11, // odd wage to test cumulative integer rounding
        targetWorkUnits: 8,
        workCadenceTicks: 1,
      },
      { actor: 'owner-1', tick: 3, walletBronze: 75, machines, works, candidates: [rowan] },
    ).state;

    // Complete 3 units: earned = floor(3 * 11 / 8) = 4b.
    const shiftStart = atHour(18, 30);
    for (let i = 0; i < 3; i++) {
      const s = stepEnterprise(state, works, site, {
        tick: 10 + i,
        calendarTick: shiftStart + i,
        presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: true } },
      });
      state = s.state;
      works = s.works;
    }
    expect(earnedWageForWork(3, 8, 11)).toBe(4);
    expect(state.contracts[0]!.currentShift?.accruedBronze).toBe(4);

    // Public summary exposes attendance only, NEVER private balances or spend caps.
    const pub = enterprisePublicSummary(state);
    expect(pub).toEqual({
      spaceId: 10001,
      paused: false,
      activeWorkers: [
        { residentId: rowan.residentId, residentName: 'Rowan', machineId: 1, attendance: 'working' },
      ],
    });
    expect('operatingBronze' in pub).toBe(false);

    // Dismiss mid-shift -> pays 4b, releases 7b reserve.
    const dismissed = applyEnterpriseCommand(
      state,
      { requestId: 'd', revision: state.revision, op: 'dismiss_worker', contractId: state.contracts[0]!.id },
      { actor: 'owner-1', tick: 20, walletBronze: 75, machines, works },
    );
    expect(dismissed.settlements).toHaveLength(1);
    expect(dismissed.settlements[0]!.paidBronze).toBe(4);
    expect(dismissed.settlements[0]!.releasedReserveBronze).toBe(7);
    expect(dismissed.state.operatingBronze).toBe(21);
    expect(dismissed.state.reservedBronze).toBe(0);
  });

  it('enforces wire parser allowlists and mandate expiry without unauthorized debt', () => {
    expect(() => parseEnterpriseCommand('{"requestId":"r1","revision":0,"op":"fund","amountBronze":10,"actor":"spoof"}')).toThrow(
      'Unexpected enterprise command field',
    );
    expect(() =>
      parseEnterpriseCommand(
        JSON.stringify({
          requestId: 'r2',
          revision: 0,
          op: 'set_mandate',
          spendCapBronze: 50,
          durationTicks: ENTERPRISE_LIMITS.maxMandateTicks + 1,
        }),
      ),
    ).toThrow('Invalid enterprise mandate terms');

    const site = makeSite();
    let works = makeWorkshopWithHandMill();
    let state = createEnterprise('player-a', 10000, { tick: 0, mandateDurationTicks: 50 });
    const rowan = makeCandidate();

    state = applyEnterpriseCommand(
      state,
      { requestId: 'f', revision: state.revision, op: 'fund', amountBronze: 20 },
      { actor: 'player-a', tick: 1, walletBronze: 50, machines, works },
    ).state;
    state = applyEnterpriseCommand(
      state,
      {
        requestId: 'h',
        revision: state.revision,
        op: 'offer_shift',
        residentId: rowan.residentId,
        machineId: 1,
        shiftStartTick: atHour(18, 30),
        shiftEndTick: atHour(20, 30),
        wageBronze: 12,
        targetWorkUnits: 8,
        workCadenceTicks: 1,
      },
      { actor: 'player-a', tick: 2, walletBronze: 30, machines, works, candidates: [rowan] },
    ).state;

    // Complete 2 units before mandate expires -> accrued 3b.
    const shiftStart = atHour(18, 30);
    for (let i = 0; i < 2; i++) {
      const step = stepEnterprise(state, works, site, {
        tick: 10 + i,
        calendarTick: shiftStart + i,
        presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: true } },
      });
      state = step.state;
      works = step.works;
    }

    // At tick 50, mandate expires -> settles earned 3b, releases 9b, blocks new work.
    const expired = stepEnterprise(state, works, site, {
      tick: 50,
      calendarTick: shiftStart + 40,
      presence: { [rowan.residentId]: { residentId: rowan.residentId, atWorkstation: true } },
    });
    expect(expired.settlements).toHaveLength(1);
    expect(expired.settlements[0]!.reason).toBe('mandate_expired');
    expect(expired.settlements[0]!.paidBronze).toBe(3);
    expect(expired.settlements[0]!.releasedReserveBronze).toBe(9);
    expect(expired.state.contracts[0]!.blocker).toBe('mandate_expired');
    expect(expired.state.reservedBronze).toBe(0);
    expect(expired.state.operatingBronze).toBe(17);
  });

  it('produces identical state and receipts under deterministic replay', () => {
    const runScenario = () => {
      const site = makeSite();
      let works = makeWorkshopWithHandMill('player-a', 10000, 3, 2);
      let state = createEnterprise('player-a', 10000, { tick: 0 });
      const rowan = makeCandidate({ commuteTicks: 2 });
      const settlements = [];

      state = applyEnterpriseCommand(
        state,
        { requestId: 'f', revision: state.revision, op: 'fund', amountBronze: 40 },
        { actor: 'player-a', tick: 1, walletBronze: 100, machines, works },
      ).state;
      state = applyEnterpriseCommand(
        state,
        {
          requestId: 'h',
          revision: state.revision,
          op: 'offer_shift',
          residentId: rowan.residentId,
          machineId: 1,
          shiftStartTick: atHour(18, 30),
          shiftEndTick: atHour(20, 30),
          wageBronze: 12,
          targetWorkUnits: 8,
          workCadenceTicks: 1,
        },
        { actor: 'player-a', tick: 2, walletBronze: 60, machines, works, candidates: [rowan] },
      ).state;

      const start = atHour(18, 30) - 2;
      for (let i = 0; i < 15; i++) {
        const res = stepEnterprise(state, works, site, {
          tick: 10 + i,
          calendarTick: start + i,
          allowSimulatedCommute: true,
        });
        state = res.state;
        works = res.works;
        settlements.push(...res.settlements);
      }
      return { state, works, settlements };
    };

    expect(runScenario()).toEqual(runScenario());
  });
});
