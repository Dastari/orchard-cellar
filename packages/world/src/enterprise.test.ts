import { bootstrapMachineCatalogue } from '@orchard/sim/automation';
import { describe, expect, it } from 'vitest';
import {
  AUTHORITY_TICKS_PER_DAY,
  TILE_SIZE_FIXED,
  bootstrapContentRegistry,
  dayProgressAtClockTime,
} from '@orchard/sim';
import type { ContainerSnapshot } from '@orchard/sim/item-containers';
import {
  activeEnterpriseTargets,
  applyEnterpriseWorldCommand,
  buildEnterpriseCandidates,
  loadEnterprise,
  ownEnterpriseSnapshot,
  publicEnterpriseSnapshot,
  stepEnterpriseWorld,
  type EnterpriseNpcObservation,
  type EnterprisePlayerStore,
  type EnterpriseRosterReader,
  type EnterpriseRow,
} from './enterprise.js';
import {
  applyWorkshopCommand,
  loadWorkshop,
  type WorkshopPlayer,
  type WorkshopRow,
} from './workshop.js';

const atHour = (hour: number, minute = 0) =>
  Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY);

function createWorldFixture(owner = 'player-alice', spaceId = 10000) {
  const registry = bootstrapContentRegistry();
  let carried: ContainerSnapshot = {
    id: 'carried',
    capacity: 8,
    slots: [
      { itemKind: 'wood', quantity: 20 },
      { itemKind: 'plank', quantity: 0 },
      null,
      null,
      null,
      null,
      null,
      null,
    ].map((slot) => (slot && slot.quantity === 0 ? null : slot)),
  };
  let walletBronze = 200n;
  const householdWallets = new Map<string, number>();
  let workshopRowState: WorkshopRow | null = null;
  let enterpriseRowState: EnterpriseRow | null = null;
  let tick = 10n;
  let calendarTick = BigInt(atHour(12));
  const claim = { owner, type: 'plot' as const, id: String(spaceId) };
  const site = {
    actor: owner,
    automated: true,
    loaded: (id: number) => id === spaceId,
    reachable: (t: { spaceId: number }) => t.spaceId === spaceId,
    claim: (t: { spaceId: number }) => (t.spaceId === spaceId ? claim : null),
    terrain: () => 'floor' as const,
  };

  const workshopStore: WorkshopPlayer = {
    spaceId,
    claim,
    site,
    machines: bootstrapMachineCatalogue(),
    get tick() {
      return tick;
    },
    get row() {
      return workshopRowState;
    },
    loadCarried: () => carried,
    commit(row, _works, inventory) {
      workshopRowState = row;
      if (inventory) carried = inventory;
    },
  };

  const enterpriseStore: EnterprisePlayerStore = {
    spaceId,
    claim,
    site,
    machines: bootstrapMachineCatalogue(),
    workshop: workshopStore,
    get tick() {
      return tick;
    },
    get calendarTick() {
      return calendarTick;
    },
    get row() {
      return enterpriseRowState;
    },
    get walletBronze() {
      return walletBronze;
    },
    applyWalletDelta(delta) {
      const next = walletBronze + delta;
      if (next < 0n) throw new Error('Negative wallet');
      walletBronze = next;
    },
    creditHousehold(householdId, amount) {
      householdWallets.set(householdId, (householdWallets.get(householdId) ?? 0) + amount);
    },
    commitEnterprise(row, _state, workshopUpdate) {
      enterpriseRowState = row;
      if (workshopUpdate) workshopRowState = workshopUpdate.row;
    },
  };

  const npcs = new Map<bigint, EnterpriseNpcObservation>();
  const dialogueNpcs = new Set<bigint>();
  const occupiedResidentIds = new Set<string>();
  const reader: EnterpriseRosterReader = {
    readNpc: (id) => npcs.get(id) ?? null,
    inDialogue: (id) => dialogueNpcs.has(id),
    occupiedResidentIds,
  };

  const sendWorkshop = (op: string, params: object = {}) => {
    const rev = loadWorkshop(workshopStore).revision;
    return applyWorkshopCommand(workshopStore, JSON.stringify({ op, revision: rev, ...params }));
  };

  const sendEnterprise = (requestId: string, op: string, params: object = {}, actor = owner) => {
    const rev = loadEnterprise(enterpriseStore).revision;
    const scopedStore: EnterprisePlayerStore = {
      ...enterpriseStore,
      site: { ...site, actor },
      machines: bootstrapMachineCatalogue(),
      get tick() {
        return tick;
      },
      get calendarTick() {
        return calendarTick;
      },
      get row() {
        return enterpriseRowState;
      },
      get walletBronze() {
        return walletBronze;
      },
    };
    const candidates = buildEnterpriseCandidates(registry, spaceId, reader);
    return applyEnterpriseWorldCommand(
      scopedStore,
      JSON.stringify({ requestId, revision: rev, op, ...params }),
      candidates,
    );
  };

  return {
    registry,
    site,
    workshopStore,
    enterpriseStore,
    reader,
    npcs,
    dialogueNpcs,
    occupiedResidentIds,
    householdWallets,
    sendWorkshop,
    sendEnterprise,
    setClock(nextTick: bigint, nextCal: bigint) {
      tick = nextTick;
      calendarTick = nextCal;
    },
    get walletBronze() {
      return walletBronze;
    },
    get carried() {
      return carried;
    },
    get enterpriseRow() {
      return enterpriseRowState;
    },
    get workshopRow() {
      return workshopRowState;
    },
  };
}

describe('world authority workshop enterprise adapter', () => {
  it('runs a complete Willowharbour resident workshop shift using existing workshop APIs', () => {
    const f = createWorldFixture();
    // 1. Player places a hand_mill and deposits 2 wood via existing workshop.ts API.
    f.sendWorkshop('place', { kind: 'hand_mill', tileX: 6, tileY: 6, direction: 'east' });
    f.sendWorkshop('deposit', { id: 1, kind: 'wood', count: 2 });
    expect(loadWorkshop(f.workshopStore).machines[0]!.input).toEqual([{ kind: 'wood', count: 2 }]);

    // 2. Discover real Willowharbour candidates from residentRoster + villageHousing.
    const candidates = buildEnterpriseCandidates(f.registry, 10000, f.reader);
    expect(candidates.length).toBeGreaterThan(0);
    // Shopkeepers work 07:00-21:00; non-shop residents (e.g. resident_orchard) work 08:00-18:00 (World-D4).
    const carpenter = candidates.find((c) => c.role === 'carpenter')!;
    expect(carpenter.villageDuty.startTick).toBe(atHour(7));
    expect(carpenter.villageDuty.endTick).toBe(atHour(21));
    const worker = candidates.find((c) => c.role === 'resident_orchard') ?? candidates[0]!;
    expect(worker.villageDuty.startTick).toBe(atHour(8));
    expect(worker.villageDuty.endTick).toBe(atHour(18));

    // 3. Fund enterprise operating treasury from player_wallet.
    f.sendEnterprise('req-fund', 'fund', { amountBronze: 60 });
    expect(f.walletBronze).toBe(140n);

    // 4. Attempting to schedule during Willowharbour village duty (10:00-12:00) is refused!
    const refused = f.sendEnterprise('req-bad-shift', 'offer_shift', {
      residentId: worker.residentId,
      machineId: 1,
      shiftStartTick: atHour(10),
      shiftEndTick: atHour(12),
      wageBronze: 40,
      targetWorkUnits: 8,
      workCadenceTicks: 1,
    });
    expect(refused.decision?.accepted).toBe(false);
    expect(refused.decision?.reason).toBe('village_duty_overlap');

    // 5. Offering a non-overlapping evening shift (18:30-20:30) is accepted and reserved!
    const hired = f.sendEnterprise('req-hire', 'offer_shift', {
      residentId: worker.residentId,
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 40,
      targetWorkUnits: 8, // 8 cranks = 2 wood -> 8 planks
      workCadenceTicks: 1,
    });
    expect(hired.decision?.accepted).toBe(true);
    expect(hired.state.reservedBronze).toBe(40);

    // 6. Active worker target directs the resident to the machine tile during shift window.
    const shiftStart = BigInt(atHour(18, 30));
    const targets = activeEnterpriseTargets(hired.state, loadWorkshop(f.workshopStore), shiftStart);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({ residentId: worker.residentId, spaceId: 10000, tileX: 6, tileY: 6 });

    // 7. While resident is still in Willowharbour (spaceId 0), zero work and zero pay accrue.
    const npcId = BigInt(worker.residentId);
    f.npcs.set(npcId, {
      id: npcId,
      spaceId: 0,
      x: 10 * TILE_SIZE_FIXED,
      y: 10 * TILE_SIZE_FIXED,
      health: 100,
      moving: false,
      wanderDirection: 'home',
    });
    f.setClock(20n, shiftStart);
    stepEnterpriseWorld(f.enterpriseStore, { registry: f.registry, reader: f.reader });
    expect(loadEnterprise(f.enterpriseStore).contracts[0]!.currentShift?.workUnits).toBe(0);
    expect(loadWorkshop(f.workshopStore).machines[0]!.output).toEqual([]);

    // 8. Resident arrives beside the hand_mill (tile 6, 7) and stands still -> physically attends & cranks!
    f.npcs.set(npcId, {
      id: npcId,
      spaceId: 10000,
      x: Math.floor(6.5 * TILE_SIZE_FIXED),
      y: Math.floor(7.5 * TILE_SIZE_FIXED),
      health: 100,
      moving: false,
      wanderDirection: 'working',
    });

    // While in active dialogue, resident cannot work.
    f.dialogueNpcs.add(npcId);
    f.setClock(21n, shiftStart + 1n);
    stepEnterpriseWorld(f.enterpriseStore, { registry: f.registry, reader: f.reader });
    expect(loadEnterprise(f.enterpriseStore).contracts[0]!.blocker).toBe('resident_busy');
    expect(loadEnterprise(f.enterpriseStore).contracts[0]!.currentShift?.workUnits).toBe(0);
    f.dialogueNpcs.delete(npcId);

    // 8 ticks of physical attendance produce 8 real planks and settle 14b into household wallet!
    for (let i = 0; i < 8; i++) {
      f.setClock(30n + BigInt(i), shiftStart + 10n + BigInt(i));
      stepEnterpriseWorld(f.enterpriseStore, { registry: f.registry, reader: f.reader });
    }

    const finalWorks = loadWorkshop(f.workshopStore);
    expect(finalWorks.machines[0]!.input).toEqual([]);
    expect(finalWorks.machines[0]!.output).toEqual([{ kind: 'plank', count: 8 }]);
    expect(f.householdWallets.get(worker.householdId)).toBe(40);
    expect(loadEnterprise(f.enterpriseStore).operatingBronze).toBe(20);
    expect(loadEnterprise(f.enterpriseStore).reservedBronze).toBe(0);
    // On a day of 46 minutes the hand goes home now. On a longer one it waits at the machine for the next round, if that can be paid.
    const done = loadEnterprise(f.enterpriseStore), later = shiftStart + 60n;
    expect(activeEnterpriseTargets({ ...done, operatingBronze: 80 }, finalWorks, later)).toEqual([]);
    expect(activeEnterpriseTargets({ ...done, operatingBronze: 80 }, finalWorks, later, undefined, 200)).toHaveLength(1);
    expect(activeEnterpriseTargets(done, finalWorks, later, undefined, 200)).toEqual([]);
    // Exact bronze conservation: 140 (player) + 20 (enterprise) + 40 (resident household) === 200!
    expect(Number(f.walletBronze) + loadEnterprise(f.enterpriseStore).operatingBronze + 40).toBe(200);

    // 9. Player withdraws the real produced planks using existing workshop.ts API!
    f.sendWorkshop('withdraw', { id: 1, kind: 'plank', count: 8 });
    const plankSlot = f.carried.slots.find((s) => s?.itemKind === 'plank');
    expect(plankSlot?.quantity).toBe(8);
  });

  it('enforces strict per-player isolation, pause/dismiss settlement integrity, and no offline catch-up', () => {
    const f = createWorldFixture('player-alice', 10000);
    f.sendWorkshop('place', { kind: 'hand_mill', tileX: 6, tileY: 6, direction: 'east' });
    f.sendWorkshop('deposit', { id: 1, kind: 'wood', count: 2 });
    f.sendEnterprise('f1', 'fund', { amountBronze: 60 });

    // Second player cannot view private snapshot or execute commands.
    expect(ownEnterpriseSnapshot('player-bob', f.enterpriseStore)).toBeNull();
    expect(ownEnterpriseSnapshot('player-alice', f.enterpriseStore)?.availableBronze).toBe(60);
    expect(() => f.sendEnterprise('intrude', 'pause_business', {}, 'player-bob')).toThrow(
      'Enterprise access denied',
    );

    const candidates = buildEnterpriseCandidates(f.registry, 10000, f.reader);
    const worker = candidates.find((c) => c.role === 'resident_orchard') ?? candidates[0]!;
    const hired = f.sendEnterprise('h1', 'offer_shift', {
      residentId: worker.residentId,
      machineId: 1,
      shiftStartTick: atHour(18, 30),
      shiftEndTick: atHour(20, 30),
      wageBronze: 48,
      targetWorkUnits: 8,
      workCadenceTicks: 1,
    });
    expect(hired.decision?.accepted).toBe(true);

    // Prevent hiring the same resident in another player's workshop via occupiedResidentIds.
    f.occupiedResidentIds.add(worker.residentId);
    const secondCandidate = buildEnterpriseCandidates(f.registry, 10001, f.reader).find(
      (c) => c.residentId === worker.residentId,
    )!;
    expect(secondCandidate.alreadyEmployedElsewhere).toBe(true);

    // Stand resident at workstation for 4 cranks (earns 8b of 16b).
    const npcId = BigInt(worker.residentId);
    f.npcs.set(npcId, {
      id: npcId,
      spaceId: 10000,
      x: Math.floor(6.5 * TILE_SIZE_FIXED),
      y: Math.floor(6.5 * TILE_SIZE_FIXED),
      health: 100,
      moving: false,
      wanderDirection: 'working',
    });
    const shiftStart = BigInt(atHour(18, 30));
    for (let i = 0; i < 4; i++) {
      f.setClock(50n + BigInt(i), shiftStart + BigInt(i));
      stepEnterpriseWorld(f.enterpriseStore, { registry: f.registry, reader: f.reader });
    }

    // Public view exposes attendance only, never private balances.
    const pub = publicEnterpriseSnapshot(f.enterpriseStore);
    expect(pub.activeWorkers[0]).toMatchObject({ residentId: worker.residentId, attendance: 'working' });
    expect('operatingBronze' in pub).toBe(false);

    // Jump clock forward by 100,000 ticks (offline downtime): stepEnterpriseWorld runs AT MOST ONE step!
    f.setClock(100_054n, shiftStart + 4n);
    stepEnterpriseWorld(f.enterpriseStore, { registry: f.registry, reader: f.reader });
    expect(loadEnterprise(f.enterpriseStore).contracts[0]!.currentShift?.workUnits).toBe(5);
    expect(loadEnterprise(f.enterpriseStore).contracts[0]!.currentShift?.accruedBronze).toBe(30);

    // Dismiss worker: settles exact 30b accrued to household wallet, releases 18b unearned reserve.
    const contractId = loadEnterprise(f.enterpriseStore).contracts[0]!.id;
    const dismiss = f.sendEnterprise('d1', 'dismiss_worker', { contractId });
    expect(dismiss.settlements).toHaveLength(1);
    expect(dismiss.settlements[0]!.paidBronze).toBe(30);
    expect(f.householdWallets.get(worker.householdId)).toBe(30);
    expect(loadEnterprise(f.enterpriseStore).operatingBronze).toBe(30);
    expect(loadEnterprise(f.enterpriseStore).reservedBronze).toBe(0);

    // Replay same dismiss request -> duplicate, ZERO extra credit to household wallet!
    const replay = applyEnterpriseWorldCommand(
      f.enterpriseStore,
      JSON.stringify({ requestId: 'd1', revision: dismiss.state.revision - 1, op: 'dismiss_worker', contractId }),
    );
    expect(replay.duplicate).toBe(true);
    expect(f.householdWallets.get(worker.householdId)).toBe(30);

    // Sleeping row skips stepping when no active workers remain.
    expect(f.enterpriseRow?.sleeping).toBe(true);
    f.setClock(100_100n, shiftStart + 50n);
    const skipped = stepEnterpriseWorld(f.enterpriseStore, { registry: f.registry, reader: f.reader });
    expect(skipped.stepped).toBe(false);
  });
});
