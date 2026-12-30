import { describe, expect, it } from 'vitest';
import {
  SURVIVAL_BIOMES,
  SURVIVAL_ISLAND_MAP_GENERATOR,
  createEmptyMapDocument,
  migrateMapDocumentV2,
  type MapDocumentV3,
} from '@orchard/sim';
import type { TerrainArray } from '@orchard/engine';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import { buildMapEditorTerrain } from '../map/editor-terrain-build.js';
import { MapPaintSession } from './session.js';

function sessionFor(document: MapDocumentV3, terrain: TerrainArray | null): MapPaintSession {
  const identity = {};
  const model = {
    document: () => document,
    terrainIdentity: () => identity,
  } as unknown as MapEditorModel;
  const controller = { liveMarkers: () => [] } as unknown as MapEditorController;
  const renderer = {
    cancelTerrainStroke: () => undefined,
    inspectionTerrain: (id: object) => (id === identity ? terrain : null),
  } as unknown as MapEditorRenderer;
  return new MapPaintSession(model, controller, renderer, () => undefined);
}

describe('MapPaintSession.words', () => {
  it('reads biome and elevation from ready inspectionTerrain without invoking survival generator', () => {
    const base = migrateMapDocumentV2(createEmptyMapDocument({ id: 'island_hover_test', title: 'Island Hover Test', width: 16, height: 16 }));
    const document: MapDocumentV3 = {
      ...base,
      provenance: {
        kind: 'generated',
        source: 'live_island',
        generator: SURVIVAL_ISLAND_MAP_GENERATOR,
        generatorSeed: 123456,
      },
    };
    const length = document.width * document.height;
    const biomes = new Uint8Array(length);
    const elevations = new Int16Array(length);
    const tileIndex = 5 * document.width + 7;
    biomes[tileIndex] = SURVIVAL_BIOMES.indexOf('beach');
    elevations[tileIndex] = 3;
    const terrain = {
      spaceId: 1,
      seed: 123456,
      version: 1,
      width: document.width,
      height: document.height,
      biomes,
      blocked: new Uint8Array(length),
      horseJumpableTerrain: new Uint8Array(length),
      elevations,
    } as unknown as TerrainArray;

    const session = sessionFor(document, terrain);
    // Uses inspectionTerrain directly (beach, height 3) instead of running the
    // 832x832 survival generator on the main thread.
    expect(session.words({ tileX: 7, tileY: 5 })).toEqual(['Beach', 'Height 3', '7, 5']);
  });

  it('matches resolvedMapCellAt/resolvedMapBiomeAt across compiled authored tiles', () => {
    const base = migrateMapDocumentV2(createEmptyMapDocument({ id: 'parity_test', title: 'Parity Test', width: 10, height: 10 }));
    const document: MapDocumentV3 = {
      ...base,
      cells: {
        '2,2': { biome: 'freshwater', surface: 'water', elevation: 0 },
        '3,2': { biome: 'freshwater', surface: 'grass', elevation: 0 },
        '4,2': { biome: 'beach', surface: 'sand', elevation: 2, collision: 'force_block' },
        '5,2': { biome: 'meadow', surface: 'grass', elevation: 1, parts: [{ slot: 'paving', family: 'setts', role: 'field' }] },
        '6,2': { surface: 'dirt', elevation: 1 },
      },
    };
    const compiled = buildMapEditorTerrain(document);
    const withTerrain = sessionFor(document, compiled);
    const fallback = sessionFor(document, null);

    for (const tile of [
      { tileX: 1, tileY: 1 },
      { tileX: 2, tileY: 2 },
      { tileX: 3, tileY: 2 },
      { tileX: 4, tileY: 2 },
      { tileX: 5, tileY: 2 },
      { tileX: 6, tileY: 2 },
    ]) {
      expect(withTerrain.words(tile)).toEqual(fallback.words(tile));
    }
    expect(withTerrain.words({ tileX: 3, tileY: 2 })[0]).toBe('River bank');
    expect(withTerrain.words({ tileX: 4, tileY: 2 })).toEqual(['Beach', 'Height 2', '4, 2', 'Closed']);
  });
});
