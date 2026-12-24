import { expect, it } from 'vitest';
import { createMapPrefabDocument, HEARTH_ISLANDS } from '@orchard/sim';
import type { MapObjectConnectionRecords } from '@orchard/sim/connected-objects';
import type { AssetFrameSource } from '@orchard/ui';
import { cliffStampTiles, isCinderwakeShore, cinderwakeSeaField, cinderwakeSeaSize, drawCinderwakeSea } from './cinderwake-sea.js';

function shore(tileX: number, tileY: number): MapObjectConnectionRecords {
  const prefab = createMapPrefabDocument({ id: 'foam' });
  const ground = { elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false } as const;
  return {
    id: 'live-island',
    prefabs: [{ ...prefab, placements: [{
      ...ground, id: 'visual', assetId: 1, assetName: 'tile_cf_cinder_flow_shelf', tileX: 0, tileY: 0,
      visual: { kind: 'animation', name: 'base', frameIndex: 0 },
    }] }],
    objects: [{ ...ground, id: 'summit-000546', enabled: true, tileX, tileY, prefabId: prefab.id, prefabRevision: prefab.revision }],
  };
}

it('limits blending to sea patches and single open-water tiles, preserving ash, curtains, outlets and surf', () => {
  const size = cinderwakeSeaSize;
  for (let frame = 0; frame < 16; frame++) {
    expect(size('prop_cf_cinder_swell', frame)).toBe(frame >= 4 && frame < 8 ? 0 : 64);
  }
  for (let frame = 0; frame < 412; frame++) {
    expect(size('tile_cf_cinder_geology', frame)).toBe(frame < 16 || frame === 35 ? 16 : 0);
  }
  for (const name of ['tile_cf_cinder_flow_shelf', 'prop_cf_cinder_flow_skerry', 'prop_cf_cinder_lavafall_flow']) {
    expect(size(name, 0)).toBe(0);
  }
});

it('fades even the outer skerries before all four edges of the installed field', () => {
  const { minX, maxX, minY, maxY } = HEARTH_ISLANDS.cinderwake;
  const width = (maxX - minX + 1) * 2;
  for (const [x, y] of [[minX + 3, 144], [maxX - 3, 144], [704, minY + 3], [704, maxY - 3]] as const) {
    const records = shore(x, y);
    const field = cinderwakeSeaField(records);
    expect(cinderwakeSeaField(records)).toBe(field);
    // Close to the full depth that their foam is drawn on, and never a step of a quarter.
    expect(field[(y - minY) * 2 * width + (x - minX) * 2]).toBeGreaterThan(210);
    for (let i = 1; i < field.length; i++) if (i % width > 0) expect(Math.abs(field[i]! - field[i - 1]!)).toBeLessThan(64);
    for (let i = 0; i < width; i++) {
      expect(field[i]! + field[field.length - 1 - i]! + field[i * width]! + field[(i + 1) * width - 1]!).toBe(0);
    }
  }
});

it.each([1 / 16, 1])('matches single tiles to 4x4 patches at scale %s across a chunk boundary', scale => {
  const field = cinderwakeSeaField(shore(644, 207));
  function paint(size: number, x: number) {
    const samples: number[] = [];
    const context = { globalAlpha: 0.7, drawImage() { samples.push(this.globalAlpha); } };
    drawCinderwakeSea(field, context as unknown as CanvasRenderingContext2D, { x: 0, y: 0 } as AssetFrameSource,
      size, x * 16 + size / 2, 207 * 16 + size / 2, -size / 2, -size / 2, scale);
    expect(context.globalAlpha).toBe(0.7);
    return samples;
  }
  expect(paint(64, 608)).toEqual([]);
  const patch = paint(64, 636);
  expect(patch[0]).toBeGreaterThan(0);
  expect(patch[0]).toBeLessThan(0.7);
  expect(patch[0]).toBe(paint(16, 636)[0]);
  expect(patch[scale === 1 ? 6 : 3]).toBe(paint(16, 639)[0]);
  expect(paint(16, 644)[0]).toBe(0.7);
});

it('knows the foam of its own shore, and the cliffs that stand in stamps', () => {
  expect(isCinderwakeShore('summit-000546', 'tile_cf_cinder_flow_shelf')).toBe(true);
  expect(isCinderwakeShore('summit-surf-620-158', 'tile_cf_cinder_geology')).toBe(true);
  expect(isCinderwakeShore('summit-wall-624-158', 'tile_cf_cinder_escarpment')).toBe(false);
  expect(isCinderwakeShore('summit-000001', 'prop_cf_cinder_lavafall_flow')).toBe(false);
  const records = shore(3, 2), prefab = records.prefabs[0]!;
  expect(cliffStampTiles(records, 8, 8)).toBeUndefined();
  const cliff = { ...prefab, placements: [{ ...prefab.placements[0]!, assetName: 'tile_cf_cinder_escarpment' }] }, off = { ...records.objects[0]!, id: 'off', tileX: 5, enabled: false }, out = { ...off, id: 'out', tileX: 9, enabled: true };
  const tiles = cliffStampTiles({ ...records, prefabs: [cliff], objects: [...records.objects, off, out] }, 8, 8)!;
  expect([...tiles.keys()].filter(at => tiles[at] === 1)).toEqual([2 * 8 + 3]);
});
