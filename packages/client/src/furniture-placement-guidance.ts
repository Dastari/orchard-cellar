/** Where the player is standing, as far as the furniture they hold is concerned. */
export type FurniturePlacementPlace = 'ready' | 'no_access' | 'outside';

export function furniturePlacementPlace(where: {
  readonly generator: string;
  /** Owner, or a member with the builder role. */
  readonly canBuild: boolean;
}): FurniturePlacementPlace {
  if (where.generator !== 'residence') return 'outside';
  return where.canBuild ? 'ready' : 'no_access';
}

/** The standing hint while furniture is held. */
export function furniturePlacementPrompt(place: FurniturePlacementPlace, label: string, touch: boolean): string {
  if (place === 'ready') return `[F] PLACE ${label}  ${touch ? 'HAMMER' : '[B]'} FURNISH`;
  return place === 'no_access' ? 'ONLY A BUILDER CAN PLACE FURNITURE HERE' : `${label} GOES INSIDE YOUR HOME`;
}

/** The answer to pressing F somewhere furniture cannot go. The world only sends
 * nearby homesteads, so a missing one does not prove the player has none. */
export function furniturePlacementRefusal(place: Exclude<FurniturePlacementPlace, 'ready'>, ownHomeKnown: boolean): string {
  if (place === 'no_access') return 'ASK THE OWNER FOR THE BUILDER ROLE TO PLACE FURNITURE HERE';
  return ownHomeKnown ? 'FURNITURE GOES INSIDE YOUR HOME. GO IN, HOLD IT AND PRESS F.'
    : 'FURNITURE GOES INSIDE YOUR HOME. NO HOME YET? MARLOW SELLS HOMESTEAD DEEDS.';
}
