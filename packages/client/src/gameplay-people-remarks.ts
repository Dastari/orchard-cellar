import {
  authorityDayProgress, clockMinutesAtDayProgress, PERSON_ACTS, REMARK_TICKS, remarkFor,
  type NpcContentDefinition, type PersonAct, type RemarkScene, type RemarkWeather, type Season,
} from '@orchard/sim';
import { residentActivity } from './gameplay-residents.js';

/** Somebody of the village tells what they do in a field of its own. Everybody else has it in the way they stand. */
const VILLAGE_ACTS: Readonly<Record<string, PersonAct>> = { working: 'work', eat: 'eat', sit: 'sit', visit: 'talk', sleep: 'sleep' };
function actOf(npc: { readonly wanderDirection: string; readonly moving?: boolean; readonly residentAction?: string }): PersonAct | undefined {
  if (npc.residentAction) return VILLAGE_ACTS[residentActivity({ ...npc, moving: npc.moving === true })];
  return (PERSON_ACTS as readonly string[]).includes(npc.wanderDirection) ? npc.wanderDirection as PersonAct : undefined;
}

/** What this client knows about the day and about the player who listens. */
export interface RemarkWorld {
  readonly authorityTick: bigint;
  readonly calendarTick: bigint;
  readonly season: Season;
  readonly sky: { readonly raining: boolean; readonly cloudShadow: number; readonly cloudCover?: number; readonly wind: number };
  readonly statistics: Iterable<{ readonly statisticKind: string; readonly subjectKind: string; readonly value: bigint }>;
  readonly quests: Iterable<{ readonly questId: string; readonly state: string }>;
}
export const skyOf = ({ raining, cloudShadow, cloudCover, wind }: RemarkWorld['sky']): RemarkWeather =>
  raining ? 'rain' : wind >= 0.6 ? 'windy' : (cloudCover ?? cloudShadow) >= 0.5 ? 'cloudy' : 'clear';

/** The line that somebody has for this player now. Only people whose content has `remarks`. */
export function personRemark(definition: NpcContentDefinition | null, npc: { readonly id: bigint; readonly wanderDirection: string; readonly moving?: boolean; readonly residentAction?: string }, world: RemarkWorld): string | undefined {
  if (definition?.remarks === undefined || definition.child === true && npc.wanderDirection === 'sleep') return undefined;
  const scene: RemarkScene = {
    speaker: definition.id, hour: Math.floor(clockMinutesAtDayProgress(authorityDayProgress(world.calendarTick)) / 60), weather: skyOf(world.sky), season: world.season,
    act: actOf(npc), turn: Math.floor(Number(world.authorityTick) / REMARK_TICKS),
    count: (kind, subject) => {
      // Fish, enemies and the like are counted by kind; without a kind it is all of them.
      let all = 0; for (const row of world.statistics) if (row.statisticKind === kind && (subject === undefined || row.subjectKind === subject)) { if (row.subjectKind === '') return Number(row.value); all += Number(row.value); }
      return all;
    },
    finished: quest => { for (const row of world.quests) if (`quest:${row.questId}` === quest && row.state === 'turned_in') return true; return false; },
  };
  return remarkFor(definition.remarks, scene);
}
/** The words of a greeting stay as they are for as long as the talk is open. */
export class Greetings {
  #open: { readonly talk: string; readonly line: string | undefined } | null = null;
  line(talk: string, say: () => string | undefined): string | undefined {
    if (this.#open?.talk !== talk) this.#open = { talk, line: say() };
    return this.#open.line;
  }
  close(): void { this.#open = null; }
}
