import { besideTreasure, hashSeedParts, runtimeItemHasTag, runtimeResourceDefinition, treasureChunks, treasureDistanceFits, treasureMayMove, treasureNumbers, type ContentRegistry, type SkillCheckSeedPart, type TreasurePlace } from '@orchard/sim';
import type { Identity } from 'spacetimedb';
import type { WorldReducerContext } from './index.js';

/** The cross on the treasure map of a character (`treasure-maps.ts` in `@orchard/sim`). One at a time: the next map gets its cross when this one is dug up. */

type Database = Pick<WorldReducerContext['db'], 'treasure_spot' | 'world_resource'>;
export interface TreasureGround {
  readonly spaceId: number; readonly sizeTiles: number;
  /** Whether somebody could stand and dig on this tile. */ readonly open: (tileX: number, tileY: number) => boolean;
  /** A tree of the world that the map of today does not show. */ readonly hidden: (resourceId: bigint) => boolean;
}

/** A tile at the foot of a full-grown tree, a walk away from here. Null where no such tree stands. */
export function chooseTreasure(db: Database, registry: ContentRegistry, here: TreasurePlace, ground: TreasureGround, seed: readonly SkillCheckSeedPart[]): (TreasurePlace & { readonly beside: string }) | null {
  let count = 0; const roll = () => hashSeedParts([...seed, 'treasure', count++]) / 2 ** 32, numbers = treasureNumbers(registry);
  for (const { chunkX, chunkY } of treasureChunks(numbers, here, ground.sizeTiles, roll)) {
    const trees = [...db.world_resource.by_chunk.filter([ground.spaceId, chunkX, chunkY])].filter((row) => !row.depleted && row.growthStage >= 3 && !ground.hidden(row.id)
      && runtimeResourceDefinition(registry, row)?.tags.includes('resource.tree') === true).sort((left, right) => (left.id < right.id ? -1 : 1));
    for (let start = Math.floor(roll() * trees.length), step = 0; step < trees.length; step += 1) {
      const tree = trees[(start + step) % trees.length]!, place = { tileX: tree.tileX, tileY: tree.tileY + 1 };
      if (treasureDistanceFits(numbers, here, place) && ground.open(place.tileX, place.tileY)) return { ...place, beside: tree.kind };
    }
  }
  return null;
}

/** Reads a treasure map: digs where the cross is, or gives the map a cross. The caller takes the map and the shovel out of the row it hands over. */
export function readTreasureMap(db: Database, registry: ContentRegistry, input: {
  readonly identity: Identity; readonly here: TreasurePlace; readonly ground: TreasureGround; readonly hasShovel: boolean; readonly nowMicros: bigint; readonly seed: readonly SkillCheckSeedPart[];
}, refuse: (code: string) => never): 'read' | 'dug' {
  const { identity, here, ground, nowMicros } = input, numbers = treasureNumbers(registry), row = db.treasure_spot.identity.find(identity);
  if (row !== null && row.spaceId === ground.spaceId && besideTreasure(numbers, here, row)) {
    if (!input.hasShovel) return refuse('treasure_needs_shovel');
    db.treasure_spot.identity.delete(identity); return 'dug';
  }
  if (row !== null && !treasureMayMove(numbers, row.readMicros, nowMicros)) return refuse('treasure_far');
  const spot = chooseTreasure(db, registry, here, ground, input.seed); if (spot === null) return refuse('treasure_nowhere');
  const next = { identity, spaceId: ground.spaceId, ...spot, readMicros: nowMicros };
  if (row === null) db.treasure_spot.insert(next); else db.treasure_spot.identity.update(next);
  return 'read';
}

export const isShovel = (registry: ContentRegistry, itemKind: string): boolean => runtimeItemHasTag(registry, itemKind, 'tool.dig');
