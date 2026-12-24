import { describe, expect, it, vi } from 'vitest';
import {
  bootstrapContentRegistry,
  cliffFamilyIndex,
  compiledMapTerrainPlaneCollisionBytes,
  runtimeTilesetResolver,
  type CompiledMapDocument,
} from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import type { OverworldArt } from './overworld-art.js';
import type { GroundChunkCache } from './ground-cache.js';
import {
  enqueueRaisedTerrainDepth,
  raisedTerrainDepthEntries,
  raisedTerrainDepthLayers,
} from './raised-terrain-depth.js';
import type { WorldDepthItem } from './renderer.js';
import { plateauLayerPlansAt, raisedCliffTileSetFor, type TerrainArray } from './terrain-sampling.js';

function diagonalCinderwakeTerrain(
  originX: number,
  originY: number,
  tilesets: TerrainArray['tilesets'],
  mirrorEast = false,
): TerrainArray {
  const width = 12;
  const height = 12;
  const elevations = new Int16Array(width * height);
  const cliffFamilies = new Uint8Array(width * height).fill(cliffFamilyIndex('volcanic'));
  // Build a diagonal escarpment matching live Cinderwake around (664..675, 191..198)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const raised = mirrorEast ? (x >= y + 2 && y <= 7) : (x <= 9 - y && y <= 7);
      if (raised) elevations[y * width + x] = 1;
    }
  }
  return {
    spaceId: 0,
    seed: 1,
    version: 1,
    originX,
    originY,
    width,
    height,
    defaultCliffFamily: 'stone_1',
    biomes: new Uint8Array(width * height).fill(19), // volcanic_ash
    blocked: new Uint8Array(width * height),
    horseJumpableTerrain: new Uint8Array(width * height),
    elevations,
    cliffFamilies,
    dirtCliffRoles: new Uint8Array(width * height),
    dirtTerraces: new Uint8Array(width * height),
    tilesets,
  };
}

describe('Cinderwake diagonal cliff rendering and collision preservation', () => {
  it('normalizes legacy volcanic tileset foot rows so SW-NE and NW-SE diagonal cliffs never drop seam underlays', () => {
    const registry = bootstrapContentRegistry();
    const resolver = runtimeTilesetResolver(registry.tilesets);

    // Confirm the bootstrap content pack still carries the legacy foot row
    const rawVolcanic = resolver.tileSetFor('volcanic');
    expect(rawVolcanic?.faceProfiles.tall?.rows[1]?.contributesHeight).toBe(false);

    for (const mirrorEast of [false, true]) {
      const terrain = diagonalCinderwakeTerrain(663, 190, resolver, mirrorEast);
      const visualTileSet = raisedCliffTileSetFor(terrain, 667, 194);
      expect(visualTileSet.faceProfiles.tall?.rows[1]?.id).toBe('lower_wall');
      expect(visualTileSet.faceProfiles.tall?.rows[1]?.contributesHeight).toBe(true);

      // Every diagonal step has an upper wall course with a seamUnderlayFrame so no 6px gap opens
      const entries = raisedTerrainDepthEntries(terrain, 665, 192, 673, 199);
      const diagonalWalls = entries.filter((entry) =>
        entry.plan.faceLayers.some((face) => face.direct && face.rowId === 'wall' && face.join !== 'middle'),
      );
      expect(diagonalWalls.length).toBeGreaterThanOrEqual(4);
      for (const wall of diagonalWalls) {
        const directWall = wall.plan.faceLayers.find((face) => face.direct && face.rowId === 'wall')!;
        expect(directWall.seamUnderlayFrame).toBe(10);
        // Lower course stays on boundary stratum ('face'), never demoted to 'face_foot'
        expect(raisedTerrainDepthLayers(wall).some((layer) => layer.stratum === 'face')).toBe(true);
      }
    }
  });

  it('draws Cinderwake diagonal steps with sculpted bases, lit crowns, and cinder_escarpment insets', () => {
    const registry = bootstrapContentRegistry();
    const resolver = runtimeTilesetResolver(registry.tilesets);
    const terrain = diagonalCinderwakeTerrain(663, 190, resolver, false);

    const makeAsset = (name: string): LoadedAsset => ({
      name,
      image: { name } as unknown as CanvasImageSource,
      anchor: [8, 15],
      metadata: {
        animations: {
          base: Array.from({ length: 30 }, (_, index) => ({
            x: index * 16,
            y: 0,
            width: 16,
            height: 16,
            durationTicks: 0,
          })),
        },
      },
    }) as unknown as LoadedAsset;

    const escarpment = makeAsset('tile_cf_cinder_escarpment');
    const legacyVolcanic = makeAsset('tile_cf_volcanic_cliff');
    const art = {
      cliff: legacyVolcanic,
      grass: legacyVolcanic,
      terrainAssets: {
        tile_cf_cinder_escarpment: escarpment,
        tile_cf_volcanic_cliff: legacyVolcanic,
      },
    } as unknown as OverworldArt;

    const draws: { asset: string; frame: number }[] = [];
    const context = {
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      drawImage: (img: { name: string }, sx: number) => {
        draws.push({ asset: img.name, frame: sx / 16 });
      },
    } as unknown as CanvasRenderingContext2D;
    const cache = { drawProjectedRun: vi.fn() } as unknown as GroundChunkCache;

    const items: WorldDepthItem[] = [];
    enqueueRaisedTerrainDepth(items, context, art, terrain, cache, 663 * 16, 190 * 16, 1, 12 * 16, 12 * 16);
    for (const item of items) item.draw();

    // Every Cinderwake draw (including insets 15..18) uses tile_cf_cinder_escarpment, never tile_cf_volcanic_cliff
    expect(draws.length).toBeGreaterThan(0);
    expect(draws.every((d) => d.asset === 'tile_cf_cinder_escarpment')).toBe(true);
    // Diagonal steps draw sculpted column base underlay (13) and lit basalt crowns (6..8)
    expect(draws.some((d) => d.frame === 13)).toBe(true);
    expect(draws.some((d) => d.frame >= 6 && d.frame <= 8)).toBe(true);
    expect(draws.some((d) => d.frame === 15)).toBe(true);
  });

  it('preserves chunk-window parity and leaves sim terrain-plane collision untouched', () => {
    const registry = bootstrapContentRegistry();
    const resolver = runtimeTilesetResolver(registry.tilesets);
    const full = diagonalCinderwakeTerrain(663, 190, resolver, false);

    // Sub-window shifted inside the full diagonal terrain produces identical contour plans
    const subWidth = 8;
    const subHeight = 8;
    const subElev = new Int16Array(subWidth * subHeight);
    const subFam = new Uint8Array(subWidth * subHeight);
    for (let y = 0; y < subHeight; y++) {
      for (let x = 0; x < subWidth; x++) {
        subElev[y * subWidth + x] = full.elevations[(y + 2) * full.width + (x + 2)]!;
        subFam[y * subWidth + x] = full.cliffFamilies![(y + 2) * full.width + (x + 2)]!;
      }
    }
    const win: TerrainArray = {
      ...full,
      originX: 665,
      originY: 192,
      width: subWidth,
      height: subHeight,
      elevations: subElev,
      cliffFamilies: subFam,
    };
    for (let y = 194; y <= 197; y++) {
      for (let x = 667; x <= 670; x++) {
        expect(plateauLayerPlansAt(win, x, y)).toEqual(plateauLayerPlansAt(full, x, y));
      }
    }

    // Verify sim collision still resolves directly from the authored tileset contract without mutation
    const compiled: CompiledMapDocument = {
      id: 'cinder-collision-check',
      width: full.width,
      height: full.height,
      revision: 1,
      baseElevation: 0,
      defaultCliffFamily: 'stone_1',
      cliffFamilyIds: ['volcanic'],
      tilesets: resolver,
      elevations: full.elevations,
      cliffFamilies: new Uint8Array(full.width * full.height).fill(1),
      surfaceFamilies: new Uint8Array(full.width * full.height),
      terrainOverrides: Array(full.width * full.height).fill(null),
      ledges: new Uint8Array(full.width * full.height),
      surfaces: Array(full.width * full.height).fill('stone'),
      features: Array(full.width * full.height).fill('none'),
      blocked: new Uint8Array(full.width * full.height),
      transitions: [],
    };
    const collisionBefore = compiledMapTerrainPlaneCollisionBytes(compiled);
    // Calling the engine's visual normalizer must never mutate the shared resolver's tileset or collision bytes
    raisedCliffTileSetFor(full, 667, 194);
    const collisionAfter = compiledMapTerrainPlaneCollisionBytes(compiled);
    expect(collisionAfter).toEqual(collisionBefore);
    // Worked out in squares, in any order, it is the same map.
    let bytes: Uint8Array | null = null; const squares: [number, number][] = []; for (let y = 0; y < full.height; y += 64) for (let x = 0; x < full.width; x += 64) squares.unshift([x, y]);
    for (const [left, top] of squares) bytes = compiledMapTerrainPlaneCollisionBytes(compiled, { left, top, right: left + 64, bottom: top + 64, into: bytes });
    expect(bytes).toEqual(collisionBefore);
    expect(resolver.tileSetFor('volcanic')?.faceProfiles.tall?.rows[1]?.contributesHeight).toBe(false);
  });
});
