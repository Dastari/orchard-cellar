/**
 * The ground that painted forest closes. The tiles the trunks stand on are closed, and nothing else: whoever stands behind a tree is covered by it, not
 * stopped by it. Inside a forest whole tiles are closed; at its edge the painter says which quarters of a tile a trunk takes.
 */
import { TERRAIN_PICTURE_SQUARE } from '@orchard/sim/terrain-pictures';
import { canonicalCell, mapCellKey, type MapCellOverride, type MapDocumentV3CellOverride } from '@orchard/sim';
import { WOOD_COVERED, WOOD_WAY, type WoodEdge } from '@orchard/terrain-painter/wood';
import { WOOD_SLOT, woodTiles, type WoodTerrain } from '@orchard/engine/map-painting/wood-pictures';
import type { SquarePlace } from '@orchard/engine/map-painting/ground-pictures';

/** Why a tile is blocked. A tile that is blocked for any other reason stays as it is. */
export const WOOD_REASON = 'forest';
const SOLID = 'solid', HIGHEST = 15;

/** A square and the edges its painting gave: none for a square without a picture. */
export interface JudgedSquare extends SquarePlace { readonly edges: readonly WoodEdge[] }

/** Everything there is to judge on a map: squares near a forest are not enough, because one that was cut down leaves closed ground behind. */
export function squaresToJudge(cells: Readonly<Record<string, MapCellOverride>>, terrain: WoodTerrain, squares: readonly SquarePlace[]): readonly SquarePlace[] {
  const { level } = woodTiles(terrain), size = TERRAIN_PICTURE_SQUARE, found = new Map(squares.map(({ squareX, squareY }) => [`${squareX},${squareY}`, { squareX, squareY }]));
  for (const [key, { collisionReason, parts }] of Object.entries(cells)) {
    if (collisionReason !== WOOD_REASON && parts?.some(({ slot }) => slot === SOLID || slot === WOOD_SLOT) !== true) continue;
    const [x, y] = key.split(',').map(Number) as [number, number], squareX = Math.floor(x / size), squareY = Math.floor((y - level(x, y)) / size);
    found.set(`${squareX},${squareY}`, { squareX, squareY });
  }
  return [...found.values()];
}

/**
 * The cells of a map that have to change so that the ground is closed as painted, each as it should be; an empty one can go. Nothing changes on a map
 * that is right. `other`: quarters of a tile that something else closes, the foot of a wall for instance, as sixteen bits like those of `solid`.
 */
export function woodCellChanges(cells: Readonly<Record<string, MapCellOverride>>, terrain: WoodTerrain, judged: readonly JudgedSquare[], other: (x: number, y: number) => number = () => 0): ReadonlyMap<string, MapCellOverride> {
  const { level, wood } = woodTiles(terrain), left = terrain.originX ?? 0, top = terrain.originY ?? 0, size = TERRAIN_PICTURE_SQUARE, changes = new Map<string, MapCellOverride>();
  for (const { squareX, squareY, edges } of judged) {
    const edge = new Map(edges.map(({ x, y, solid }) => [mapCellKey(x, y), solid]));
    for (let y = squareY * size; y < (squareY + 1) * size + HIGHEST; y += 1) for (let x = squareX * size; x < (squareX + 1) * size; x += 1) {
      const row = y - level(x, y);
      if (row < squareY * size || row >= (squareY + 1) * size || x < left || y < top || x >= left + terrain.width || y >= top + terrain.height) continue;
      const key = mapCellKey(x, y), cell = cells[key] ?? {}, name = wood(x, y), tree = name !== null && name !== WOOD_WAY && name !== WOOD_COVERED;
      const beside = tree && [wood(x - 1, y), wood(x + 1, y), wood(x, y - 1), wood(x, y + 1)].includes(WOOD_COVERED);
      const quarters = beside || name === WOOD_COVERED ? undefined : edge.get(key);
      const bits = (quarters === undefined ? 0 : parseInt(quarters, 16)) | other(x, y), whole = (tree && quarters === undefined) || bits === 0xffff;
      const solid = whole || bits === 0 ? undefined : bits.toString(16).padStart(4, '0');
      const { collision, collisionReason, parts = [], ...rest } = cell, ours = collisionReason === WOOD_REASON, others = collision === 'force_block' && !ours;
      const place = parts.findIndex(({ slot }) => slot === SOLID), part = { slot: SOLID, family: solid } as const;
      const kept = solid === undefined ? parts.filter(({ slot }) => slot !== SOLID) : place < 0 ? [...parts, { ...part, family: solid }] : parts.map((one, at) => at === place ? { ...part, family: solid } : one);
      const next = canonicalCell({ ...rest, parts: kept, ...(others || (!whole && !ours) ? { ...(collision === undefined ? {} : { collision }), ...(collisionReason === undefined ? {} : { collisionReason }) } : whole ? { collision: 'force_block', collisionReason: WOOD_REASON } : {}) });
      if (JSON.stringify(next) === JSON.stringify(canonicalCell(cell))) continue;
      // The kind of land is a field that `canonicalCell` does not know.
      const { biome } = cell as MapDocumentV3CellOverride, found: MapDocumentV3CellOverride = biome === undefined ? next : { ...next, biome };
      changes.set(key, found);
    }
  }
  return changes;
}
