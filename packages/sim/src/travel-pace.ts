/**
 * How fast everybody gets about. The base speeds are rows of the content (group "travel" of balance.json), so a developer can try others in the
 * running game; world and client read the same rows and call the same functions here, or every step would be taken back.
 *
 * A thousand is one picture point for each step of 1/60 second: 3.75 tiles a second. Walking at 875 makes 14 of the 16 parts of a point, so a walk
 * has no uneven step at all; where a speed does not come out even, two steps differ by one part, a sixteenth of a point.
 */
import type { ContentRegistry } from './content/registry.js';
import { SHIP_DATA, type Ship } from './sailing.js';
import { FIXED_UNITS_PER_PIXEL, SIM_TICKS_PER_SECOND, TILE_SIZE_FIXED } from './state.js';
import { LOW_WALK_PERMILLE } from './watching.js';

export interface TravelPace {
  readonly walk: number;
  readonly horse: number;
  readonly rowing: number;
  /** The share of its own speed (sailing-ships.json) that every ship makes. */ readonly sailing: number;
  /** Skills, food, drink and gear together never make anybody faster than this. */ readonly bonusLimitPercent: number;
}
export const USUAL_TRAVEL_PACE: TravelPace = Object.freeze({ walk: 875, horse: 1_700, rowing: 1_400, sailing: 750, bonusLimitPercent: 30 });

/** A row that is missing or out of bounds counts as the usual number: nobody may be stuck because of a slip of the pen. */
export function travelPace(registry: Pick<ContentRegistry, 'balances'>): TravelPace {
  const read = (id: string, usual: number, least: number, most: number): number => {
    const row = registry.balances.get(`balance:travel_${id}`), value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
    return typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most ? value : usual;
  };
  const speed = (id: string, usual: number) => read(`${id}_permille`, usual, 500, 3_000);
  return { walk: speed('walk', USUAL_TRAVEL_PACE.walk), horse: speed('horse', USUAL_TRAVEL_PACE.horse), rowing: speed('rowing', USUAL_TRAVEL_PACE.rowing),
    sailing: speed('sailing', USUAL_TRAVEL_PACE.sailing), bonusLimitPercent: read('bonus_limit_percent', USUAL_TRAVEL_PACE.bonusLimitPercent, 0, 100) };
}

/** All bonuses of one kind of travel added up, in thousandths, and never more than the limit. */
export const limitedBonus = ({ bonusLimitPercent }: TravelPace, permille: number): number => Math.min(bonusLimitPercent * 10, permille);

/** Hunter's Stride: walking and running, on any ground. At its end a walk is as quick as every walk was before; with Pathfinder on a road it just reaches the limit. */
export const HUNTERS_STRIDE_PERCENT = 5;
/** Soft Step: the low walk. */
export const SOFT_STEP_PERCENT = 10;
/** Horsemanship: whoever sits on a horse. */
export const HORSEMANSHIP_PERCENT = 6;

export interface OnFoot {
  /** Null for a walk. The speed of the ability with every modifier, and without any. */ readonly running: { readonly permille: number; readonly plain: number } | null;
  readonly low: boolean;
  /** Skills in thousandths: Hunter's Stride, and Pathfinder where the ground is worn. */ readonly skillPermille?: number;
  readonly softStep?: number;
  /** A boon of the Delve. It lasts for one visit, so it stands outside the limit. */ readonly boonPermille?: number;
}
/** Thousandths for `movePlayerAtSpeedPermille`, for whoever goes on their own feet. */
export function footPermille(pace: TravelPace, { running, low, skillPermille = 0, softStep = 0, boonPermille = 0 }: OnFoot): number {
  const plain = running?.plain ?? 1_000, gear = running === null ? 0 : Math.round(running.permille * 1_000 / Math.max(1, plain)) - 1_000;
  const bonus = limitedBonus(pace, gear + skillPermille + (low ? softStep * SOFT_STEP_PERCENT * 10 : 0));
  return Math.min(4_000, Math.round(pace.walk * plain * (1_000 + bonus + boonPermille) * (low ? LOW_WALK_PERMILLE : 1_000) / 1_000_000_000));
}

/** The same for whoever rides or rows, and for a ship steered the old way. `permille` holds the skills: 1060 is a horse that goes 6 % faster. */
export function mountedPermille(pace: TravelPace, kind: string | undefined, permille = 1_000): number {
  const ship = kind === undefined ? undefined : SHIP_DATA[kind];
  const own = ship !== undefined ? ship.speed / SIM_TICKS_PER_SECOND * pace.sailing : kind === 'boat' ? pace.rowing : pace.horse;
  return Math.round(own * (1_000 + limitedBonus(pace, permille - 1_000)) / 1_000);
}
export const horsePermille = (horsemanship: number): number => 1_000 + horsemanship * HORSEMANSHIP_PERCENT * 10;

/** A ship as fast as ships are now. It takes as long as ever to gather way and to lose it, and turns as it always did for its speed. */
export function pacedShip(ship: Ship, { sailing }: TravelPace): Ship {
  const paced = (value: number) => Math.max(1, Math.round(value * sailing / 1_000));
  return sailing === 1_000 ? ship
    : { ...ship, topSpeed: paced(ship.topSpeed), speedUp: paced(ship.speedUp), slowDown: paced(ship.slowDown), steeringSpeed: paced(ship.steeringSpeed) };
}

/** Enemies, animals that come along and townspeople were timed against a walking player. They keep that ratio, whatever the pace is. */
export const besideWalkers = ({ walk }: TravelPace, amount: number): number => amount <= 0 ? 0 : Math.max(1, Math.round(amount * walk / 1_000));
/** How long a warning lasts, so that one gets as far out of the way in it as at a thousand. */
export const warningTicks = ({ walk }: TravelPace, ticks: number): number => ticks <= 0 ? ticks : Math.ceil(ticks * 1_000 / walk);

/** For tables and maps. */
export const tilesPerSecond = (permille: number): number => permille / 1_000 * FIXED_UNITS_PER_PIXEL * SIM_TICKS_PER_SECOND / TILE_SIZE_FIXED;
