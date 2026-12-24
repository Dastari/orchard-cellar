import { describe, expect, it } from 'vitest';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { createMapPrefabDocument } from '@orchard/sim';
import type { MapObjectConnectionRecords } from '@orchard/sim/connected-objects';
import type { LoadedAsset } from '@orchard/ui';
import {
  cinderwakeLavaFrameSource,
  cinderwakeLavaMaskAt,
  cinderwakeTerrainOverrideSource,
  cinderwakeTerrainTopology,
  isCinderwakeBridgePost,
  isCinderwakeLavaStamp,
  masonryStampTiles,
} from './cinderwake-terrain.js';

function ensureCanvasDom(): void {
  if (typeof globalThis.document === 'undefined') {
    Object.assign(globalThis, {
      document: { createElement: () => createCanvas(1, 1) },
      ImageData,
    });
  }
}

function makeGeologyStub(): LoadedAsset {
  ensureCanvasDom();
  const cols = 32;
  const rows = 14;
  const canvas = createCanvas(cols * 16, rows * 16);
  const ctx = canvas.getContext('2d');
  // Paint interior lava flow frames (67..130, 141..268) bright molten orange (#ff711e)
  // and heated basalt ash frames (59..66, 325..380) dark ash (#514252).
  const animations: { x: number; y: number; width: number; height: number; durationTicks: number }[] = [];
  for (let i = 0; i < 412; i++) {
    const x = (i % cols) * 16;
    const y = Math.floor(i / cols) * 16;
    animations.push({ x, y, width: 16, height: 16, durationTicks: 0 });
    const isAsh = (i >= 59 && i <= 66) || (i >= 325 && i <= 380);
    ctx.fillStyle = isAsh ? '#514252' : '#ff711e';
    ctx.fillRect(x, y, 16, 16);
  }
  return {
    name: 'tile_cf_cinder_geology',
    image: canvas as unknown as CanvasImageSource,
    anchor: [8, 15],
    metadata: { animations: { base: animations } },
  } as unknown as LoadedAsset;
}

function makeLegacyLavaRockStub(): LoadedAsset {
  ensureCanvasDom();
  const canvas = createCanvas(16, 16);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fb6b1d';
  ctx.fillRect(0, 0, 16, 16);
  // Floating basalt rock chunk in centre of tile
  ctx.fillStyle = '#804651';
  ctx.fillRect(6, 6, 4, 4);
  const frames = Array.from({ length: 247 }, () => ({ x: 0, y: 0, width: 16, height: 16, durationTicks: 0 }));
  return {
    name: 'tile_cf_volcano_design_sheet',
    image: canvas as unknown as CanvasImageSource,
    anchor: [8, 15],
    metadata: { animations: { base: frames } },
  } as unknown as LoadedAsset;
}

function makeFixtureRecords(
  stamps: readonly {
    readonly id: string;
    readonly assetName: string;
    readonly frame: number;
    readonly tileX: number;
    readonly tileY: number;
    readonly layer?: 'ground' | 'objects';
  }[],
): MapObjectConnectionRecords {
  const prefabs = new Map<string, ReturnType<typeof createMapPrefabDocument>>();
  const objects = stamps.map((s) => {
    const prefabId = `pf-${s.assetName}-${s.frame}`;
    let prefab = prefabs.get(prefabId);
    if (!prefab) {
      prefab = {
        ...createMapPrefabDocument({ id: prefabId }),
        placements: [{
          id: 'visual',
          assetId: 1,
          assetName: s.assetName,
          tileX: 0,
          tileY: 0,
          elevation: 0,
          layer: s.layer === 'objects' ? 'object' : 'ground',
          quarterTurns: 0,
          flipX: false,
          visual: { kind: 'variant', name: 'base', frameIndex: s.frame },
        }],
      };
      prefabs.set(prefabId, prefab);
    }
    return {
      id: s.id,
      prefabId: prefab.id,
      prefabRevision: prefab.revision,
      tileX: s.tileX,
      tileY: s.tileY,
      elevation: 0,
      layer: s.layer ?? 'ground',
      quarterTurns: 0 as const,
      flipX: false,
      enabled: true,
    };
  });
  return { id: 'live-island', prefabs: [...prefabs.values()], objects };
}

function readRgba(source: { image: CanvasImageSource; x: number; y: number; width: number; height: number }): Uint8ClampedArray {
  const canvas = createCanvas(source.width, source.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source.image as never, source.x, source.y, source.width, source.height, 0, 0, source.width, source.height);
  return ctx.getImageData(0, 0, source.width, source.height).data;
}

describe('Cinderwake lava river corners and bridge presentation', () => {
  it('classifies Cinderwake lava frames without matching ash, sea, or curtains', () => {
    expect(isCinderwakeLavaStamp('tile_cf_cinder_geology', 17)).toBe(true);
    expect(isCinderwakeLavaStamp('tile_cf_cinder_geology', 31)).toBe(true);
    expect(isCinderwakeLavaStamp('tile_cf_cinder_geology', 80)).toBe(true);
    expect(isCinderwakeLavaStamp('tile_cf_cinder_geology', 200)).toBe(true);
    expect(isCinderwakeLavaStamp('tile_cf_cinder_geology', 32)).toBe(false);
    expect(isCinderwakeLavaStamp('tile_cf_cinder_geology', 51)).toBe(false);
    expect(isCinderwakeLavaStamp('tile_cf_cinder_geology', 300)).toBe(false);
    expect(isCinderwakeLavaStamp('tile_cf_volcano_design_sheet', 186)).toBe(true);
    expect(isCinderwakeLavaStamp('tile_cf_volcano_design_sheet', 246)).toBe(true);
    expect(isCinderwakeLavaStamp('tile_cf_volcano_design_sheet', 223)).toBe(false);
  });

  it('computes 8-neighbour outer corners, concave inner corners, and bridge underpasses consistently across chunk windows', () => {
    // Diagonal river bend entering and exiting a stone bridge at y=200..202
    const stamps: { id: string; assetName: string; frame: number; tileX: number; tileY: number; layer?: 'ground' | 'objects' }[] = [];
    let seq = 0;
    const add = (assetName: string, frame: number, tileX: number, tileY: number, layer: 'ground' | 'objects' = 'ground') => {
      stamps.push({ id: `summit-${seq++}`, assetName, frame, tileX, tileY, layer });
    };
    // Lava bend north of bridge: rows 197..199
    for (const x of [696, 697, 698, 699]) add('tile_cf_cinder_geology', 80, x, 197);
    for (const x of [697, 698, 699, 700]) add('tile_cf_cinder_geology', 80, x, 198);
    for (const x of [698, 699, 700, 701]) add('tile_cf_cinder_geology', 20, x, 199);
    // Bridge at rows 200..202, x=697..702
    for (let x = 697; x <= 702; x++) {
      add('tile_cf_quay_rail', 0, x, 200);
      add('tile_cf_quay_span', x === 697 ? 0 : x === 702 ? 2 : 1, x, 201);
      add('tile_cf_quay_rail', 1, x, 202);
    }
    // Lava south of bridge: row 203
    for (const x of [699, 700, 701, 702]) add('tile_cf_cinder_geology', 17, x, 203);

    const fullRecords = makeFixtureRecords(stamps);
    const fullTopo = cinderwakeTerrainTopology(fullRecords);

    // (696, 197) is an outer SW corner (N, S, W are non-lava)
    const outerSw = cinderwakeLavaMaskAt(fullTopo, 696, 197);
    expect(outerSw.bankMask & 12).toBe(12); // S(4) | W(8)

    // (697, 197) has S & W lava, SW=(696, 198) non-lava -> concave SW inner corner (bit 64)!
    const innerSw = cinderwakeLavaMaskAt(fullTopo, 697, 197);
    expect(innerSw.bankMask & 64).toBe(64);
    expect(innerSw.bankMask & 12).toBe(0);

    // (699, 199) sits directly north of north bridge rail -> bridgeSouth opens underpass (NO S bank!)
    const underNorth = cinderwakeLavaMaskAt(fullTopo, 699, 199);
    expect(underNorth.bridgeSouth).toBe(true);
    expect(underNorth.bankMask & 4).toBe(0);

    // (700, 203) sits directly south of south bridge rail -> bridgeNorth opens underpass (NO N bank!)
    const underSouth = cinderwakeLavaMaskAt(fullTopo, 700, 203);
    expect(underSouth.bridgeNorth).toBe(true);
    expect(underSouth.bankMask & 1).toBe(0);

    // Sliding chunk window containing a 2-tile neighbourhood matches the full map identically
    const windowRecords = makeFixtureRecords(
      stamps.filter((s) => s.tileX >= 696 && s.tileX <= 701 && s.tileY >= 197 && s.tileY <= 201),
    );
    const windowTopo = cinderwakeTerrainTopology(windowRecords);
    expect(cinderwakeLavaMaskAt(windowTopo, 697, 198)).toEqual(cinderwakeLavaMaskAt(fullTopo, 697, 198));
    expect(cinderwakeLavaMaskAt(windowTopo, 699, 199)).toEqual(cinderwakeLavaMaskAt(fullTopo, 699, 199));
  });

  it('rounds outer lava corners into non-emissive heated ash, removes legacy orange squares, and shadows bridge underpasses', () => {
    const geology = makeGeologyStub();
    const legacyRock = makeLegacyLavaRockStub();
    const records = makeFixtureRecords([
      { id: 'summit-1', assetName: 'tile_cf_cinder_geology', frame: 28, tileX: 696, tileY: 197 },
      { id: 'summit-2', assetName: 'tile_cf_cinder_geology', frame: 80, tileX: 697, tileY: 197 },
      { id: 'summit-3', assetName: 'tile_cf_cinder_geology', frame: 80, tileX: 696, tileY: 196 },
      { id: 'summit-4', assetName: 'tile_cf_cinder_geology', frame: 80, tileX: 697, tileY: 196 },
      { id: 'summit-5', assetName: 'tile_cf_volcano_design_sheet', frame: 246, tileX: 697, tileY: 198 },
      { id: 'summit-6', assetName: 'tile_cf_cinder_geology', frame: 20, tileX: 698, tileY: 198 },
      { id: 'summit-7', assetName: 'tile_cf_cinder_geology', frame: 17, tileX: 698, tileY: 202 },
      { id: 'summit-8', assetName: 'tile_cf_quay_rail', frame: 0, tileX: 698, tileY: 199 },
      { id: 'summit-9', assetName: 'tile_cf_quay_span', frame: 1, tileX: 698, tileY: 200 },
      { id: 'summit-10', assetName: 'tile_cf_quay_rail', frame: 1, tileX: 698, tileY: 201 },
    ]);
    const topo = cinderwakeTerrainTopology(records);

    // Outer SW corner (696, 197): bottom-left vertex (0, 15) must be heated ash (#514252), NOT lava orange
    const cornerSrc = cinderwakeLavaFrameSource(geology, topo, 696, 197);
    expect(cornerSrc).not.toBeNull();
    const cornerRgba = readRgba(cornerSrc!);
    const swIdx = (15 * 16 + 0) * 4;
    expect([cornerRgba[swIdx], cornerRgba[swIdx + 1], cornerRgba[swIdx + 2]]).toEqual([0x51, 0x42, 0x52]);
    // Interior top-right (14, 1) stays molten orange and emissive
    const neIdx = (1 * 16 + 14) * 4;
    expect(cornerRgba[neIdx]).toBeGreaterThan(220);
    expect(cornerSrc!.emissiveSpans?.length).toBeGreaterThan(0);

    // Legacy volcano_design_sheet lava rock at (697, 198): no raw #fb6b1d pixels remain, dark slag centre stays dark
    const rockSrc = cinderwakeLavaFrameSource(geology, topo, 697, 198, { asset: legacyRock, frameIndex: 246 });
    expect(rockSrc).not.toBeNull();
    const rockRgba = readRgba(rockSrc!);
    let legacyOrangePixels = 0;
    for (let i = 0; i < rockRgba.length; i += 4) {
      if (rockRgba[i] === 0xfb && rockRgba[i + 1] === 0x6b && rockRgba[i + 2] === 0x1d) legacyOrangePixels++;
    }
    expect(legacyOrangePixels).toBe(0);
    // The lava ends in the south-west of this tile, so the rock shows in its north-eastern half.
    const rockIdx = (6 * 16 + 9) * 4;
    expect(rockRgba[rockIdx]).toBe(0x4b);

    // South bridge emergence at (698, 202): row 0 is shadowed soffit (darker than molten interior at row 10)
    const southUnder = cinderwakeLavaFrameSource(geology, topo, 698, 202);
    expect(southUnder).not.toBeNull();
    const underRgba = readRgba(southUnder!);
    expect(underRgba[(0 * 16 + 8) * 4]!).toBeLessThan(underRgba[(10 * 16 + 8) * 4]!);
  });

  it('keeps bridge south newel posts clear of the center walkway while leaving harbor quay pilings untouched', () => {
    ensureCanvasDom();
    const records = makeFixtureRecords([
      // Lava bridge at (697..699, 200..202)
      { id: 'summit-10', assetName: 'tile_cf_quay_rail', frame: 0, tileX: 697, tileY: 200 },
      { id: 'summit-11', assetName: 'tile_cf_quay_rail', frame: 0, tileX: 698, tileY: 200 },
      { id: 'summit-12', assetName: 'tile_cf_quay_span', frame: 0, tileX: 697, tileY: 201 },
      { id: 'summit-13', assetName: 'tile_cf_quay_span', frame: 1, tileX: 698, tileY: 201 },
      { id: 'summit-14', assetName: 'tile_cf_quay_rail', frame: 1, tileX: 697, tileY: 202 },
      { id: 'summit-15', assetName: 'tile_cf_quay_rail', frame: 1, tileX: 698, tileY: 202 },
      { id: 'summit-16', assetName: 'prop_cf_quay_pile', frame: 1, tileX: 697, tileY: 202, layer: 'objects' },
      // Harbor quay piling at (643, 215) — NOT on a bridge rail
      { id: 'summit-17', assetName: 'prop_cf_quay_pile', frame: 1, tileX: 643, tileY: 215, layer: 'objects' },
      // Redundant road curb behind north bridge rail
      { id: 'summit-18', assetName: 'tile_cf_masonry_overlay', frame: 1, tileX: 698, tileY: 199 },
    ]);

    expect(isCinderwakeBridgePost(records, 'prop_cf_quay_pile', 'summit-16', 697, 202)).toBe(true);
    expect(isCinderwakeBridgePost(records, 'prop_cf_quay_pile', 'summit-17', 643, 215)).toBe(false);

    // Harbor quay piling gets NO override
    expect(cinderwakeTerrainOverrideSource(records, 'prop_cf_quay_pile', 1, 'objects', 'summit-17', 643, 215, () => undefined)).toBeNull();

    // South bridge end newel post stays 100% inside rows 16..31 (zero opaque pixels in y-1 center walkway rows 0..15!)
    const southPost = cinderwakeTerrainOverrideSource(records, 'prop_cf_quay_pile', 1, 'objects', 'summit-16', 697, 202, () => undefined);
    expect(southPost).not.toBeNull();
    expect(southPost!.height).toBe(32);
    const postRgba = readRgba(southPost!);
    let walkwayAlpha = 0;
    for (let py = 0; py < 16; py++) {
      for (let px = 0; px < 16; px++) walkwayAlpha += postRgba[(py * 16 + px) * 4 + 3]!;
    }
    expect(walkwayAlpha).toBe(0);

    // Bridge span, north/south rails, and redundant curb behind bridge all resolve cleanly
    expect(cinderwakeTerrainOverrideSource(records, 'tile_cf_quay_span', 0, 'ground', 'summit-12', 697, 201, () => undefined)).not.toBeNull();
    expect(cinderwakeTerrainOverrideSource(records, 'tile_cf_quay_rail', 0, 'ground', 'summit-10', 697, 200, () => undefined)).not.toBeNull();
    expect(cinderwakeTerrainOverrideSource(records, 'tile_cf_masonry_overlay', 1, 'ground', 'summit-18', 698, 199, () => undefined)).not.toBeNull();
  });

  it('counts the floor and the planks of the harbour as built ground, not what stands on them', () => {
    const names = ['tile_cf_masonry_overlay', 'prop_cinder_harbour_floor', 'prop_cinder_harbour_floor_joined', 'prop_cinder_harbour_jetty_across', 'prop_cinder_harbour_jetty_along', 'prop_cinder_harbour_jetty_pile', 'prop_cinder_harbour_lamp'];
    const records = {
      prefabs: names.map((assetName, i) => ({ id: `p${i}`, placements: [{ assetName }] })),
      objects: names.map((_, i) => ({ enabled: true, prefabId: `p${i}`, tileX: i, tileY: 0 })),
    } as unknown as MapObjectConnectionRecords;
    expect([...masonryStampTiles(records, 7, 1)!]).toEqual([1, 1, 1, 1, 1, 0, 0]);
  });
});
