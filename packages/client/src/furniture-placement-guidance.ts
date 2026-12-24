import { checkSpaceLandAction, type LandRulesSource } from '@orchard/sim';

/** Where the player is standing, as far as the furniture they hold is concerned. */
export type FurniturePlacementPlace = 'ready' | 'no_access' | 'outside';

export function furniturePlacementPlace(where: {
  readonly generator: string;
  /** Owner, or a member with the builder role. */
  readonly canBuild: boolean;
  readonly registry?: LandRulesSource;
}): FurniturePlacementPlace {
  const decision = checkSpaceLandAction(where.registry, {
    spaceId: where.generator === 'residence' ? 1 : 0,
    generator: where.generator,
    home: where.generator === 'residence' ? { spaceId: 0, residenceSpaceId: 1 } : null,
    role: where.canBuild ? 'builder' : 'worker',
    action: 'furnish',
  });
  if (decision.allowed) return 'ready';
  return decision.code === 'homestead_builder_required' ? 'no_access' : 'outside';
}

/** The standing hint while furniture is held. */
export function furniturePlacementPrompt(place: FurniturePlacementPlace, label: string, touch: boolean): string {
  if (place === 'ready') return `[F] Place ${label}  ${touch ? 'Hammer' : '[B]'} Furnish`;
  return place === 'no_access' ? 'Only a builder can place furniture here' : `${label} goes inside your home`;
}

/** The answer to pressing F somewhere furniture cannot go. The world only sends
 * nearby homesteads, so a missing one does not prove the player has none. `seller` is who sells the deeds. */
export function furniturePlacementRefusal(place: Exclude<FurniturePlacementPlace, 'ready'>, ownHomeKnown: boolean, seller: string): string {
  if (place === 'no_access') return 'Ask the owner for the builder role to place furniture here';
  return ownHomeKnown ? 'Furniture goes inside your home. Go in, hold it and press F.'
    : `Furniture goes inside your home. No home yet? ${seller} sells homestead deeds.`;
}
