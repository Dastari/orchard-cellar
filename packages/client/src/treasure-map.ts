import { besideTreasure, runtimeResourceDefinition, treasureMayMove, treasureNumbers, treasureWords, type ContentRegistry, type TreasurePlace } from '@orchard/sim';

export interface TreasureSpotRow extends TreasurePlace { readonly spaceId: number; readonly beside: string; readonly readMicros: bigint }
export const TREASURE_FAILURES = [
  ['treasure_needs_shovel', 'The cross is here. You need a shovel'], ['treasure_only_outdoors', 'Read it out on the island'],
  ['treasure_nowhere', 'The map shows no place near here. Read it somewhere else'], ['treasure_far', 'The cross is not here'],
] as const;

const treeName = (registry: ContentRegistry, kind: string): string => runtimeResourceDefinition(registry, kind)?.displayName ?? 'tree';
/** What the map says to somebody who reads it here. */
export const treasureSays = (registry: ContentRegistry, spot: TreasureSpotRow, here: TreasurePlace): string => treasureWords(treeName(registry, spot.beside), here, spot);

/** Whether the map only has to be looked at again, or the world has something to do: give it a cross, or dig. */
export function treasureOnlyLooks(registry: ContentRegistry, spot: TreasureSpotRow | undefined, here: TreasurePlace & { readonly spaceId: number }, nowMicros: bigint): spot is TreasureSpotRow {
  const numbers = treasureNumbers(registry);
  return spot !== undefined && here.spaceId === spot.spaceId && !besideTreasure(numbers, here, spot) && !treasureMayMove(numbers, spot.readMicros, nowMicros);
}

/** Says where a new cross is, and when it is dug up. What was there before somebody came is no news. */
export class TreasureNews {
  private session: string | null = null;
  private spot: TreasureSpotRow | undefined;
  read(session: string, registry: ContentRegistry, spot: TreasureSpotRow | undefined, here: TreasurePlace): string | null {
    const came = this.session !== session, before = this.spot; this.session = session; this.spot = spot;
    if (came || before?.readMicros === spot?.readMicros) return null;
    return spot === undefined ? 'You dig up a buried treasure!' : treasureSays(registry, spot, here);
  }
}
