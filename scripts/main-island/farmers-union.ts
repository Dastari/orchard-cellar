/**
 * The Farmers' Union on the main island, south-west of the Middle Stone (wiki: Roadmap/Guilds/Farmers' Union):
 * the long thatched hall with its cart gateway (374, 409; hall x 369-378), cobble yard, public weighbridge
 * (x 380-384 at y 413) with its steelyard, harvest table and bench, and the fenced trial garden (x 363-378, y 415-421)
 * with eight raised beds.
 *
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/farmers-union.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 *
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it.
 * Refuses when a player has settled on the site, when a fruit tree would be lost, or for any reason of map-change-make.ts.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  activeSurvivalLandmarks, bootstrapContentRows, buildContentRegistry,
  generateSurvivalProceduralDecorations, legacySurfaceOreSlot, normalizeMapDocumentV3,
  objectBounds, parseMapDocumentV3, resolveBoundaryCells, SURVIVAL_WORLD_SEED,
  TOPSIDE_SPACE_ID, wildKindOf,
  type BoundaryCell, type CellPart, type ContentDefinitionRow, type ContentRegistry,
  type MapDocumentV3, type MapDocumentV3CellOverride, type MapObjectInstance,
  type MapPrefabDocumentV2, type MapResourcePlacement,
} from '../../packages/sim/src/index.js';
import { rowPlaces, takenTiles } from '../map-change-room.js';
import type { Row, RowTables } from '../map-change-rows.js';
import { makeMapChange } from '../map-change-make.js';
import { isWildTree, type ArtEntry } from './change.js';
import { GroundPlan, key, MAIN_PLACE } from './ground.js';

type Tile = readonly [x: number, y: number];

export const FARMERS_UNION_FRAME = { minX: 361, minY: 394, maxX: 394, maxY: 423 } as const;
export const FARMERS_UNION_GATEWAY: Tile = [374, 409];
export const FARMERS_UNION_DOORSTEP: Tile = [374, 410];
export const FARMERS_UNION_WEIGHBRIDGE: Tile = [382, 413];
export const FARMERS_UNION_GARDEN_GATE: readonly Tile[] = [[373, 415], [374, 415]];

const MARK = 'farmers-union-';
const COBBLE: CellPart = { slot: 'surface', family: 'village_setts' };

const ellipse = (x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean =>
  ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 < 1;
const box = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean =>
  x >= x0 && y >= y0 && x <= x1 && y <= y1;

/** Cobble forecourt in front of the hall and over to the weighbridge (`unionplace.mjs`). */
export const isUnionCobble = (x: number, y: number): boolean =>
  ellipse(x, y, 374.5, 411.4, 8.9, 2.7) || box(x, y, 379, 411, 385, 413);

/** Dirt walks inside the trial garden and into the cobble yard (`unionplace.mjs`, two tiles wide to satisfy ground rules). */
export const isUnionGardenPath = (x: number, y: number): boolean =>
  !isUnionCobble(x, y) && (box(x, y, 373, 414, 374, 420) || ((y === 418 || y === 419) && x > 363 && x < 378));

/** Active built site cleared of wild trees, loose stones and procedural tufts.
 * Keeps clear of the Middle Stone (386,398) and the existing roadside workbench at 391,412. */
export const inUnionBuiltSite = (x: number, y: number): boolean =>
  box(x, y, 364, 405, 385, 414)
  || box(x, y, 363, 415, 378, 421)
  || box(x, y, 389, 414, 393, 415);

/** Trial garden white picket fence perimeter (x 363..378, y 415..421), open at 373..374, 415. */
export function trialGardenFenceCells(): readonly BoundaryCell[] {
  const cells: BoundaryCell[] = [];
  for (let y = 415; y <= 421; y += 1) {
    for (let x = 363; x <= 378; x += 1) {
      const edge = y === 415 || y === 421 || x === 363 || x === 378;
      const gate = y === 415 && (x === 373 || x === 374);
      if (edge && !gate) cells.push({ tileX: x, tileY: y, family: 'picket' });
    }
  }
  return cells;
}

interface PlacementSpec {
  readonly art: string;
  readonly at: Tile;
  readonly flat?: true;
}

/** Static scenery placements matching the approved `unionplace.mjs` drawing.
 * The roadside hay bales stand two tiles south of the drawing's 390,412 so the live workbench at 391,412 stays clear. */
export const FARMERS_UNION_THINGS: readonly PlacementSpec[] = [
  { art: 'building_farmers_union_hall', at: FARMERS_UNION_GATEWAY },
  { art: 'prop_farmers_union_weighbridge', at: FARMERS_UNION_WEIGHBRIDGE, flat: true },
  { art: 'prop_farmers_union_steelyard', at: [382, 411] },
  { art: 'prop_farmers_union_sacks_5', at: [368, 410] },
  { art: 'prop_farmers_union_barrel', at: [370, 410] },
  { art: 'prop_isle_crate', at: [378, 410] },
  { art: 'prop_farmers_union_sacks_3', at: [380, 410] },
  { art: 'prop_farmers_union_long_table', at: [367, 413] },
  { art: 'prop_farmers_union_bench', at: [367, 414] },
  // Trial garden: eight raised beds (seven healthy, one grey with black-dot tag at 371, 420).
  { art: 'prop_farmers_union_bed_wheat', at: [365, 417] },
  { art: 'prop_farmers_union_bed_cabbage', at: [368, 417] },
  { art: 'prop_farmers_union_bed_vine', at: [371, 417] },
  { art: 'prop_farmers_union_bed_wheat', at: [376, 417] },
  { art: 'prop_farmers_union_bed_vine', at: [365, 420] },
  { art: 'prop_farmers_union_bed_wheat', at: [368, 420] },
  { art: 'prop_farmers_union_bed_grey', at: [371, 420] },
  { art: 'prop_farmers_union_bed_cabbage', at: [376, 420] },
  // Straw bales east of the south road, clear of the live workbench at 391,412.
  { art: 'prop_farmers_union_bales_3', at: [390, 414] },
  { art: 'prop_farmers_union_bales_1', at: [392, 415] },
];

/** Specimen wild trees placed around the yard from wild trees cleared inside the site. */
export const SPECIMEN_TREES: readonly (readonly [kind: string, at: Tile])[] = [
  ['tree_oak', [390, 407]],
  ['tree_birch', [392, 417]],
  ['tree_oak', [364, 398]],
  ['tree_birch', [380, 394]],
];

/** Every asset placed by this map step (for publish pre-flight validation). */
export const FARMERS_UNION_PIECES: readonly string[] = [...new Set([
  ...FARMERS_UNION_THINGS.map(({ art }) => art),
  ...resolveBoundaryCells(trialGardenFenceCells()).map(({ assetName }) => assetName),
])];

/** Places every visitor must be able to walk to from the Middle Stone arrival and back. */
export const FARMERS_UNION_GOALS: readonly Tile[] = [
  FARMERS_UNION_DOORSTEP,
  [371, 411], // before the slate of prices
  [376, 411], // before the side door
  [367, 412], // north side of the harvest table
  [364, 413], // west end of the cobble yard
  FARMERS_UNION_WEIGHBRIDGE, // on the weighbridge deck
  [383, 411], // beside the steelyard
  [373, 415], // trial garden gate, west tile
  [374, 415], // trial garden gate, east tile
  [368, 416], // inside trial garden (preserves existing player spawn)
  [368, 418], // trial garden cross path, west
  [376, 418], // trial garden cross path, east
  [374, 404], // behind the hall
  [386, 400], // Middle Stone arrival
];

/** Scenery prefab whose blocked cells match its feet in `object-bounds.json`. */
function sceneryPrefab(art: ArtEntry, flat: boolean, assetRegistryRevision: string): MapPrefabDocumentV2 {
  const feet = flat ? [] : objectBounds(art.name)?.feet ?? [];
  if (!flat && feet.length === 0) throw new Error(`${art.name} has no feet in object-bounds.json`);
  const left = Math.min(0, ...feet.map(([l]) => Math.floor((l + 8) / 16)));
  const right = Math.max(0, ...feet.map(([, , r]) => Math.floor((r + 7) / 16)));
  const up = Math.max(0, ...feet.map(([, t]) => Math.ceil(-t / 16) - 1));
  const pivot = { tileX: -left, tileY: up };
  const touched = new Set(feet.flatMap(([l, t, r, b]) => {
    const list: string[] = [];
    for (let y = Math.floor((t + 16) / 16); y <= Math.min(0, Math.floor((b + 15) / 16)); y += 1) {
      for (let x = Math.floor((l + 8) / 16); x <= Math.floor((r + 7) / 16); x += 1) list.push(key(x + pivot.tileX, y + pivot.tileY));
    }
    return list;
  }));
  return {
    schemaVersion: 2, kind: 'map_prefab', id: `isle-${art.name.replaceAll('_', '-')}`, title: art.name,
    width: right - left + 1, height: up + 1, tileSize: 16, pivot, revision: 1, assetRegistryRevision,
    tags: ['authored.scenery'], collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' },
    behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, ...pivot, elevation: 0, layer: flat ? 'ground' : 'object', quarterTurns: 0, flipX: false }],
    cells: [...touched].map(tile => {
      const [tileX, tileY] = tile.split(',').map(Number) as [number, number];
      return { id: `solid-${tileX}-${tileY}`, tileX, tileY, elevation: 0, collisionMask: 65535 };
    }),
  };
}

/** Single-tile solid prefab for a white picket fence segment. */
const picketPrefab = (art: ArtEntry, assetRegistryRevision: string): MapPrefabDocumentV2 => ({
  schemaVersion: 2, kind: 'map_prefab', id: `isle-${art.name.replaceAll('_', '-')}`, title: art.name,
  width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision,
  tags: ['authored.scenery'], collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' },
  behaviors: [{ kind: 'static' }],
  placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
  cells: [{ id: 'solid-0-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 65535 }],
});

export interface FarmersUnionBuild {
  readonly document: MapDocumentV3;
  readonly plan: GroundPlan;
  readonly cobbleTiles: number;
  readonly pathTiles: number;
  readonly fenceTiles: number;
  readonly felled: readonly Row[];
  readonly moved: readonly MapResourcePlacement[];
  readonly ore: readonly Row[];
  readonly rocks: number;
}

export function buildFarmersUnion(
  map: MapDocumentV3,
  tables: RowTables,
  registry: ContentRegistry,
  art: readonly ArtEntry[],
  assetRegistryRevision: string,
): FarmersUnionBuild {
  if (map.objects.some(({ id }) => id.startsWith(MARK))) throw new Error('the Farmers\' Union is already built on this map');

  const settled = rowPlaces(tables).filter(({ table, tileX, tileY }) =>
    inUnionBuiltSite(tileX, tileY)
    && ['world_placeable', 'world_chest', 'world_crop', 'world_hive', 'farm_parcel', 'homestead'].includes(table),
  );
  if (settled.length > 0) {
    throw new Error(`somebody has settled on the Farmers' Union site: ${settled.slice(0, 6).map(({ table, tileX, tileY }) => `${table} at ${tileX},${tileY}`).join(', ')}`);
  }

  const plan = new GroundPlan(map);
  let cobbleTiles = 0, pathTiles = 0;
  for (let y = FARMERS_UNION_FRAME.minY; y <= FARMERS_UNION_FRAME.maxY; y += 1) {
    for (let x = FARMERS_UNION_FRAME.minX; x <= FARMERS_UNION_FRAME.maxX; x += 1) {
      if (isUnionCobble(x, y)) {
        plan.set(x, y, 'paving', 0);
        cobbleTiles += 1;
      } else if (isUnionGardenPath(x, y)) {
        plan.set(x, y, 'dirt_terrace', 0);
        pathTiles += 1;
      }
    }
  }

  const ground = plan.document();
  const cells: Record<string, MapDocumentV3CellOverride> = { ...ground.cells };
  for (let y = FARMERS_UNION_FRAME.minY; y <= FARMERS_UNION_FRAME.maxY; y += 1) {
    for (let x = FARMERS_UNION_FRAME.minX; x <= FARMERS_UNION_FRAME.maxX; x += 1) {
      if (isUnionCobble(x, y)) {
        cells[key(x, y)] = { ...cells[key(x, y)], elevation: 0, surface: 'stone', biome: 'paving', parts: [COBBLE] };
      }
    }
  }

  const knownPrefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab]));
  const newPrefabs = new Map<string, MapPrefabDocumentV2>();
  const ensurePrefab = (prefab: MapPrefabDocumentV2): MapPrefabDocumentV2 => {
    const existing = knownPrefabs.get(prefab.id);
    if (existing !== undefined) return existing;
    const queued = newPrefabs.get(prefab.id);
    if (queued !== undefined) return queued;
    newPrefabs.set(prefab.id, prefab);
    return prefab;
  };
  const artOf = (name: string): ArtEntry => {
    const entry = art.find(item => item.name === name);
    if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`);
    return entry;
  };

  const objects: MapObjectInstance[] = [];
  for (const { art: name, at: [tileX, tileY], flat = false } of FARMERS_UNION_THINGS) {
    const prefab = ensurePrefab(sceneryPrefab(artOf(name), flat, assetRegistryRevision));
    objects.push({
      id: `${MARK}${name.replace(/^(?:building|prop)_(?:farmers_union|isle)_/u, '').replaceAll('_', '-')}-${tileX}-${tileY}`,
      prefabId: prefab.id,
      prefabRevision: prefab.revision,
      tileX,
      tileY,
      elevation: 0,
      layer: flat ? 'ground' : 'objects',
      quarterTurns: 0,
      flipX: false,
      enabled: true,
    });
  }

  const fenceResolved = resolveBoundaryCells(trialGardenFenceCells());
  for (const { tileX, tileY, assetName } of fenceResolved) {
    const prefab = ensurePrefab(picketPrefab(artOf(assetName), assetRegistryRevision));
    objects.push({
      id: `${MARK}picket-${tileX}-${tileY}`,
      prefabId: prefab.id,
      prefabRevision: prefab.revision,
      tileX,
      tileY,
      elevation: 0,
      layer: 'objects',
      quarterTurns: 0,
      flipX: false,
      enabled: true,
    });
  }

  // Wild trees, loose stones and branches inside the built site.
  const hidden = new Set(map.generatedSuppressions);
  const placements = new Map((map.resourcePlacements ?? []).map(p => [p.id, p]));
  const worldResources = (tables.world_resource ?? []).filter(row => Number(row.spaceId ?? 0) === 0);
  const effectivePos = (row: Row): Tile => {
    const moved = placements.get(String(row.id));
    return moved === undefined ? [Number(row.tileX), Number(row.tileY)] : [moved.tileX, moved.tileY];
  };
  const ore: Row[] = [];
  const going: Row[] = [];
  for (const row of worldResources) {
    const id = String(row.id);
    if (hidden.has(`resource-${id}`)) continue;
    const [tx, ty] = effectivePos(row);
    if (!inUnionBuiltSite(tx, ty)) continue;
    if (legacySurfaceOreSlot({ id: BigInt(id), spaceId: 0, kind: String(row.kind) }, registry) !== null) {
      ore.push(row);
      continue;
    }
    going.push(row);
  }

  const occupied = new Set(takenTiles(tables, new Set(going.map(({ id }) => String(id)))));
  for (const { tileX, tileY } of objects) occupied.add(key(tileX, tileY));
  const moved: MapResourcePlacement[] = [];
  for (const [wantKind, [tileX, tileY]] of SPECIMEN_TREES) {
    if (occupied.has(key(tileX, tileY))) continue;
    const tree = going.find(row => String(row.kind) === wantKind) ?? going.find(row => isWildTree(row) && /^tree_(oak|birch|spruce)$/u.test(String(row.kind)));
    if (tree === undefined) continue;
    const id = String(tree.id);
    const first = placements.get(id);
    const placement: MapResourcePlacement = {
      ...first,
      id,
      originTileX: first?.originTileX ?? Number(tree.tileX),
      originTileY: first?.originTileY ?? Number(tree.tileY),
      tileX,
      tileY,
    };
    going.splice(going.indexOf(tree), 1);
    placements.set(id, placement);
    occupied.add(key(tileX, tileY));
    moved.push(placement);
  }

  const fruit = going.filter(row => isWildTree(row) && !/^tree_(oak|birch|spruce|pine|acacia|palm)$/u.test(String(row.kind)));
  if (fruit.length > 0) {
    throw new Error(`fruit trees need another place first: ${fruit.map(({ kind, tileX, tileY }) => `${String(kind)} at ${String(tileX)},${String(tileY)}`).join('; ')}`);
  }
  for (const { id } of going) {
    hidden.add(`resource-${String(id)}`);
    placements.delete(String(id));
  }

  for (const { id, tileX, tileY } of generateSurvivalProceduralDecorations(map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, registry)) {
    if (inUnionBuiltSite(tileX, tileY)) hidden.add(`decoration-${id}`);
  }

  const prefabNames = new Map(map.prefabs.map(({ id, title, placements: shown }) => [id, shown[0]?.assetName ?? title]));
  const rocks = new Set(map.objects
    .filter(({ id, prefabId, tileX, tileY }) => inUnionBuiltSite(tileX, tileY) && (id.startsWith('main-island-rock-') || wildKindOf(prefabNames.get(prefabId) ?? '') !== null))
    .map(({ id }) => id));
  const built = map.objects.filter(({ id, tileX, tileY, enabled }) => enabled && inUnionBuiltSite(tileX, tileY) && !rocks.has(id));
  if (built.length > 0) throw new Error(`something stands on the Farmers' Union site: ${built.slice(0, 6).map(({ id }) => id).join(', ')}`);

  const document = normalizeMapDocumentV3({
    ...ground,
    cells,
    prefabs: [...map.prefabs, ...newPrefabs.values()],
    objects: [...map.objects.filter(({ id }) => !rocks.has(id)), ...objects],
    generatedSuppressions: [...hidden].sort(),
    resourcePlacements: [...placements.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
  });

  return {
    document,
    plan,
    cobbleTiles,
    pathTiles,
    fenceTiles: fenceResolved.length,
    felled: going,
    moved,
    ore,
    rocks: rocks.size,
  };
}

export async function main(words: readonly string[]): Promise<void> {
  const directory = resolve(words[0] ?? '');
  const at = words.indexOf('--rows');
  if (at < 0 || words[at + 1] === undefined) throw new Error('--rows is missing');
  const { contentRows, mapRow } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as {
    contentRows: ContentDefinitionRow[] | null;
    mapRow: { documentJson: string };
  };
  const { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const { tables } = JSON.parse(readFileSync(resolve(words[at + 1]!), 'utf8')) as { tables: RowTables };
  const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as {
    revision: string; assets: ArtEntry[];
  };

  const built = buildFarmersUnion(
    parseMapDocumentV3(mapRow.documentJson, landmarks), tables, registry, art.assets, art.revision,
  );

  makeMapChange(words, {
    island: MAIN_PLACE,
    survey: { minX: FARMERS_UNION_FRAME.minX - 10, minY: FARMERS_UNION_FRAME.minY - 10, maxX: FARMERS_UNION_FRAME.maxX + 10, maxY: FARMERS_UNION_FRAME.maxY + 10 },
    change: () => built.document,
    reaches: FARMERS_UNION_GOALS,
    says: () =>
      `Farmers' Union: ${built.cobbleTiles} cobble tiles, ${built.pathTiles} garden path tiles, ${built.fenceTiles} picket fence tiles; `
      + `${built.felled.filter(isWildTree).length} wild trees, ${built.felled.length - built.felled.filter(isWildTree).length} stones/branches and ${built.rocks} drawn rocks cleared, ${built.moved.length} specimen trees placed; `
      + `ore relocated by the world: ${built.ore.map(({ kind, tileX, tileY }) => `${String(kind)} at ${String(tileX)},${String(tileY)}`).join('; ') || 'none'}`,
  });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2)).then(() => process.exit(0), (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
