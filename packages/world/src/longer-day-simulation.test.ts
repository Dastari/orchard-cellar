import { describe, expect, it } from 'vitest';
import {
  AUTHORITY_HZ as hz,
  AUTHORITY_TICKS_PER_DAY as day,
  bootstrapContentRegistry,
  dayProgressAtClockTime,
  REAL_QUARTER_TICKS,
} from '@orchard/sim';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { initialWellbeing, settleNeeds, type Wellbeing } from '../../sim/src/living/needs.js';
import { routines } from '../../sim/src/living/intentions.js';
import { canBuyProvision } from './economy.js';
import {
  advanceEconomy,
  openInn,
  purchaseHouseholdDrink,
  purchaseHouseholdMeal,
  type InnState,
} from './inn-orders.js';
import { buyStaple, canBuyStaple } from './resident-provisions.js';
import { settleResidentShifts } from './resident-payroll.js';
import { residentRoster } from './residents.js';
import { evening } from './village-services.js';

const registry = bootstrapContentRegistry();
const roster = residentRoster(registry);
const homes = villageHousing(registry).assignments;
const town = 'willowharbour';

const householdOf = (role: string) =>
  homes.find((a) => a.runtimeId === String(roster.find((p) => p.role === role)!.id))!.household;

const totalBronze = (s: InnState) => {
  const e = s.economy!;
  return [
    ...s.fish.accounts,
    ...s.farm.ledger.accounts,
    ...e.merchant.accounts,
    ...e.households,
    ...(e.payroll?.employers ?? []),
  ].reduce((sum, a) => sum + a.bronze, 0);
};

interface RangeStat {
  min: number;
  max: number;
  end: number;
}

const initRange = (): RangeStat => ({ min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY, end: 0 });
const recordRange = (stat: RangeStat, value: number) => {
  if (value < stat.min) stat.min = value;
  if (value > stat.max) stat.max = value;
  stat.end = value;
};

describe('36-game-day accelerated simulation (46-minute day, World-D4)', () => {
  it('sustains all 16 residents for 36 slow days: 1 sleep, 3 meals, 3 pay tranches/day, balanced stores, exact 550b conservation', () => {
    const DAYS = 36;
    const BREAK_TICKS = Math.round(day / 48); // 30 game minutes
    const tranche1Tick = Math.round(dayProgressAtClockTime(11, 30) * day);
    const tranche2Tick = Math.round(dayProgressAtClockTime(16, 0) * day);
    const mealOpenTicks = [
      Math.round(dayProgressAtClockTime(7, 0) * day), // breakfast
      Math.round(dayProgressAtClockTime(11, 30) * day), // midday
      Math.round(dayProgressAtClockTime(16, 0) * day), // supper
    ] as const;
    const mealEatTicks = [
      Math.round(dayProgressAtClockTime(7, 45) * day), // breakfast dining
      Math.round(dayProgressAtClockTime(12, 30) * day), // midday dining
      Math.round(dayProgressAtClockTime(18, 30) * day), // supper dining
    ] as const;

    let state = openInn(registry);
    const farmerHousehold = householdOf('resident_farmer');
    const cookHousehold = householdOf('cook');
    const carrierHousehold = householdOf('resident_reader');
    const allHouseholds = homes.map((h) => h.household);

    // Track per-tranche payroll coins across the 36 days.
    const trancheCoins = [0, 0, 0];
    let windowsOpened = 0;
    let cookedFishMeals = 0;
    let pantryLunchMeals = 0;
    let stapleMeals = 0;
    let orchardTeaDrinks = 0;
    let stapleDrinks = 0;
    let farmJobsTotal = 0;
    let dayStartFarmJobs = 0;

    // Store & till tracking (sampled at end of each day d = 0..35).
    const stores = {
      landingFish: initRange(),
      merchantFish: initRange(),
      cookedFish: initRange(),
      pantryLunch: initRange(),
      stapleMeal: initRange(),
      stapleDrink: initRange(),
      teaCups: initRange(),
      apples: initRange(),
      pears: initRange(),
      carrotSeeds: initRange(),
      potatoSeeds: initRange(),
      innTill: initRange(),
      farmTill: initRange(),
      merchantTill: initRange(),
      householdCash: initRange(),
      employerWarrants: initRange(),
    };

    const prevPaidByRole = new Map<string, number>();
    const totalEarnedByDay: number[] = [];

    // Helper: sum cumulative earned across all households.
    const sumEarned = (s: InnState) => s.economy?.households.reduce((sum, h) => sum + h.earned, 0) ?? 0;

    // Step 36 full 46-minute game days (1,987,200 authority ticks = 27.6 real hours) at 1 Hz.
    for (let d = 0; d < DAYS; d++) {
      const earnedBeforeDay = sumEarned(state);
      let openedRound = 0;
      let eatRound = 0;

      for (let tod = 0; tod < day; tod += hz) {
        const tick = d * day + tod;

        // Open each of the three inn meal windows (breakfast 07:00, midday 11:30, supper 16:00).
        if (openedRound < 3 && tod >= mealOpenTicks[openedRound]!) {
          const prevSlot = state.service?.mealSlot;
          const prevDay = state.service?.serviceDay;
          state = evening(registry, state, tick, tick);
          if (state.service && (state.service.serviceDay !== prevDay || state.service.mealSlot !== prevSlot)) {
            windowsOpened++;
          }
          openedRound++;
        }

        // Active workers attending their scheduled posts (respecting breaks and Marlow's split shift).
        const workers = new Map<string, bigint>();
        for (const p of roster) {
          if (tod < p.start || tod >= p.end) continue;
          const pauseLen = p.role === 'marlow' && p.start === 0 ? day / 4 : BREAK_TICKS;
          if (tod >= p.pause && tod < p.pause + pauseLen) continue;
          workers.set(p.role, p.id);
        }

        const payrollSample = { calendar: BigInt(tick), workers };

        // Run village economy every 5 real seconds (100 ticks) when workers are present,
        // and settle payroll every 1 real second (20 ticks).
        if (tod % 100 === 0) {
          const cookOn = workers.has('cook');
          const farmOn = workers.has('resident_farmer');
          const finOn = workers.has('fisherman_fin');
          const carrierOn = workers.has('resident_reader');

          // Dispatch porter to whichever ledger (fish landing or farm pantry) has an active or offered delivery.
          let carrier: { household: string; site: 'landing' | 'farm' | 'kitchen' } | undefined;
          if (carrierOn) {
            const fishJob = state.fish.jobs[0];
            const farmJob = state.farm.ledger.jobs[0];
            if (fishJob?.phase === 'carrying' || farmJob?.phase === 'carrying') {
              carrier = { household: carrierHousehold, site: 'kitchen' };
            } else if (
              fishJob?.phase === 'offered' &&
              state.fish.bins[0]!.units >= fishJob.quantity &&
              state.fish.bins[1]!.units + fishJob.quantity <= state.fish.bins[1]!.capacity
            ) {
              carrier = { household: carrierHousehold, site: 'landing' };
            } else if (farmJob?.phase === 'offered') {
              const src = state.farm.ledger.bins.find((b) => b.id === farmJob.source);
              const dst = state.farm.ledger.bins.find((b) => b.id === farmJob.destination);
              if (src && dst && src.units >= farmJob.quantity && dst.units + farmJob.quantity <= dst.capacity) {
                carrier = { household: carrierHousehold, site: 'farm' };
              }
            }
          }

          const prevFarmJobs = state.economy?.shifts.farmJobs ?? 0;
          const prevFarmDay = state.economy?.shifts.farm ?? -1;

          state = advanceEconomy(registry, state, {
            town,
            tick,
            revision: state.revision,
            payroll: payrollSample,
            ...(cookOn ? { kitchen: cookHousehold } : {}),
            ...(farmOn ? { farm: { household: farmerHousehold, learned: true } } : {}),
            ...(finOn ? { reeling: true } : {}),
            ...(carrier ? { carrier } : {}),
          });

          const nextFarmJobs = state.economy?.shifts.farmJobs ?? 0;
          const nextFarmDay = state.economy?.shifts.farm ?? -1;
          if (nextFarmDay !== prevFarmDay) {
            if (nextFarmJobs > 0) farmJobsTotal += nextFarmJobs;
            dayStartFarmJobs = nextFarmJobs;
          } else if (nextFarmJobs > prevFarmJobs) {
            farmJobsTotal += nextFarmJobs - prevFarmJobs;
            dayStartFarmJobs = nextFarmJobs;
          }
        } else {
          settleResidentShifts(state, registry, payrollSample);
        }

        // Attribute newly paid payroll coins to their exact tranche (0 = 06:00-11:30, 1 = 11:30-16:00, 2 = 16:00-06:00).
        const trancheIndex = tod >= tranche2Tick ? 2 : tod >= tranche1Tick ? 1 : 0;
        for (const emp of state.economy?.payroll?.employers ?? []) {
          const paidToday = emp.credits.reduce((s, c) => s + c.paid, 0);
          const prev = prevPaidByRole.get(emp.role) ?? 0;
          const delta = paidToday >= prev ? paidToday - prev : paidToday;
          if (delta > 0) trancheCoins[trancheIndex]! += delta;
          prevPaidByRole.set(emp.role, paidToday);
        }

        // Residents eat during each of the 3 meal windows (breakfast, midday, supper) and take drinks.
        if (eatRound < 3 && tod >= mealEatTicks[eatRound]!) {
          const baseTick = tick + 1;
          let offset = 0;
          // Rotate order each meal so every household gets fair access to cooked fish & tea.
          const startIdx = (d * 3 + eatRound) % allHouseholds.length;
          for (let i = 0; i < allHouseholds.length; i++) {
            const hh = allHouseholds[(startIdx + i) % allHouseholds.length]!;
            // 1) Meal: prefer cooked fish -> pantry lunch -> turnip staple.
            let ate = false;
            const hhBronze = state.economy?.households.find((h) => h.id === hh)?.bronze ?? 0;
            const pantryUnits = state.farm.ledger.bins.find((b) => b.id === 'inn:pantry')?.units ?? 0;
            if (state.cooked > 0 && hhBronze >= 20 && canBuyProvision(state, registry, hh, 'meal')) {
              try {
                const res = purchaseHouseholdMeal(registry, state, {
                  town,
                  tick: baseTick + offset++,
                  revision: state.revision,
                  household: hh,
                  item: 'cooked_fish',
                  maxBronze: 40,
                });
                if (res.state !== state) {
                  state = res.state;
                  cookedFishMeals++;
                  ate = true;
                }
              } catch {
                // Scarcity price exceeded household wallet; fall through to pantry/staple.
              }
            }
            if (!ate && pantryUnits > 0 && hhBronze >= 20 && canBuyProvision(state, registry, hh, 'meal')) {
              try {
                const res = purchaseHouseholdMeal(registry, state, {
                  town,
                  tick: baseTick + offset++,
                  revision: state.revision,
                  household: hh,
                  item: 'pantry_lunch',
                  maxBronze: 40,
                });
                if (res.state !== state) {
                  state = res.state;
                  pantryLunchMeals++;
                  ate = true;
                }
              } catch {
                // Scarcity price exceeded household wallet; fall through to staple.
              }
            }
            if (!ate && canBuyStaple(state.economy, hh, 'meal')) {
              const bal = state.economy?.households.find((h) => h.id === hh)?.bronze ?? 0;
              const price = bal >= 7 ? 2 : 1;
              const res = buyStaple(state, hh, 'meal', baseTick + offset++, price);
              if (res?.consumed) stapleMeals++;
            }

            // 2) Drink: prefer orchard tea -> cistern water staple.
            if ((state.tea ?? 0) > 0 && canBuyProvision(state, registry, hh, 'drink')) {
              const res = purchaseHouseholdDrink(registry, state, {
                town,
                tick: baseTick + offset++,
                revision: state.revision,
                household: hh,
              });
              if (res.state !== state) {
                state = res.state;
                orchardTeaDrinks++;
              }
            } else if (canBuyStaple(state.economy, hh, 'drink')) {
              const bal = state.economy?.households.find((h) => h.id === hh)?.bronze ?? 0;
              const price = bal >= 7 ? 2 : 1;
              const res = buyStaple(state, hh, 'drink', baseTick + offset++, price);
              if (res?.consumed) stapleDrinks++;
            }
          }
          eatRound++;
        }
      }

      // Reset daily payroll credit tracker at day boundary.
      for (const key of prevPaidByRole.keys()) prevPaidByRole.set(key, 0);

      // End-of-day audit: exact bronze conservation & non-negative, bounded bins.
      expect(totalBronze(state)).toBe(550);
      const e = state.economy!;
      for (const ledger of [state.fish, state.farm.ledger, e.merchant]) {
        for (const bin of ledger.bins) {
          expect(bin.units).toBeGreaterThanOrEqual(0);
          expect(bin.units).toBeLessThanOrEqual(bin.capacity);
        }
      }
      totalEarnedByDay.push(sumEarned(state) - earnedBeforeDay);

      // Record end-of-day store & till levels.
      const binUnits = (bins: readonly { id: string; units: number }[], id: string) =>
        bins.find((b) => b.id === id)?.units ?? 0;
      recordRange(stores.landingFish, state.fish.bins[0]!.units);
      recordRange(stores.merchantFish, binUnits(e.merchant.bins, 'raw_fish'));
      recordRange(stores.cookedFish, state.cooked);
      recordRange(stores.pantryLunch, binUnits(state.farm.ledger.bins, 'inn:pantry'));
      recordRange(stores.stapleMeal, e.provisions?.meal ?? 0);
      recordRange(stores.stapleDrink, e.provisions?.drink ?? 0);
      recordRange(stores.teaCups, state.tea ?? 0);
      recordRange(stores.apples, state.teaSupply?.apple ?? 0);
      recordRange(stores.pears, state.teaSupply?.pear ?? 0);
      recordRange(stores.carrotSeeds, binUnits(e.merchant.bins, 'carrot_seeds'));
      recordRange(stores.potatoSeeds, binUnits(e.merchant.bins, 'potato_seeds'));
      recordRange(stores.innTill, state.fish.accounts[0]!.bronze);
      recordRange(stores.farmTill, state.farm.ledger.accounts.find((a) => a.id === 'farm')!.bronze);
      recordRange(stores.merchantTill, e.merchant.accounts[0]!.bronze);
      recordRange(stores.householdCash, e.households.reduce((sum, h) => sum + h.bronze, 0));
      recordRange(stores.employerWarrants, e.payroll!.employers.reduce((sum, emp) => sum + emp.bronze, 0));
    }

    // Separate per-tick resident wellbeing verification across 6 full days (2 seasons)
    // for all 3 schedule archetypes: 14h shopkeeper (carpenter), 10h worker (resident_orchard), split-shift (marlow).
    const archetypeRoles = ['carpenter', 'resident_orchard', 'marlow'] as const;
    const sleepStartTick = Math.round(dayProgressAtClockTime(22, 0) * day);
    const wellbeingStats = Object.fromEntries(
      archetypeRoles.map((role) => {
        const post = roster.find((p) => p.role === role)!;
        let wb: Wellbeing = initialWellbeing();
        let sleeps = 0;
        let meals = 0;
        let drinks = 0;
        let minEnergy = 1000;
        let minSatiety = 1000;
        let minHydration = 1000;
        let wasSleeping = false;
        const pauseLen = role === 'marlow' && post.start === 0 ? day / 4 : BREAK_TICKS;
        const NEED_DAYS = 6;
        for (let d = 0; d < NEED_DAYS; d++) {
          for (let tod = 0; tod < day; tod++) {
            const sleeping = tod >= sleepStartTick;
            if (sleeping && !wasSleeping) sleeps++;
            wasSleeping = sleeping;
            const working =
              !sleeping &&
              tod >= post.start &&
              tod < post.end &&
              !(tod >= post.pause && tod < post.pause + pauseLen);
            const recovery: Partial<Record<keyof Wellbeing['levels'], number>> = {};
            if (!sleeping && wb.levels.satiety <= 450) {
              recovery.satiety = routines.meal[1];
              meals++;
            }
            if (!sleeping && wb.levels.hydration <= 450) {
              recovery.hydration = routines.drink[1];
              drinks++;
            }
            if (!sleeping && wb.levels.toilet <= 200) recovery.toilet = routines.toilet[1];
            if (!sleeping && wb.levels.hygiene <= 400) recovery.hygiene = routines.wash[1];
            if (!sleeping && wb.levels.belonging <= 500) recovery.belonging = routines.visit[1];
            if (!sleeping && wb.levels.enjoyment <= 500) recovery.enjoyment = routines.read[1];
            wb = settleNeeds(
              wb,
              { sheltered: true, behindCounter: post.end - post.start >= Math.round((day * 13) / 24) },
              sleeping,
              working,
              recovery,
            );
            if (wb.levels.energy < minEnergy) minEnergy = wb.levels.energy;
            if (wb.levels.satiety < minSatiety) minSatiety = wb.levels.satiety;
            if (wb.levels.hydration < minHydration) minHydration = wb.levels.hydration;
          }
        }
        return [
          role,
          {
            sleepsPerDay: sleeps / NEED_DAYS,
            mealsPerDay: Number((meals / NEED_DAYS).toFixed(2)),
            drinksPerDay: Number((drinks / NEED_DAYS).toFixed(2)),
            minEnergy,
            minSatiety,
            minHydration,
            endMood: wb.mood,
          },
        ];
      }),
    );

    const totalMeals = cookedFishMeals + pantryLunchMeals + stapleMeals;
    const totalDrinks = orchardTeaDrinks + stapleDrinks;
    const totalWagesPaid = totalEarnedByDay.reduce((a, b) => a + b, 0);
    const totalTranchePayroll = trancheCoins[0]! + trancheCoins[1]! + trancheCoins[2]!;
    const realHours = (DAYS * day) / (hz * 3600);

    const summary = {
      days: DAYS,
      realHours: Number(realHours.toFixed(2)),
      windowsOpened,
      meals: {
        total: totalMeals,
        perResidentPerDay: Number((totalMeals / (DAYS * allHouseholds.length)).toFixed(2)),
        perRealHour: Number((totalMeals / realHours).toFixed(1)),
        cookedFish: cookedFishMeals,
        pantryLunch: pantryLunchMeals,
        staple: stapleMeals,
      },
      drinks: {
        total: totalDrinks,
        perResidentPerDay: Number((totalDrinks / (DAYS * allHouseholds.length)).toFixed(2)),
        orchardTea: orchardTeaDrinks,
        stapleWater: stapleDrinks,
      },
      payroll: {
        totalAllHouseholds: totalWagesPaid,
        avgPerDay: Number((totalWagesPaid / DAYS).toFixed(1)),
        salariedTranches: {
          morning_06_1130: trancheCoins[0],
          midday_1130_1600: trancheCoins[1],
          afternoon_1600_close: trancheCoins[2],
          total: totalTranchePayroll,
          avgPerPostPerDay: Number((totalTranchePayroll / (DAYS * 13)).toFixed(2)),
        },
        day36FundedPosts: state.economy!.payroll!.employers.filter((e) => e.funded).length,
      },
      farmJobsTotal,
      farmJobsPerDay: Number((farmJobsTotal / DAYS).toFixed(2)),
      lastDayFarmJobs: dayStartFarmJobs,
      stores,
      wellbeing: wellbeingStats,
    };

    // Emit structured report for PR numbers capture.
    console.log('LONGER_DAY_36D_SIMULATION:', JSON.stringify(summary, null, 2));

    // Core assertions:
    // 1. All 3 daily meal windows opened every single day (36 * 3 = 108).
    expect(windowsOpened).toBe(DAYS * 3);
    // 2. Every resident ate ~3 meals/day across all 36 days without starvation.
    expect(totalMeals / (DAYS * allHouseholds.length)).toBeGreaterThanOrEqual(2.9);
    // 3. All 3 pay tranches actively paid wages across the 36 days.
    expect(trancheCoins[0]).toBeGreaterThan(0);
    expect(trancheCoins[1]).toBeGreaterThan(0);
    expect(trancheCoins[2]).toBeGreaterThan(0);
    // 4. Every household earned wages and ate meals over 36 days.
    expect(state.economy!.households).toHaveLength(16);
    for (const h of state.economy!.households) {
      expect(h.earned, h.id).toBeGreaterThan(0);
      expect(h.meals, h.id).toBeGreaterThanOrEqual(DAYS * 2);
    }
    // 5. Village farm completed jobs and delivered pantry lunches from its opening endowment (same closed-loop economics as 0.107).
    expect(farmJobsTotal).toBeGreaterThanOrEqual(6);
    // 6. Stores stayed alive (never permanently ran dry nor overflowed).
    expect(stores.stapleMeal.min).toBeGreaterThan(0);
    expect(stores.stapleDrink.min).toBeGreaterThan(0);
    expect(cookedFishMeals).toBeGreaterThan(DAYS);
    expect(pantryLunchMeals).toBeGreaterThan(0);
    expect(orchardTeaDrinks).toBeGreaterThan(DAYS);
    // 7. Residents sleep exactly once per game day, eat multiple times per day, and keep healthy satiety/hydration.
    // 14-hour shopkeepers stay well above urgent energy every evening (behindCounter).
    for (const role of archetypeRoles) {
      expect(wellbeingStats[role]!.sleepsPerDay).toBe(1);
      expect(wellbeingStats[role]!.minSatiety).toBeGreaterThan(150);
      expect(wellbeingStats[role]!.minHydration).toBeGreaterThan(150);
    }
    expect(wellbeingStats.carpenter!.minEnergy).toBeGreaterThan(150);
    // 8. Real-time constant sanity: 36 slow days = 110.4 legacy 15-min days.
    expect((DAYS * day) / REAL_QUARTER_TICKS).toBeCloseTo(110.4, 5);
  });

  it('keeps 14-hour shopkeepers (07:00-21:00) above urgent energy every evening with full overnight recovery across 36 game days', () => {
    const DAYS = 36;
    const BREAK_TICKS = Math.round(day / 48); // 30 game minutes
    const sleepStartTick = Math.round(dayProgressAtClockTime(22, 0) * day);
    const shopkeeper = roster.find((p) => p.role === 'carpenter')!;
    expect(shopkeeper.end - shopkeeper.start).toBeGreaterThanOrEqual(Math.round((day * 13) / 24));

    let wb: Wellbeing = initialWellbeing();
    let sleeps = 0;
    let urgentEnergyTicks = 0;
    let day0MinEnergy = 1000;
    let steadyMinEnergy = 1000;
    const morningEnergies: number[] = [];
    const eveningEnergies: number[] = [];

    for (let d = 0; d < DAYS; d++) {
      let dayMinEnergy = 1000;
      let wasSleeping = false;
      for (let tod = 0; tod < day; tod++) {
        const sleeping = tod >= sleepStartTick;
        if (sleeping && !wasSleeping) {
          sleeps++;
          eveningEnergies.push(wb.levels.energy);
        }
        wasSleeping = sleeping;
        const working =
          !sleeping &&
          tod >= shopkeeper.start &&
          tod < shopkeeper.end &&
          !(tod >= shopkeeper.pause && tod < shopkeeper.pause + BREAK_TICKS);
        const recovery: Partial<Record<keyof Wellbeing['levels'], number>> = {};
        if (!sleeping && wb.levels.satiety <= 450) recovery.satiety = routines.meal[1];
        if (!sleeping && wb.levels.hydration <= 450) recovery.hydration = routines.drink[1];
        if (!sleeping && wb.levels.toilet <= 200) recovery.toilet = routines.toilet[1];
        if (!sleeping && wb.levels.hygiene <= 400) recovery.hygiene = routines.wash[1];
        if (!sleeping && wb.levels.belonging <= 500) recovery.belonging = routines.visit[1];
        if (!sleeping && wb.levels.enjoyment <= 500) recovery.enjoyment = routines.read[1];
        wb = settleNeeds(wb, { sheltered: true, behindCounter: true }, sleeping, working, recovery);
        if (wb.levels.energy < dayMinEnergy) dayMinEnergy = wb.levels.energy;
        if (wb.urgent.includes('energy')) urgentEnergyTicks++;
      }
      morningEnergies.push(wb.levels.energy);
      if (d === 0) day0MinEnergy = dayMinEnergy;
      else if (dayMinEnergy < steadyMinEnergy) steadyMinEnergy = dayMinEnergy;
    }

    console.log(
      'SHOPKEEPER_36D_ENERGY:',
      JSON.stringify({
        days: DAYS,
        sleeps,
        urgentEnergyTicks,
        day0MinEnergy,
        steadyMinEnergy,
        minEveningEnergyAfterDay0: Math.min(...eveningEnergies.slice(1)),
        minMorningEnergy: Math.min(...morningEnergies),
        endMood: wb.mood,
      }),
    );

    expect(sleeps).toBe(DAYS);
    expect(urgentEnergyTicks).toBe(0);
    expect(day0MinEnergy).toBeGreaterThan(150);
    expect(steadyMinEnergy).toBeGreaterThan(350);
    expect(Math.min(...morningEnergies)).toBe(1000);
    expect(wb.mood).toBeGreaterThanOrEqual(60);
  });
});
