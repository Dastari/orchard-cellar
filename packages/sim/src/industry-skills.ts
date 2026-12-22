import { trainedSkillCapabilities } from './skill-effects.js';
import type { ContentRegistry } from './content/registry.js';
import type { SkillNodeCapability } from './content/world-definition.js';

/** Industry skills: the rules behind them, as numbers in one place. The world, the workshop simulation and the
 * windows all use these functions, so what a window shows is what happens. */

/** The skills a workshop works with. They are kept in the workshop itself (see `Works.skills`). */
export const WORKSHOP_SKILLS = ['belt', 'crank', 'wind', 'stoker', 'steam', 'gears', 'timetable', 'engineer'] as const;
export type WorkshopSkill = (typeof WORKSHOP_SKILLS)[number];
export type WorkshopRanks = Readonly<Partial<Record<WorkshopSkill, number>>>;

export interface IndustrySkillEffects {
  readonly workshop: WorkshopRanks;
  readonly crank: number;
  readonly stoker: number;
  readonly bellows: number;
  readonly cooper: number;
  readonly pour: number;
  /** Workshop Eye: speed, queue and idle time of a machine without opening it. */
  readonly eye: boolean;
  /** Flow Reader: what belts and shafts carry. */
  readonly flow: boolean;
  readonly engineer: boolean;
}

export function industrySkillEffects(
  registry: ContentRegistry, ranks: Readonly<Record<string, number>>,
): IndustrySkillEffects {
  const capabilities = trainedSkillCapabilities(registry, ranks);
  const rank = (key: SkillNodeCapability) => capabilities.get(key) ?? 0;
  const workshop: Partial<Record<WorkshopSkill, number>> = {};
  for (const skill of WORKSHOP_SKILLS) {
    const held = rank(`industry_${skill}`);
    if (held > 0) workshop[skill] = held;
  }
  return {
    workshop, crank: rank('industry_crank'), stoker: rank('industry_stoker'), bellows: rank('industry_bellows'),
    cooper: rank('industry_cooper'), pour: rank('industry_pour'),
    eye: rank('industry_eye') > 0, flow: rank('industry_flow') > 0, engineer: rank('industry_engineer') > 0,
  };
}

const more = (value: number, rank: number, percent: number) => Math.floor(value * (100 + rank * percent) / 100);

/** Belt Layer: belts take one more step now and then, at an even rhythm. A whole line speeds up that way, where faster
 * single belts would only wait for each other. */
const BELT_STEPS_PER_EXTRA = 20;
/** Extra steps a belt takes in the workshop steps after number `from`, up to and including number `to`. */
export function extraBeltSteps(from: number, to: number, ranks: WorkshopRanks): number {
  const rank = ranks.belt ?? 0;
  return rank === 0 ? 0 : Math.floor(to * rank / BELT_STEPS_PER_EXTRA) - Math.floor(from * rank / BELT_STEPS_PER_EXTRA);
}
/** What a belt carries in a time, for the windows. */
export const beltRate = (rate: number, ranks: WorkshopRanks) => rate * (1 + (ranks.belt ?? 0) / BELT_STEPS_PER_EXTRA);
/** Crank Arm: every stroke of a machine worked by hand does more. */
export const strokeWork = (work: number, ranks: WorkshopRanks) => more(work, ranks.crank ?? 0, 4);
/** Wind and Water: waterwheels (and windmills, once there are any) turn harder. */
export const wheelPower = (gives: number, ranks: WorkshopRanks) => more(gives, ranks.wind ?? 0, 5);
/** Gear Train: a machine runs at the same speed with less turning power. */
export const powerNeed = (need: number, ranks: WorkshopRanks) => need * (100 - 4 * (ranks.gears ?? 0)) / 100;
/** Thrifty Stoker: how much of a piece of fuel burns away in the same time. */
export const burnRate = (rate: number, ranks: WorkshopRanks) => Math.round(rate * 100 / (100 + 4 * (ranks.stoker ?? 0)));

/** Full Steam: a boiler puts by a fifth of the steam it makes, up to two minutes of it, and gives it back once the
 * fire is out. In authority ticks. */
export const STEAM_RESERVE_TICKS = 2_400;
export const STEAM_RESERVE_SHARE = 5;
/** Timetable: stacks each wagon takes or leaves at one stop. */
export const stacksPerStop = (ranks: WorkshopRanks) => (ranks.timetable ? 2 : 1);
/** Master Engineer: once a day, one machine at double speed for ten minutes. */
export const ENGINEER_BOOST_TICKS = 12_000;
export const ENGINEER_BOOST_SPEED = 2;

/** Speed and burn time of a furnace or campfire, in thousandths of what the content says. */
export interface FireRates { readonly speedPermille: number; readonly fuelPermille: number }
export const PLAIN_FIRE_RATES: FireRates = Object.freeze({ speedPermille: 1000, fuelPermille: 1000 });
/** Bellows for furnaces, Thrifty Stoker for everything that burns fuel. */
export function fireRates(kind: 'furnace' | 'campfire', skills: Pick<IndustrySkillEffects, 'bellows' | 'stoker'>): FireRates {
  return { speedPermille: kind === 'furnace' ? 1000 + 40 * skills.bellows : 1000, fuelPermille: 1000 + 40 * skills.stoker };
}
/** Clean Pour: chance, in hundredths, that a bar costs no ore. */
export const cleanPourPercent = (rank: number) => 3 * rank;
/** Cooper: what fits in one barrel. A sealed barrel was measured when it was sealed, so it is judged by the last rank. */
export const COOPER_RANKS = 3;
export const cooperedBatch = (batch: number, rank: number) => more(batch, rank, 10);
/** Crank Arm on the Fruit Press. */
export const pressTicks = (ticks: bigint, rank: number): bigint => (rank > 0 ? ticks * 100n / BigInt(100 + 4 * rank) : ticks);
