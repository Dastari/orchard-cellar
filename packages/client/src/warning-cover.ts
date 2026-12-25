import { groundReached, type AbilityCast, type CollisionMap, type CombatAbilityFields, type CombatPoint } from '@orchard/sim';

type Shelter = CombatPoint & { readonly id: string | number | bigint; readonly radius: number };
/** Keeps the ground each blow gets to while it is warned of. It is asked anew only when a stone comes or goes, or the land changes. */
export class WarningCover {
  readonly #known = new Map<string, { readonly key: string; readonly collision: CollisionMap; readonly ground: readonly CombatPoint[] | null }>();
  reached(who: string, ability: CombatAbilityFields, cast: AbilityCast, shelters: readonly Shelter[], collision: CollisionMap): readonly CombatPoint[] | null {
    const key = `${cast.startedTick}:${cast.originX}:${cast.originY}:${cast.targetX}:${cast.targetY}:${shelters.map(({ id }) => id).join()}`, known = this.#known.get(who);
    if (known?.key === key && known.collision === collision) return known.ground;
    const ground = groundReached(ability, cast, shelters, collision);
    this.#known.set(who, { key, collision, ground });
    return ground;
  }
  /** Forgets whoever no longer strikes. */
  keep(striking: ReadonlySet<string>): void { for (const who of this.#known.keys()) if (!striking.has(who)) this.#known.delete(who); }
}
