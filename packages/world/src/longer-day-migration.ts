import {
  AUTHORITY_HZ,
  AUTHORITY_TICKS_PER_DAY,
  LEGACY_AUTHORITY_TICKS_PER_DAY,
  mapLegacyDoneDay,
  scaleLegacyTickOfDay,
} from '@orchard/sim';
import type { EnterpriseState } from '../../sim/src/living/enterprise.js';
import { activeMealWindow, INN_MEALS, mealWindowForDay, type InnMealSlot } from '../../sim/src/living/inn-service.js';
import { calendarHourTicks, hourTicks } from '../../sim/src/living/needs.js';
import { FARM_JOBS_PER_DAY } from './economy.js';
import type { InnState } from './inn-orders.js';
import type { Payroll } from './town-authority.js';

export const LONGER_DAY_MIGRATION_VERSION = 1;

export interface LongerDayCutover {
  readonly authorityTick: bigint;
  readonly oldTotalDay: bigint;
  readonly newTotalDay: bigint;
  readonly newCalendarTick: bigint;
}

const LEGACY_SLOTS_PER_DAY = LEGACY_AUTHORITY_TICKS_PER_DAY / AUTHORITY_HZ;
const NEW_SLOTS_PER_DAY = AUTHORITY_TICKS_PER_DAY / AUTHORITY_HZ;

function latestMealSlotAt(calendarTick: number): InnMealSlot {
  const active = activeMealWindow(calendarTick);
  if (active) return active.mealSlot;
  const serviceDay = Math.floor(Math.max(0, calendarTick) / AUTHORITY_TICKS_PER_DAY);
  for (const slot of [2, 1, 0] as const) {
    if (calendarTick >= mealWindowForDay(serviceDay, slot).openTick) return slot;
  }
  return 0;
}

/** Migrate Willowharbour's persisted InnState snapshot across the 15-min -> 46-min cutover.
 * Keeps every coin, bin, receipt, and in-progress warrant intact so nobody loses or gains a payment. */
export function migrateInnStateForLongerDay(input: InnState, cutover: LongerDayCutover): InnState {
  const state: InnState = JSON.parse(JSON.stringify(input));
  const oldDay = Number(cutover.oldTotalDay);
  const newDay = Number(cutover.newTotalDay);
  const newCal = Number(cutover.newCalendarTick);
  const authority = Number(cutover.authorityTick);

  if (state.economy) {
    const payroll = state.economy.payroll;
    if (payroll) {
      if (payroll.lastSlot >= 0) {
        const oldPayrollDay = Math.floor(payroll.lastSlot / LEGACY_SLOTS_PER_DAY);
        if (oldPayrollDay >= oldDay) {
          payroll.lastSlot = Math.floor(newCal / AUTHORITY_HZ);
        } else {
          payroll.lastSlot = Math.max(0, (newDay - 1) * NEW_SLOTS_PER_DAY);
        }
      }
    }

    const oldAuthDay = Math.floor(authority / LEGACY_AUTHORITY_TICKS_PER_DAY);
    const newAuthDay = Math.floor(authority / AUTHORITY_TICKS_PER_DAY);
    if (state.economy.shifts.farm >= 0) {
      if (state.economy.shifts.farm >= oldAuthDay) {
        state.economy.shifts.farm = newAuthDay;
        state.economy.shifts.farmJobs = FARM_JOBS_PER_DAY;
      } else {
        state.economy.shifts.farm = newAuthDay - 1;
        state.economy.shifts.farmJobs = 0;
      }
    }
  }

  if (state.service) {
    const svc = state.service;
    const mappedDay = mapLegacyDoneDay(svc.serviceDay, oldDay, newDay);
    svc.serviceDay = mappedDay;
    if (mappedDay >= newDay) {
      const active = activeMealWindow(newCal);
      const slot: InnMealSlot = active ? active.mealSlot : latestMealSlotAt(newCal);
      svc.mealSlot = slot;
      svc.meal = INN_MEALS[slot]!;
      const win = mealWindowForDay(mappedDay, slot);
      const offset = authority - newCal;
      svc.window = {
        openTick: win.openTick + offset,
        cutoffTick: win.cutoffTick + offset,
        serviceStartTick: win.serviceStartTick + offset,
        serviceEndTick: win.serviceEndTick + offset,
      };
    } else {
      svc.mealSlot = 2;
      svc.meal = 'supper';
    }
  }

  return state;
}

/** Migrate a player's workshop enterprise contracts across the 15-min -> 46-min cutover.
 * Keeps wall-clock shift hours (9:00 stays 9:00), preserves agreed wages/work targets/reserves,
 * and maps "last worked day" watermarks so no shift is skipped or paid twice. */
export function migrateEnterpriseStateForLongerDay(
  input: EnterpriseState,
  cutover: Pick<LongerDayCutover, 'oldTotalDay' | 'newTotalDay'>,
): EnterpriseState {
  const state: EnterpriseState = JSON.parse(JSON.stringify(input));
  const oldDay = Number(cutover.oldTotalDay);
  const newDay = Number(cutover.newTotalDay);

  for (const contract of state.contracts) {
    contract.shiftStartTick = scaleLegacyTickOfDay(contract.shiftStartTick);
    contract.shiftEndTick = scaleLegacyTickOfDay(contract.shiftEndTick);
    contract.lastShiftCalendarDay = mapLegacyDoneDay(contract.lastShiftCalendarDay, oldDay, newDay);
    if (contract.currentShift) {
      contract.currentShift.calendarDay = mapLegacyDoneDay(contract.currentShift.calendarDay, oldDay, newDay);
    }
  }

  return state;
}

/** Migrate a resident's persisted routine JSON so fractional energy progress scales cleanly from 750 to 2300 ticks/hr
 * and stale in-flight trips/paths clear so no resident gets stuck after the schedule change. */
export function migrateRoutineStateForLongerDay(stateJson: string): string {
  try {
    const parsed = JSON.parse(stateJson) as {
      person?: { remainder?: Record<string, number>; current?: unknown };
      path?: unknown[];
      goal?: string;
      bed?: string;
      autonomy?: { trip?: unknown; decision?: unknown; queue?: unknown };
    };
    if (!parsed || typeof parsed !== 'object') return stateJson;
    if (parsed.person?.remainder) {
      for (const key of ['energy', 'belonging', 'enjoyment'] as const) {
        if (typeof parsed.person.remainder[key] === 'number') {
          parsed.person.remainder[key] = Math.trunc((parsed.person.remainder[key] * calendarHourTicks) / hourTicks);
        }
      }
    }
    if (parsed.person) parsed.person.current = null;
    if (Array.isArray(parsed.path)) parsed.path = [];
    if (typeof parsed.goal === 'string') parsed.goal = '';
    if (typeof parsed.bed === 'string') parsed.bed = '';
    if (parsed.autonomy) {
      delete parsed.autonomy.trip;
      delete parsed.autonomy.decision;
      delete parsed.autonomy.queue;
    }
    return JSON.stringify(parsed);
  } catch {
    return stateJson;
  }
}

/** Migrate stored additional-town package JSON (`staged_town` / `active_town`), scaling shift & service tick windows. */
export function migrateTownPackageForLongerDay(rawJson: string): { readonly raw: string; readonly revision?: string } {
  try {
    const parsed = JSON.parse(rawJson) as {
      services?: { start: number; end: number }[];
      shifts?: { start: number; end: number }[];
      towns?: { services?: { start: number; end: number }[]; shifts?: { start: number; end: number }[] }[];
    };
    if (!parsed || typeof parsed !== 'object') return { raw: rawJson };
    const scaleHours = (rows?: { start: number; end: number }[]) => {
      if (!Array.isArray(rows)) return;
      for (const row of rows) {
        if (typeof row.start === 'number') row.start = scaleLegacyTickOfDay(row.start);
        if (typeof row.end === 'number') row.end = scaleLegacyTickOfDay(row.end);
      }
    };
    scaleHours(parsed.services);
    scaleHours(parsed.shifts);
    if (Array.isArray(parsed.towns)) {
      for (const town of parsed.towns) {
        scaleHours(town.services);
        scaleHours(town.shifts);
      }
    }
    const raw = JSON.stringify(parsed);
    return { raw, revision: raw };
  } catch {
    return { raw: rawJson };
  }
}

/** Migrate a compiled additional town's `town_payroll` row so `last` aligns with the new calendar without re-funding today. */
export function migrateTownPayrollForLongerDay(
  stateJson: string,
  cutover: Pick<LongerDayCutover, 'oldTotalDay' | 'newTotalDay' | 'newCalendarTick'>,
  newRevision?: string,
): string {
  try {
    const parsed = JSON.parse(stateJson) as Payroll;
    if (!parsed || typeof parsed !== 'object') return stateJson;
    const oldLast = BigInt(parsed.last);
    if (oldLast >= 0n) {
      const oldPayDay = oldLast / BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY);
      if (oldPayDay >= cutover.oldTotalDay) {
        parsed.last = String(cutover.newCalendarTick);
      } else {
        const priorDay = cutover.newTotalDay > 0n ? cutover.newTotalDay - 1n : 0n;
        parsed.last = String(priorDay * BigInt(AUTHORITY_TICKS_PER_DAY));
      }
    }
    if (newRevision !== undefined) parsed.revision = newRevision;
    return JSON.stringify(parsed);
  } catch {
    return stateJson;
  }
}
