/** Plane-indexed cliff collision for compiled maps and bare elevation grids,
 * plus the compiled-map shape and per-cell samplers it needs.
 *
 * Generator-free leaf (static-world S6a): this module must not import the
 * island generator (`survival-world.ts`), `procedural-terrain`, the map
 * compiler, `map-document-v3` or the sim barrel, so interior spaces (delve
 * lobby, roguelike rooms) can build collision without the map compiler.
 * `map-compiler.ts` re-exports the public names, so existing imports keep
 * working and share this one module instance (the elevation-range cache is
 * module state). `packages/engine/src/generator-free-modules.test.ts` enforces the boundary. */
import type { MapFeatureKind, MapSurfaceKind, TerrainOverride } from './map-document.js';
import type { CellPart } from './map-cell-parts.js';
import type { MapDeck } from './map-decks.js';
import {
  resolveRaisedTerrainContoursAt,
  raisedTerrainProjectionRowsPerLevel,
  type RaisedTerrainRampRole,
} from './raised-terrain-autotile.js';
import { terrainCliffTileSet, type CliffFamilyId } from './terrain-tilesets.js';
import type { DelveCliffFamilyId } from './delve-cliffs.js';
import type { RuntimeTilesetResolver } from './terrain/tileset-registry.js';
import { terrainTransitionLaneAt, type TerrainTransition } from './terrain-elevation.js';

export interface CompiledMapDocument {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly revision: number;
  readonly baseElevation: number;
  readonly defaultCliffFamily: string;
  readonly cliffFamilyIds: readonly string[];
  readonly tilesets?: RuntimeTilesetResolver;
  readonly elevations: Int16Array;
  readonly cliffFamilies: Uint8Array;
  readonly surfaceFamilies: Uint8Array;
  readonly terrainOverrides: readonly (TerrainOverride | null)[];
  /** Sparse authored part stacks keyed by `tileY * width + tileX`. Present
   * only when at least one cell stores `parts`, so pre-parts maps compile to
   * the exact historical shape. Contour parts are also folded into
   * `terrainOverrides`; renderers read non-contour exact parts from here. */
  readonly cellParts?: ReadonlyMap<number, readonly CellPart[]>;
  readonly ledges: Uint8Array;
  readonly surfaces: readonly MapSurfaceKind[];
  readonly features: readonly MapFeatureKind[];
  /** One byte per cell, 1 blocked (the CollisionMap.blocked convention). */
  readonly blocked: Uint8Array;
  readonly transitions: readonly TerrainTransition[];
  /** Present only on a map with decks. */
  readonly decks?: readonly MapDeck[];
  /** Cells whose ground a low deck closes (part of `blocked`). */
  readonly closedByDecks?: ReadonlySet<number>;
}

const compiledElevationRangeCache = new WeakMap<
  CompiledMapDocument,
  { readonly minimum: number; readonly maximum: number }
>();

export function compiledElevationRange(
  compiled: CompiledMapDocument,
): { readonly minimum: number; readonly maximum: number } {
  const cached = compiledElevationRangeCache.get(compiled);
  if (cached !== undefined) return cached;
  let minimum = compiled.baseElevation;
  let maximum = compiled.baseElevation;
  for (const elevation of compiled.elevations) {
    minimum = Math.min(minimum, elevation);
    maximum = Math.max(maximum, elevation);
  }
  const range = { minimum, maximum };
  compiledElevationRangeCache.set(compiled, range);
  return range;
}

export function compiledMapElevationAt(map: CompiledMapDocument, tileX: number, tileY: number): number {
  if (tileX < 0 || tileY < 0 || tileX >= map.width || tileY >= map.height) {
    const tileSet = map.tilesets?.tileSetFor(map.defaultCliffFamily) ?? terrainCliffTileSet(map.defaultCliffFamily);
    return tileSet?.baseDatum ?? 0;
  }
  return map.elevations[tileY * map.width + tileX] ?? 0;
}

export function rampRoleAt(
  transitions: readonly TerrainTransition[],
  contourLevel: number,
  tileX: number,
  tileY: number,
): RaisedTerrainRampRole | null {
  const lane = terrainTransitionLaneAt(transitions, contourLevel, tileX, tileY);
  if (lane === null) return null;
  return `ramp_${lane.endpoint === 'upper' ? 'top' : 'bottom'}_${lane.position}`;
}

export function cellFamilyAt(
  compiled: CompiledMapDocument,
  tileX: number,
  tileY: number,
): string {
  if (tileX < 0 || tileY < 0 || tileX >= compiled.width || tileY >= compiled.height) {
    return compiled.defaultCliffFamily;
  }
  const index = compiled.cliffFamilies[tileY * compiled.width + tileX] ?? 0;
  return index === 0 ? compiled.defaultCliffFamily
    : compiled.cliffFamilyIds[index - 1] ?? compiled.defaultCliffFamily;
}

/** How far around a tile the contour rules look at the ground, with a tile to spare: the course beside the course beside
 * a wall, and its inner corners. Upwards also the rows of the wall, downwards the rows a bank keeps clear. */
const CONTOUR_REACH_SIDE = 4;
const contourReachUp = (rows: number): number => rows + 3;
const contourReachDown = (clearance: number): number => Math.max(0, Math.trunc(clearance)) + 2;

/** The lowest and highest ground near each tile of an area. A contour changes nothing at a tile when all the ground near
 * it is on the same side of that contour, which is so for nearly every tile of an island. */
function elevationsNearby(
  compiled: CompiledMapDocument, left: number, top: number, right: number, bottom: number, up: number, down: number,
): { readonly lowest: Int16Array; readonly highest: Int16Array } {
  const width = right - left, height = bottom - top, rows = height + up + down;
  const rowLowest = new Int16Array(width * rows), rowHighest = new Int16Array(width * rows);
  const line = new Int16Array(width + 2 * CONTOUR_REACH_SIDE);
  for (let row = 0; row < rows; row += 1) {
    for (let x = 0; x < line.length; x += 1) line[x] = compiledMapElevationAt(compiled, left - CONTOUR_REACH_SIDE + x, top - up + row);
    for (let x = 0; x < width; x += 1) {
      let lowest = line[x]!, highest = lowest;
      for (let near = x + 1; near <= x + 2 * CONTOUR_REACH_SIDE; near += 1) {
        const elevation = line[near]!;
        if (elevation < lowest) lowest = elevation; else if (elevation > highest) highest = elevation;
      }
      rowLowest[row * width + x] = lowest; rowHighest[row * width + x] = highest;
    }
  }
  const lowest = new Int16Array(width * height), highest = new Int16Array(width * height);
  for (let index = 0; index < lowest.length; index += 1) {
    let low = rowLowest[index]!, high = rowHighest[index]!;
    for (let near = index + width, last = index + (up + down) * width; near <= last; near += width) {
      if (rowLowest[near]! < low) low = rowLowest[near]!;
      if (rowHighest[near]! > high) high = rowHighest[near]!;
    }
    lowest[index] = low; highest[index] = high;
  }
  return { lowest, highest };
}

/** Builds plane-indexed physical cliff geometry for an authored map. Unlike
 * the legacy island/cellar producers, the first slice is the document's true
 * signed minimum elevation, so pits and peaks share one collision contract.
 * An editor that needs a few places of a large map names them in `only` and
 * hands in the bytes to go on with; the places together give the whole map. */
export function compiledMapTerrainPlaneCollisionBytes(
  compiled: CompiledMapDocument,
  only?: {readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; readonly into: Uint8Array | null},
): Uint8Array {
  const stride = compiled.width * compiled.height;
  const { minimum, maximum } = compiledElevationRange(compiled);
  const blocked = only?.into ?? new Uint8Array((maximum - minimum + 1) * stride);
  const elevationAt = (x: number, y: number): number => compiledMapElevationAt(compiled, x, y);
  const contractTileSet = compiled.tilesets?.tileSetFor(compiled.defaultCliffFamily)
    ?? terrainCliffTileSet(compiled.defaultCliffFamily);
  const projectedRows = contractTileSet === null ? 0
    : raisedTerrainProjectionRowsPerLevel(contractTileSet);
  const right = Math.min(compiled.width, only?.right ?? compiled.width), bottom = Math.min(compiled.height, only?.bottom ?? compiled.height);
  const left = Math.max(0, only?.left ?? 0), top = Math.max(0, only?.top ?? 0);
  if (right > left && bottom > top) {
    const tileSetOf = (family: string) => compiled.tilesets?.tileSetFor(family) ?? terrainCliffTileSet(family)
      ?? compiled.tilesets?.tileSetFor(compiled.defaultCliffFamily) ?? terrainCliffTileSet(compiled.defaultCliffFamily);
    const tileSets = new Map([...new Set([compiled.defaultCliffFamily, ...compiled.cliffFamilyIds])].map((family) => [family, tileSetOf(family)] as const));
    let up = 0, down = 0;
    for (const tileSet of tileSets.values()) {
      up = Math.max(up, contourReachUp(tileSet?.faceProfiles['tall']?.rows.length ?? 0));
      down = Math.max(down, contourReachDown(tileSet?.faceClearanceRows ?? 0));
    }
    const { lowest, highest } = elevationsNearby(compiled, left, top, right, bottom, up, down);
    for (let tileY = top; tileY < bottom; tileY += 1) for (let tileX = left; tileX < right; tileX += 1) {
      const near = (tileY - top) * (right - left) + tileX - left;
      const tileSet = tileSets.get(cellFamilyAt(compiled, tileX, tileY)) ?? null;
      if (tileSet === null) continue;
      if (lowest[near] === highest[near] && tileSet.faceProfiles['tall'] !== undefined) continue;
      for (const { contourLevel, plan } of resolveRaisedTerrainContoursAt(
        elevationAt,
        Math.min(maximum, highest[near]!),
        tileSet,
        'tall',
        tileX,
        tileY,
        (level, x, y) => rampRoleAt(compiled.transitions, level, x, y),
        Math.max(minimum, lowest[near]!) + 1,
      )) {
        // On top one walks to the drawn edge, where the step rule in movement.ts stops the shoes. Only a rim drawn inside its tile closes the tile.
        if (tileSet.capReachesEdge !== true && plan.rampFrame === null
          && (plan.edgeFrame !== null || plan.insetFrames.length > 0)) {
          blocked[(contourLevel - minimum) * stride + tileY * compiled.width + tileX] = 1;
        }
        if (!plan.faceLayers.some((face) => face.direct && face.blocksMovement)) continue;
        // The picture of the wall lies as many rows north as its contour is high; whoever stands in front of it, on the level below,
        // is drawn one level less far north. So the wall stands one level's rows up from its own row at every step, not only the first.
        const projectedTileY = tileY - projectedRows;
        const facePlane = contourLevel - 1 - minimum;
        if (projectedTileY >= 0 && projectedTileY < compiled.height && facePlane >= 0) {
          blocked[facePlane * stride + projectedTileY * compiled.width + tileX] = 1;
        }
      }
    }
  }
  // Crossings are authored doorways through both adjacent plane guards.
  for (const transition of compiled.transitions) {
    if (transition.kind !== 'slope' && transition.kind !== 'stairs') continue;
    for (const [tileX, tileY, plane] of [
      [transition.lowerTileX, transition.lowerTileY, transition.contourLevel - 1],
      [transition.upperTileX, transition.upperTileY, transition.contourLevel],
    ] as const) {
      if (tileX < 0 || tileY < 0 || tileX >= compiled.width || tileY >= compiled.height) continue;
      const planeIndex = plane - minimum;
      if (planeIndex >= 0 && planeIndex <= maximum - minimum) {
        blocked[planeIndex * stride + tileY * compiled.width + tileX] = 0;
      }
    }
  }
  return blocked;
}

export function terrainPlaneCollisionBytesForElevationGrid(
  width: number,
  height: number,
  elevations: Int16Array,
  transitions: readonly TerrainTransition[],
  defaultCliffFamily: CliffFamilyId | DelveCliffFamilyId,
): Uint8Array {
  if (elevations.length !== width * height) {
    throw new Error(`Terrain elevation field has ${elevations.length} cells; expected ${width * height}`);
  }
  return compiledMapTerrainPlaneCollisionBytes({
    id: 'elevation-grid',
    width,
    height,
    revision: 0,
    baseElevation: terrainCliffTileSet(defaultCliffFamily)?.baseDatum ?? 0,
    defaultCliffFamily,
    cliffFamilyIds: [defaultCliffFamily],
    elevations,
    cliffFamilies: new Uint8Array(width * height),
    surfaceFamilies: new Uint8Array(width * height),
    terrainOverrides: Array(width * height).fill(null),
    ledges: new Uint8Array(width * height),
    surfaces: Array(width * height).fill('stone'),
    features: Array(width * height).fill('none'),
    blocked: new Uint8Array(width * height),
    transitions,
  });
}
