import type { MapBiomeId } from './biomes.js';

/** What a shovel brings up from open ground. The loot table is `loot:dig_<ground>`. */
export type DigGround = 'sand' | 'clay';

const SAND: ReadonlySet<string> = new Set<MapBiomeId>(['beach', 'desert', 'desert_shore', 'black_beach']);
const FRESH_WATER: ReadonlySet<string> = new Set<MapBiomeId>(['freshwater', 'oasis_water']);
const ANY_WATER: ReadonlySet<string> = new Set<MapBiomeId>(['water', 'freshwater', 'oasis_water', 'waterfall']);

/** Sand lies on beaches and in the desert. Clay lies in the shallow edge of
 * rivers and ponds: fresh water that touches land. The sea has none. */
export function digGroundAt(
  biomeAt: (tileX: number, tileY: number) => string | null,
  tileX: number,
  tileY: number,
): DigGround | null {
  const biome = biomeAt(tileX, tileY);
  if (biome === null) return null;
  if (SAND.has(biome)) return 'sand';
  if (!FRESH_WATER.has(biome)) return null;
  for (let y = -1; y <= 1; y += 1) for (let x = -1; x <= 1; x += 1) {
    const near = x === 0 && y === 0 ? null : biomeAt(tileX + x, tileY + y);
    if (near !== null && !ANY_WATER.has(near)) return 'clay';
  }
  return null;
}
