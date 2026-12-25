export type InteractionTargetKind =
  | 'portal'
  | 'placeable'
  | 'chest'
  | 'campfire'
  | 'merchant'
  | 'player'
  | 'horse'
  | 'boat'
  | 'gatherable'
  | 'orchard'
  | 'crop'
  | 'quest_item'
  | 'embedded_arrow'
  | 'hearth_stash'
  | 'hearth_supply_cache'
  | 'ferry'
  | 'lodestone'
  | 'outdoor_encounter'
  | 'rogue_entrance'
  | 'rogue_door'
  | 'world_item';

export interface InteractionCandidate {
  readonly kind: string;
  /** Optional priority for registered kinds; distance still wins. */
  readonly priority?: number;
  /** People come last while this can be used, however close they stand: a free place beside somebody on a bench. */
  readonly beforePeople?: boolean;
  /** Interaction point in the same fixed-point coordinate space as the player. */
  readonly x: number;
  readonly y: number;
  /** The mark of its row: it is up on a deck. */
  readonly deck?: boolean | undefined;
  /** In a boat: under a bridge, never on it. */
  readonly afloat?: boolean | undefined;
  /** Stable row/tile identity used only after distance and kind are tied. */
  readonly stableId: string;
}

const TIE_PRIORITY: Readonly<Record<string, number>> = {
  portal: 0,
  placeable: 1,
  chest: 2,
  hearth_stash:2,
  hearth_supply_cache:2,
  campfire: 3,
  merchant: 4,
  player: 5,
  horse: 6,
  boat: 7,
  gatherable: 8,
  crop: 9,
  orchard: 9,
  quest_item: 10,
  embedded_arrow: 11,
  rogue_entrance: 12,
  rogue_door: 13,
  world_item: 14,
  outdoor_encounter: 15,
  ferry:16,
  lodestone: 16,
};

/**
 * Places and people of the world where players naturally crowd: doorsteps,
 * ferries, lodestones, travel portals, chests, stashes, and NPCs to talk to.
 * A nearby player standing closer must not hijack E into a trade request
 * (BUG-216).
 */
const GATHERING_PLACES: ReadonlySet<string> = new Set([
  'lodestone',
  'travel_portal',
  'portal',
  'rogue_entrance',
  'rogue_door',
  'ferry',
  'chest',
  'hearth_stash',
  'hearth_supply_cache',
  'merchant',
  'own-shown',
]);

/** Resolves the one target represented by the interaction prompt and E key.
 * Type priority is deliberately only a tie-breaker: a closer target of any
 * kind always wins. Only at a gathering place (doors, ferries, lodestones,
 * chests, NPCs) and before a free seat do player trade candidates yield. */
export function nearestInteractionCandidate<T extends InteractionCandidate>(
  playerX: number,
  playerY: number,
  candidates: Iterable<T>,
): T | null {
  let nearest: T | null = null;
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;
  const all = [...candidates], gathering = all.some(candidate => candidate.beforePeople === true || GATHERING_PLACES.has(candidate.kind));
  for (const candidate of all) {
    if (gathering && candidate.kind === 'player') continue;
    const dx = candidate.x - playerX;
    const dy = candidate.y - playerY;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared < nearestDistanceSquared) {
      nearest = candidate;
      nearestDistanceSquared = distanceSquared;
      continue;
    }
    if (distanceSquared !== nearestDistanceSquared || nearest === null) continue;
    const priority = (candidate.priority ?? TIE_PRIORITY[candidate.kind] ?? 100)
      - (nearest.priority ?? TIE_PRIORITY[nearest.kind] ?? 100);
    if (priority < 0 || (priority === 0 && candidate.stableId < nearest.stableId)) nearest = candidate;
  }
  return nearest;
}
