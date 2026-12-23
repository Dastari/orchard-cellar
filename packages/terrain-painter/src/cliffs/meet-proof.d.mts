export interface Meeting {
  readonly names: readonly string[];
  readonly belt: number;
  readonly pieces: number;
  readonly faults: readonly string[];
}

/** Names of the rocks of every meeting: first all pairs, then threes. */
export const MEETINGS: readonly (readonly string[])[];
/** How many of them are pairs. */
export const PAIRS: number;
export function meeting(index: number): Meeting;
