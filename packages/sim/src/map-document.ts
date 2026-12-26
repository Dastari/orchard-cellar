import { MAP_FEATURE_KINDS } from './map-feature-kinds.js';
import {
  TERRAIN_SURFACE_FAMILY_IDS,
  type TerrainSurfaceFamilyId,
} from './terrain-tilesets.js';
import type { RaisedTerrainRole } from './raised-terrain-autotile.js';
import {
  TERRAIN_TRANSITION_KINDS,
  stairRunValid,
  terrainTransitionValid,
  type StairRun,
  type TerrainTransition,
} from './terrain-elevation.js';
import {
  SURVIVAL_WORLD_SEED,
  SURVIVAL_WORLD_SIZE,
  survivalBiomeAt,
  survivalTerrainBlocksTraversalAt,
  survivalTerrainHeightAt,
  type SurvivalBiome,
} from './survival-world.js';
import {
  canonicalCellParts,
  cellPartContourLevel,
  contourOverrideFromCellParts,
  parseCellParts,
  type CellPart,
} from './map-cell-parts.js';

export * from './map-cell-parts.js';

export const MAP_DOCUMENT_SCHEMA_VERSION = 2 as const;
export const MAP_SURFACE_KINDS = [
  'grass', 'sand', 'stone', 'cave_floor', 'water', 'dirt',
] as const;
export type MapSurfaceKind = typeof MAP_SURFACE_KINDS[number];

export { MAP_FEATURE_KINDS };
export type MapFeatureKind = typeof MAP_FEATURE_KINDS[number];

export const MAP_COLLISION_OVERRIDES = ['inherit', 'force_block', 'force_walk'] as const;
export type MapCollisionOverride = typeof MAP_COLLISION_OVERRIDES[number];

export interface TerrainOverride {
  /** Exact independently-resolved contour this substitution belongs to. */
  readonly contourLevel: number;
  readonly role?: RaisedTerrainRole;
  readonly frameIndex?: number;
  readonly family?: string;
}

export interface MapCellOverride {
  readonly elevation?: number;
  readonly surface?: MapSurfaceKind;
  readonly feature?: MapFeatureKind;
  readonly collision?: MapCollisionOverride;
  readonly collisionReason?: string;
  readonly cliffFamily?: string;
  readonly surfaceFamily?: TerrainSurfaceFamilyId;
  /** Legacy single contour override. Dual-read with `parts`: it is the
   * lossless equivalent of one `contour:N` part and is not yet retired. */
  readonly terrainOverride?: TerrainOverride;
  /** Ordered cell part stack (wiki: Studio/Map Editor, Cell parts). Absent on every pre-parts map. */
  readonly parts?: readonly CellPart[];
  /** Zero-height lip/barrier overlay. This never changes logical elevation. */
  readonly ledge?: boolean;
}

export interface MapSceneryPlacement {
  readonly id: string;
  readonly assetId: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly elevation: number;
  readonly state?: string;
}

export const MAP_GAMEPLAY_ANCHOR_KINDS = [
  'spawn', 'portal', 'poi', 'npc', 'resource', 'label',
] as const;
export type MapGameplayAnchorKind = typeof MAP_GAMEPLAY_ANCHOR_KINDS[number];
export const MAP_GAMEPLAY_ANCHOR_LABEL_MAX_LENGTH = 96;
export const MAP_GAMEPLAY_ANCHOR_ELEVATION_MINIMUM = -32;
export const MAP_GAMEPLAY_ANCHOR_ELEVATION_MAXIMUM = 32;

const MAP_GAMEPLAY_ANCHOR_ID = /^[a-z0-9][a-z0-9_-]{0,95}$/u;

export function mapGameplayAnchorIdValid(id: string): boolean {
  return MAP_GAMEPLAY_ANCHOR_ID.test(id);
}

export function mapGameplayAnchorKindRequiresLabel(kind: MapGameplayAnchorKind): boolean {
  return kind === 'poi' || kind === 'label';
}

export interface MapGameplayAnchor {
  readonly id: string;
  readonly kind: MapGameplayAnchorKind;
  readonly tileX: number;
  readonly tileY: number;
  readonly elevation: number;
  readonly label?: string;
}

export function parseMapGameplayAnchor(
  value: unknown,
  width: number,
  height: number,
): MapGameplayAnchor | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const kind = candidate['kind'];
  const label = typeof candidate['label'] === 'string' ? candidate['label'].trim() : undefined;
  if (typeof candidate['id'] !== 'string' || !mapGameplayAnchorIdValid(candidate['id'])
    || !MAP_GAMEPLAY_ANCHOR_KINDS.includes(kind as MapGameplayAnchorKind)
    || !Number.isInteger(candidate['tileX']) || (candidate['tileX'] as number) < 0
    || (candidate['tileX'] as number) >= width
    || !Number.isInteger(candidate['tileY']) || (candidate['tileY'] as number) < 0
    || (candidate['tileY'] as number) >= height
    || !Number.isInteger(candidate['elevation'])
    || (candidate['elevation'] as number) < MAP_GAMEPLAY_ANCHOR_ELEVATION_MINIMUM
    || (candidate['elevation'] as number) > MAP_GAMEPLAY_ANCHOR_ELEVATION_MAXIMUM
    || (candidate['label'] !== undefined && typeof candidate['label'] !== 'string')
    || (label !== undefined && (label.length < 1 || label.length > MAP_GAMEPLAY_ANCHOR_LABEL_MAX_LENGTH))
    || (mapGameplayAnchorKindRequiresLabel(kind as MapGameplayAnchorKind) && label === undefined)) return null;
  return {
    id: candidate['id'],
    kind: kind as MapGameplayAnchorKind,
    tileX: candidate['tileX'] as number,
    tileY: candidate['tileY'] as number,
    elevation: candidate['elevation'] as number,
    ...(label === undefined ? {} : { label }),
  };
}

export interface MapProvenance {
  readonly kind: 'authored' | 'generated' | 'imported';
  readonly source: string;
  readonly generator?: string;
  readonly generatorSeed?: number;
  readonly generatorVersion?: number;
}

/** Asset-independent source document. Keys in `cells` are canonical `x,y`
 * coordinates and store only authored differences from the base material. */
export interface MapDocumentV2 {
  readonly schemaVersion: typeof MAP_DOCUMENT_SCHEMA_VERSION;
  readonly id: string;
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly tileSize: 16;
  readonly themeId: string;
  readonly baseElevation: number;
  readonly baseSurface: MapSurfaceKind;
  /** Missing only on pre-registry schema-v2 documents; normalization supplies
   * stone_1 so existing authored files migrate without a schema fork. */
  readonly defaultCliffFamily?: string;
  readonly defaultSurfaceFamily?: TerrainSurfaceFamilyId;
  readonly revision: number;
  readonly cells: Readonly<Record<string, MapCellOverride>>;
  readonly transitions: readonly TerrainTransition[];
  readonly stairRuns?: readonly StairRun[];
  readonly scenery: readonly MapSceneryPlacement[];
  readonly anchors: readonly MapGameplayAnchor[];
  readonly provenance: MapProvenance;
}

export interface ResolvedMapCell {
  readonly elevation: number;
  readonly surface: MapSurfaceKind;
  readonly feature: MapFeatureKind;
  readonly collision: MapCollisionOverride;
  readonly collisionReason: string | null;
  readonly cliffFamily: string;
  readonly surfaceFamily: TerrainSurfaceFamilyId;
  /** Effective contour override: the legacy field, else the contour part. */
  readonly terrainOverride: TerrainOverride | null;
  /** Authored part stack exactly as stored (legacy override not merged). */
  readonly parts: readonly CellPart[];
  readonly ledge: boolean;
}

export interface TerrainMaterialDefinition {
  readonly surface: MapSurfaceKind;
  readonly medium: 'ground' | 'liquid';
  readonly walkable: boolean;
  readonly blocksLight: boolean;
  readonly topology: 'flat' | 'blob' | 'liquid';
}

export const TERRAIN_MATERIAL_DEFINITIONS: Readonly<Record<MapSurfaceKind, TerrainMaterialDefinition>> = {
  grass: { surface: 'grass', medium: 'ground', walkable: true, blocksLight: false, topology: 'flat' },
  sand: { surface: 'sand', medium: 'ground', walkable: true, blocksLight: false, topology: 'blob' },
  stone: { surface: 'stone', medium: 'ground', walkable: true, blocksLight: false, topology: 'flat' },
  cave_floor: { surface: 'cave_floor', medium: 'ground', walkable: true, blocksLight: false, topology: 'flat' },
  water: { surface: 'water', medium: 'liquid', walkable: false, blocksLight: false, topology: 'liquid' },
  dirt: { surface: 'dirt', medium: 'ground', walkable: true, blocksLight: false, topology: 'blob' },
};

export type MapTerrainRole =
  | `surface.${MapSurfaceKind}`
  | 'feature.path'
  | 'feature.river'
  | 'contour.edge'
  | 'contour.inset'
  | 'contour.face'
  | 'contour.face_foot'
  | 'crossing.slope'
  | 'crossing.stairs';

export interface MapThemeAssetRole {
  readonly assetId: string;
  readonly state?: string;
  readonly animation?: string;
}

export interface MapThemeManifest {
  readonly id: string;
  readonly title: string;
  readonly roles: Readonly<Partial<Record<MapTerrainRole, MapThemeAssetRole>>>;
}

export const ORCHARD_STONE_THEME: MapThemeManifest = {
  id: 'orchard_stone',
  title: 'Orchard Stone',
  roles: {
    'surface.grass': { assetId: 'tile_cf_grass' },
    'surface.sand': { assetId: 'tile_cf_beach' },
    'surface.stone': { assetId: 'tile_cf_grass' },
    'surface.cave_floor': { assetId: 'tile_cf_cave_floor' },
    'surface.water': { assetId: 'tile_cf_freshwater', animation: 'flow' },
    'surface.dirt': { assetId: 'tile_cf_path' },
    'feature.path': { assetId: 'tile_cf_path' },
    'feature.river': { assetId: 'tile_cf_freshwater', animation: 'flow' },
    'contour.edge': { assetId: 'tile_cf_stone_cliff_variants' },
    'contour.inset': { assetId: 'tile_cf_stone_cliff_inverse_overlay' },
    'contour.face': { assetId: 'tile_cf_stone_cliff_1' },
    'contour.face_foot': { assetId: 'tile_cf_stone_cliff_1' },
    'crossing.slope': { assetId: 'tile_cf_grass_1_ramp_bank_stone' },
    'crossing.stairs': { assetId: 'tile_cf_grass_1_ramp_bank_stone' },
  },
};

export function mapCellKey(tileX: number, tileY: number): string {
  return `${tileX},${tileY}`;
}

export function mapCoordinateInBounds(document: MapDocumentV2, tileX: number, tileY: number): boolean {
  return Number.isInteger(tileX) && Number.isInteger(tileY)
    && tileX >= 0 && tileY >= 0 && tileX < document.width && tileY < document.height;
}

const NO_CELL_PARTS: readonly CellPart[] = Object.freeze([]);

export function resolvedMapCellAt(document: MapDocumentV2, tileX: number, tileY: number): ResolvedMapCell {
  const cell = document.cells[mapCellKey(tileX, tileY)];
  const generated = generatedBaseCellAt(document, tileX, tileY);
  return {
    elevation: cell?.elevation ?? generated?.elevation ?? document.baseElevation,
    surface: cell?.surface ?? generated?.surface ?? document.baseSurface,
    feature: cell?.feature ?? 'none',
    collision: cell?.collision ?? (cell?.surface === undefined ? generated?.collision : undefined) ?? 'inherit',
    collisionReason: cell?.collisionReason
      ?? (cell?.surface === undefined ? generated?.collisionReason : null)
      ?? null,
    cliffFamily: cell?.cliffFamily ?? document.defaultCliffFamily ?? 'stone_1',
    surfaceFamily: cell?.surfaceFamily ?? document.defaultSurfaceFamily ?? 'grass_1',
    terrainOverride: cell?.terrainOverride ?? contourOverrideFromCellParts(cell?.parts),
    parts: cell?.parts ?? NO_CELL_PARTS,
    ledge: cell?.ledge ?? false,
  };
}

export const SURVIVAL_ISLAND_MAP_GENERATOR = 'survival-island' as const;

export function mapDocumentUsesSurvivalIslandBase(
  document: Pick<MapDocumentV2, 'provenance'>,
): boolean {
  return document.provenance.kind === 'generated'
    && document.provenance.generator === SURVIVAL_ISLAND_MAP_GENERATOR;
}

function survivalSurfaceForBiome(biome: SurvivalBiome): MapSurfaceKind {
  if (biome === 'water' || biome === 'freshwater' || biome === 'waterfall'
    || biome === 'oasis_water') return 'water';
  if (biome === 'beach' || biome === 'desert_shore' || biome === 'black_beach') return 'sand';
  if (biome === 'highland' || biome === 'ridge' || biome === 'desert_ridge'
    || biome === 'coastal_cliff') return 'stone';
  if (biome === 'dirt_terrace' || biome === 'dirt_ridge') return 'dirt';
  return 'grass';
}

type GeneratedBaseCell = Pick<ResolvedMapCell, 'elevation' | 'surface' | 'collision' | 'collisionReason'>;

function generateBaseCell(seed: number, tileX: number, tileY: number): GeneratedBaseCell {
  const biome = survivalBiomeAt(seed, tileX, tileY);
  const blocked = survivalTerrainBlocksTraversalAt(seed, tileX, tileY, 'ground');
  return {
    elevation: survivalTerrainHeightAt(seed, tileX, tileY),
    surface: survivalSurfaceForBiome(biome),
    collision: blocked ? 'force_block' : 'inherit',
    collisionReason: blocked ? `generated ${biome} terrain` : null,
  };
}

/** The ground a seed generates never changes, and every compile of a map asks for all of it. So each tile is worked out
 * once and kept as the number of its kind; an island has a few dozen kinds. Only the last seed is kept. */
let generatedBase: { readonly seed: number; readonly kindAt: Uint16Array; readonly kinds: GeneratedBaseCell[]; readonly numbers: Map<string, number> } | null = null;

function generatedBaseCellAt(document: MapDocumentV2, tileX: number, tileY: number): GeneratedBaseCell | null {
  if (!mapDocumentUsesSurvivalIslandBase(document)) return null;
  const seed = document.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED;
  if (!Number.isInteger(tileX) || !Number.isInteger(tileY)
    || tileX < 0 || tileY < 0 || tileX >= SURVIVAL_WORLD_SIZE || tileY >= SURVIVAL_WORLD_SIZE) return generateBaseCell(seed, tileX, tileY);
  if (generatedBase?.seed !== seed) {
    generatedBase = { seed, kindAt: new Uint16Array(SURVIVAL_WORLD_SIZE * SURVIVAL_WORLD_SIZE), kinds: [], numbers: new Map() };
  }
  const { kindAt, kinds, numbers } = generatedBase, index = tileY * SURVIVAL_WORLD_SIZE + tileX;
  const known = kinds[kindAt[index]! - 1];
  if (known !== undefined) return known;
  const cell = generateBaseCell(seed, tileX, tileY), key = `${cell.elevation} ${cell.surface} ${cell.collisionReason}`;
  let number = numbers.get(key);
  if (number === undefined) { number = kinds.push(Object.freeze(cell)); numbers.set(key, number); }
  kindAt[index] = number;
  return kinds[number - 1]!;
}

export function canonicalCell(cell: MapCellOverride): MapCellOverride {
  // Field order is part of the wire format. Build one owned object per cell,
  // omitting legacy defaults without allocating a spread object per field.
  const result: { -readonly [K in keyof MapCellOverride]: MapCellOverride[K] } = {};
  if (cell.elevation !== undefined) result.elevation = cell.elevation;
  if (cell.surface !== undefined) result.surface = cell.surface;
  if (cell.feature !== undefined && cell.feature !== 'none') result.feature = cell.feature;
  if (cell.collision !== undefined && cell.collision !== 'inherit') result.collision = cell.collision;
  if (cell.collisionReason !== undefined && cell.collisionReason.length !== 0) result.collisionReason = cell.collisionReason;
  if (cell.cliffFamily !== undefined) result.cliffFamily = cell.cliffFamily;
  if (cell.surfaceFamily !== undefined) result.surfaceFamily = cell.surfaceFamily;
  if (cell.terrainOverride !== undefined) result.terrainOverride = cell.terrainOverride;
  const parts = canonicalCellParts(cell.parts);
  if (parts !== undefined) result.parts = parts;
  if (cell.ledge === true) result.ledge = true;
  return result;
}

/** Strict validation for the new part stack only. Legacy fields keep their
 * historical lenient load path so existing maps are never refused. */
function assertCellPartsValid(cells: Readonly<Record<string, unknown>>): void {
  for (const value of Object.values(cells)) {
    if (typeof value !== 'object' || value === null || !('parts' in value)) continue;
    const cell = value as { readonly parts?: unknown; readonly terrainOverride?: unknown };
    const parts = parseCellParts(cell.parts);
    if (parts === null) throw new Error('Map cell parts are invalid');
    if (cell.terrainOverride !== undefined
      && parts.some(({ slot }) => cellPartContourLevel(slot) !== null)) {
      throw new Error('Map cell has both a terrain override and a contour part');
    }
  }
}

function cellIsEmpty(cell: MapCellOverride): boolean {
  return Object.keys(cell).length === 0;
}

export function normalizeMapDocument(document: MapDocumentV2): MapDocumentV2 {
  const cells = Object.fromEntries(Object.entries(document.cells)
    .map(([key, cell]) => [key, canonicalCell(cell)] as const)
    .filter(([, cell]) => !cellIsEmpty(cell))
    .sort(([left], [right]) => left.localeCompare(right)));
  const transitionKey = (transition: TerrainTransition): string => [
    transition.contourLevel, transition.kind, transition.direction,
    transition.lowerTileY, transition.lowerTileX, transition.upperTileY, transition.upperTileX,
  ].join(':');
  return {
    ...document,
    defaultCliffFamily: document.defaultCliffFamily ?? 'stone_1',
    defaultSurfaceFamily: document.defaultSurfaceFamily ?? 'grass_1',
    cells,
    transitions: [...document.transitions].sort((left, right) => transitionKey(left).localeCompare(transitionKey(right))),
    stairRuns: [...(document.stairRuns ?? [])].sort((left, right) => (
      `${left.fromLevel}:${left.toLevel}:${left.direction}:${left.y}:${left.x}`
        .localeCompare(`${right.fromLevel}:${right.toLevel}:${right.direction}:${right.y}:${right.x}`)
    )),
    scenery: [...document.scenery].sort((left, right) => left.id.localeCompare(right.id)),
    anchors: [...document.anchors].sort((left, right) => left.id.localeCompare(right.id)),
  };
}

export function serializeMapDocument(document: MapDocumentV2): string {
  return `${JSON.stringify(normalizeMapDocument(document), null, 2)}\n`;
}

export function parseMapDocument(source: string): MapDocumentV2 {
  return parseMapDocumentValue(JSON.parse(source));
}

export function parseMapDocumentValue(value: unknown): MapDocumentV2 {
  return normalizeMapDocument(validateMapDocumentValue(value));
}

/** Validate shared terrain and anchors before each format applies its own cell ordering. */
export function validateMapDocumentValue(value: unknown): MapDocumentV2 {
  if (typeof value !== 'object' || value === null) throw new Error('Map document must be an object');
  const candidate = value as Partial<MapDocumentV2>;
  if (candidate.schemaVersion !== MAP_DOCUMENT_SCHEMA_VERSION) throw new Error('Unsupported map schema version');
  if (typeof candidate.id !== 'string' || typeof candidate.title !== 'string') throw new Error('Map id and title are required');
  if (!Number.isInteger(candidate.width) || !Number.isInteger(candidate.height)
    || (candidate.width ?? 0) <= 0 || (candidate.height ?? 0) <= 0) throw new Error('Map dimensions must be positive integers');
  if (candidate.tileSize !== 16 || typeof candidate.themeId !== 'string') throw new Error('Map tile size/theme is invalid');
  if (!Number.isInteger(candidate.baseElevation) || !MAP_SURFACE_KINDS.includes(candidate.baseSurface as MapSurfaceKind)) {
    throw new Error('Map base terrain is invalid');
  }
  if (candidate.defaultCliffFamily !== undefined
    && (typeof candidate.defaultCliffFamily !== 'string'
      || !/^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(candidate.defaultCliffFamily))) {
    throw new Error('Map cliff family is invalid');
  }
  if (candidate.defaultSurfaceFamily !== undefined
    && !TERRAIN_SURFACE_FAMILY_IDS.includes(candidate.defaultSurfaceFamily)) {
    throw new Error('Map surface family is invalid');
  }
  if (typeof candidate.cells !== 'object' || candidate.cells === null
    || !Array.isArray(candidate.transitions) || !Array.isArray(candidate.scenery)
    || !Array.isArray(candidate.anchors) || typeof candidate.provenance !== 'object'
    || candidate.provenance === null) throw new Error('Map layers are incomplete');
  if (candidate.stairRuns !== undefined && !Array.isArray(candidate.stairRuns)) {
    throw new Error('Map stair runs must be an array');
  }
  if (candidate.transitions.some((transition) => (
    typeof transition !== 'object' || transition === null
    || !TERRAIN_TRANSITION_KINDS.includes((transition as TerrainTransition).kind)
    || !terrainTransitionValid(transition as TerrainTransition)
  ))) throw new Error('Map transition is invalid');
  if ((candidate.stairRuns ?? []).some((run) => (
    typeof run !== 'object' || run === null || !stairRunValid(run as StairRun)
  ))) throw new Error('Map stair run is invalid');
  const anchors = candidate.anchors.map((anchor) => parseMapGameplayAnchor(
    anchor,
    candidate.width as number,
    candidate.height as number,
  ));
  if (anchors.some((anchor) => anchor === null)
    || new Set(anchors.map((anchor) => anchor!.id)).size !== anchors.length) {
    throw new Error('Map gameplay anchor is invalid');
  }
  assertCellPartsValid(candidate.cells as Readonly<Record<string, unknown>>);
  const reconstructed = {
    ...(candidate as MapDocumentV2),
    anchors: anchors as MapGameplayAnchor[],
  };
  // Annotation height is authored data. Changing nearby terrain must not make
  // an otherwise well-formed map impossible to reload or publish.
  return reconstructed;
}

/** Stable non-cryptographic content fingerprint for CLI/UI parity and diffs. */
export function mapDocumentHash(document: MapDocumentV2): string {
  let hash = 2_166_136_261;
  for (const character of serializeMapDocument(document)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16_777_619) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
