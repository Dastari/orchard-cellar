import { describe, expect, it, vi } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, runtimeHearthInteriorForSpace, TILE_SIZE_FIXED, type SupportedContentDefinition } from '@orchard/sim';
import { decodeInnServiceNotice, discoverInnLayout } from '../../sim/src/living/inn-service.js';
import { activateEconomy, household } from './economy.js';
import { advanceEconomy, innAttendance, innBoard, openInn, runInn, type InnState } from './inn-orders.js';
import {
  advanceGuestDining,
  buildInnServiceProjection,
  cleanTable,
  explainMealProvenance,
  innServiceAttendance,
  leaveTable,
  openEveningServiceCommand,
  seatGuest,
  serveGuest,
  settleGuestPayment,
  stepNpcSupperService,
} from './inn-service.js';

const registry = bootstrapContentRegistry();
const town = 'willowharbour';
const pos = (spaceId: number, tileX: number, tileY: number) => ({
  spaceId,
  x: (tileX + 0.5) * TILE_SIZE_FIXED,
  y: (tileY + 0.5) * TILE_SIZE_FIXED,
});
const kitchenPos = pos(65520, 18, 13);
const tables = [...new Map(discoverInnLayout(runtimeHearthInteriorForSpace(registry, 65520)!, 6).seats
  .map((seat) => [seat.tableId, seat])).values()];
const table1Pos = pos(65520, tables[0]!.tableTileX, tables[0]!.tableTileY + 1);
const table2Pos = pos(65520, tables[1]!.tableTileX, tables[1]!.tableTileY + 1);
const landingPos = pos(0, 204, 400);
const restart = (s: InnState): InnState => JSON.parse(JSON.stringify(s));

function seedHouseholds(state: InnState, ids: string[], bronze = 100): InnState {
  const copy = restart(state);
  activateEconomy(copy);
  for (const id of ids) {
    const h = household(copy.economy!, id);
    h.bronze = bronze;
  }
  return copy;
}

function ledgerBronzeTotal(s: InnState) {
  const fish = s.fish.accounts.reduce((n, a) => n + a.bronze, 0);
  const farm = s.farm.ledger.accounts.reduce((n, a) => n + a.bronze, 0);
  const merchant = s.economy?.merchant.accounts.reduce((n, a) => n + a.bronze, 0) ?? 0;
  const households = s.economy?.households.reduce((n, h) => n + h.bronze, 0) ?? 0;
  return fish + farm + merchant + households;
}

describe('Willow Lantern six-supper service loop', () => {
  it('completes a full playable 6-supper evening from finite delivery receipts through eating, payment, and cleanup', () => {
    const openTick = 6000;
    let state = openInn(registry);
    state = seedHouseholds(state, ['wren', 'otto', 'pip', 'fern', 'bram'], 100);
    state.tea = 2;

    state = openEveningServiceCommand(registry, state, {
      town,
      revision: state.revision,
      tick: openTick,
      openingReady: 2,
      openingInbound: 1,
      openingInboundDelayTicks: 100,
    }).state;

    // Player delivers 3 raw fish from landing to kitchen before cooking cutoff.
    const debit = vi.fn();
    state = runInn(registry, state, state.revision, 'accept', {
      actor: 'alice',
      tick: 6010,
      at: innAttendance(registry, kitchenPos),
      learned: true,
      debit,
    }).state;
    state = runInn(registry, state, state.revision, 'dispatch', {
      actor: 'alice',
      tick: 6050,
      at: innAttendance(registry, landingPos),
      learned: true,
      debit,
    }).state;
    const delivered = runInn(registry, state, state.revision, 'receipt', {
      actor: 'alice',
      tick: 6150,
      at: innAttendance(registry, kitchenPos),
      learned: true,
      debit,
    });
    expect(delivered.pay).toBe(30);
    state = restart(delivered.state);

    // Wait for hearth to roast all 3 delivered fish (2400 ticks).
    state = runInn(registry, state, state.revision, 'check', {
      actor: 'alice',
      tick: 8550,
      at: innAttendance(registry, kitchenPos),
      learned: true,
      debit,
    }).state;
    expect(state.cooked).toBe(3);
    expect(state.service?.pantry.openingReady).toBe(3); // 2 ready + 1 settled inbound
    expect(state.service?.delivery).toMatchObject({
      status: 'on_time',
      source: 'player',
      deliveredQuantity: 3,
      cookedOnTime: 3,
      carryoverTomorrow: 0,
    });

    const bronzeBeforeDinner = ledgerBronzeTotal(state);
    const seats = state.service!.seats.map((s) => s.seatId);
    expect(seats).toHaveLength(6);

    // First 5 bookings: NPC guests run through seating, serving, eating, payment, departure, and cleanup.
    const npcIds = ['wren', 'otto', 'pip', 'fern', 'bram'];
    const npcLabels = [registry.npcs.get('npc:willow_resident_orchard')!.displayName, 'Otto', 'Pip', 'Fern', 'Bram'];
    let tick = 9000;
    for (let i = 0; i < 5; i++) {
      const seatId = seats[i]!;
      const householdId = npcIds[i]!;
      state = seatGuest(registry, state, {
        town,
        revision: state.revision,
        tick,
        seatId,
        guestKind: 'npc',
        guestId: householdId,
        guestLabel: npcLabels[i]!,
        atSeat: true,
      }).state;
      const served = serveGuest(registry, state, {
        town,
        revision: state.revision,
        tick: tick + 5,
        seatId,
        serverActor: 'resident/npc:willow_cook',
        serverLabel: 'Nell',
        atService: true,
        withTea: i === 0,
      });
      expect(served.dish).toBe('cooked_fish');
      state = served.state;
      state = advanceGuestDining(registry, state, {
        town,
        revision: state.revision,
        tick: tick + 65,
        seatId,
        guestId: householdId,
        atSeat: true,
        ticks: 60,
      }).state;
      state = settleGuestPayment(registry, state, {
        town,
        revision: state.revision,
        tick: tick + 70,
        seatId,
        payerKind: 'npc',
        payerId: householdId,
        atSeat: true,
      }).state;
      state = leaveTable(registry, state, {
        town,
        revision: state.revision,
        tick: tick + 75,
        seatId,
        guestId: householdId,
      }).state;
      expect(state.service!.seats[i]!.phase).toBe('dirty');
      state = cleanTable(registry, state, {
        town,
        revision: state.revision,
        tick: tick + 80,
        seatId,
        cleanerActor: 'resident/npc:willow_innkeeper',
        atTable: true,
      }).state;
      tick += 90;
    }

    // 6th booking: Player diner takes a seat, gets the last delivered fish supper, eats, pays once, leaves, and cleans up.
    const seat6 = seats[5]!;
    let playerWallet = 50;
    const playerDebitBronze = vi.fn((amount: number) => {
      if (playerWallet < amount) throw new Error('Insufficient player bronze');
      playerWallet -= amount;
    });
    state = runInn(registry, state, state.revision, `service/seat/${seat6}`, {
      actor: 'alice',
      tick,
      at: innAttendance(registry, table2Pos),
      learned: true,
      debit,
    }).state;
    state = runInn(registry, state, state.revision, `service/serve/${seat6}`, {
      actor: 'alice',
      tick: tick + 5,
      at: innAttendance(registry, kitchenPos),
      learned: true,
      debit,
    }).state;
    state = runInn(registry, state, state.revision, `service/eat/${seat6}/60`, {
      actor: 'alice',
      tick: tick + 65,
      at: innAttendance(registry, table2Pos),
      learned: true,
      debit,
    }).state;
    const paid = runInn(registry, state, state.revision, `service/pay/${seat6}`, {
      actor: 'alice',
      tick: tick + 70,
      at: innAttendance(registry, table2Pos),
      learned: true,
      debit,
      debitBronze: playerDebitBronze,
    });
    expect(playerDebitBronze).toHaveBeenCalledTimes(1);
    const charged = 'chargeBronze' in paid ? paid.chargeBronze : 0;
    expect(charged).toBeGreaterThan(0);
    expect(playerWallet).toBe(50 - charged);
    state = paid.state;

    state = runInn(registry, state, state.revision, `service/leave/${seat6}`, {
      actor: 'alice',
      tick: tick + 75,
      at: innAttendance(registry, table2Pos),
      learned: true,
      debit,
    }).state;
    const cleaned = runInn(registry, state, state.revision, `service/clean/${seat6}`, {
      actor: 'alice',
      tick: tick + 80,
      at: innAttendance(registry, table2Pos),
      learned: true,
      debit,
    });
    expect(cleaned.pay).toBe(2);
    state = cleaned.state;

    // Strict conservation: all 6 finite portions consumed, bronze reconciled to exact coin!
    expect(state.cooked).toBe(0);
    expect(state.service!.pantry.openingReady).toBe(0);
    expect(state.service!.pantry.servedReceipts).toHaveLength(6);
    expect(state.service!.seats.every((s) => s.phase === 'cleared')).toBe(true);
    expect(ledgerBronzeTotal(state)).toBe(bronzeBeforeDinner + charged - cleaned.pay);

    const lastReceipt = state.service!.pantry.servedReceipts.at(-1)!;
    expect(lastReceipt.provenance.sourceKind).toBe('fish_delivery');
    expect(explainMealProvenance(lastReceipt, 'alice')).toContain('hauled by you for 30 bronze');
    expect(explainMealProvenance(lastReceipt, 'bob')).toContain('hauled by a travelling porter for 30 bronze');
    expect(explainMealProvenance(lastReceipt, 'bob')).not.toContain('alice');
  });

  it('runs the entire 6-supper loop NPC-only without player intervention', () => {
    let state = openInn(registry);
    state = seedHouseholds(state, ['wren', 'otto', 'pip', 'fern', 'bram', 'tavi'], 100);
    state = openEveningServiceCommand(registry, state, {
      town,
      revision: state.revision,
      tick: 5500,
      openingReady: 2,
      openingInbound: 1,
      openingInboundDelayTicks: 50,
    }).state;

    // Resident porter (Wren) picks up at landing and delivers to kitchen via existing advanceEconomy haul.
    state = advanceEconomy(registry, state, {
      town,
      revision: state.revision,
      tick: 5600,
      carrier: { household: 'npc:willow_resident_orchard', site: 'landing' },
    });
    state = advanceEconomy(registry, state, {
      town,
      revision: state.revision,
      tick: 6000,
      carrier: { household: 'npc:willow_resident_orchard', site: 'kitchen' },
    });
    // Wait for cooking fire to finish 3 raw fish (2400 ticks).
    state = advanceEconomy(registry, state, {
      town,
      revision: state.revision,
      tick: 8500,
      kitchen: 'nell',
    });

    expect(state.cooked).toBe(3);
    expect(state.service?.delivery).toMatchObject({
      status: 'on_time',
      source: 'npc_only',
      carrierLabel: registry.npcs.get('npc:willow_resident_orchard')!.displayName,
      wageBronze: 30,
    });
    expect(
      state.economy?.households.find((h) => h.id === 'npc:willow_resident_orchard')?.bronze,
    ).toBe(30);

    const guests = state.service!.seats.map((s, i) => ({
      seatId: s.seatId,
      household: ['wren', 'otto', 'pip', 'fern', 'bram', 'tavi'][i]!,
      guestLabel: ['Wren', 'Otto', 'Pip', 'Fern', 'Bram', 'Tavi'][i]!,
      presentAtTable: true,
    }));

    // Step NPC service through seating -> serving -> eating (3×20 ticks) -> paying -> leaving -> cleanup.
    for (let step = 0; step < 9; step++) {
      state = stepNpcSupperService(registry, state, 9000 + step * 30, {
        staffAtKitchen: true,
        staffAtDining: true,
        guests,
        eatTicksPerStep: 20,
      }).state;
    }

    const proj = buildInnServiceProjection(state, null)!;
    expect(proj.counts.mealsServed).toBe(6);
    expect(proj.counts.cleared).toBe(6);
    expect(proj.delivery.source).toBe('npc_only');
    expect(proj.menu.headline).toContain('Resident Delivery');
    expect(proj.dialogue[0]?.line).toContain(registry.npcs.get('npc:willow_resident_orchard')!.displayName);
    expect(state.cooked).toBe(0);
    expect(state.service!.pantry.openingReady).toBe(0);
  });

  it('handles late deliveries with partial cooking, alternate menu, and strict carryover to tomorrow', () => {
    let state = openInn(registry);
    state = seedHouseholds(state, ['wren', 'otto'], 100);
    // Stock 2 farm pantry lunches as finite alternate menu.
    state.farm.ledger.bins.find((b) => b.id === 'inn:pantry')!.units = 2;

    state = openEveningServiceCommand(registry, state, {
      town,
      revision: state.revision,
      tick: 6000,
      openingReady: 0,
      openingInbound: 0,
    }).state;
    const window = state.service!.window;

    // Deliver 3 raw fish with only 1,000 ticks left before serviceEndTick (800 ticks/fish => 1 cooks, 2 carry over!).
    const lateTick = window.serviceEndTick - 1000;
    const debit = vi.fn();
    state = runInn(registry, state, state.revision, 'accept', {
      actor: 'alice',
      tick: 6010,
      at: innAttendance(registry, kitchenPos),
      learned: true,
      debit,
    }).state;
    state = runInn(registry, state, state.revision, 'dispatch', {
      actor: 'alice',
      tick: 6050,
      at: innAttendance(registry, landingPos),
      learned: true,
      debit,
    }).state;
    state = runInn(registry, state, state.revision, 'receipt', {
      actor: 'alice',
      tick: lateTick,
      at: innAttendance(registry, kitchenPos),
      learned: true,
      debit,
    }).state;

    // Strict fish conservation: 1 stays on tonight's fire, 2 move to tomorrow's carryover!
    expect(state.fish.bins[1]!.units).toBe(1);
    expect(state.service!.delivery).toMatchObject({
      status: 'late',
      deliveredQuantity: 3,
      cookedOnTime: 1,
      carryoverTomorrow: 2,
    });

    // Advance 800 ticks -> the single on-time fish finishes cooking; carryover stays untouched tonight.
    state = runInn(registry, state, state.revision, 'check', {
      actor: 'alice',
      tick: lateTick + 800,
      at: innAttendance(registry, kitchenPos),
      learned: true,
      debit,
    }).state;
    expect(state.cooked).toBe(1);
    expect(state.fireStart).toBeNull();

    const proj = buildInnServiceProjection(state, 'bob')!;
    expect(proj.menu.status).toBe('partial_alternate');
    expect(proj.menu.carryoverNote).toContain('2 raw fish held as tomorrow');
    expect(proj.dialogue[0]?.line).toContain('holding 2 on agreed terms');

    // Guest 1 gets the 1 cooked fish; Guest 2 automatically substitutes Farm Pantry Lunch!
    const [seat1, seat2] = state.service!.seats.map((s) => s.seatId);
    state = seatGuest(registry, state, {
      town,
      revision: state.revision,
      tick: lateTick + 810,
      seatId: seat1!,
      guestKind: 'npc',
      guestId: 'wren',
      atSeat: true,
    }).state;
    const firstMeal = serveGuest(registry, state, {
      town,
      revision: state.revision,
      tick: lateTick + 815,
      seatId: seat1!,
      serverActor: 'resident/npc:willow_cook',
      atService: true,
    });
    expect(firstMeal.dish).toBe('cooked_fish');
    state = firstMeal.state;

    state = seatGuest(registry, state, {
      town,
      revision: state.revision,
      tick: lateTick + 820,
      seatId: seat2!,
      guestKind: 'npc',
      guestId: 'otto',
      atSeat: true,
    }).state;
    const secondMeal = serveGuest(registry, state, {
      town,
      revision: state.revision,
      tick: lateTick + 825,
      seatId: seat2!,
      serverActor: 'resident/npc:willow_cook',
      atService: true,
    });
    expect(secondMeal.dish).toBe('pantry_lunch');
    state = secondMeal.state;

    // Opening tomorrow's evening service carries forward those exact 2 fish!
    const tomorrow = openEveningServiceCommand(registry, state, {
      town,
      revision: state.revision,
      tick: AUTHORITY_TICKS_PER_DAY + 6000,
      openingReady: 0,
      openingInbound: 0,
    }).state;
    expect(tomorrow.service!.pantry.carryoverFromYesterday).toBe(2);
    expect(buildInnServiceProjection(tomorrow, 'bob')!.pantry.fishReady).toBe(2);
  });

  it('handles missed deliveries with alternate fallback, empty-pantry turn-away, and worried mood', () => {
    let state = openInn(registry);
    state = seedHouseholds(state, ['wren', 'otto'], 50);
    state.economy!.provisions = { meal: 1, drink: 1, harvest: 99999, draw: 99999, sold: 0 };
    // Block the landing road.
    state.fish.bins[0]!.blocked = true;

    state = openEveningServiceCommand(registry, state, {
      town,
      revision: state.revision,
      tick: 6000,
      openingReady: 0,
      openingInbound: 0,
    }).state;

    expect(state.service!.delivery.status).toBe('missed');
    expect(state.service!.delivery.reason).toBe('road closed');

    const [seat1, seat2] = state.service!.seats.map((s) => s.seatId);
    // Guest 1 gets the 1 finite turnip staple bowl.
    state = seatGuest(registry, state, {
      town,
      revision: state.revision,
      tick: 9000,
      seatId: seat1!,
      guestKind: 'npc',
      guestId: 'wren',
      atSeat: true,
    }).state;
    const staple = serveGuest(registry, state, {
      town,
      revision: state.revision,
      tick: 9005,
      seatId: seat1!,
      serverActor: 'resident/npc:willow_cook',
      atService: true,
    });
    expect(staple.dish).toBe('turnip_staple');
    expect(staple.priceBronze).toBe(1);
    state = staple.state;

    // Guest 2 arrives after finite pantry is completely empty -> serve throws, guest leaves turned away!
    state = seatGuest(registry, state, {
      town,
      revision: state.revision,
      tick: 9010,
      seatId: seat2!,
      guestKind: 'npc',
      guestId: 'otto',
      atSeat: true,
    }).state;
    expect(() =>
      serveGuest(registry, state, {
        town,
        revision: state.revision,
        tick: 9015,
        seatId: seat2!,
        serverActor: 'resident/npc:willow_cook',
        atService: true,
      }),
    ).toThrow('Pantry empty');

    const turned = leaveTable(registry, state, {
      town,
      revision: state.revision,
      tick: 9020,
      seatId: seat2!,
      guestId: 'otto',
    });
    expect(turned.phase).toBe('turned_away');
    state = turned.state;

    const proj = buildInnServiceProjection(state, 'bob')!;
    expect(proj.menu.status).toBe('shortfall');
    expect(proj.nellMood).toBe('worried');
    expect(proj.dialogue[0]?.line).toContain('road closed');
    expect(proj.dialogue[0]?.line).toContain('turn 1 guest away');
  });

  it('prevents contention races, double payment, stale revisions, and survives JSON restart idempotently', () => {
    let state = openInn(registry);
    state = openEveningServiceCommand(registry, state, {
      town,
      revision: state.revision,
      tick: 6000,
      openingReady: 2,
      openingInbound: 0,
    }).state;

    const seatId = state.service!.seats[0]!.seatId;
    const sharedRevision = state.revision;

    // Contention: Alice and Bob race for seat 1 at the same revision.
    state = seatGuest(registry, state, {
      town,
      revision: sharedRevision,
      tick: 6010,
      seatId,
      guestKind: 'player',
      guestId: 'alice',
      atSeat: true,
      requestId: 'req-seat-alice',
    }).state;
    expect(() =>
      seatGuest(registry, state, {
        town,
        revision: sharedRevision,
        tick: 6010,
        seatId,
        guestKind: 'player',
        guestId: 'bob',
        atSeat: true,
      }),
    ).toThrow('Order changed');
    expect(() =>
      seatGuest(registry, state, {
        town,
        revision: state.revision,
        tick: 6011,
        seatId,
        guestKind: 'player',
        guestId: 'bob',
        atSeat: true,
      }),
    ).toThrow('not available');

    // Out-of-reach attendance check rejects serving from outside the inn.
    const outsideAt = innServiceAttendance(registry, landingPos, state.service);
    expect(outsideAt(`seat:${seatId}`)).toBe(false);
    expect(innServiceAttendance(registry, table1Pos, state.service)(`seat:${seatId}`)).toBe(true);

    // Serve once with idempotent requestId, then replay exact request -> no double pantry debit!
    const served1 = serveGuest(registry, state, {
      town,
      revision: state.revision,
      tick: 6020,
      seatId,
      serverActor: 'resident/npc:willow_cook',
      atService: true,
      requestId: 'req-serve-1',
    });
    state = restart(served1.state);
    expect(state.service!.pantry.openingReady).toBe(1);

    const replayedServe = serveGuest(registry, state, {
      town,
      revision: sharedRevision, // even with old revision, matching requestId is idempotent!
      tick: 6021,
      seatId,
      serverActor: 'resident/npc:willow_cook',
      atService: true,
      requestId: 'req-serve-1',
    });
    expect(replayedServe.state).toBe(state);
    expect(state.service!.pantry.openingReady).toBe(1);

    // Reusing requestId with a different payload throws!
    expect(() =>
      serveGuest(registry, state, {
        town,
        revision: state.revision,
        tick: 6022,
        seatId: state.service!.seats[1]!.seatId,
        serverActor: 'resident/npc:willow_cook',
        atService: true,
        requestId: 'req-serve-1',
      }),
    ).toThrow('request ID reused');

    // Eating progress persists across JSON restart; cannot pay before finishing meal!
    state = advanceGuestDining(registry, state, {
      town,
      revision: state.revision,
      tick: 6050,
      seatId,
      guestId: 'alice',
      atSeat: true,
      ticks: 30,
    }).state;
    state = restart(state);
    expect(() =>
      settleGuestPayment(registry, state, {
        town,
        revision: state.revision,
        tick: 6055,
        seatId,
        payerKind: 'player',
        payerId: 'alice',
        atSeat: true,
      }),
    ).toThrow('Finish eating');

    state = advanceGuestDining(registry, state, {
      town,
      revision: state.revision,
      tick: 6080,
      seatId,
      guestId: 'alice',
      atSeat: true,
      ticks: 30,
    }).state;

    // Failed atomic wallet debit must not mutate inn ledger or mark paid!
    const innBronzeBefore = state.fish.accounts[0]!.bronze;
    expect(() =>
      settleGuestPayment(registry, state, {
        town,
        revision: state.revision,
        tick: 6085,
        seatId,
        payerKind: 'player',
        payerId: 'alice',
        atSeat: true,
        debitPlayerBronze: () => {
          throw new Error('wallet_insufficient');
        },
      }),
    ).toThrow('wallet_insufficient');
    expect(state.fish.accounts[0]!.bronze).toBe(innBronzeBefore);
    expect(state.service!.pantry.settledPaymentIds).toHaveLength(0);

    // Settle payment once; replay idempotent requestId -> zero extra charge; second new payment throws!
    const debitBronze = vi.fn();
    const paid = settleGuestPayment(registry, state, {
      town,
      revision: state.revision,
      tick: 6090,
      seatId,
      payerKind: 'player',
      payerId: 'alice',
      atSeat: true,
      debitPlayerBronze: debitBronze,
      requestId: 'req-pay-1',
    });
    expect(debitBronze).toHaveBeenCalledTimes(1);
    expect(paid.chargeBronze).toBeGreaterThan(0);
    state = restart(paid.state);
    expect(state.fish.accounts[0]!.bronze).toBe(innBronzeBefore + paid.chargeBronze);

    const replayPay = settleGuestPayment(registry, state, {
      town,
      revision: state.revision - 1,
      tick: 6091,
      seatId,
      payerKind: 'player',
      payerId: 'alice',
      atSeat: true,
      debitPlayerBronze: debitBronze,
      requestId: 'req-pay-1',
    });
    expect(replayPay.chargeBronze).toBe(0);
    expect(debitBronze).toHaveBeenCalledTimes(1);
    expect(state.fish.accounts[0]!.bronze).toBe(innBronzeBefore + paid.chargeBronze);

    expect(() =>
      settleGuestPayment(registry, state, {
        town,
        revision: state.revision,
        tick: 6092,
        seatId,
        payerKind: 'player',
        payerId: 'alice',
        atSeat: true,
        requestId: 'req-pay-2',
      }),
    ).toThrow('Finish eating');

    // Privacy check on innBoard notice encoding.
    const boardForBob = innBoard(state, 'bob');
    expect(boardForBob).not.toContain('alice');
    const decoded = decodeInnServiceNotice(boardForBob, state.revision);
    expect(decoded?.counts.paid).toBe(1);
    expect(decoded?.seats[0]?.guestLabel).toBe('Guest');

    // The board names people as the content calls them today.
    expect(innBoard(state, 'bob', true, registry.definitions)).toContain(`${registry.npcs.get('npc:willow_cook')!.displayName}’s supper · 30 bronze`);
    const cook = { ...registry.definitions.get('npc:willow_cook')!, displayName: 'Somebody' } as SupportedContentDefinition;
    const renamed = innBoard(state, 'bob', true, new Map([...registry.definitions, [cook.id, cook]]));
    expect(renamed).toContain('Somebody’s supper · 30 bronze');
    // A meal that was served keeps who served it, as it was written down then.
    expect(renamed.replaceAll(/served by (?:Nell|Thamsine)/gu, '')).not.toMatch(new RegExp(`Nell|${registry.npcs.get('npc:willow_cook')!.displayName}`, 'u'));
    expect(decodeInnServiceNotice(renamed, state.revision)?.dialogue.map((line) => line.speakerName).slice(0, 2)).toEqual(['Somebody', registry.npcs.get('npc:willow_innkeeper')!.displayName]);
  });
});
