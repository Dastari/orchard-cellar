import { statelessRoll } from './checks.js';
import type { PersonAct, PersonRemark, PersonRound, PersonStop, RemarkWeather } from './content/people-life-definition.js';
import type { Season } from './time.js';

/** Whether an hour lies in a span, also in one over midnight. */
export const withinHours = (hour: number, { from, to }: { readonly from: number; readonly to: number }) => from < to ? hour >= from && hour < to : hour >= from || hour < to;

/** What somebody is about at an hour of the day. Hours that no round covers are spent at home, standing. */
export function roundAt(rounds: readonly PersonRound[], home: PersonStop, hour: number): PersonRound {
  return rounds.find(round => withinHours(hour, round)) ?? { from: 0, to: 0, act: 'stand', stops: [home], stayTicks: 400 };
}

/** What a player may be told, and by whom. */
export interface RemarkScene {
  /** Runtime id of who speaks, so that two people do not go through their lines in step. */
  readonly speaker: string;
  readonly hour: number;
  readonly weather: RemarkWeather;
  readonly season: Season;
  readonly act: PersonAct | undefined;
  readonly count: (kind: string, subject?: string) => number;
  readonly finished: (quest: string) => boolean;
  /** Goes up by one each time they say something new. */
  readonly turn: number;
}
/** How long the same words stand before the next ones, in ticks. */
export const REMARK_TICKS = 800;

function fits(remark: PersonRemark, scene: RemarkScene): boolean {
  return (remark.hours === undefined || withinHours(scene.hour, remark.hours)) && (remark.weather === undefined || remark.weather === scene.weather)
    && (remark.season === undefined || remark.season === scene.season) && (remark.act === undefined || remark.act === scene.act)
    && (remark.statistic === undefined || scene.count(remark.statistic.kind, remark.statistic.subject) >= remark.statistic.atLeast)
    && (remark.quest === undefined || scene.finished(remark.quest));
}
const always = ({ hours, weather, season, act, statistic, quest }: PersonRemark) => hours === undefined && weather === undefined && season === undefined && act === undefined && statistic === undefined && quest === undefined;

/** Every other line belongs to this very moment, if there is one for it; the others can be said on any day. */
export function remarkFor(remarks: readonly PersonRemark[], scene: RemarkScene): string | undefined {
  const fitting = remarks.filter(remark => fits(remark, scene)); if (fitting.length === 0) return undefined;
  const now = fitting.filter(remark => !always(remark)), any = fitting.filter(always), first = scene.turn % 2 === 0 ? now : any, pool = first.length > 0 ? first : first === now ? any : now;
  return pool[(Math.floor(scene.turn / 2) + statelessRoll([scene.speaker, 'remark'], pool.length)) % pool.length]!.say;
}
