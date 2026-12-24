/**
 * The rule of `@orchard/sim` map-change for two whole maps, as a release and Studio have them. The world itself asks the same rule with the
 * islands it serves (`packages/world/src/map-change-check.ts`). `scripts/map-change-rows.ts` asks this for a release, Studio before a map may go live.
 */
import {
  camelCase, createMapChangeGround, legacySurfaceOreSlot, mapStreetlampPlans, resolvedMapCellAt, rowsOnChangedGround, terrainDocumentForMapV3,
  type MapChangeBox, type MapChangeGround, type MapChangeReport, type MapChangeRow, type MapChangeRowTables, type MapDocumentV3, type MapTile,
} from '@orchard/sim';
import { mapCollision } from './island-walker.js';
import { liveMapObjectCollisionObstacles } from './live-map-runtime.js';

export { camelCase, MAP_CHANGE_TABLES } from '@orchard/sim';
export type { MapChangeBox, MapChangeReport, MapChangeRow, MapChangeRowFate, MapChangeRowReport, MapChangeRowTables, MapChangeTable } from '@orchard/sim';

/** The ground of a map. `within`: only walk inside this box. */
export function mapChangeGround(map: MapDocumentV3, within?: MapChangeBox): MapChangeGround {
  const terrain = terrainDocumentForMapV3(map);
  return createMapChangeGround({ ...mapCollision(map), obstacles: liveMapObjectCollisionObstacles(map) }, (x, y) => {
    const cell = resolvedMapCellAt(terrain, x, y), own = map.cells[`${x},${y}`];
    return `${cell.surface}/${cell.feature}/${own?.biome ?? ''}/${own?.parts?.find(part => part.slot === 'surface')?.family ?? ''}`;
  }, within, (x, y) => resolvedMapCellAt(terrain, x, y).surface === 'water');
}

/** The rows without the wild trees that the map takes away on purpose, and without ore: the world gives that another place as soon as its ground is closed. */
function withoutHidden(tables: MapChangeRowTables, { generatedSuppressions }: MapDocumentV3): MapChangeRowTables {
  const hidden = new Set(generatedSuppressions), stays = (row: MapChangeRow) => !hidden.has(`resource-${String(row['id'])}`)
    && legacySurfaceOreSlot({ id: BigInt(String(row['id'])), kind: String(row['kind']), spaceId: Number(row['spaceId'] ?? row['space_id'] ?? 0) }) === null;
  return Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, camelCase(name) === 'worldResource' ? rows.filter(stays) : rows]));
}

/** Every row inside the box, with what the new map does to it. `start` is a tile, or several, that everyone can reach on both maps. */
export function rowsUnderMapChange(before: MapDocumentV3, after: MapDocumentV3, tables: MapChangeRowTables, box: MapChangeBox, start: MapTile | readonly MapTile[],
  /** Tiles where people arrive, which must stay open. */ landings: readonly MapTile[] = []): MapChangeReport {
  return rowsOnChangedGround({ before: mapChangeGround(before, box), after: mapChangeGround(after, box), tables: withoutHidden(tables, after), box, landings, lamps: mapStreetlampPlans(after),
    starts: (typeof start[0] === 'number' ? [start] : start) as readonly MapTile[],
    // A map may move wild trees; they are judged where they come to stand. A tree the new map no longer names goes back to its first place.
    moved: new Map([...(before.resourcePlacements ?? []).map(({ id, originTileX, originTileY }) => [id, [originTileX, originTileY] as const] as const), ...(after.resourcePlacements ?? []).map(({ id, tileX, tileY }) => [id, [tileX, tileY] as const] as const)]) });
}
