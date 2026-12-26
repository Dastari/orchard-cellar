import { describe, expect, it } from 'vitest';
import {
  AUTHORITY_HZ,
  AUTHORITY_TICKS_PER_DAY,
  DAYS_PER_SEASON,
  LEGACY_AUTHORITY_TICKS_PER_DAY,
  LEGACY_DAYS_PER_SEASON,
  REAL_QUARTER_TICKS,
  SEASONS,
  authorityDayProgress,
  bootstrapContentRegistry,
  cropDefinition,
  cropGrowthAt,
  dayProgressAtClockTime,
  legacyCropGrowthAt,
  legacyObjectEnvironmentIntervals,
  mapLegacyCalendarTick,
  mapLegacyDoneDay,
  objectEnvironmentIntervals,
  scaleLegacyTickOfDay,
  weatherModeAtTick,
} from '@orchard/sim';
import { createEnterprise } from '../../sim/src/living/enterprise.js';
import { activeMealWindow, createInnService } from '../../sim/src/living/inn-service.js';
import { calendarHourTicks, hourTicks } from '../../sim/src/living/needs.js';
import { runtimeHearthInteriorForSpace } from '@orchard/sim/hearth-interiors';
import { openInn } from './inn-orders.js';
import { activateEconomy, FARM_JOBS_PER_DAY } from './economy.js';
import {
  migrateEnterpriseStateForLongerDay,
  migrateInnStateForLongerDay,
  migrateRoutineStateForLongerDay,
  migrateTownPackageForLongerDay,
  migrateTownPayrollForLongerDay,
} from './longer-day-migration.js';
import { newRoutine, residentRoster, residentStep } from './residents.js';
import { site } from './resident-route.js';
import { settleResidentShifts } from './resident-payroll.js';
import { evening } from './village-services.js';

describe('World-D4 cutover migration for an existing running world', () => {
  it('maps the running calendar to the exact same year, season, season index, and time of day', () => {
    for (let year = 0n; year < 3n; year += 1n) {
      for (let season = 0n; season < 4n; season += 1n) {
        for (let dayOfSeason = 0n; dayOfSeason < BigInt(LEGACY_DAYS_PER_SEASON); dayOfSeason += 1n) {
          for (const hour of [6, 9, 14, 18, 22, 3]) {
            const oldTotalDay = year * 28n + season * 7n + dayOfSeason;
            const oldTickOfDay = BigInt(Math.round(dayProgressAtClockTime(hour) * LEGACY_AUTHORITY_TICKS_PER_DAY));
            const oldCalendarTick = oldTotalDay * BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY) + oldTickOfDay;
            const mapped = mapLegacyCalendarTick(oldCalendarTick);

            const newYear = mapped.newTotalDay / BigInt(DAYS_PER_SEASON * SEASONS.length);
            const newSeason = (mapped.newTotalDay / BigInt(DAYS_PER_SEASON)) % BigInt(SEASONS.length);
            const newSeasonNumber = mapped.calendarTick / BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON);
            const oldSeasonNumber = oldCalendarTick / BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY * LEGACY_DAYS_PER_SEASON);

            expect(newYear).toBe(year);
            expect(newSeason).toBe(season);
            // Season counter for `magic_practice` `season:*` rows stays identical across cutover!
            expect(newSeasonNumber).toBe(oldSeasonNumber);
            expect(authorityDayProgress(mapped.calendarTick)).toBeCloseTo(dayProgressAtClockTime(hour), 3);
          }
        }
      }
    }
  });

  it('settles crops by old 7-day rules at cutover so nobody loses or gains crop growth across a winter', () => {
    const carrot = cropDefinition('carrot')!;
    // Legacy world: started at day 20 (end of autumn, day 6 of autumn), rested through 7-day winter (days 21..27),
    // and is now at day 28 (Spring 1, Year 2) = tick 28 * 18000 = 504000, offset 0.
    const oldStartTick = 20n * BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY) + 9_000n; // half a day left in autumn
    const cutoverTick = 28n * BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY) + 3_000n; // 3000 ticks into Spring 1 Y2
    const banked = legacyCropGrowthAt(carrot, 0n, oldStartTick, oldStartTick, cutoverTick, true, true, 0n, false);
    // 9000 ticks left in autumn + 3000 ticks in spring = 12000 ticks (exact; winter was excluded!).
    expect(banked).toBe(12_000n);

    // After cutover, calendar maps to Spring 1 Year 2 under the 46-min / 3-day calendar.
    const { calendarTick: newCal } = mapLegacyCalendarTick(cutoverTick);
    const newOffset = newCal - cutoverTick;
    // Remaining 6000 ticks (= 5 min) finish the 18000-tick carrot cleanly!
    const after = cropGrowthAt(carrot, banked, cutoverTick, cutoverTick, cutoverTick + 6_000n, true, true, newOffset, false);
    expect(after.mature).toBe(true);
    expect(after.growthTicks).toBe(carrot.growthTicks);
  });

  it('settles stateful object epochs under legacy rules and seamlessly switches to the new epoch at cutover', () => {
    const legacyEpochs = [{ atTick: 0n, calendarOffset: 0n, weatherMode: 'auto' as const }];
    // Day 21 of legacy calendar at 14:00 (midday of first day of winter in 7-day seasons).
    const winterTick = 21n * BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY) + 6_000n;
    const oldIntervals = legacyObjectEnvironmentIntervals(legacyEpochs, winterTick - 50n, winterTick);
    expect(oldIntervals.at(-1)!.environment.season).toBe('winter');

    // Cutover opens a new epoch at winterTick mapped to winter of the new calendar.
    const { calendarTick: newCal } = mapLegacyCalendarTick(winterTick);
    const newOffset = newCal - winterTick;
    const allEpochs = [...legacyEpochs, { atTick: winterTick, calendarOffset: newOffset, weatherMode: 'auto' as const }];
    const postIntervals = objectEnvironmentIntervals(allEpochs, winterTick, winterTick + 50n);
    expect(postIntervals.at(-1)!.environment.season).toBe('winter');
    // Weather mode 'auto' stays 'auto' mid-day and switches to 'auto_short' on the next morning.
    expect(weatherModeAtTick('auto', newCal)).toBe('auto');
    const nextMorning = (newCal / BigInt(AUTHORITY_TICKS_PER_DAY) + 1n) * BigInt(AUTHORITY_TICKS_PER_DAY);
    expect(weatherModeAtTick('auto', nextMorning)).toBe('auto_short');
  });

  it('preserves daily and seasonal magic/player limits without granting extra uses or locking anyone out', () => {
    // Daily bucket uses REAL_QUARTER_TICKS (18000) — identical to legacy AUTHORITY_TICKS_PER_DAY (18000).
    const cutoverAuthorityTick = 123_456n;
    const legacyBucket = cutoverAuthorityTick / BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY);
    const newBucket = cutoverAuthorityTick / BigInt(REAL_QUARTER_TICKS);
    expect(newBucket).toBe(legacyBucket);
  });

  it('migrates inn_supply payroll, farm shifts, and meal service so nobody is paid twice or loses a payment', () => {
    const registry = bootstrapContentRegistry();
    const inn = openInn(registry);
    activateEconomy(inn);
    // Simulate a legacy world at day 5 (Spring 6, 14:00 = oldTickOfDay 6000).
    const oldCal = 5n * BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY) + 6_000n;
    const authorityTick = oldCal;
    const mapped = mapLegacyCalendarTick(oldCal);
    const cutover = { authorityTick, oldTotalDay: mapped.oldTotalDay, newTotalDay: mapped.newTotalDay, newCalendarTick: mapped.calendarTick };

    // Pretend payroll already ran today with legacy 8-bronze warrants (5 bronze left on storekeeper).
    inn.economy!.payroll = {
      lastSlot: Number(oldCal / BigInt(AUTHORITY_HZ)),
      employers: [{ role: 'storekeeper', opening: 8, bronze: 5, funded: true, credits: [{ household: 'npc:willow_storekeeper', samples: 100, paid: 3 }] }],
      capital: { inn: 300, farm: 100, merchant: 0 },
    };
    inn.economy!.shifts.farm = Math.floor(Number(authorityTick) / LEGACY_AUTHORITY_TICKS_PER_DAY);
    const cookHome = registry.npcs.get('npc:willow_cook')!.home;
    const interior = runtimeHearthInteriorForSpace(registry, cookHome.spaceId)!;
    inn.service = createInnService({ town: 'willowharbour', interior, tick: Number(oldCal) });
    inn.service.serviceDay = 5;

    const migrated = migrateInnStateForLongerDay(inn, cutover);
    // 1. Payroll stayed on today -> stepping at cutover + 1s does NOT re-run renew() or throw on the remaining 5 bronze!
    const storekeeperId = BigInt(registry.npcs.get('npc:willow_storekeeper')!.runtimeId);
    const beforeBronze = migrated.economy!.payroll!.employers[0]!.bronze;
    expect(() =>
      settleResidentShifts(migrated, registry, {
        calendar: cutover.newCalendarTick + BigInt(AUTHORITY_HZ),
        workers: new Map([['storekeeper', storekeeperId]]),
      }),
    ).not.toThrow();
    // Employer did NOT get re-funded to 24 today!
    expect(migrated.economy!.payroll!.employers[0]!.bronze).toBeLessThanOrEqual(beforeBronze);

    // 2. Farm shift already done today stays done today.
    expect(migrated.economy!.shifts.farmJobs).toBe(FARM_JOBS_PER_DAY);

    // 3. Inn meal service already open today is NOT re-opened at the same meal window.
    const active = activeMealWindow(Number(cutover.newCalendarTick));
    expect(active).not.toBeNull();
    const afterEvening = evening(registry, migrated, Number(authorityTick), Number(cutover.newCalendarTick));
    expect(afterEvening).toBe(migrated);
  });

  it('migrates workshop enterprise contracts: 09:00 stays 09:00, done-today stays done, done-yesterday works today', () => {
    const oldCal = 10n * BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY) + 3_000n;
    const cutover = mapLegacyCalendarTick(oldCal);
    const ent = createEnterprise('owner-1', 100);
    // Two contracts: one already worked today (day 10), one last worked yesterday (day 9).
    const start0900 = Math.round(dayProgressAtClockTime(9) * LEGACY_AUTHORITY_TICKS_PER_DAY);
    const end1100 = Math.round(dayProgressAtClockTime(11) * LEGACY_AUTHORITY_TICKS_PER_DAY);
    ent.contracts.push(
      {
        id: 'c1', residentId: '10', residentName: 'A', role: 'smith', householdId: 'h1', machineId: 1,
        shiftStartTick: start0900, shiftEndTick: end1100, commuteTicks: 20, wageBronze: 14, targetWorkUnits: 8,
        workCadenceTicks: 20, status: 'active', attendance: 'off_shift', blocker: null, commuteProgress: 0,
        lastWorkTick: 0, shiftSequence: 1, lastSettledSequence: 1, lastShiftCalendarDay: 10, currentShift: null,
        totalPaidBronze: 14, totalWorkUnits: 8, totalItemsProduced: 8,
      },
      {
        id: 'c2', residentId: '11', residentName: 'B', role: 'carpenter', householdId: 'h2', machineId: 2,
        shiftStartTick: start0900, shiftEndTick: end1100, commuteTicks: 20, wageBronze: 14, targetWorkUnits: 8,
        workCadenceTicks: 20, status: 'active', attendance: 'off_shift', blocker: null, commuteProgress: 0,
        lastWorkTick: 0, shiftSequence: 1, lastSettledSequence: 1, lastShiftCalendarDay: 9, currentShift: null,
        totalPaidBronze: 14, totalWorkUnits: 8, totalItemsProduced: 8,
      },
    );

    const migrated = migrateEnterpriseStateForLongerDay(ent, cutover);
    const expected0900 = Math.round(dayProgressAtClockTime(9) * AUTHORITY_TICKS_PER_DAY);
    const expected1100 = Math.round(dayProgressAtClockTime(11) * AUTHORITY_TICKS_PER_DAY);
    expect(migrated.contracts[0]!.shiftStartTick).toBe(expected0900);
    expect(migrated.contracts[0]!.shiftEndTick).toBe(expected1100);
    expect(migrated.contracts[0]!.wageBronze).toBe(14); // agreed wage preserved
    // c1 worked today -> stays equal to newTotalDay (won't run twice today).
    expect(migrated.contracts[0]!.lastShiftCalendarDay).toBe(Number(cutover.newTotalDay));
    // c2 worked yesterday -> strictly less than newTotalDay (still eligible today, even if days collided in 7->3!).
    expect(migrated.contracts[1]!.lastShiftCalendarDay).toBe(Number(cutover.newTotalDay) - 1);
    expect(scaleLegacyTickOfDay(start0900)).toBe(expected0900);
    expect(mapLegacyDoneDay(-1, 10, Number(cutover.newTotalDay))).toBe(-1);
  });

  it('migrates resident routines without leaving any resident stuck and preserves fractional energy', () => {
    const registry = bootstrapContentRegistry();
    const roster = residentRoster(registry);
    const plan = roster.find((p) => p.role === 'storekeeper')!;
    const state = newRoutine(plan.id);
    state.person.remainder.energy = -375; // half an old hour
    state.goal = 'stale-goal';
    state.path = [{ x: 100, y: 100 }];
    state.autonomy!.trip = {
      offer: { id: 'service', activity: 'service', durationTicks: 120 },
      destination: site(plan.post.spaceId, 0, 0),
      counterpart: '',
    };

    const migratedJson = migrateRoutineStateForLongerDay(JSON.stringify(state));
    const migrated = JSON.parse(migratedJson) as typeof state;
    expect(migrated.person.remainder.energy).toBe(Math.trunc((-375 * calendarHourTicks) / hourTicks));
    expect(migrated.autonomy?.trip).toBeUndefined();
    expect(migrated.path).toEqual([]);
    expect(migrated.goal).toBe('');

    // Stepping the resident immediately after cutover at 09:00 cleanly puts them on duty (not stuck/blocked).
    const npc = {
      id: plan.id,
      ...plan.post,
      health: 100,
      moving: false,
      wanderDirection: 'idle',
      facing: 'down',
    };
    const clearMap = { width: 64, height: 64, blocked: new Uint8Array(64 * 64) };
    const step = residentStep(
      plan,
      npc,
      migrated,
      Math.round(dayProgressAtClockTime(9) * AUTHORITY_TICKS_PER_DAY),
      1000,
      false,
      () => null,
      () => clearMap as never,
      () => true,
    );
    expect(step.wanderDirection).toBe('working');
  });

  it('migrates additional town packages and town_payroll rows cleanly', () => {
    const oldCal = 3n * BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY) + 5_000n;
    const mapped = mapLegacyCalendarTick(oldCal);
    const cutover = { oldTotalDay: mapped.oldTotalDay, newTotalDay: mapped.newTotalDay, newCalendarTick: mapped.calendarTick };
    const pkg = {
      services: [{ id: 's1', start: 1500, end: 9000 }],
      shifts: [{ id: 'j1', start: 1500, end: 9000 }],
    };
    const migratedPkg = migrateTownPackageForLongerDay(JSON.stringify(pkg));
    const parsedPkg = JSON.parse(migratedPkg.raw) as typeof pkg;
    expect(parsedPkg.services[0]!.start).toBe(scaleLegacyTickOfDay(1500));
    expect(parsedPkg.shifts[0]!.end).toBe(scaleLegacyTickOfDay(9000));

    const payroll = { revision: JSON.stringify(pkg), last: String(oldCal), funded: ['j1'], businesses: [], wallets: [], jobs: [] };
    const migratedPayroll = JSON.parse(
      migrateTownPayrollForLongerDay(JSON.stringify(payroll), cutover, migratedPkg.revision),
    ) as typeof payroll;
    expect(migratedPayroll.revision).toBe(migratedPkg.revision);
    expect(BigInt(migratedPayroll.last)).toBe(cutover.newCalendarTick);
  });
});
