import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { runtimeHearthInteriorForSpace, type HearthInterior } from '../hearth-interiors.js';
import {
  createInnService,
  decodeInnServiceNotice,
  discoverInnLayout,
  encodeInnServiceNotice,
  explainMealProvenance,
  projectInnMenu,
  projectInnService,
  type InnMealReceipt,
  type InnPantryStockSnapshot,
} from './inn-service.js';
import { contractMarker } from './shortage-contracts.js';

const registry = bootstrapContentRegistry();
const willowInn = runtimeHearthInteriorForSpace(registry, 65520)!;

function baseStock(overrides: Partial<InnPantryStockSnapshot> = {}): InnPantryStockSnapshot {
  return {
    cookedFish: 0,
    rawFishAtKitchen: 0,
    rawFishAtLanding: 3,
    fireLit: false,
    pantryLunch: 2,
    stapleMeal: 4,
    orchardTea: 3,
    innBronze: 500,
    ...overrides,
  };
}

describe('sim living inn-service', () => {
  it('discovers 6 seats across the nearest dining tables of The Willow Lantern and works on any interior', () => {
    const layout = discoverInnLayout(willowInn, 6);
    expect(layout.seats).toHaveLength(6);
    expect(new Set(layout.seats.map((s) => s.tableId))).toEqual(
      new Set(['furniture_rustic_dining_table:11:26', 'furniture_rustic_dining_table:21:23']),
    );
    expect(layout.kitchenPass).toEqual({ tileX: 18, tileY: 14 });
    expect(layout.hearth).toEqual({ tileX: 19, tileY: 19 });
    expect(layout.counter).toEqual({ tileX: 13, tileY: 21 });

    // Every guest sits on a chair or stool that is really there.
    const chairs = new Set(willowInn.furniture.filter((f) => /_(chair|stool)$/.test(f.kind)).map((f) => `${f.tileX},${f.tileY}`));
    for (const seat of layout.seats) expect(chairs.has(`${seat.seatTileX},${seat.seatTileY}`), seat.seatId).toBe(true);

    const synthetic: HearthInterior = {
      kind: 'inn',
      spaceId: 77001,
      name: 'Cinderwake Rest',
      sizeTiles: 24,
      rooms: [[2, 2, 20, 20]],
      furniture: [
        {
          id: 'furniture_townhouse_dining_table:10:12',
          kind: 'furniture_townhouse_dining_table',
          definitionId: 'object:furniture_townhouse_dining_table',
          tileX: 10,
          tileY: 12,
          halfWidth: 24,
          depth: 16,
        },
      ],
      arrival: { tileX: 10, tileY: 18 },
      exit: { tileX: 10, tileY: 19 },
      service: { tileX: 6, tileY: 5 },
      approach: { tileX: 6, tileY: 7 },
    };
    const alt = discoverInnLayout(synthetic, 4);
    expect(alt.seats).toHaveLength(4);
    expect(alt.seats.every((s) => s.tableId === 'furniture_townhouse_dining_table:10:12')).toBe(true);
    expect(alt.hearth).toBeNull();
  });

  it('reflects late, missed, and NPC-only deliveries in menu status, dialogue, and Nell mood', () => {
    const npcRun = createInnService({ town: 'willowharbour', interior: willowInn, tick: 6000 });
    npcRun.delivery = {
      status: 'on_time',
      source: 'npc_only',
      carrierActor: 'resident/npc:willow_resident_orchard',
      carrierLabel: 'Wren',
      receiptId: 'willowharbour/supper/0/1/6536',
      jobId: 'supper/0',
      wageBronze: 30,
      deliveredTick: 6536,
      deliveredQuantity: 3,
      cookedOnTime: 3,
      carryoverTomorrow: 0,
      shortfallUnits: 0,
      reason: null,
    };
    const npcProj = projectInnService(npcRun, baseStock({ cookedFish: 3 }), 5, 'alice');
    expect(npcProj.menu.status).toBe('full_fish');
    expect(npcProj.menu.headline).toContain('Resident Delivery');
    expect(npcProj.dialogue[0]?.line).toContain('Wren');
    expect(npcProj.nellMood).toBe('content');

    const lateRun = createInnService({ town: 'willowharbour', interior: willowInn, tick: 6000 });
    lateRun.pantry.openingReady = 1;
    lateRun.pantry.openingInbound = 0;
    lateRun.delivery = {
      status: 'late',
      source: 'player',
      carrierActor: 'porter/secretAlice',
      carrierLabel: 'a porter',
      receiptId: 'willowharbour/supper/1/1/9500',
      jobId: 'supper/1',
      wageBronze: 30,
      deliveredTick: 9500,
      deliveredQuantity: 3,
      cookedOnTime: 1,
      carryoverTomorrow: 2,
      shortfallUnits: 2,
      reason: 'arrived after hearth cutoff',
    };
    const lateMenu = projectInnMenu(lateRun, baseStock({ cookedFish: 1, pantryLunch: 3 }), 'bob');
    expect(lateMenu.status).toBe('partial_alternate');
    expect(lateMenu.carryoverNote).toContain('2 raw fish held as tomorrow');
    expect(lateMenu.dishes.find((d) => d.dish === 'pantry_lunch')?.status).toBe('substituted');
    expect(lateMenu.consequence).not.toContain('secretAlice');

    const missedRun = createInnService({ town: 'willowharbour', interior: willowInn, tick: 6000 });
    missedRun.pantry.openingReady = 0;
    missedRun.pantry.openingInbound = 0;
    missedRun.delivery.status = 'missed';
    missedRun.delivery.reason = 'road closed';
    missedRun.seats[0]!.phase = 'turned_away';
    missedRun.seats[0]!.turnedAwayReason = 'delivery_missed';
    const missedProj = projectInnService(
      missedRun,
      baseStock({ cookedFish: 0, pantryLunch: 0, stapleMeal: 0 }),
      9,
      'bob',
    );
    expect(missedProj.menu.status).toBe('shortfall');
    expect(missedProj.nellMood).toBe('worried');
    expect(missedProj.dialogue[0]?.line).toContain('road closed');
    expect(missedProj.dialogue[0]?.line).toContain('turn 1 guest away');
  });

  it('anonymizes player identities for other viewers and round-trips notice encoding alongside contractMarker', () => {
    const service = createInnService({ town: 'willowharbour', interior: willowInn, tick: 6000 });
    service.seats[0]!.phase = 'paid';
    service.seats[0]!.guestKind = 'player';
    service.seats[0]!.guestId = 'secretAliceHex';
    service.seats[0]!.guestLabel = 'secretAliceHex';
    const receipt: InnMealReceipt = {
      receiptId: 'pay/0/table-1-seat-1',
      seatId: 'table-1-seat-1',
      serviceDay: 0,
      dish: 'cooked_fish',
      drink: 'orchard_tea',
      priceBronze: 16,
      drinkBronze: 4,
      totalBronze: 20,
      payerKind: 'player',
      payerId: 'secretAliceHex',
      payerLabel: 'secretAliceHex',
      paidTick: 7200,
      clearedTick: null,
      provenance: {
        dish: 'cooked_fish',
        sourceKind: 'fish_delivery',
        sourceReceiptId: 'willowharbour/supper/0/1/6536',
        carrierActor: 'porter/secretAliceHex',
        carrierLabel: 'secretAliceHex',
        carrierWageBronze: 30,
        cookedTick: 8936,
        servedTick: 9000,
        serverActor: 'porter/secretAliceHex',
        serverLabel: 'secretAliceHex',
      },
    };
    service.pantry.servedReceipts.push(receipt);

    const forBob = projectInnService(service, baseStock({ cookedFish: 2 }), 11, 'bobHex');
    const serialized = JSON.stringify(forBob);
    expect(serialized).not.toContain('secretAliceHex');
    expect(forBob.seats[0]?.guestLabel).toBe('Guest');
    expect(forBob.seats[0]?.isViewer).toBe(false);

    const forAlice = projectInnService(service, baseStock({ cookedFish: 2 }), 11, 'secretAliceHex');
    expect(forAlice.seats[0]?.guestLabel).toBe('You');
    expect(forAlice.seats[0]?.isViewer).toBe(true);
    expect(explainMealProvenance(receipt, 'secretAliceHex')).toContain('hauled by you');
    expect(explainMealProvenance(receipt, 'bobHex')).toContain('hauled by a travelling porter');

    const combinedNotice =
      'Nell’s supper · 30 bronze' +
      encodeInnServiceNotice(forBob) +
      contractMarker +
      JSON.stringify({ offers: [], reputation: 0 });
    expect(decodeInnServiceNotice(combinedNotice, 11)?.revision).toBe(11);
    expect(decodeInnServiceNotice(combinedNotice, 10)).toBeNull();
  });
});
