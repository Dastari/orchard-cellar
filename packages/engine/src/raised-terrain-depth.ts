import { loopingAnimationFrame } from './animated-terrain.js';
import { outsideWorldCircle, type VisibleWorldBounds, type VisibleWorldCircle } from './camera.js';
import { snapRectForContext } from '@orchard/ui';
import { worldAssetFrameSource } from './world-asset-presentation.js';
import { groundSpriteSource } from './ground-light-source.js';
import { receiverFrameSource } from './receiver-frame-source.js';
import { wallPictureAt, wallPicturesFit, type PaintedWallSquare, type WallStrip } from './wall-pictures.js';
import { WetTile } from './weather-paint.js';
import { wetTileAt } from './wet-land.js';
import { wetSkinsOf, type WetSkins } from './wet-skins.js';
import {
  HEARTH_ISLANDS,
  SURVIVAL_CHUNK_TILES,
  TILE_SIZE_PIXELS,
  TERRAIN_SURFACE_FAMILIES,
  caveWallSupportAnchorAt,
  raisedTerrainEdgeRoleAt,
  raisedTerrainInsetRolesAt,
  surfaceFamilyAtIndex,
  terrainTransitionLaneAt,
  terrainProjectedDepthOffset,
  type RaisedTerrainRampBankCourse,
  type RaisedTerrainGrid,
  type TerrainTransition,
} from '@orchard/sim';
import type { OverworldArt } from './overworld-art.js';
import { CINDERWAKE_SHEET, cinderwakeFaceFrame, cinderwakeGroundFrame, cinderwakeStairFrame } from './cinderwake-terrain.js';
import type { GroundChunkCache } from './ground-cache.js';
import { selectAtlasFrame } from '@orchard/ui';
import {
  plateauLayerPlansAt,
  raisedCliffTileSetFor,
  terrainBaseDatum,
  terrainBiomeAt,
  terrainElevationAt,
  terrainElevationCacheRevision,
  terrainLaidMapY,
  terrainLyingMapY,
  terrainMaximumElevation,
  terrainMinimumElevation,
  terrainProjectedDepthForElevation,
  terrainProjectedRowsPerLevel,
  terrainProjectedSortOffset,
  terrainProjectionStyle,
  terrainStairFlightAtTile,
  terrainTransitionLaneAtCached,
  terrainVisualProjectionRowsPerLevel,
  type TerrainArray,
} from './terrain-sampling.js';
import type { WorldDepthItem } from './renderer.js';
import { LAID_AHEAD_ROWS, LAID_FIRST } from './painter-depth.js';
import { terrainContains, terrainIndexAt } from './terrain-index.js';
import type { LoadedAsset } from '@orchard/ui';
import {
  createTerrainCutawayMask,
  drawWithTerrainCutaway,
  terrainCutawayOverlapsRect,
  terrainCutawayOverlapsTile,
  terrainCutawayReceiverOccludes,
  type TerrainCutawayFocus,
  type TerrainCutawayMask,
} from './terrain-cutaway.js';

export interface RaisedTerrainDepthEntry {
  readonly tileX: number;
  readonly tileY: number;
  readonly contourLevel: number;
  /** Height-bearing rows in the active wall profile. */
  readonly projectionRows: number;
  /** Rows by which the logical source plane is displaced on screen. */
  readonly visualProjectionRows: number;
  readonly baseDatum: number;
  readonly footY: number;
  readonly depthOffset: number;
  readonly plan: ReturnType<typeof plateauLayerPlansAt>[number]['plan'];
}

export interface RaisedTerrainSurfaceRun {
  readonly firstTileX: number;
  readonly lastTileX: number;
  readonly tileY: number;
  readonly elevation: number;
  readonly footY: number;
  readonly visualOffset: number;
  readonly mapY: number;
}

export interface TerrainLedgePlan {
  readonly assetId: string;
  readonly edgeRole: ReturnType<typeof raisedTerrainEdgeRoleAt>;
  readonly edgeFrame: number | null;
  readonly insetRoles: ReturnType<typeof raisedTerrainInsetRolesAt>;
  readonly insetFrames: readonly number[];
}

export function terrainLedgePlanAt(
  terrain: TerrainArray,
  tileX: number,
  tileY: number,
): TerrainLedgePlan | null {
  const index = terrainIndexAt(terrain, tileX, tileY);
  if (index < 0 || terrain.ledges?.[index] !== 1) return null;
  const ledgeAt = (x: number, y: number): boolean => {
    const at = terrainIndexAt(terrain, x, y);
    return at >= 0 && terrain.ledges?.[at] === 1;
  };
  const grid: RaisedTerrainGrid = { raisedAt: ledgeAt };
  const familyId = surfaceFamilyAtIndex(terrain.surfaceFamilies?.[index] ?? 0)
    ?? terrain.defaultSurfaceFamily ?? 'grass_1';
  const bank = raisedCliffTileSetFor(terrain, tileX, tileY).ledgeBank
    ?? TERRAIN_SURFACE_FAMILIES[familyId].ledgeBank;
  const edgeRole = raisedTerrainEdgeRoleAt(grid, tileX, tileY);
  const insetRoles = raisedTerrainInsetRolesAt(grid, tileX, tileY);
  return {
    assetId: bank.assetId,
    edgeRole,
    edgeFrame: edgeRole === null ? null : bank.edgeFrames[edgeRole],
    insetRoles,
    insetFrames: insetRoles.map((role) => bank.insetFrames[role]),
  };
}

const tileInSquare = (tile: number): number => ((tile % SURVIVAL_CHUNK_TILES) + SURVIVAL_CHUNK_TILES) % SURVIVAL_CHUNK_TILES;

export function raisedTerrainSurfaceRuns(
  terrain: TerrainArray,
  minimumTileX: number,
  minimumTileY: number,
  maximumTileX: number,
  maximumTileY: number,
  /** The painted walls of a screen tile, if they are here. They say themselves where they bring the high ground along. */
  paintedAt?: (tileX: number, screenTileY: number) => PaintedWallSquare | undefined,
): readonly RaisedTerrainSurfaceRun[] {
  const baseDatum = terrainBaseDatum(terrain);
  if (terrainMaximumElevation(terrain) === baseDatum
    && terrainMinimumElevation(terrain) === baseDatum) {
    return [];
  }
  const projectionRows = terrainProjectedRowsPerLevel(terrain);
  const projectsAsOpaqueSurface = (tileX: number, tileY: number, elevation: number): boolean => {
    const painted = paintedAt?.(tileX, tileY - elevation);
    if (painted !== undefined) return !painted.hasCap(elevation, tileInSquare(tileX), tileInSquare(tileY - elevation));
    const boundary = plateauLayerPlansAt(terrain, tileX, tileY)
      .find((entry) => entry.contourLevel === elevation)?.plan;
    // The rims of Cinderwake lie on the ash and reach the border of their tile.
    if (boundary !== undefined && boundary.rampRole === null
      && cinderwakeGroundFrame(terrainBiomeAt(terrain, tileX, tileY), tileX, tileY) !== null) return true;
    // Boundary and ramp sheets already contain the correctly shaped cap.
    // Copying the rectangular ground tile underneath them fills their
    // transparent corners and produces the green occlusion blocks seen at
    // concave/side cliff edges.
    return boundary === undefined || (boundary.edgeFrame === null && boundary.rampRole === null);
  };
  const runs: RaisedTerrainSurfaceRun[] = [];
  const originX = terrain.originX ?? 0;
  const originY = terrain.originY ?? 0;
  const firstX = Math.max(originX, minimumTileX);
  const lastX = Math.min(originX + terrain.width - 1, maximumTileX);
  const firstY = Math.max(originY, minimumTileY);
  const lastY = Math.min(originY + terrain.height - 1, maximumTileY);
  for (let tileY = firstY; tileY <= lastY; tileY += 1) {
    let tileX = firstX;
    while (tileX <= lastX) {
      const elevation = terrainElevationAt(terrain, tileX, tileY);
      if (elevation === baseDatum || !projectsAsOpaqueSurface(tileX, tileY, elevation)) {
        tileX += 1;
        continue;
      }
      const runStart = tileX, mapY = terrainLaidMapY(terrain, tileX, tileY, elevation);
      const chunkX = Math.floor(tileX / SURVIVAL_CHUNK_TILES);
      while (tileX + 1 <= lastX
        && Math.floor((tileX + 1) / SURVIVAL_CHUNK_TILES) === chunkX
        && terrainElevationAt(terrain, tileX + 1, tileY) === elevation
        && terrainLaidMapY(terrain, tileX + 1, tileY, elevation) === mapY
        && projectsAsOpaqueSurface(tileX + 1, tileY, elevation)) tileX += 1;
      const visualOffset = terrainProjectedDepthOffset(
        elevation,
        projectionRows,
        TILE_SIZE_PIXELS,
        baseDatum,
      );
      runs.push({
        firstTileX: runStart,
        lastTileX: tileX,
        tileY,
        elevation,
        footY: (tileY + 1) * TILE_SIZE_PIXELS - visualOffset,
        visualOffset,
        mapY,
      });
      tileX += 1;
    }
  }
  return runs;
}

export function raisedTerrainVisualOffset(
  entry: Pick<RaisedTerrainDepthEntry, 'contourLevel' | 'visualProjectionRows' | 'baseDatum'>,
): number {
  return terrainProjectedDepthOffset(
    entry.contourLevel,
    entry.visualProjectionRows,
    TILE_SIZE_PIXELS,
    entry.baseDatum,
  );
}

export function raisedTerrainDepthEntries(
  terrain: TerrainArray,
  minimumTileX: number,
  minimumTileY: number,
  maximumTileX: number,
  maximumTileY: number,
): readonly RaisedTerrainDepthEntry[] {
  const baseDatum = terrainBaseDatum(terrain);
  if (terrainProjectionStyle(terrain) !== 'interior'
    && terrainMaximumElevation(terrain) === baseDatum
    && terrainMinimumElevation(terrain) === baseDatum) {
    return [];
  }
  const projectionRows = terrainProjectedRowsPerLevel(terrain);
  const visualProjectionRows = terrainVisualProjectionRowsPerLevel(terrain);
  const entries: RaisedTerrainDepthEntry[] = [];
  const originX = terrain.originX ?? 0;
  const originY = terrain.originY ?? 0;
  const firstX = Math.max(originX, minimumTileX);
  const lastX = Math.min(originX + terrain.width - 1, maximumTileX);
  const firstY = Math.max(originY, minimumTileY);
  const lastY = Math.min(originY + terrain.height - 1, maximumTileY);
  for (let tileY = firstY; tileY <= lastY; tileY += 1) {
    for (let tileX = firstX; tileX <= lastX; tileX += 1) {
      for (const { contourLevel, plan } of plateauLayerPlansAt(terrain, tileX, tileY)) {
        entries.push({
          tileX,
          tileY,
          contourLevel,
          projectionRows,
          visualProjectionRows,
          baseDatum,
          footY: (tileY + 1) * TILE_SIZE_PIXELS - raisedTerrainVisualOffset({
            contourLevel,
            visualProjectionRows,
            baseDatum,
          }),
          depthOffset: terrainProjectedSortOffset(contourLevel, true),
          plan,
        });
      }
    }
  }
  return entries;
}

/** The rain on a tile of a hill, for bare land and for a meadow. */
interface TileWet { readonly skins: WetSkins; readonly hard: boolean }
function drawTerrainAsset(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  frameIndex: number,
  tileX: number,
  tileY: number,
  cameraX: number,
  cameraY: number,
  scale: number,
  wet: TileWet | null = null,
): void {
  const selected = selectAtlasFrame(asset.metadata, 'base', frameIndex);
  if (selected === null) return;
  const original = worldAssetFrameSource(context, asset, selected)!;
  const worldX = tileX * TILE_SIZE_PIXELS + 8 - asset.anchor[0];
  const worldY = tileY * TILE_SIZE_PIXELS + 15 - asset.anchor[1];
  const source = groundSpriteSource(context, original, worldX, worldY);
  const destination = snapRectForContext(context, {
    x: (worldX - cameraX) * scale, y: (worldY - cameraY) * scale,
    width: source.width * scale, height: source.height * scale,
  });
  context.drawImage(
    source.image,
    source.x,
    source.y,
    source.width,
    source.height,
    destination.x, destination.y, destination.width, destination.height,
  );
  wet?.skins.tile(context, asset, selected, wet.hard, destination);
}

export type RaisedTerrainDepthStratum = 'face' | 'face_foot' | 'cap';

export interface RaisedTerrainDepthLayer {
  readonly stratum: RaisedTerrainDepthStratum;
  readonly elevationLayer: number;
  readonly depthPhase: NonNullable<WorldDepthItem['depthPhase']>;
}

/** Five rows of three tiles for one moment of the falling water, and how fast the moments follow each other. */
const WATERFALL_FRAMES = 15, WATERFALL_FPS = 8;

function raisedWaterfallColumnAt(
  terrain: TerrainArray,
  tileX: number,
  tileY: number,
): number {
  const waterfall = (offsetX: number): boolean =>
    terrainBiomeAt(terrain, tileX + offsetX, tileY) === 'waterfall';
  return !waterfall(-1) ? 0 : !waterfall(1) ? 2 : 1;
}

/** Selects the static waterfall atlas row that replaces a projected cliff
 * stratum. One elevation level contributes one structural course: a terminal
 * drop uses the authored lower flow row, while stacked upper levels use the
 * authored upper row. */
export function raisedTerrainWaterfallFrameIndex(
  terrain: TerrainArray,
  entry: Pick<RaisedTerrainDepthEntry, 'tileX' | 'tileY' | 'contourLevel' | 'plan'>,
  stratum: RaisedTerrainDepthStratum,
): number | null {
  const tileSet = raisedCliffTileSetFor(terrain, entry.tileX, entry.tileY);
  if (tileSet.waterfallAssetId === undefined
    || terrainBiomeAt(terrain, entry.tileX, entry.tileY) !== 'waterfall') return null;
  const column = raisedWaterfallColumnAt(terrain, entry.tileX, entry.tileY);
  if (stratum === 'cap') {
    const southFace = plateauLayerPlansAt(terrain, entry.tileX, entry.tileY + 1)
      .find(({ contourLevel }) => contourLevel === entry.contourLevel)?.plan.faceLayers
      .some((face) => face.direct && face.rowId !== 'foot');
    return southFace ? column : null;
  }
  const direct = entry.plan.faceLayers.find((face) => face.direct);
  const structuralContours = plateauLayerPlansAt(terrain, entry.tileX, entry.tileY)
    .filter(({ plan }) => plan.faceLayers.some(
      (face) => face.direct && face.rowId !== 'foot',
    ));
  const highestStructuralContour = structuralContours.at(-1)?.contourLevel;
  const row = direct?.rowId === 'wall'
    ? entry.contourLevel === highestStructuralContour ? 1 : 2
    : direct?.rowId === 'lower_wall'
      ? structuralContours.length <= 1 ? 1 : 3
      : direct?.rowId === 'foot'
        ? 4
        : null;
  return row === null ? null : row * 3 + column;
}

interface TransitionContinuationIndex {
  readonly version: number;
  readonly revision: number;
  readonly byLower: Map<string, TerrainTransition>;
  readonly byUpper: Map<string, TerrainTransition>;
}
const transitionContinuationCaches = new WeakMap<TerrainArray, TransitionContinuationIndex>();

function transitionContinuationKey(
  contourLevel: number,
  kind: TerrainTransition['kind'],
  direction: TerrainTransition['direction'],
  tileX: number,
  tileY: number,
): string {
  return `${contourLevel}:${kind}:${direction}:${tileX}:${tileY}`;
}

function transitionContinuationIndex(terrain: TerrainArray): TransitionContinuationIndex {
  const revision = terrainElevationCacheRevision(terrain);
  const existing = transitionContinuationCaches.get(terrain);
  if (existing !== undefined && existing.version === terrain.version && existing.revision === revision) {
    return existing;
  }
  const byLower = new Map<string, TerrainTransition>();
  const byUpper = new Map<string, TerrainTransition>();
  for (const candidate of terrain.terrainTransitions ?? []) {
    const lowerKey = transitionContinuationKey(
      candidate.contourLevel, candidate.kind, candidate.direction, candidate.lowerTileX, candidate.lowerTileY,
    );
    if (!byLower.has(lowerKey)) byLower.set(lowerKey, candidate);
    const upperKey = transitionContinuationKey(
      candidate.contourLevel, candidate.kind, candidate.direction, candidate.upperTileX, candidate.upperTileY,
    );
    if (!byUpper.has(upperKey)) byUpper.set(upperKey, candidate);
  }
  const next: TransitionContinuationIndex = { version: terrain.version, revision, byLower, byUpper };
  transitionContinuationCaches.set(terrain, next);
  return next;
}

function rampTransitionAtEntry(
  terrain: TerrainArray,
  entry: Pick<RaisedTerrainDepthEntry, 'tileX' | 'tileY' | 'contourLevel'>,
): ReturnType<typeof terrainTransitionLaneAt> & { readonly continued: boolean } | null {
  const lane = terrainTransitionLaneAtCached(
    terrain, entry.contourLevel, entry.tileX, entry.tileY,
  );
  if (lane === null) return null;
  const { transition, endpoint } = lane;
  const continuation = transitionContinuationIndex(terrain);
  const continued = endpoint === 'upper'
    ? continuation.byLower.has(transitionContinuationKey(
      entry.contourLevel + 1, transition.kind, transition.direction, entry.tileX, entry.tileY,
    ))
    : continuation.byUpper.has(transitionContinuationKey(
      entry.contourLevel - 1, transition.kind, transition.direction, entry.tileX, entry.tileY,
    ));
  return { ...lane, continued };
}

export function raisedTerrainCrossingSuppressesCliffStrata(
  terrain: TerrainArray,
  entry: Pick<RaisedTerrainDepthEntry, 'tileX' | 'tileY' | 'contourLevel'>,
): boolean {
  return rampTransitionAtEntry(terrain, entry) !== null;
}

function frameForRampCourse(
  course: RaisedTerrainRampBankCourse,
  laneIndex: number,
  width: number,
): number {
  if (width === 1) return course.middle[0] ?? course.left;
  if (laneIndex === 0) return course.left;
  if (laneIndex === width - 1) return course.right;
  return course.middle[(laneIndex - 1) % course.middle.length] ?? course.left;
}

/** Selects top/repeatable-middle/bottom stair art for a compiled chain. A
 * shared intermediate tile is drawn once by the lower contour's upper
 * endpoint; the next contour's lower endpoint deliberately returns null. */
export function raisedTerrainStairFrameIndex(
  terrain: TerrainArray,
  entry: Pick<RaisedTerrainDepthEntry, 'tileX' | 'tileY' | 'contourLevel' | 'plan'>,
): number | null {
  const tileSet = raisedCliffTileSetFor(terrain, entry.tileX, entry.tileY);
  const bank = tileSet.rampBank;
  if (bank === null) return null;
  const crossing = rampTransitionAtEntry(terrain, entry);
  if (crossing === null || entry.plan.rampRole === null) return null;
  if (crossing.endpoint === 'lower' && crossing.continued) return null;
  const course = crossing.endpoint === 'lower'
    ? bank.base
    : crossing.continued
      ? bank.treads[Math.abs(entry.contourLevel) % Math.max(1, bank.treads.length)] ?? bank.crest
      : bank.crest;
  return frameForRampCourse(course, crossing.laneIndex, crossing.width);
}

/** One screen row of a stair flight: `screenTileY` is the tile row the frame is
 * painted on after height projection (map row minus the projected rows). */
export interface RaisedTerrainStairColumnCourse {
  readonly screenTileY: number;
  readonly frame: number;
  readonly course: 'crest' | 'tread' | 'base';
}

/** Full-height stair flight (owner rule, 2026-09-24): the top step of a flight
 * draws the whole flight, so it climbs the visible cliff from the ground to the
 * top. The crest sits on the rim row; treads (alternating courses) cover every
 * row down to the foot row of the cliff wall beside the stair; the base course
 * (the bank's contact shadow) lies on the ground row below. Only the top upper
 * endpoint returns a column; every other stair entry draws nothing. */
export function raisedTerrainStairColumn(
  terrain: TerrainArray,
  entry: Pick<RaisedTerrainDepthEntry, 'tileX' | 'tileY' | 'contourLevel' | 'plan' | 'visualProjectionRows' | 'baseDatum'>,
): readonly RaisedTerrainStairColumnCourse[] | null {
  const bank = raisedCliffTileSetFor(terrain, entry.tileX, entry.tileY).rampBank;
  if (bank === null || entry.plan.rampRole === null) return null;
  const crossing = rampTransitionAtEntry(terrain, entry);
  if (crossing === null || crossing.endpoint !== 'upper' || crossing.continued) return null;
  const continuation = transitionContinuationIndex(terrain);
  const projected = (contourLevel: number) => raisedTerrainVisualOffset({
    contourLevel, visualProjectionRows: entry.visualProjectionRows, baseDatum: entry.baseDatum,
  }) / TILE_SIZE_PIXELS;
  // Walk down the flight to its bottom crossing.
  let contour = entry.contourLevel;
  let lowerX = crossing.transition.lowerTileX;
  let lowerY = crossing.transition.lowerTileY;
  for (;;) {
    const below = continuation.byUpper.get(transitionContinuationKey(
      contour - 1, crossing.transition.kind, crossing.transition.direction, lowerX, lowerY,
    ));
    if (below === undefined) break;
    contour -= 1;
    lowerX = below.lowerTileX;
    lowerY = below.lowerTileY;
  }
  const topRow = entry.tileY - projected(entry.contourLevel);
  // The foot row is where the cliff wall beside the stair ends (either flank).
  // Without wall rows (a flat rim such as basic) the flight covers its own map
  // rows, and the base course lands on the bottom lower endpoint.
  const firstLaneX = entry.tileX - crossing.laneIndex;
  let footRow = Math.max(topRow, lowerY - projected(contour) - 1);
  for (const flankX of [firstLaneX - 1, firstLaneX + crossing.width]) {
    for (let k = 0; k < 8; k += 1) {
      const plan = plateauLayerPlansAt(terrain, flankX, lowerY + k).find((layer) => layer.contourLevel === contour)?.plan;
      if (!plan?.faceLayers.some((face) => face.direct)) break;
      footRow = Math.max(footRow, lowerY + k - projected(contour));
    }
  }
  const frame = (course: RaisedTerrainRampBankCourse) => frameForRampCourse(course, crossing.laneIndex, crossing.width);
  const column: RaisedTerrainStairColumnCourse[] = [{ screenTileY: topRow, frame: frame(bank.crest), course: 'crest' }];
  for (let row = topRow + 1, i = 0; row <= footRow; row += 1, i += 1) {
    // Banks without tread art (basic's stair block) repeat the crest course.
    const tread = bank.treads.length > 0 ? bank.treads[i % bank.treads.length]! : bank.crest;
    column.push({ screenTileY: row, frame: frame(tread), course: 'tread' });
  }
  column.push({ screenTileY: footRow + 1, frame: frame(bank.base), course: 'base' });
  return column;
}

export function raisedTerrainLadderFrameIndex(
  terrain: TerrainArray,
  transition: TerrainTransition,
): number | null {
  if (transition.kind !== 'ladder') return null;
  const tileSet = raisedCliffTileSetFor(
    terrain,
    transition.lowerTileX,
    transition.lowerTileY,
  );
  return tileSet.ladderFrames?.[0] ?? null;
}

/** A cliff tile contains two different painter-depth owners. Its projected
 * vertical face belongs to the lower plane, so a lower actor can sort behind
 * or in front of it by foot Y. The rim/cap belongs to the raised plane and
 * must cover every lower-plane drawable in its projected walk-behind band. */
export function raisedTerrainDepthLayers(
  entry: Pick<RaisedTerrainDepthEntry, 'contourLevel' | 'plan'>,
): readonly RaisedTerrainDepthLayer[] {
  const layers: RaisedTerrainDepthLayer[] = [];
  const hasDirectWall = entry.plan.faceLayers.some((face) => face.direct && face.rowId !== 'foot');
  const hasDirectFoot = entry.plan.faceLayers.some((face) => face.direct && face.rowId === 'foot');
  // A projected destination can contain an authored rear row followed by a
  // direct row. Keep that stack in one painter item: the rear frame fills the
  // translucent side gutter of the direct frame, while the direct frame keeps
  // the correct exposed silhouette. Indirect-only destinations remain absent
  // so they cannot recreate the solid stone columns at stepped corners.
  if (hasDirectWall) {
    layers.push({
      stratum: 'face',
      elevationLayer: entry.contourLevel - 1,
      depthPhase: 'boundary',
    });
  } else if (hasDirectFoot) {
    layers.push({
      stratum: 'face_foot',
      elevationLayer: entry.contourLevel - 1,
      depthPhase: 'surface',
    });
  }
  // Indirect coverage is topology support for resolving corners, not another
  // visible wall. Drawing it exposes the stone column underneath the thin
  // left/right cap edge at stepped corners.
  if (entry.plan.edgeFrame !== null
    || entry.plan.insetFrames.length > 0
    || entry.plan.rampRole !== null) {
    layers.push({
      stratum: 'cap',
      elevationLayer: entry.contourLevel,
      depthPhase: 'surface',
    });
  }
  return layers;
}

/** The rock below an edge belongs to the last row of the hill, everything else to the tile it is drawn for. */
export function raisedTerrainLayerMapY(
  terrain: TerrainArray,
  entry: Pick<RaisedTerrainDepthEntry, 'tileX' | 'tileY' | 'contourLevel' | 'plan'>,
  layer: Pick<RaisedTerrainDepthLayer, 'stratum'>,
): number {
  const depth = layer.stratum === 'cap' ? 0 : entry.plan.faceLayers.find((face) => face.direct)?.depth ?? 1;
  return terrainLaidMapY(terrain, entry.tileX, entry.tileY - depth, entry.contourLevel);
}

function drawEntryStratum(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  terrain: TerrainArray,
  entry: RaisedTerrainDepthEntry,
  stratum: RaisedTerrainDepthStratum,
  cameraX: number,
  cameraY: number,
  scale: number,
): void {
  const tileSet = raisedCliffTileSetFor(terrain, entry.tileX, entry.tileY);
  const island = HEARTH_ISLANDS.cinderwake;
  const cinderwake = tileSet.assetId === 'tile_cf_volcanic_cliff' && art.terrainAssets[CINDERWAKE_SHEET] !== undefined
    && entry.tileX >= island.minX && entry.tileX <= island.maxX
    && entry.tileY >= island.minY && entry.tileY <= island.maxY;
  const cliffAsset = (cinderwake ? art.terrainAssets[CINDERWAKE_SHEET] : undefined)
    ?? art.terrainAssets[tileSet.assetId] ?? art.cliff;
  const waterfallFrame = raisedTerrainWaterfallFrameIndex(terrain, entry, stratum);
  const skins = wetSkinsOf(context), wet: TileWet | null = skins?.active === true ? { skins, hard: wetTileAt(terrain, entry.tileX, entry.tileY) !== WetTile.Soft } : null;
  const stairCrossing = tileSet.rampBank === null ? null : rampTransitionAtEntry(terrain, entry);
  const stairColumn = stratum === 'cap' && stairCrossing !== null ? raisedTerrainStairColumn(terrain, entry) : null;
  // Over the stone cliff the water is cut free: the wall goes on behind it, so no edge of grass stands between them.
  const fallAsset = tileSet.waterfallAssetId === 'tile_cf_waterfall' ? art.terrainAssets.tile_cf_cliff_waterfall : undefined;
  const drawFall = (asset: LoadedAsset, frame: number): void => drawTerrainAsset(context, asset, frame, entry.tileX, entry.tileY, cameraX, cameraY, scale);
  context.save();
  context.translate(0, -raisedTerrainVisualOffset(entry) * scale);
  if (waterfallFrame !== null && fallAsset === undefined) {
    drawFall(art.terrainAssets[tileSet.waterfallAssetId ?? ''] ?? art.waterfall, waterfallFrame);
    context.restore();
    return;
  }
  if (stairCrossing !== null) {
    // The flight's top step paints the whole full-height column; the context
    // is translated by this entry's projection, so add it back per row.
    const projectedRows = raisedTerrainVisualOffset(entry) / TILE_SIZE_PIXELS;
    const stairAsset = cinderwake ? cliffAsset : art.terrainAssets[tileSet.rampBank?.assetId ?? tileSet.assetId] ?? cliffAsset;
    for (const course of stairColumn ?? []) {
      drawTerrainAsset(context, stairAsset, cinderwake ? cinderwakeStairFrame(course.frame) : course.frame, entry.tileX, course.screenTileY + projectedRows, cameraX, cameraY, scale, wet);
    }
    context.restore();
    return;
  }
  if (stratum === 'face' || stratum === 'face_foot') {
    // The resolver returns these deepest-to-nearest. Drawing the complete
    // mixed stack restores the source tileset's intended edge compositing;
    // raisedTerrainDepthLayers has already rejected indirect-only stacks.
    for (const face of entry.plan.faceLayers) {
      if (face.seamUnderlayFrame !== undefined) {
        drawTerrainAsset(
          context,
          cliffAsset,
          cinderwake ? cinderwakeFaceFrame(face.seamUnderlayFrame) : face.seamUnderlayFrame,
          entry.tileX,
          entry.tileY,
          cameraX,
          cameraY,
          scale,
          wet,
        );
      }
      const inSea = cinderwake && terrainBiomeAt(terrain, entry.tileX, entry.tileY - face.depth + 1) === 'water';
      drawTerrainAsset(context, cliffAsset, cinderwake ? cinderwakeFaceFrame(face.frame, inSea) : face.frame, entry.tileX, entry.tileY, cameraX, cameraY, scale, wet);
    }
    // The support hangs from the lower course so its posts stand on the
    // floor; drawing it with that course also keeps the course from painting
    // over the posts.
    const directLowerWall = entry.plan.faceLayers.find((face) => face.direct && face.rowId === 'lower_wall');
    if (tileSet.assetId === 'tile_cf_cave_wall'
      && stratum === 'face'
      && directLowerWall !== undefined
      && caveWallSupportAnchorAt(
        (tileX, tileY) => terrainContains(terrain, tileX, tileY)
          && plateauLayerPlansAt(terrain, tileX, tileY).some(({ contourLevel, plan }) => (
            contourLevel === entry.contourLevel
              && plan.faceLayers.some((face) => face.direct && face.rowId === 'lower_wall')
          )),
        entry.tileX,
        entry.tileY,
      )) {
      drawTerrainAsset(context, art.caveSupport, 0, entry.tileX, entry.tileY, cameraX, cameraY, scale);
    }
  }
  // The rims of Cinderwake reach the border of their tile: behind them is ash, never a wall.
  if (stratum === 'cap' && !cinderwake
    && entry.plan.edgeSeamUnderlayFrame !== undefined
    && entry.plan.insetFrames.length === 0) {
    drawTerrainAsset(
      context,
      cliffAsset,
      entry.plan.edgeSeamUnderlayFrame,
      entry.tileX,
      entry.tileY,
      cameraX,
      cameraY,
      scale,
      wet,
    );
  }
  if (stratum === 'cap' && entry.plan.edgeFrame !== null) {
    drawTerrainAsset(context, cliffAsset, entry.plan.edgeFrame, entry.tileX, entry.tileY, cameraX, cameraY, scale, wet);
  }
  for (const insetFrame of stratum === 'cap' ? entry.plan.insetFrames : []) {
    drawTerrainAsset(
      context,
      tileSet.insetAssetId !== undefined && tileSet.insetAssetId !== tileSet.assetId
        ? art.terrainAssets[tileSet.insetAssetId] ?? cliffAsset
        : cliffAsset,
      insetFrame,
      entry.tileX,
      entry.tileY,
      cameraX,
      cameraY,
      scale,
      wet,
    );
  }
  if (stratum === 'cap' && entry.plan.rampFrame !== null) {
    drawTerrainAsset(
      context,
      tileSet.rampAssetId !== undefined && tileSet.rampAssetId !== tileSet.assetId
        ? art.terrainAssets[tileSet.rampAssetId] ?? cliffAsset
        : cliffAsset,
      entry.plan.rampFrame,
      entry.tileX,
      entry.tileY,
      cameraX,
      cameraY,
      scale,
      wet,
    );
  }
  if (waterfallFrame !== null && fallAsset !== undefined) {
    const { metadata } = fallAsset, moments = Math.floor((metadata.animations['base']?.length ?? 0) / WATERFALL_FRAMES);
    drawFall(fallAsset, waterfallFrame + WATERFALL_FRAMES * loopingAnimationFrame(performance.now(), WATERFALL_FPS, moments));
  }
  context.restore();
}

/** One strip of a painted wall, with the light that lies on it now. */
function drawWallStrip(context: CanvasRenderingContext2D, terrain: TerrainArray, square: PaintedWallSquare, strip: WallStrip, level: number, cameraX: number, cameraY: number, scale: number): void {
  const { left, top, width, height, frames } = strip, moment = frames === 1 ? 0 : loopingAnimationFrame(performance.now(), square.picture.fps ?? WATERFALL_FPS, frames);
  const source = groundSpriteSource(context, receiverFrameSource(context, { image: square.sheet(context, strip.image), x: strip.sourceX + moment * width, y: strip.sourceY, width, height }),
    left, top + level * TILE_SIZE_PIXELS);
  const destination = snapRectForContext(context, { x: (left - cameraX) * scale, y: (top - cameraY) * scale, width: width * scale, height: height * scale });
  context.drawImage(source.image, source.x, source.y, source.width, source.height, destination.x, destination.y, destination.width, destination.height);
  // Rain darkens the rock and the turf on its rim; falling water is as wet as it can be.
  if (strip.layer !== 'fall') wetSkinsOf(context)?.wall(context, square.sheet(context, strip.image), () => wetTileAt(terrain, Math.floor(left / TILE_SIZE_PIXELS), Math.floor(top / TILE_SIZE_PIXELS) + level) !== WetTile.Soft,
    { x: strip.sourceX, y: strip.sourceY, width, height }, destination);
  // The light of the hour lies on the rock only, not on the fire in it.
  const glow = square.glow(context, strip.image);
  if (glow !== null) context.drawImage(glow, strip.sourceX + moment * width, strip.sourceY, width, height, destination.x, destination.y, destination.width, destination.height);
}

const RAISED_CHUNK_KEY_BIAS = 0x100000;
const RAISED_CHUNK_KEY_STRIDE = 0x200000;
function raisedChunkKey(chunkX: number, chunkY: number): number {
  return (chunkY + RAISED_CHUNK_KEY_BIAS) * RAISED_CHUNK_KEY_STRIDE + (chunkX + RAISED_CHUNK_KEY_BIAS);
}

interface CachedRaisedEntry {
  readonly entry: RaisedTerrainDepthEntry;
  readonly layers: readonly RaisedTerrainDepthLayer[];
  /** Painter place of a whole flight of stairs; only on the entry that draws it. */
  readonly stairGround: { readonly footY: number; readonly elevationLayer: number; readonly mapY: number } | null;
  /** Place from back to front on the map, for each of `layers`. */
  readonly mapYs: readonly number[];
  readonly visualOffset: number;
  readonly minWorldX: number;
  readonly maxWorldX: number;
  readonly minWorldY: number;
  readonly maxWorldY: number;
}

/** A painted square on this terrain: its strips cut where their place from back to front changes. */
interface PlacedWallStrip {
  readonly strip: WallStrip;
  readonly mapY: number;
  /** Screen tiles covered by this standing rock's connected cluster, so a machine or track leaves out the whole rock cleanly. */
  readonly standTiles?: readonly (readonly [number, number])[];
}
interface PlacedWalls { readonly square: PaintedWallSquare; readonly strips: readonly PlacedWallStrip[] }

function placeWalls(terrain: TerrainArray, square: PaintedWallSquare): PlacedWalls {
  // A flight is cut into the hill, so the ground of every step lies in its tiles too. It comes after all of that.
  const size = TILE_SIZE_PIXELS, under = new Map<string, number>(), stairsLast = [...square.strips].sort((a, b) => Number(a.layer === 'stair') - Number(b.layer === 'stair'));
  const strips: PlacedWallStrip[] = stairsLast.flatMap((strip) => {
    if (strip.layer === 'stand') return [{ strip, mapY: strip.footY + strip.level * size }];
    // Water takes the height of the rim or rock it falls over; the ground at the foot of a wall is one height lower than the wall.
    const level = strip.layer === 'foot' ? strip.level - 1 : strip.layer === 'fall' ? strip.elevationLayer + (strip.depthPhase === 'surface' ? 0 : 1) : strip.level;
    if (level <= 0) return [{ strip, mapY: LAID_FIRST }];
    const tileY = strip.top / size + level - (strip.layer === 'face' ? 1 : 0), first = Math.floor(strip.left / size), wide = Math.min(size, strip.width), cut: { strip: WallStrip; mapY: number }[] = [];
    for (let at = 0; at < strip.width / size; at += 1) {
      const place = `${first + at},${strip.top}`, laid = terrainLaidMapY(terrain, first + at, tileY, level), known = under.get(place) ?? laid, last = cut.at(-1);
      const mapY = strip.layer === 'stair' ? Math.max(laid, known) : laid;
      if (strip.layer !== 'stair' && strip.layer !== 'fall') under.set(place, Math.max(laid, known));
      if (last?.mapY === mapY) last.strip = { ...last.strip, width: last.strip.width + size };
      // Steps come in parts of a tile, which stay as narrow as they are.
      else cut.push({ mapY, strip: { ...strip, left: strip.left + at * size, sourceX: strip.sourceX + at * size, width: wide } });
    }
    return cut;
  });
  // Group adjacent stand cells that belong to the same cliff-edge rock (same level and foot within one painter step).
  const standIndices: number[] = [];
  for (let i = 0; i < strips.length; i += 1) if (strips[i]!.strip.layer === 'stand') standIndices.push(i);
  if (standIndices.length > 0) {
    const visited = new Uint8Array(standIndices.length);
    for (let i = 0; i < standIndices.length; i += 1) {
      if (visited[i] === 1) continue;
      visited[i] = 1;
      const queue = [i];
      const clusterIndices: number[] = [];
      const seenTiles = new Set<string>();
      const standTiles: (readonly [number, number])[] = [];
      for (let head = 0; head < queue.length; head += 1) {
        const current = queue[head]!;
        const stripIndex = standIndices[current]!;
        clusterIndices.push(stripIndex);
        const a = strips[stripIndex]!.strip;
        const ax = Math.floor(a.left / size), ay = Math.floor(a.top / size);
        const tileKey = `${ax},${ay}`;
        if (!seenTiles.has(tileKey)) { seenTiles.add(tileKey); standTiles.push([ax, ay]); }
        for (let j = 0; j < standIndices.length; j += 1) {
          if (visited[j] === 1) continue;
          const b = strips[standIndices[j]!]!.strip;
          if (b.level !== a.level || Math.abs(b.footY - a.footY) > 4) continue;
          const bx = Math.floor(b.left / size), by = Math.floor(b.top / size);
          if (Math.abs(ax - bx) <= 1 && Math.abs(ay - by) <= 1) {
            visited[j] = 1;
            queue.push(j);
          }
        }
      }
      for (const stripIndex of clusterIndices) {
        strips[stripIndex] = { ...strips[stripIndex]!, standTiles };
      }
    }
  }
  return { square, strips };
}

/** Screen tiles whose cliff-edge stand rocks should be left out because a machine or track sits there (and is not hidden behind a higher hill to its south). */
export function clearedStandScreenTiles(
  terrain: TerrainArray,
  tiles: Iterable<{ readonly tileX: number; readonly tileY: number }>,
): ReadonlySet<string> {
  const maxElevation = terrainMaximumElevation(terrain);
  const cleared = new Set<string>();
  for (const { tileX, tileY } of tiles) {
    const level = terrainElevationAt(terrain, tileX, tileY);
    let behind = false;
    for (let step = 1; step <= maxElevation - level; step += 1) {
      if (terrainElevationAt(terrain, tileX, tileY + step) - level >= step) { behind = true; break; }
    }
    if (!behind) cleared.add(`${tileX},${tileY - level}`);
  }
  return cleared;
}

interface CachedLedgeEntry {
  readonly tileX: number;
  readonly tileY: number;
  readonly elevation: number;
  readonly visualOffset: number;
  readonly footY: number;
  readonly depthOffset: number;
  readonly plan: TerrainLedgePlan;
  readonly tie: string;
  readonly minWorldX: number;
  readonly maxWorldX: number;
  readonly minWorldY: number;
  readonly maxWorldY: number;
}

interface CachedLadderEntry {
  readonly transition: TerrainTransition;
  readonly ladderFrame: number;
  readonly elevation: number;
  readonly visualOffset: number;
  readonly footY: number;
  readonly mapY: number;
  readonly depthOffset: number;
  readonly tie: string;
  readonly minWorldX: number;
  readonly maxWorldX: number;
  readonly minWorldY: number;
  readonly maxWorldY: number;
}

interface RaisedTerrainChunkData {
  readonly entries: readonly CachedRaisedEntry[];
  readonly surfaceRuns: readonly RaisedTerrainSurfaceRun[];
  readonly ledges: readonly CachedLedgeEntry[];
}

interface RaisedTerrainCache {
  readonly version: number;
  readonly revision: number;
  readonly flat: boolean;
  readonly hasLedges: boolean;
  readonly hasTransitions: boolean;
  readonly minVisualOffset: number;
  readonly maxVisualOffset: number;
  readonly chunks: Map<number, RaisedTerrainChunkData>;
  /** Painted walls that are here, by square of the screen grid. */
  readonly painted: Map<number, PlacedWalls>;
  readonly laddersByChunk: Map<number, readonly CachedLadderEntry[]>;
  readonly hasLadders: boolean;
}

const raisedTerrainCaches = new WeakMap<TerrainArray, RaisedTerrainCache>();

function raisedTerrainCacheFor(terrain: TerrainArray): RaisedTerrainCache {
  const revision = terrainElevationCacheRevision(terrain);
  const existing = raisedTerrainCaches.get(terrain);
  if (existing !== undefined && existing.version === terrain.version && existing.revision === revision) {
    return existing;
  }
  const baseDatum = terrainBaseDatum(terrain);
  const minElev = terrainMinimumElevation(terrain);
  const maxElev = terrainMaximumElevation(terrain);
  const projectionRows = terrainVisualProjectionRowsPerLevel(terrain);
  const flat = terrainProjectionStyle(terrain) !== 'interior' && minElev === baseDatum && maxElev === baseDatum;
  const hasLedges = terrain.ledges !== undefined;
  const transitions = terrain.terrainTransitions ?? [];
  const hasTransitions = transitions.length > 0;
  const minVisualOffset = terrainProjectedDepthOffset(minElev, projectionRows, TILE_SIZE_PIXELS, baseDatum);
  const maxVisualOffset = terrainProjectedDepthOffset(maxElev, projectionRows, TILE_SIZE_PIXELS, baseDatum);
  const laddersByChunk = new Map<number, CachedLadderEntry[]>();
  let hasLadders = false;
  for (const transition of transitions) {
    const ladderFrame = raisedTerrainLadderFrameIndex(terrain, transition);
    if (ladderFrame === null) continue;
    const elevation = transition.contourLevel - 1;
    const visualOffset = terrainProjectedDepthOffset(elevation, projectionRows, TILE_SIZE_PIXELS, baseDatum);
    const ladder: CachedLadderEntry = {
      transition,
      ladderFrame,
      elevation,
      visualOffset,
      footY: (transition.lowerTileY + 1) * TILE_SIZE_PIXELS - visualOffset,
      mapY: terrainLyingMapY(terrain, transition.lowerTileX * TILE_SIZE_PIXELS, (transition.lowerTileY + 1) * TILE_SIZE_PIXELS),
      depthOffset: terrainProjectedSortOffset(elevation),
      tie: `0-ladder:${elevation}:${transition.lowerTileY}:${transition.lowerTileX}`,
      minWorldX: (transition.lowerTileX - 1) * TILE_SIZE_PIXELS,
      maxWorldX: (transition.lowerTileX + 2) * TILE_SIZE_PIXELS,
      minWorldY: (transition.lowerTileY - 3) * TILE_SIZE_PIXELS - visualOffset,
      maxWorldY: (transition.lowerTileY + 2) * TILE_SIZE_PIXELS - visualOffset,
    };
    const key = raisedChunkKey(
      Math.floor(transition.lowerTileX / SURVIVAL_CHUNK_TILES),
      Math.floor(transition.lowerTileY / SURVIVAL_CHUNK_TILES),
    );
    let bucket = laddersByChunk.get(key);
    if (bucket === undefined) {
      bucket = [];
      laddersByChunk.set(key, bucket);
    }
    bucket.push(ladder);
    hasLadders = true;
  }
  const next: RaisedTerrainCache = {
    version: terrain.version,
    revision,
    flat,
    hasLedges,
    hasTransitions,
    minVisualOffset,
    maxVisualOffset,
    chunks: new Map(),
    painted: new Map(),
    laddersByChunk,
    hasLadders,
  };
  raisedTerrainCaches.set(terrain, next);
  return next;
}

/** Takes over the painted walls round the view that have come, and lets go of the ones that are switched off. Everything it changed is laid out anew. */
function adoptPaintedWalls(terrain: TerrainArray, cache: RaisedTerrainCache, startX: number, startY: number, endX: number, endY: number): void {
  const levels = Math.ceil(terrainMaximumElevation(terrain) / SURVIVAL_CHUNK_TILES);
  for (let squareY = startY; squareY <= endY; squareY += 1) for (let squareX = startX; squareX <= endX; squareX += 1) {
    const key = raisedChunkKey(squareX, squareY), now = wallPictureAt(terrain, squareX, squareY) ?? undefined;
    if (now === cache.painted.get(key)?.square) continue;
    if (now === undefined) cache.painted.delete(key); else cache.painted.set(key, placeWalls(terrain, now));
    // A tile on level l is drawn l rows further north, so the tiles of this square may lie in the next chunk to the south.
    for (let south = 0; south <= levels; south += 1) cache.chunks.delete(raisedChunkKey(squareX, squareY + south));
  }
}

function raisedTerrainChunkData(
  terrain: TerrainArray,
  cache: RaisedTerrainCache,
  chunkX: number,
  chunkY: number,
): RaisedTerrainChunkData {
  const key = raisedChunkKey(chunkX, chunkY);
  const existing = cache.chunks.get(key);
  if (existing !== undefined) return existing;
  const originX = terrain.originX ?? 0;
  const originY = terrain.originY ?? 0;
  const startX = Math.max(originX, chunkX * SURVIVAL_CHUNK_TILES);
  const endX = Math.min(originX + terrain.width - 1, (chunkX + 1) * SURVIVAL_CHUNK_TILES - 1);
  const startY = Math.max(originY, chunkY * SURVIVAL_CHUNK_TILES);
  const endY = Math.min(originY + terrain.height - 1, (chunkY + 1) * SURVIVAL_CHUNK_TILES - 1);
  if (startX > endX || startY > endY) {
    const empty: RaisedTerrainChunkData = { entries: [], surfaceRuns: [], ledges: [] };
    cache.chunks.set(key, empty);
    return empty;
  }
  const paintedAt = cache.painted.size === 0 ? undefined : (tileX: number, screenTileY: number): PaintedWallSquare | undefined =>
    cache.painted.get(raisedChunkKey(Math.floor(tileX / SURVIVAL_CHUNK_TILES), Math.floor(screenTileY / SURVIVAL_CHUNK_TILES)))?.square;
  const rawEntries = cache.flat ? [] : raisedTerrainDepthEntries(terrain, startX, startY, endX, endY);
  const entries: CachedRaisedEntry[] = [];
  for (const entry of rawEntries) {
    const visualOffset = raisedTerrainVisualOffset(entry);
    if (paintedAt?.(entry.tileX, entry.tileY - visualOffset / TILE_SIZE_PIXELS) !== undefined) continue;
    const layers = raisedTerrainDepthLayers(entry);
    if (layers.length === 0) continue;
    let stairGround: CachedRaisedEntry['stairGround'] = null;
    let minWorldY = entry.tileY * TILE_SIZE_PIXELS - visualOffset - TILE_SIZE_PIXELS;
    let maxWorldY = (entry.tileY + 1) * TILE_SIZE_PIXELS - visualOffset + TILE_SIZE_PIXELS;
    if (entry.plan.rampRole !== null) {
      const stairColumn = raisedTerrainStairColumn(terrain, entry);
      if (stairColumn !== null && stairColumn.length > 0) {
        const firstRow = stairColumn[0]!.screenTileY;
        const lastRow = stairColumn[stairColumn.length - 1]!.screenTileY;
        minWorldY = Math.min(minWorldY, firstRow * TILE_SIZE_PIXELS - TILE_SIZE_PIXELS);
        maxWorldY = Math.max(maxWorldY, (lastRow + 1) * TILE_SIZE_PIXELS + TILE_SIZE_PIXELS);
        // Steps lie on the ground below them: whoever stands in front of a stair or on it is in front of the picture.
        const flight = terrainStairFlightAtTile(terrain, entry.tileX, entry.tileY);
        stairGround = { footY: (lastRow + 1) * TILE_SIZE_PIXELS + 0.25, elevationLayer: flight?.bottomLevel ?? entry.contourLevel - 1,
          // The flight reaches as many rows down the map as it has steps; it lies over all of them.
          mapY: Math.max(terrainLaidMapY(terrain, entry.tileX, entry.tileY, entry.contourLevel),
            (entry.tileY + entry.contourLevel - (flight?.bottomLevel ?? entry.contourLevel - 1) - LAID_AHEAD_ROWS) * TILE_SIZE_PIXELS) };
      }
    }
    entries.push({
      entry,
      layers,
      stairGround,
      mapYs: layers.map((layer) => raisedTerrainLayerMapY(terrain, entry, layer)),
      visualOffset,
      minWorldX: (entry.tileX - 1) * TILE_SIZE_PIXELS,
      maxWorldX: (entry.tileX + 2) * TILE_SIZE_PIXELS,
      minWorldY,
      maxWorldY,
    });
  }
  const surfaceRuns = cache.flat ? [] : raisedTerrainSurfaceRuns(terrain, startX, startY, endX, endY, paintedAt);
  const ledges: CachedLedgeEntry[] = [];
  if (cache.hasLedges) {
    const baseDatum = terrainBaseDatum(terrain);
    const projectionRows = terrainVisualProjectionRowsPerLevel(terrain);
    for (let tileY = startY; tileY <= endY; tileY += 1) {
      for (let tileX = startX; tileX <= endX; tileX += 1) {
        const plan = terrainLedgePlanAt(terrain, tileX, tileY);
        if (plan === null || (plan.edgeFrame === null && plan.insetFrames.length === 0)) continue;
        const elevation = terrainElevationAt(terrain, tileX, tileY);
        const visualOffset = terrainProjectedDepthOffset(elevation, projectionRows, TILE_SIZE_PIXELS, baseDatum);
        ledges.push({
          tileX,
          tileY,
          elevation,
          visualOffset,
          footY: (tileY + 1) * TILE_SIZE_PIXELS - visualOffset,
          depthOffset: terrainProjectedSortOffset(elevation),
          plan,
          tie: `0-ledge:${elevation}:${tileY}:${tileX}`,
          minWorldX: (tileX - 1) * TILE_SIZE_PIXELS,
          maxWorldX: (tileX + 2) * TILE_SIZE_PIXELS,
          minWorldY: (tileY - 1) * TILE_SIZE_PIXELS - visualOffset,
          maxWorldY: (tileY + 2) * TILE_SIZE_PIXELS - visualOffset,
        });
      }
    }
  }
  const built: RaisedTerrainChunkData = { entries, surfaceRuns, ledges };
  cache.chunks.set(key, built);
  return built;
}

export function enqueueRaisedTerrainDepth(
  target: WorldDepthItem[],
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  terrain: TerrainArray,
  groundCache: GroundChunkCache,
  cameraX: number,
  cameraY: number,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
  cutawayFocus?: TerrainCutawayFocus,
  lightReceiver: (x: number, y: number, level: number, face: 'flat' | 'south', draw: () => void) => void = (_x, _y, _level, _face, draw) => draw(),
  visible?: VisibleWorldBounds,
  circle?: VisibleWorldCircle,
  clearStandTiles?: ReadonlySet<string>,
): number {
  const cache = raisedTerrainCacheFor(terrain);
  if (cache.flat && !cache.hasLedges && !cache.hasLadders) return 0;
  const left = visible?.left ?? cameraX;
  const top = visible?.top ?? cameraY;
  const right = visible?.right ?? cameraX + viewportWidth;
  const bottom = visible?.bottom ?? cameraY + viewportHeight;
  const viewLeft = left - 1;
  const viewTop = top - 1;
  const viewRight = right + 1;
  const viewBottom = bottom + 1;
  const originX = terrain.originX ?? 0;
  const originY = terrain.originY ?? 0;
  const terrainMaxX = originX + terrain.width - 1;
  const terrainMaxY = originY + terrain.height - 1;
  const minimumTileX = Math.max(originX, Math.floor((left - TILE_SIZE_PIXELS) / TILE_SIZE_PIXELS) - 1);
  const maximumTileX = Math.min(terrainMaxX, Math.ceil((right + TILE_SIZE_PIXELS) / TILE_SIZE_PIXELS) + 1);
  const transitionPadding = cache.hasTransitions ? 10 : 1;
  const minimumTileY = Math.max(
    originY,
    Math.floor((top - TILE_SIZE_PIXELS + Math.min(0, cache.minVisualOffset)) / TILE_SIZE_PIXELS) - transitionPadding,
  );
  const maximumTileY = Math.min(
    terrainMaxY,
    Math.ceil((bottom + TILE_SIZE_PIXELS + Math.max(0, cache.maxVisualOffset)) / TILE_SIZE_PIXELS) + (cache.hasLadders ? 4 : 1),
  );
  if (minimumTileX > maximumTileX || minimumTileY > maximumTileY) return 0;
  const startChunkX = Math.floor(minimumTileX / SURVIVAL_CHUNK_TILES);
  const endChunkX = Math.floor(maximumTileX / SURVIVAL_CHUNK_TILES);
  const startChunkY = Math.floor(minimumTileY / SURVIVAL_CHUNK_TILES);
  const endChunkY = Math.floor(maximumTileY / SURVIVAL_CHUNK_TILES);
  let cutawayMask: TerrainCutawayMask | null = null;
  const drawTerrainReceiver = (
    receiver: Pick<
      WorldDepthItem,
      'footY' | 'mapY' | 'tie' | 'depthOffset' | 'elevationLayer' | 'depthPhase'
    >,
    overlapsCutaway: boolean,
    draw: () => void,
  ): void => {
    if (cutawayFocus === undefined || !overlapsCutaway
      || !terrainCutawayReceiverOccludes(receiver, cutawayFocus)) {
      draw();
      return;
    }
    cutawayMask ??= createTerrainCutawayMask(
      context,
      cutawayFocus,
      cameraX,
      cameraY,
      scale,
    );
    drawWithTerrainCutaway(context, cutawayMask, draw);
  };
  let submitted = 0;
  if (!cache.flat && wallPicturesFit(terrain)) {
    const square = SURVIVAL_CHUNK_TILES * TILE_SIZE_PIXELS;
    const startX = Math.floor(viewLeft / square), endX = Math.floor(viewRight / square), startY = Math.floor(viewTop / square), endY = Math.floor(viewBottom / square);
    // One square further than the view, so that the pictures are here before the player is.
    adoptPaintedWalls(terrain, cache, startX - 1, startY - 1, endX + 1, endY + 1);
    for (let squareY = startY; squareY <= endY; squareY += 1) for (let squareX = startX; squareX <= endX; squareX += 1) {
      const painted = cache.painted.get(raisedChunkKey(squareX, squareY));
      if (painted === undefined) continue;
      // The foot of a coast lies below the land, but there is no lower light than that of the lowest land.
      const lowest = Math.min(0, terrainMinimumElevation(terrain));
      for (const { strip, mapY, standTiles } of painted.strips) {
        if (standTiles !== undefined && clearStandTiles !== undefined && clearStandTiles.size > 0
          && standTiles.some(([x, y]) => clearStandTiles.has(`${x},${y}`))) continue;
        const { left: stripLeft, top: stripTop, layer, level } = strip, stripRight = stripLeft + strip.width, stripBottom = stripTop + strip.height;
        if (stripRight <= viewLeft || stripLeft >= viewRight || stripBottom <= viewTop || stripTop >= viewBottom) continue;
        if (circle && outsideWorldCircle(circle, stripLeft, stripTop, stripRight, stripBottom)) continue;
        const receiver = {
          footY: strip.footY,
          mapY,
          depthOffset: terrainProjectedSortOffset(strip.order, true),
          elevationLayer: strip.elevationLayer,
          depthPhase: strip.depthPhase,
          tie: `0-painted:${level}:${layer}:${stripTop}:${stripLeft}`,
        };
        // Lying things take the light of the ground they lie on; rock and stones that of the place they stand on, as one colour. Steps climb the face of the
        // hill and are lit like the rock beside them: the low ground they lead up from is inside the hill there, and no lamp reaches it. The top one lies on the rim.
        const onTop = layer === 'cap' || strip.onRim === true, lying = layer === 'foot' || onTop, litLevel = Math.max(lowest, onTop ? level : strip.elevationLayer);
        const lightY = layer === 'stand' ? strip.footY + level * TILE_SIZE_PIXELS : stripTop + level * TILE_SIZE_PIXELS + TILE_SIZE_PIXELS / 2;
        target.push({
          ...receiver,
          draw: () => drawTerrainReceiver(
            receiver,
            cutawayFocus !== undefined && terrainCutawayOverlapsRect(cutawayFocus, { left: stripLeft, top: stripTop, right: stripRight, bottom: stripBottom }),
            () => lightReceiver((stripLeft + stripRight) / 2, lightY, litLevel, lying ? 'flat' : 'south',
              () => drawWallStrip(context, terrain, painted.square, strip, litLevel, cameraX, cameraY, scale)),
          ),
        });
        submitted += 1;
      }
    }
  }
  for (let chunkY = startChunkY; chunkY <= endChunkY; chunkY += 1) {
    for (let chunkX = startChunkX; chunkX <= endChunkX; chunkX += 1) {
      if (!cache.flat || cache.hasLedges) {
        const chunk = raisedTerrainChunkData(terrain, cache, chunkX, chunkY);
        for (let i = 0; i < chunk.surfaceRuns.length; i += 1) {
          const run = chunk.surfaceRuns[i]!;
          const runLeft = run.firstTileX * TILE_SIZE_PIXELS;
          const runRight = (run.lastTileX + 1) * TILE_SIZE_PIXELS;
          const runTop = run.tileY * TILE_SIZE_PIXELS - run.visualOffset;
          const runBottom = (run.tileY + 1) * TILE_SIZE_PIXELS - run.visualOffset;
          if (runRight <= viewLeft || runLeft >= viewRight || runBottom <= viewTop || runTop >= viewBottom) continue;
          if (circle && outsideWorldCircle(circle, runLeft, runTop, runRight, runBottom)) continue;
          const receiver = {
            footY: run.footY,
            mapY: run.mapY,
            elevationLayer: run.elevation,
            depthPhase: 'surface' as const,
            tie: `0-surface:${run.elevation}:${run.tileY}:${run.firstTileX}`,
          };
          target.push({
            ...receiver,
            draw: () => drawTerrainReceiver(
              receiver,
              cutawayFocus !== undefined && terrainCutawayOverlapsRect(cutawayFocus, {
                left: runLeft,
                top: runTop,
                right: runRight,
                bottom: runBottom,
              }),
              () => groundCache.drawProjectedRun(
                context,
                art,
                terrain,
                run.firstTileX,
                run.lastTileX,
                run.tileY,
                run.visualOffset,
                cameraX,
                cameraY,
                scale,
              ),
            ),
          });
          submitted += 1;
        }
        for (let i = 0; i < chunk.ledges.length; i += 1) {
          const ledge = chunk.ledges[i]!;
          if (ledge.maxWorldX <= viewLeft || ledge.minWorldX >= viewRight
            || ledge.maxWorldY <= viewTop || ledge.minWorldY >= viewBottom) continue;
          if (circle && outsideWorldCircle(circle, ledge.minWorldX, ledge.minWorldY,
            ledge.maxWorldX, ledge.maxWorldY)) continue;
          const { tileX, tileY, elevation, visualOffset, plan } = ledge;
          const receiver = {
            footY: ledge.footY,
            mapY: (tileY + 1) * TILE_SIZE_PIXELS,
            depthOffset: ledge.depthOffset,
            elevationLayer: elevation,
            depthPhase: 'boundary' as const,
            tie: ledge.tie,
          };
          target.push({
            ...receiver,
            draw: () => drawTerrainReceiver(
              receiver,
              cutawayFocus !== undefined && terrainCutawayOverlapsTile(
                cutawayFocus, tileX, tileY, visualOffset,
              ),
              () => lightReceiver(tileX * 16 + 8, tileY * 16 + 8, elevation, 'flat', () => {
                const asset = art.terrainAssets[plan.assetId] ?? art.grass;
                context.save();
                context.translate(0, -visualOffset * scale);
                if (plan.edgeFrame !== null) drawTerrainAsset(
                  context, asset, plan.edgeFrame, tileX, tileY, cameraX, cameraY, scale,
                );
                for (const frame of plan.insetFrames) drawTerrainAsset(
                  context, asset, frame, tileX, tileY, cameraX, cameraY, scale,
                );
                context.restore();
              }),
            ),
          });
          submitted += 1;
        }
        for (let i = 0; i < chunk.entries.length; i += 1) {
          const cachedEntry = chunk.entries[i]!;
          if (cachedEntry.maxWorldX <= viewLeft || cachedEntry.minWorldX >= viewRight
            || cachedEntry.maxWorldY <= viewTop || cachedEntry.minWorldY >= viewBottom) continue;
          if (circle && outsideWorldCircle(circle, cachedEntry.minWorldX, cachedEntry.minWorldY,
            cachedEntry.maxWorldX, cachedEntry.maxWorldY)) continue;
          const { entry, layers, mapYs, stairGround, visualOffset } = cachedEntry;
          for (let layerIndex = 0; layerIndex < layers.length; layerIndex += 1) {
            const layer = layers[layerIndex]!;
            const receiver = {
              footY: stairGround?.footY ?? entry.footY,
              mapY: stairGround?.mapY ?? mapYs[layerIndex]!,
              depthOffset: stairGround === null ? entry.depthOffset : 0,
              elevationLayer: stairGround?.elevationLayer ?? layer.elevationLayer,
              depthPhase: layer.depthPhase,
              tie: `0-terrain:${entry.contourLevel}:${layer.stratum}:${entry.tileY}:${entry.tileX}`,
            };
            target.push({
              ...receiver,
              draw: () => drawTerrainReceiver(
                receiver,
                cutawayFocus !== undefined && terrainCutawayOverlapsTile(
                  cutawayFocus,
                  entry.tileX,
                  entry.tileY,
                  visualOffset,
                ),
                // A flight climbs the face of the hill, so it takes the light at its foot, as a painted one does; the high ground above is often dark.
                () => lightReceiver(entry.tileX * 16 + 8, stairGround === null ? entry.tileY * 16 + 8 : stairGround.footY - 8 + terrainProjectedDepthForElevation(terrain, stairGround.elevationLayer),
                  stairGround?.elevationLayer ?? layer.elevationLayer,
                  layer.stratum === 'cap' && stairGround === null ? 'flat' : 'south', () => drawEntryStratum(
                  context,
                  art,
                  terrain,
                  entry,
                  layer.stratum,
                  cameraX,
                  cameraY,
                  scale,
                )),
              ),
            });
            submitted += 1;
          }
        }
      }
      if (cache.hasLadders) {
        const ladders = cache.laddersByChunk.get(raisedChunkKey(chunkX, chunkY));
        if (ladders !== undefined) {
          for (let i = 0; i < ladders.length; i += 1) {
            const ladder = ladders[i]!;
            if (ladder.maxWorldX <= viewLeft || ladder.minWorldX >= viewRight
              || ladder.maxWorldY <= viewTop || ladder.minWorldY >= viewBottom) continue;
            if (circle && outsideWorldCircle(circle, ladder.minWorldX, ladder.minWorldY,
              ladder.maxWorldX, ladder.maxWorldY)) continue;
            const { transition, ladderFrame, elevation, visualOffset } = ladder;
            const tileSet = raisedCliffTileSetFor(
              terrain,
              transition.lowerTileX,
              transition.lowerTileY,
            );
            target.push({
              footY: ladder.footY,
              mapY: ladder.mapY,
              depthOffset: ladder.depthOffset,
              elevationLayer: elevation,
              depthPhase: 'surface',
              tie: ladder.tie,
              draw: () => lightReceiver(transition.lowerTileX * 16 + 8, transition.lowerTileY * 16 + 8, elevation, 'south', () => {
                context.save();
                context.translate(0, -visualOffset * scale);
                drawTerrainAsset(
                  context,
                  art.terrainAssets[tileSet.ladderAssetId ?? '']
                    ?? art.terrainAssets[tileSet.assetId]
                    ?? art.cliff,
                  ladderFrame,
                  transition.lowerTileX,
                  transition.lowerTileY,
                  cameraX,
                  cameraY,
                  scale,
                );
                context.restore();
              }),
            });
            submitted += 1;
          }
        }
      }
    }
  }
  return submitted;
}
