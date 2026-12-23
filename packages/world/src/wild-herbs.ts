import { AUTHORITY_HZ, TOPSIDE_SPACE_ID, wildPlantSites, type CollisionMap, type ContentRegistry, type GeneratedSurvivalResource } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** Wild plants stand at written places (`wild` of a resource) and come back by themselves some time after they were picked. */
type ResourceRow = NonNullable<ReturnType<Context['db']['world_resource']['id']['find']>>;
const SWEEP_TICKS = BigInt(5 * AUTHORITY_HZ);

/** A place keeps its plant only while the land there is open ground. */
function openGround(ground: CollisionMap, tileX: number, tileY: number): boolean {
  return (ground.blocked[(tileY - (ground.originY ?? 0)) * ground.width + tileX - (ground.originX ?? 0)] ?? 1) === 0;
}

function somethingStands(ctx: Context, row: ResourceRow): boolean {
  const here = (thing: { readonly tileX: number; readonly tileY: number; readonly carriedBy?: unknown }) =>
    thing.tileX === row.tileX && thing.tileY === row.tileY && thing.carriedBy === undefined;
  const chunk = [TOPSIDE_SPACE_ID, row.chunkX, row.chunkY] as const;
  return [...ctx.db.world_placeable.by_chunk.filter([...chunk])].some(here) || [...ctx.db.world_chest.by_chunk.filter([...chunk])].some(here);
}

export function stepWildPlants(ctx: Context, tick: bigint, ground: CollisionMap | undefined, registry: ContentRegistry,
  freshRow: (resource: GeneratedSurvivalResource, registry: ContentRegistry) => ResourceRow): void {
  // Without a verified island nothing is known about the ground.
  if (ground === undefined || tick % SWEEP_TICKS !== 0n) return;
  for (const { id, tileX, tileY, definition } of wildPlantSites(registry)) {
    const row = ctx.db.world_resource.id.find(id);
    const open = openGround(ground, tileX, tileY);
    if (row !== null && (!open || row.tileX !== tileX || row.tileY !== tileY || row.definitionId !== definition.id)) {
      ctx.db.world_resource.id.delete(id);
    } else if (row !== null) {
      if (row.depleted && row.respawnAtTick <= tick && !somethingStands(ctx, row)) {
        ctx.db.world_resource.id.update({ ...row, health: definition.health.initial, depleted: false, respawnAtTick: 0n,
          activationOrdinal: (row.activationOrdinal + 1) >>> 0 });
      }
      continue;
    }
    if (!open) continue;
    const fresh = freshRow({ id: Number(id), kind: definition.runtimeKind, tileX, tileY } as GeneratedSurvivalResource, registry);
    if (!somethingStands(ctx, fresh)) ctx.db.world_resource.insert(fresh);
  }
}
