import type { EncounterArena } from './content/enemy-fight-definition.js';

/** What a fight grows by for those who are in it (`arena` of an encounter). A camp without an arena never grows. */
export function arenaGrowth(arena: EncounterArena | undefined, players: number): { readonly healthPermille: number; readonly damagePermille: number } {
  const more = arena === undefined ? 0 : Math.max(0, Math.min(arena.mostPlayers ?? 6, players) - 1);
  return { healthPermille: 1000 + more * (arena?.healthPermillePerPlayer ?? 0), damagePermille: 1000 + more * (arena?.damagePermillePerPlayer ?? 0) };
}
/** Ticks without anybody inside until everything starts anew. */
export const ARENA_RESET_TICKS = 80;

/** What somebody must have done to share in the reward: a twentieth of the Health, less when more than six took part, so
 * that nobody who helped goes away with nothing. Never below one whole point. */
export function shareThresholdCenti(maximumHealthCenti: number, takingPart: number): number {
  return Math.max(100, Math.ceil(maximumHealthCenti * 0.05 * Math.min(1, 6 / Math.max(1, takingPart))));
}
