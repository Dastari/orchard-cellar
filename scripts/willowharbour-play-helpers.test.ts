import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMapPrefabDocument, MAP_DOCUMENT_SCHEMA_VERSION, migrateMapDocumentV2, normalizeMapDocumentV3 } from '../packages/sim/src/index.js';
import { captureRowsSnapshot, createPlayPathfinder, WALK_STALL_TIMEOUT_MS } from './willowharbour-village/play-helpers.js';

describe('willowharbour-village play helpers', () => {
  it('writes rows.json in-process and retries transient read failures without candidate-map.json (BUG-172)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'play-rows-'));
    try {
      const outPath = join(dir, 'rows.json');
      let calls = 0;
      const readRowsFn = vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw new Error('fetch failed');
        return {
          tables: { world_placeable: [{ id: 12n, tileX: 10, tileY: 20 }] },
          refused: [],
        };
      });
      const result = await captureRowsSnapshot({
        host: 'http://127.0.0.1:3100',
        database: 'soak-test',
        tokenFile: join(dir, 'owner-token'),
        outPath,
        readTokenFn: async () => 'secret-token',
        readRowsFn,
        sleepFn: async () => {},
      });
      expect(readRowsFn).toHaveBeenCalledTimes(2);
      expect(result.refused).toEqual([]);
      const written = JSON.parse(readFileSync(outPath, 'utf8')) as {
        capturedAt: string;
        tables: { world_placeable: readonly { id: string; tileX: number; tileY: number }[] };
      };
      expect(typeof written.capturedAt).toBe('string');
      expect(written.tables.world_placeable).toEqual([{ id: '12', tileX: 10, tileY: 20 }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('routes around prop_cf_quay_pile bridge posts on any layer and allows 15s before stalling (BUG-173)', () => {
    const base = migrateMapDocumentV2({
      schemaVersion: MAP_DOCUMENT_SCHEMA_VERSION,
      id: 'bridge-test',
      title: 'Bridge Test',
      width: 12,
      height: 12,
      tileSize: 16,
      themeId: 'orchard_stone',
      baseElevation: 0,
      baseSurface: 'grass',
      defaultCliffFamily: 'stone_1',
      defaultSurfaceFamily: 'grass_1',
      revision: 0,
      cells: {},
      transitions: [],
      stairRuns: [],
      scenery: [],
      anchors: [],
      provenance: { kind: 'authored', source: 'bridge-test' },
    });
    const postPrefab = {
      ...createMapPrefabDocument({ id: 'quay-pile', title: 'Quay Pile', width: 1, height: 1 }),
      revision: 1,
      placements: [{
        id: 'pile-0',
        assetName: 'prop_cf_quay_pile',
        tileX: 0,
        tileY: 0,
        elevation: 0,
        layer: 'objects' as const,
        quarterTurns: 0 as const,
        flipX: false,
        visual: { mode: 'frame' as const, frameIndex: 0 },
      }],
      cells: [{ id: 'cell-0', tileX: 0, tileY: 0, collisionMask: 0 }],
    };
    const map = normalizeMapDocumentV3({
      ...base,
      prefabs: [postPrefab],
      objects: [
        // Bridge posts on the south and north edges of the 3-tile-wide crossing, including ground layer.
        { id: 'post-south', prefabId: postPrefab.id, prefabRevision: 1, tileX: 6, tileY: 6, elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false, enabled: true },
        { id: 'post-north', prefabId: postPrefab.id, prefabRevision: 1, tileX: 6, tileY: 4, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true },
      ],
    });
    const { open, path } = createPlayPathfinder(map);
    expect(open(7, 6, -1, 0)).toBe(false);
    expect(open(7, 4, -1, 0)).toBe(false);
    expect(open(7, 5, -1, 0)).toBe(true);
    const route = path([8, 6], [4, 6]);
    expect(route.at(-1)).toEqual([4, 6]);
    expect(route).not.toContainEqual([6, 6]);
    expect(route).not.toContainEqual([6, 4]);
    expect(WALK_STALL_TIMEOUT_MS).toBeGreaterThanOrEqual(15_000);
  });
});
