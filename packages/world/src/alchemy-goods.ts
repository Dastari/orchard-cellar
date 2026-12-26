import { TILE_SIZE_FIXED, type ContentRegistry, runtimeResourceDefinition } from '@orchard/sim';
import { SenderError, table, t } from 'spacetimedb/server';
import type { WorldReducerContext as Context } from './index.js';
import { plantFed } from './plant-care.js';

/** Each animal has its own allowance, even when different people tend it. */
export const animal_tonic = table({ name: 'animal_tonic' }, {
  npcId: t.u64().primaryKey(), left: t.u8(), nextMicros: t.u64(),
});
export function offerTonic(ctx: Context, npcId: bigint): void {
  const before = ctx.db.animal_tonic.npcId.find(npcId), now = ctx.timestamp.microsSinceUnixEpoch;
  if (before && (before.left > 0 || before.nextMicros > now)) throw new SenderError('tonic_already_given');
  const row = { npcId, left: 3, nextMicros: now + 86_400_000_000n };
  if (before) ctx.db.animal_tonic.npcId.update(row);
  else ctx.db.animal_tonic.insert(row);
}

/** Only an actual gathering spends a use. It changes neither readiness nor stars. */
export function tonicExtra(ctx: Context, npcId: bigint): number {
  const tonic = ctx.db.animal_tonic?.npcId.find(npcId);
  if (!tonic || !tonic.left) return 0;
  ctx.db.animal_tonic.npcId.update({ ...tonic, left: tonic.left - 1 });
  return 1;
}

type Crop = NonNullable<ReturnType<Context['db']['world_crop']['id']['find']>>;
interface FeedBed {
  readonly crop: (x: number, y: number) => Crop;
  readonly canFeedTree: (x: number, y: number) => boolean;
  readonly chunk: (fixed: number) => number;
}

/** A dry or occupied tile does not spoil its neighbours. Never swallow a failed permission check. */
export function feedBed(ctx: Context, registry: ContentRegistry, spaceId: number, tileX: number, tileY: number, tick: bigint, rules: FeedBed): void {
  const skip = new Set(['not_tilled', 'crop_not_found', 'crop_already_composted', 'crop_already_mature', 'farm_tile_out_of_range', 'owner_only_compost', 'homestead_owner_required']);
  const chunks = new Set<string>();
  let fed = 0;
  for (let y = tileY - 1; y <= tileY + 1; y++) for (let x = tileX - 1; x <= tileX + 1; x++) {
    const cx = rules.chunk(x * TILE_SIZE_FIXED), cy = rules.chunk(y * TILE_SIZE_FIXED);
    const key = `${cx},${cy}`;
    if (!chunks.has(key)) {
      chunks.add(key);
      for (const tree of ctx.db.world_resource.by_chunk.filter([spaceId, cx, cy])) {
        if (Math.abs(tree.tileX - tileX) > 1 || Math.abs(tree.tileY - tileY) > 1
          || !runtimeResourceDefinition(registry, tree)?.fruitHarvest || !rules.canFeedTree(tree.tileX, tree.tileY)) continue;
        const before = ctx.db.plant_care.resourceId.find(tree.id), after = plantFed(registry, tree, before, tick);
        if (!after) continue;
        if (before) ctx.db.plant_care.resourceId.update(after); else ctx.db.plant_care.insert(after);
        fed++;
      }
    }
    let crop: Crop;
    try { crop = rules.crop(x, y); }
    catch (error) {
      if (error instanceof SenderError && skip.has(error.message)) continue;
      throw error;
    }
    ctx.db.world_crop.id.update(crop);
    fed++;
  }
  if (!fed) throw new SenderError('nothing_to_feed');
}
