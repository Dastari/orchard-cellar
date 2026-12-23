import type { MapDocumentV3 } from './map-document-v3.js';
import { mapCoordinateInBounds, resolvedMapCellAt, type MapDocumentV2 } from './map-document.js';
import { northRampBanks, rampBankIssue } from './terrain-elevation.js';
import { terrainTransitionCapability } from './terrain/tileset-registry.js';

export interface TerrainPlacementRefusal {
  readonly code: string;
  readonly contourLevel: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly repair: string;
}

function bankFailures(document: MapDocumentV3): Map<string, TerrainPlacementRefusal> {
  const failures = new Map<string, TerrainPlacementRefusal>();
  // V3 adds biome metadata. Share the immutable cells without normalizing or
  // compiling the entire island on every brush stroke.
  const terrain: MapDocumentV2 = { ...document, schemaVersion: 2 };
  const height = (x: number, y: number) => mapCoordinateInBounds(terrain, x, y)
    ? resolvedMapCellAt(terrain, x, y).elevation : terrain.baseElevation;
  const wayRepair = 'A ramp is one or two tiles wide and climbs at most four steps, with two tiles of the same cliff on each side and raised backing.';
  const stairRepair = 'Use a north slope with at least two lanes, two straight steps on each side and raised backing.';
  // Compact stairs have no authoring contract. Compare records directly so a
  // payload-controlled run width never drives an expansion here.
  for (const run of document.stairRuns ?? []) {
    const { x, y, direction, fromLevel, toLevel, width = 2 } = run;
    failures.set(`run:${x}:${y}:${direction}:${fromLevel}:${toLevel}:${width}`, {
      code: 'transition_stair_art_unavailable', contourLevel: fromLevel + 1, tileX: x, tileY: y, repair: stairRepair,
    });
  }
  for (const t of document.transitions) {
    if (t.direction === 'up' && (t.kind === 'slope' || t.kind === 'stairs')) continue;
    const { lowerTileX: tileX, lowerTileY: tileY, contourLevel } = t;
    const { code } = terrainTransitionCapability({ ...t, familyId: terrain.defaultCliffFamily ?? 'stone_1' });
    failures.set(`${t.kind}:${t.direction}:${tileX}:${tileY}:${contourLevel}`, { code, tileX, tileY, contourLevel, repair: stairRepair });
  }
  for (const bank of northRampBanks(document.transitions)) {
    const { kind, left, right, lowerTileY, contourLevel, look, steps = 1 } = bank, repair = look === undefined ? stairRepair : wayRepair;
    const key = `${kind}:${look === undefined ? '' : `${look}:${steps}:`}${left}:${right}:${lowerTileY}:${contourLevel}`;
    const missing: [number, number][] = [];
    const issue = rampBankIssue(bank, height, (x, y) => missing.push([x, y]));
    if (issue) for (const [tileX, tileY] of missing) {
      failures.set(`${key}:support:${tileX}:${tileY}`, { code: `transition_${issue}`, tileX, tileY, contourLevel, repair });
    }
    for (let lane = 0; lane <= right - left; lane++) {
      const tileX = left + lane;
      for (let up = 0; up <= steps; up += 1) {
        const tileY = lowerTileY - up;
        const endpoint = `${key}:${tileX}:${tileY}`;
        const position = { tileX, tileY, contourLevel, repair };
        if (!mapCoordinateInBounds(terrain, tileX, tileY)) {
          failures.set(endpoint, { ...position, code: 'transition_out_of_bounds' });
          continue;
        }
        const cell = resolvedMapCellAt(terrain, tileX, tileY);
        if (cell.elevation !== contourLevel - 1 + up) {
          failures.set(`${endpoint}:height:${cell.elevation}`, { ...position, code: 'transition_height_mismatch' });
        }
        const capability = terrainTransitionCapability({
          kind, direction: 'up', width: right - left + 1, familyId: cell.cliffFamily, ...(look === undefined ? {} : { look }),
        });
        if (!capability.supported) {
          failures.set(`${endpoint}:art:${cell.cliffFamily}`, { ...position, code: capability.code });
        }
      }
    }
  }
  return failures;
}

/** Compare complete banks, including unchanged lanes that read edited neighbours. */
export function terrainPlacementRefusal(before: MapDocumentV3, after: MapDocumentV3): TerrainPlacementRefusal | null {
  const proposed = bankFailures(after);
  if (proposed.size === 0) return null;
  const inherited = bankFailures(before);
  for (const [key, failure] of proposed) if (!inherited.has(key)) return failure;
  return null;
}
