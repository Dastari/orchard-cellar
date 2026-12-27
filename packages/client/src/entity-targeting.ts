export type SelectedEntityTarget =
  | { readonly kind: 'player'; readonly id: string }
  | { readonly kind: 'npc'; readonly id: bigint }
  | { readonly kind: 'combat_target'; readonly id: bigint };

export interface TargetableWorldEntity {
  readonly target: SelectedEntityTarget;
  /** Authored foot anchor in world pixels. */
  readonly x: number;
  readonly y: number;
  readonly halfWidth: number;
  readonly height: number;
}

/** A person's shoes end this far above the point they stand on, and this much of them stands above that. */
const SHOES_ABOVE = 7, PERSON_HEIGHT = 20;
/** Where a person of the wardrobe is seen: from the hair to the shoes. The point they stand on lies below the shoes, so that
 * brackets drawn from it hung a third of a body too low. */
export function personTargetable(target: SelectedEntityTarget, x: number, y: number, halfWidth: number): TargetableWorldEntity {
  return { target, x, y: y - SHOES_ABOVE, halfWidth, height: PERSON_HEIGHT };
}

/** Chooses the closest visible sprite under the pointer. Distance is measured
 * from the sprite's visual centre, then the front-most foot anchor breaks ties. */
export function entityTargetAtWorldPoint(
  worldX: number,
  worldY: number,
  entities: readonly TargetableWorldEntity[],
): SelectedEntityTarget | null {
  let best: { readonly entity: TargetableWorldEntity; readonly distance: number } | null = null;
  for (const entity of entities) {
    if (worldX < entity.x - entity.halfWidth || worldX > entity.x + entity.halfWidth
      || worldY < entity.y - entity.height || worldY > entity.y + 3) continue;
    const centreY = entity.y - entity.height / 2;
    const distance = (worldX - entity.x) ** 2 + (worldY - centreY) ** 2;
    if (best === null || distance < best.distance
      || (distance === best.distance && entity.y > best.entity.y)) best = { entity, distance };
  }
  return best?.entity.target ?? null;
}

export function targetKey(target: SelectedEntityTarget): string {
  return `${target.kind}:${target.id.toString()}`;
}

export function sameEntityTarget(left: SelectedEntityTarget, right: SelectedEntityTarget): boolean {
  return left.kind === right.kind && left.id === right.id;
}
