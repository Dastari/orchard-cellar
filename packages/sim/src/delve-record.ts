/** What a player's last run through the Cellar Delve came to, and the best so far. One private row for each character. */
export type DelveOutcome = 'won' | 'fell' | 'left';
export const DELVE_OUTCOMES: readonly DelveOutcome[] = ['won', 'fell', 'left'];

export interface DelveRunEnding {
  readonly runId: bigint;
  readonly outcome: DelveOutcome;
  /** Zero-based room the run ended in, and whether its fight was already won. */
  readonly roomNumber: number;
  readonly roomQuiet: boolean;
  readonly theme: string;
  readonly wave: number;
  readonly foes: number;
  readonly embers: number;
  readonly startedTick: bigint;
  readonly endedTick: bigint;
  /** The name of what felled the player, `lava` for burning ground, empty when nothing did. */
  readonly felledBy: string;
  readonly boons: readonly DelveRecordBoon[];
  /** This win taught the planter's recipe. */
  readonly taught: boolean;
}
export interface DelveRecordBoon { readonly upgradeId: string; readonly magnitudePermille: number; readonly stacks: number }

export interface DelveRecordFields {
  readonly runId: bigint;
  readonly outcome: string;
  /** One-based room the run ended in. */
  readonly room: number;
  readonly roomsWon: number;
  readonly theme: string;
  readonly wave: number;
  readonly foes: number;
  readonly embers: number;
  readonly ticks: bigint;
  readonly endedTick: bigint;
  readonly felledBy: string;
  readonly boonsJson: string;
  readonly taught: boolean;
  /** One-based deepest room of all runs, and the deepest before the last one. Zero: never been down. */
  readonly bestRoom: number;
  readonly previousBestRoom: number;
  readonly longestTicks: bigint;
}

const U16 = 65_535;
export function nextDelveRecord(previous: Pick<DelveRecordFields, 'bestRoom' | 'longestTicks'> | null, ending: DelveRunEnding): DelveRecordFields {
  const room = ending.roomNumber + 1, ticks = ending.endedTick > ending.startedTick ? ending.endedTick - ending.startedTick : 0n;
  const before = previous?.bestRoom ?? 0, longest = previous?.longestTicks ?? 0n;
  return {
    runId: ending.runId, outcome: ending.outcome, room, roomsWon: ending.roomNumber + (ending.roomQuiet ? 1 : 0),
    theme: ending.theme, wave: ending.wave, foes: Math.min(U16, ending.foes), embers: ending.embers,
    ticks, endedTick: ending.endedTick, felledBy: ending.outcome === 'fell' ? ending.felledBy : '',
    boonsJson: JSON.stringify(ending.boons.map(boon => [boon.upgradeId, boon.magnitudePermille, boon.stacks])),
    taught: ending.taught, bestRoom: Math.max(before, room), previousBestRoom: before,
    longestTicks: ticks > longest ? ticks : longest,
  };
}
/** Reads the boons of a stored run. A row that cannot be read shows none rather than stopping the screen. */
export function delveRecordBoons(json: string): readonly DelveRecordBoon[] {
  try {
    const rows: unknown = JSON.parse(json);
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((row: unknown) => Array.isArray(row) && typeof row[0] === 'string'
      && Number.isSafeInteger(row[1]) && Number.isSafeInteger(row[2])
      ? [{ upgradeId: row[0], magnitudePermille: row[1] as number, stacks: row[2] as number }] : []);
  } catch { return []; }
}

/** The planter shows one mark for each win after the first, up to this many. */
export const DELVE_PLANTER_MARKS_MAXIMUM = 10;
export function delvePlanterMarks(wins: number): number {
  return Math.max(0, Math.min(DELVE_PLANTER_MARKS_MAXIMUM, Math.trunc(wins) - 1));
}
