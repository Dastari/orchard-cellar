/**
 * The Farmers' Union on the main island, south-west of the Middle Stone (wiki: Roadmap/Guilds/Farmers' Union):
 * the long thatched hall with its cart gateway (374, 409; hall x 369-378), loose grey stone yard, public weighbridge
 * (x 380-384 at y 413) with its steelyard, harvest table and bench, the fenced trial garden (x 363-378, y 415-421)
 * with eight raised beds and crisp packed-earth walks, shaded turf around the hall, seven framing trees, and the
 * curving dirt cart road joining Marlow's road and the Middle Stone past the yard and on to the south.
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
  objectBounds, oreFreeTiles, parseMapDocumentV3, resolveBoundaryCells, SURVIVAL_WORLD_SEED,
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

export const FARMERS_UNION_FRAME = { minX: 353, minY: 372, maxX: 398, maxY: 425 } as const;
export const FARMERS_UNION_GATEWAY: Tile = [374, 409];
/** The door is the open tile between the posts of the gateway. A door on the wall itself would be `something solid` to the release, which refuses such a map. */
export const FARMERS_UNION_DOOR: Tile = [374, 410];
export const FARMERS_UNION_DOORSTEP: Tile = [374, 411];
export const FARMERS_UNION_WEIGHBRIDGE: Tile = [382, 413];
export const FARMERS_UNION_GARDEN_GATE: readonly Tile[] = [[373, 415], [374, 415]];

const MARK = 'farmers-union-';
/** Bushes and tall grass that people can stand in (scripts/main-island/hides.ts). */
const HIDE = /^prop_hide_/u;
/** Irregular grey field stone laid with transparent edges over painted ground (`over` group on meadow). */
const YARD_STONE: CellPart = { slot: 'surface', family: 'village_worn' };
/** Crisp packed-earth walk laid over the garden lawn (`over` group on meadow, allowing single-tile walks). */
const GARDEN_WALK: CellPart = { slot: 'surface', family: 'village_yard' };
const TRODDEN: CellPart = { slot: 'path:trodden', family: 'any' };

const ellipse = (x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean =>
  ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 < 1;
const box = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean =>
  x >= x0 && y >= y0 && x <= x1 && y <= y1;

/** Smooth Catmull-Rom curve for natural cart-road bends. */
function sampleCurve(points: readonly (readonly [number, number])[], steps = 10): readonly (readonly [number, number])[] {
  const out: (readonly [number, number])[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!, p1 = points[i]!, p2 = points[i + 1]!, p3 = points[Math.min(points.length - 1, i + 2)]!;
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const c = (a: number, b: number, d: number, e: number) =>
        0.5 * (2 * b + (-a + d) * t + (2 * a - 5 * b + 4 * d - e) * t2 + (-a + 3 * b - 3 * d + e) * t3);
      out.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points.at(-1)!);
  return out;
}

const distanceToPoints = (pts: readonly (readonly [number, number])[], x: number, y: number): number => {
  let min = 99;
  for (const [a, b] of pts) {
    const d = Math.hypot(x + 0.5 - a, y + 0.5 - b);
    if (d < min) min = d;
  }
  return min;
};

/** Cart road joining Marlow's road (355,374) to the Middle Stone (386,400), then running past the yard and weighbridge
 * to the south road (394,424), with short spurs north and east from the Middle Stone. */
const ROAD_CURVES: readonly (readonly (readonly [number, number])[])[] = [
  // Marlow's road southeast to the Middle Stone, staying west of Farmer Bob's fence (x >= 371, y <= 389).
  sampleCurve([[354.5, 373.5], [359, 377], [364, 383], [368, 390], [374, 395.5], [381, 398.5], [386, 400]]),
  // South road past the east side of the Farmers' Union yard & weighbridge, west of the workbench at 391,412.
  sampleCurve([[386, 400], [386.3, 404.5], [386.6, 409.5], [387.4, 414.5], [390, 419], [394, 424]]),
  // East spur from the Middle Stone toward the river crossing at 399,402.
  sampleCurve([[386, 400], [390.5, 400.5], [394.5, 401.5], [396.5, 402]]),
  // North spur curving west of the Middle Stone (386,398) and clear of the rocks at 385,393 and 387,394.
  sampleCurve([[385, 399.5], [383, 396.5], [383, 392.5], [386, 390.8], [392, 390.5], [396, 390.5]]),
];

const ROAD_WIDTH = 1.28;
/** From this row on the south road is only trodden grass and gets narrower: nothing is built further south yet, so it fades out in the meadow. */
const ROAD_FADES = 420;
const roadDistance = (x: number, y: number): number => Math.min(...ROAD_CURVES.map(curve => distanceToPoints(curve, x, y)));

/** Irregular grey field-stone forecourt before the hall and around the weighbridge (`unionplace.mjs`). */
export const isUnionCobble = (x: number, y: number): boolean =>
  (ellipse(x, y, 374.5, 411.4, 8.9, 2.7) || box(x, y, 379, 411, 385, 413))
  && !(x === 385 && y === 411)
  && !(x === 366 && y === 410);

/** Straight, crisp packed-earth walks inside the trial garden (`unionplace.mjs`: 2 tiles at gate, 1 tile cross walk). */
export const isUnionGardenPath = (x: number, y: number): boolean =>
  !isUnionCobble(x, y) && (box(x, y, 373, 414, 374, 420) || (y === 418 && x > 363 && x < 378));

/** Inside the fenced trial garden turf (`unionplace.mjs`). */
export const isUnionGardenTurf = (x: number, y: number): boolean =>
  box(x, y, 364, 416, 377, 420);

/** Darker, kept grass around and behind the hall (`unionplace.mjs`). */
export const isUnionShadeTurf = (x: number, y: number): boolean =>
  !isUnionGardenTurf(x, y) && (ellipse(x, y, 374.5, 406.5, 9.4, 6.8) || box(x, y, 367, 400, 382, 411));

/** Two-to-three-tile curved cart road around the Middle Stone and past the yard. */
export const isUnionRoad = (x: number, y: number): boolean =>
  !isUnionCobble(x, y)
  && !isUnionGardenTurf(x, y)
  && !box(x, y, 371, 368, 393, 389) // Farmer Bob's fenced farm
  && !(x === 386 && y === 398) // Middle Stone foot
  && !(x === 385 && y === 393) && !(x === 387 && y === 394) // existing rocks
  && !(x === 391 && y === 412) // live roadside workbench
  && roadDistance(x, y) <= (y < ROAD_FADES ? ROAD_WIDTH : ROAD_WIDTH - 0.16 * (y - ROAD_FADES + 1));

/** True when a road tile carries the grassy centre ridge between the two cart ruts. */
export const isUnionRoadRutGrass = (x: number, y: number): boolean => {
  if (!isUnionRoad(x, y)) return false;
  if (roadDistance(x, y) >= 0.45) return false;
  // Keep junctions and the yard turn-in solid dirt.
  if (Math.hypot(x + 0.5 - 386, y + 0.5 - 400) < 2.2) return false;
  if (Math.hypot(x + 0.5 - 386.5, y + 0.5 - 412.5) < 2.0) return false;
  if (Math.hypot(x + 0.5 - 355, y + 0.5 - 374) < 2.0) return false;
  const hash = ((x * 73 + y * 137) ^ (x * 19)) & 7;
  return hash < 5;
};

/** Active built site where player settlements must be refused.
 * Keeps clear of the Middle Stone (386,398) and the existing roadside workbench at 391,412. */
export const inUnionBuiltSite = (x: number, y: number): boolean =>
  box(x, y, 364, 405, 385, 414)
  || box(x, y, 363, 415, 378, 421)
  || box(x, y, 389, 414, 393, 415);

/** Area cleared of loose stones, branches and procedural tufts so the hall, garden and cart road stay open. */
const inUnionClearArea = (x: number, y: number): boolean =>
  inUnionBuiltSite(x, y) || isUnionRoad(x, y);

/** Open meadow clearing around the Farmers' Union where cluttering wild trees make way for the seven framing trees. */
const inUnionTreeClearing = (x: number, y: number): boolean =>
  inUnionClearArea(x, y) || box(x, y, 362, 393, 394, 424) || box(x, y, 391, 419, 396, 427); // the end of the south road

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
  // Trial garden: eight raised beds.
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

/** Seven single framing trees around the hall, yard and road, moved from wild trees cleared inside the site and road. */
export const SPECIMEN_TREES: readonly (readonly [kind: string, at: Tile])[] = [
  ['tree_oak', [391, 407]],   // large oak east of the south road
  ['tree_birch', [393, 417]], // birch south-east by the straw bales
  ['tree_oak', [364, 398]],   // oak north-west of the hall
  ['tree_birch', [380, 394]], // birch north of the hall, west of the road fork
  ['tree_oak', [366, 405]],   // leaf tree west of the hall
  ['tree_oak', [364, 408]],   // leaf tree south-west of the hall
  ['tree_oak', [383, 405]],   // leaf tree between the hall and the road
];

/** Every asset placed by this map step (for publish pre-flight validation). */
export const FARMERS_UNION_PIECES: readonly string[] = [...new Set([
  ...FARMERS_UNION_THINGS.map(({ art }) => art),
  ...resolveBoundaryCells(trialGardenFenceCells()).map(({ assetName }) => assetName),
])];

/** Places every visitor must be able to walk to from the Middle Stone arrival and back. */
export const FARMERS_UNION_GOALS: readonly Tile[] = [
  FARMERS_UNION_DOOR,
  FARMERS_UNION_DOORSTEP,
  [371, 411], // before the slate of prices
  [376, 411], // before the side door
  [367, 412], // north side of the harvest table
  [364, 413], // west end of the stone yard
  FARMERS_UNION_WEIGHBRIDGE, // on the weighbridge deck
  [383, 411], // beside the steelyard
  [387, 412], // on the cart road beside the yard
  [373, 415], // trial garden gate, west tile
  [374, 415], // trial garden gate, east tile
  [368, 416], // inside trial garden (preserves existing player spawn)
  [368, 418], // trial garden cross path, west
  [376, 418], // trial garden cross path, east
  [374, 404], // behind the hall
  [386, 400], // Middle Stone arrival
  [356, 375], // road joining Marlow's road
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
  readonly roadTiles: number;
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
  const ground = plan.document();
  const cells: Record<string, MapDocumentV3CellOverride> = { ...ground.cells };
  const addParts = (x: number, y: number, extra: Partial<MapDocumentV3CellOverride>, nextParts: readonly CellPart[]) => {
    const at = key(x, y);
    const { parts = [], ...rest } = cells[at] ?? {};
    const replace = new Set(nextParts.map(({ slot }) => slot));
    const merged = [...parts.filter(({ slot }) => !replace.has(slot)), ...nextParts];
    cells[at] = { ...rest, ...extra, parts: merged };
  };

  let cobbleTiles = 0, pathTiles = 0, roadTiles = 0;
  for (let y = FARMERS_UNION_FRAME.minY; y <= FARMERS_UNION_FRAME.maxY; y += 1) {
    for (let x = FARMERS_UNION_FRAME.minX; x <= FARMERS_UNION_FRAME.maxX; x += 1) {
      if (plan.level(x, y) !== 0 || plan.ground(x, y) === 'fresh_water' || plan.ground(x, y) === 'sea') continue;
      if (isUnionCobble(x, y)) {
        // Keep biome meadow so `village_worn` draws its transparent `over` edges directly over the shaded grass.
        addParts(x, y, { elevation: 0, surface: 'stone' }, [{ slot: 'ground', family: 'shade' }, YARD_STONE]);
        cobbleTiles += 1;
      } else if (isUnionGardenPath(x, y)) {
        // Crisp packed-earth garden walk over lawn without triggering the two-tile dirt biome rule.
        addParts(x, y, { elevation: 0, surface: 'dirt' }, [{ slot: 'ground', family: isUnionGardenTurf(x, y) ? 'lawn' : 'shade' }, GARDEN_WALK]);
        pathTiles += 1;
      } else if (isUnionGardenTurf(x, y)) {
        addParts(x, y, {}, [{ slot: 'ground', family: 'lawn' }]);
      } else if (isUnionRoad(x, y)) {
        if (plan.ground(x, y) === 'dirt') continue;
        if (y >= ROAD_FADES || isUnionRoadRutGrass(x, y)) {
          addParts(x, y, {}, [TRODDEN]);
        } else {
          addParts(x, y, { surface: 'dirt' }, [{ slot: 'ground', family: 'path' }]);
        }
        roadTiles += 1;
      } else if (isUnionShadeTurf(x, y)) {
        addParts(x, y, {}, [{ slot: 'ground', family: 'shade' }]);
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

  // Wild trees, loose stones and branches inside the built site or on the cart road.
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
    const clearHere = isWildTree(row) ? inUnionTreeClearing(tx, ty) : inUnionClearArea(tx, ty);
    if (!clearHere) continue;
    if (legacySurfaceOreSlot({ id: BigInt(id), spaceId: 0, kind: String(row.kind) }, registry) !== null) {
      ore.push(row);
      continue;
    }
    going.push(row);
  }

  // Prefer oak/birch cleared from the site or road; if fewer oaks than spots were cleared inside the site,
  // also allow relocating nearby wild oaks from within the frame (never outside the frame, never fruit trees).
  const specimenSet = new Set(SPECIMEN_TREES.map(([, at]) => key(...at)));
  const occupied = new Set(takenTiles(tables, new Set(going.map(({ id }) => String(id)))));
  for (const { tileX, tileY } of objects) occupied.add(key(tileX, tileY));
  const moved: MapResourcePlacement[] = [];
  const usedIds = new Set<string>();
  const takeTree = (wantKind: string, target: Tile): Row | undefined => {
    const byDist = (a: Row, b: Row) => {
      const [ax, ay] = effectivePos(a), [bx, by] = effectivePos(b);
      return Math.hypot(ax - target[0], ay - target[1]) - Math.hypot(bx - target[0], by - target[1]) || Number(a.id) - Number(b.id);
    };
    const fromGoing = going
      .filter(row => !usedIds.has(String(row.id)) && String(row.kind) === wantKind)
      .sort(byDist)[0];
    if (fromGoing !== undefined) return fromGoing;
    const nearby = worldResources
      .filter(row => {
        const id = String(row.id);
        if (usedIds.has(id) || hidden.has(`resource-${id}`) || String(row.kind) !== wantKind) return false;
        const [tx, ty] = effectivePos(row);
        return tx >= FARMERS_UNION_FRAME.minX && tx <= FARMERS_UNION_FRAME.maxX
          && ty >= 390 && ty <= FARMERS_UNION_FRAME.maxY
          && !specimenSet.has(key(tx, ty));
      })
      .sort(byDist)[0];
    if (nearby !== undefined) return nearby;
    return going
      .filter(row => !usedIds.has(String(row.id)) && isWildTree(row) && /^tree_(oak|birch|spruce)$/u.test(String(row.kind)))
      .sort(byDist)[0];
  };

  for (const [wantKind, [tileX, tileY]] of SPECIMEN_TREES) {
    if (occupied.has(key(tileX, tileY))) continue;
    const tree = takeTree(wantKind, [tileX, tileY]);
    if (tree === undefined) continue;
    const id = String(tree.id);
    usedIds.add(id);
    const first = placements.get(id);
    const placement: MapResourcePlacement = {
      ...first,
      id,
      originTileX: first?.originTileX ?? Number(tree.tileX),
      originTileY: first?.originTileY ?? Number(tree.tileY),
      tileX,
      tileY,
    };
    const index = going.indexOf(tree);
    if (index >= 0) going.splice(index, 1);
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
    if (inUnionClearArea(tileX, tileY)) hidden.add(`decoration-${id}`);
  }

  // No ore stands in the yard, on the road or between the beds, and none comes back there; the world gives it another place.
  for (const name of oreFreeTiles(inUnionClearArea, map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, registry)) hidden.add(name);

  const prefabNames = new Map(map.prefabs.map(({ id, title, placements: shown }) => [id, shown[0]?.assetName ?? title]));
  const rocks = new Set(map.objects
    .filter(({ id, prefabId, tileX, tileY }) => {
      const name = prefabNames.get(prefabId) ?? '';
      if (HIDE.test(name)) return inUnionClearArea(tileX, tileY);
      return inUnionBuiltSite(tileX, tileY) && (id.startsWith('main-island-rock-') || wildKindOf(name) !== null);
    })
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
    roadTiles,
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
      `Farmers' Union: ${built.cobbleTiles} stone yard tiles, ${built.pathTiles} garden path tiles, ${built.roadTiles} cart road tiles, ${built.fenceTiles} picket fence tiles; `
      + `${built.felled.filter(isWildTree).length} wild trees, ${built.felled.length - built.felled.filter(isWildTree).length} stones/branches and ${built.rocks} drawn rocks and plants cleared, ${built.moved.length} specimen trees placed; `
      + `ore relocated by the world: ${built.ore.map(({ kind, tileX, tileY }) => `${String(kind)} at ${String(tileX)},${String(tileY)}`).join('; ') || 'none'}`,
  });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2)).then(() => process.exit(0), (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
