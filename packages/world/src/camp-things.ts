import { campThingPlans, isCampThingId, runtimeLandmarkPlaceablePlans, SURVIVAL_CHUNK_TILES, type CampThingPlan, type ContentRegistry } from '@orchard/sim';

/** What a row of `world_placeable` says about where it stands. */
interface Standing { readonly id: bigint; readonly tileX: number; readonly tileY: number; readonly definitionId: string; readonly lit: boolean; readonly carriedBy?: unknown }
export interface CampGrounds<Row extends Standing> {
  readonly find: (id: bigint) => Row | null;
  /** Everything of the world's own, to find what the content no longer names. */
  readonly own: () => Iterable<Row>;
  /** Somebody stands here, or something of a player does. */
  readonly taken: (plan: CampThingPlan) => boolean;
  readonly put: (plan: CampThingPlan) => void;
  readonly light: (row: Row, lit: boolean) => void;
  readonly remove: (row: Row) => void;
}
const tidied = new WeakSet<ContentRegistry>();

/**
 * Puts up what the content says stands in a camp, takes away what it no longer names, and keeps the fires going: whoever puts one
 * out finds it lit again after a while. Changes nothing when everything stands.
 */
export function settleCampThings<Row extends Standing>(registry: ContentRegistry, grounds: CampGrounds<Row>): void {
  const plans = campThingPlans(registry);
  for (const plan of plans) {
    const row = grounds.find(plan.id);
    if (row !== null && row.definitionId !== plan.object) grounds.remove(row);
    if (row === null || row.definitionId !== plan.object) { if (!grounds.taken(plan)) grounds.put(plan); }
    else if (row.lit !== plan.lit) grounds.light(row, plan.lit);
  }
  if (tidied.has(registry)) return;
  // Two stations of houses were given numbers from this range long ago; they belong to their room and stay.
  const wanted = new Set([...plans.map(({ id }) => id), ...runtimeLandmarkPlaceablePlans(registry).map(({ runtimeId }) => runtimeId)]);
  for (const row of [...grounds.own()]) if (isCampThingId(row.id) && !wanted.has(row.id)) grounds.remove(row);
  tidied.add(registry);
}
/** The tiles a thing stands on: the first one and those to its right and below, by its footprint. */
export function campThingTiles({ definition, tileX, tileY }: Pick<CampThingPlan, 'definition' | 'tileX' | 'tileY'>): readonly { readonly tileX: number; readonly tileY: number }[] {
  const rows = definition.components.collision?.footprint ?? [[15]];
  return rows.flatMap((row, y) => row.map((_, x) => ({ tileX: tileX + x, tileY: tileY + y })));
}
/** The row of something that nobody made. */
export const campThingRow = <Owner>({ id, spaceId, object, tileX, tileY, lit }: CampThingPlan, placedBy: Owner) => ({
  id, kind: object.slice('object:'.length), tileX, tileY, chunkX: Math.floor(tileX / SURVIVAL_CHUNK_TILES), chunkY: Math.floor(tileY / SURVIVAL_CHUNK_TILES), spaceId,
  placedBy, facing: 'down', open: false, lit, definitionId: object, stateJson: '{}', carriedBy: undefined,
  smeltStartTick: undefined, barrelSealedTick: undefined, barrelSealedBy: undefined, cookStartTick: undefined, cookStartedBy: undefined, cookInputKind: undefined,
  processStartTick: undefined, processStartedBy: undefined, processInputKind: undefined,
});
