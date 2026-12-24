import { AUTHORITY_TICKS_PER_DAY, REAL_QUARTER_TICKS } from '../time.js';

// Offline tuning from Living World / Residents and Homes. 20 authority ticks/s.
/** Real-time hour (37.5 real seconds): hunger, thirst, washing and other bodily needs stay on real time (World-D4). */
export const hourTicks = REAL_QUARTER_TICKS / 24;
/** Calendar hour (1/24 of the slow day): sleep and tiredness follow the sun (World-D4). */
export const calendarHourTicks = AUTHORITY_TICKS_PER_DAY / 24;
export const awakePressure = {
  satiety: 42,
  hydration: 65,
  energy: 48,
  health: 0,
  hygiene: 24,
  toilet: 90,
  warmth: 0,
  safety: 0,
  comfort: 0,
  belonging: 20,
  enjoyment: 18,
  purpose: 0,
} as const;
export type Need = keyof typeof awakePressure;
export type Needs = Record<Need, number>;
export const needs = Object.keys(awakePressure) as Need[];

export interface Wellbeing {
  levels: Needs;
  remainder: Needs;
  urgent: Need[];
  mood: number;
  happiness: number;
}

export function initialWellbeing(levels: Partial<Needs> = {}): Wellbeing {
  const filled = (value: number) => Object.fromEntries(needs.map((key) => [key, value])) as Needs;
  return { levels: { ...filled(800), ...levels }, remainder: filled(0), urgent: [], mood: 80, happiness: 80 };
}

export interface Circumstances {
  // All appraisal inputs are 0..100. Need events are signed integer deltas.
  relationships?: number;
  stability?: number;
  goals?: number;
  experiences?: number;
  events?: Partial<Needs>;
  raining?: boolean;
  hot?: boolean;
  cold?: boolean;
  /** Omit for legacy callers. True only while physically under cover. */
  sheltered?: boolean;
  /** Slower energy drain behind a shop/inn counter so 14-hour shifts (07:00-21:00) recover fully overnight. */
  behindCounter?: boolean;
}

const bound = (value: number, max: number) => Math.max(0, Math.min(max, value));

export function settleNeeds(
  previous: Wellbeing,
  context: Circumstances,
  sleeping: boolean,
  working: boolean,
  recovery: Partial<Needs>,
): Wellbeing {
  const levels = { ...previous.levels };
  const remainder = { ...previous.remainder };
  let total = 0;
  const rates: Needs = { ...awakePressure };
  if (working) {
    rates.energy += context.behindCounter ? -12 : 20;
    rates.satiety += 10;
    rates.enjoyment += 10;
  }
  if (context.sheltered) {
    rates.warmth = -150;
  } else {
    if (context.hot) rates.hydration += 30;
    if (context.raining) rates.warmth += 80;
    if (context.cold) rates.warmth += 100;
  }
  for (const key of needs) {
    const rate =
      sleeping && !(key === 'warmth' && context.sheltered !== undefined)
        ? key === 'energy'
          ? 125
          : 0
        : -rates[key];
    const divisor = key === 'energy' || key === 'belonging' || key === 'enjoyment' ? calendarHourTicks : hourTicks;
    const numerator = remainder[key] + rate;
    const change = Math.trunc(numerator / divisor);
    const earned = key === 'warmth' && context.sheltered === false ? 0 : (recovery[key] ?? 0);
    const value = levels[key] + change + (context.events?.[key] ?? 0) + earned;
    levels[key] = bound(value, 1000);
    remainder[key] =
      (value <= 0 && numerator < 0) || (value >= 1000 && numerator > 0) ? 0 : numerator % divisor;
    total += levels[key];
  }
  const urgent = needs.filter(
    (key) => levels[key] < 150 || (previous.urgent.includes(key) && levels[key] <= 350),
  );
  const satisfaction = total / needs.length / 10;
  const experiences = context.experiences ?? 50;
  const target = Math.min(
    urgent.length ? 40 : 100,
    satisfaction * 0.4 +
      (context.relationships ?? 50) * 0.2 +
      (context.stability ?? 50) * 0.15 +
      (context.goals ?? 50) * 0.15 +
      experiences * 0.1,
  );
  const mood = bound(Math.round(0.7 * satisfaction + 0.3 * experiences - 15 * urgent.length), 100);
  const happiness = previous.happiness + (target - previous.happiness) / (48 * hourTicks);
  return { levels, remainder, urgent, mood, happiness };
}
