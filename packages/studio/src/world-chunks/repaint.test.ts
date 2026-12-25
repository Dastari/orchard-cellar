import { describe, expect, it, vi } from 'vitest';
import { SURVIVAL_BIOMES } from '@orchard/sim';
import { terrainPictureHash, terrainPictureRecord, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import { WOOD_PAINTER_VERSION } from '@orchard/terrain-painter/wood';
import { decodePng } from '../../../tools/src/assets/png.js';
import { repaint } from './repaint.js';
import { squarePng } from './repaint-png.js';
import { publishLiveMapWithChunks, type LiveMapPublicationPort } from './publication.js';
import { fitMapPictures } from './map-pictures.js';
import { seaPicture, seaSquares } from '@orchard/engine/map-painting/sea-pictures';
import type { WallTerrain } from '@orchard/engine/map-painting/wall-pictures';
import { woodSquares } from '@orchard/engine/map-painting/wood-pictures';

describe('private map publication', () => {
  it('keeps even translucent pixels in a browser-encoded PNG', () => {
    const data = Uint8ClampedArray.from([12, 34, 56, 2, 255, 4, 17, 0]);
    const png = squarePng({ data, width: 1, height: 2 });
    expect([...decodePng(Buffer.from(png)).rgba]).toEqual([...data]);
    expect(() => squarePng({ data, width: 3, height: 4 })).toThrow('dimensions');
  });

  it('reuses known hashes and repaints changed ground and cliff edges', () => {
    const width = 48, height = 16, cells = width * height;
    const terrain: WallTerrain = { width, height, biomes: new Uint8Array(cells).fill(SURVIVAL_BIOMES.indexOf('meadow')),
      elevations: new Int16Array(cells), dirtTerraces: new Uint8Array(cells), authoredFarmland: new Uint8Array(cells),
      cliffFamilies: new Uint8Array(cells), defaultCliffFamily: 'stone_1' };
    const first = repaint(terrain, []);
    expect(first.pictures.length).toBe(3);
    expect(repaint(terrain, first.pictures).images).toHaveLength(0);
    const elevations = new Int16Array(cells);
    for (let y = 5; y < 11; y++) elevations.fill(1, y * width + 13, y * width + 18);
    const authoredFarmland = new Uint8Array(cells); authoredFarmland[width * 7 + 15] = 1;
    const raised = { ...terrain, elevations, authoredFarmland };
    expect(repaint(terrain, [], terrain).images).toHaveLength(0);
    // On an island of tiles a hill stays tiles: it would be a painted patch in a meadow of tiles.
    expect(repaint(raised, [], terrain).pictures).toEqual([]);
    const partial = repaint(raised, first.pictures.filter(({ squareX }) => squareX === 2), terrain);
    expect(partial.pictures.filter(p => p.painter === 'ground').map(p => p.squareX)).toEqual([0, 1, 2]);
    expect(partial.pictures.some(p => p.painter === 'wall')).toBe(true);
    const next = repaint(raised, first.pictures, terrain);
    expect(next.pictures.some(p => p.painter === 'wall')).toBe(true);
    expect(next.pictures.slice(0, 2).every(p => !first.pictures.includes(p))).toBe(true);
    expect(next.pictures[2]).toBe(first.pictures[2]);
    const hashes = new Set([...first.images, ...next.images].map(terrainPictureHash));
    expect(next.pictures.map(terrainPictureRecord)).toHaveLength(next.pictures.length);
    expect(next.pictures.every(p => p.images.every(i => hashes.has(i.hash)))).toBe(true);
    expect(fitMapPictures(raised, next.pictures).stale).toEqual([]);
    expect(repaint(raised, next.pictures).images).toHaveLength(0);
  }, 90000);

  it('repaints the sea where a shore changed, leaves the rest, and leaves a map with water tiles alone', () => {
    const width = 96, height = 16, cells = width * height, water = SURVIVAL_BIOMES.indexOf('water'), meadow = SURVIVAL_BIOMES.indexOf('meadow');
    const shore = (to: number): WallTerrain => ({ width, height, biomes: Uint8Array.from({ length: cells }, (_, i) => (i % width < to ? meadow : water)), elevations: new Int16Array(cells),
      dirtTerraces: new Uint8Array(cells), cliffFamilies: new Uint8Array(cells), defaultCliffFamily: 'stone_1' });
    const before = shore(9), after = shore(11), of = (pictures: readonly TerrainPicture[], painter: string) => pictures.filter(picture => picture.painter === painter);
    const seas = seaSquares(before, true).map(square => seaPicture(square, { sea: { width: 1, height: 1, data: new Uint8ClampedArray(4), pieces: [] }, shore: null }, [{ hash: 'a'.repeat(64), byteLength: 9, width: 1, height: 1 }]));
    expect(of(repaint(before, seas, before).pictures, 'sea')).toEqual(seas);
    const next = of(repaint(after, seas, before).pictures, 'sea');
    expect(next.map(({ key }) => key)).toEqual(seaSquares(after, true).map(({ key }) => key)); expect(next[0]!.images).toHaveLength(2);
    const same = new Set(seas.map(({ key }) => key)); for (const picture of next) if (same.has(picture.key)) expect(picture.images[0]!.byteLength).toBe(9); else expect(picture.images[0]!.byteLength).toBeGreaterThan(9);
    expect(of(repaint(after, [], before).pictures, 'sea')).toEqual([]);
  }, 90000);

  it('paints an island with a painted land by the painter of lands, and back by the old one', () => {
    const width = 32, height = 16, cells = width * height, green: WallTerrain = { width, height, biomes: new Uint8Array(cells).fill(SURVIVAL_BIOMES.indexOf('meadow')), elevations: new Int16Array(cells),
      dirtTerraces: new Uint8Array(cells), cliffFamilies: new Uint8Array(cells), defaultCliffFamily: 'stone_1' };
    const snow: WallTerrain = { ...green, cellParts: new Map([[5 * width + 5, [{ slot: 'land', family: 'snow' }]]]) };
    const first = repaint(green, []), painted = repaint(snow, first.pictures, green), back = repaint(green, [...first.pictures, ...painted.pictures], snow);
    expect(first.pictures.map(({ painter }) => painter)).toEqual(['ground', 'ground']); expect(painted.pictures.map(({ painter }) => painter)).toEqual(['land', 'land']);
    expect(back.pictures).toEqual(first.pictures); expect(back.images).toHaveLength(0);
  }, 90000);

  it('keeps the pictures of a painted forest, and refuses a change that needs new ones', () => {
    const width = 64, height = 80, cells = width * height, pine = [{ slot: 'forest' as const, family: 'pine' }], at = (x: number, y: number): number => y * width + x;
    const forest = new Map([at(8, 6), at(9, 6), at(8, 7), at(9, 7)].map(tile => [tile, pine]));
    const before: WallTerrain = { width, height, biomes: new Uint8Array(cells).fill(SURVIVAL_BIOMES.indexOf('meadow')), elevations: new Int16Array(cells),
      dirtTerraces: new Uint8Array(cells), cliffFamilies: new Uint8Array(cells), defaultCliffFamily: 'stone_1', cellParts: forest };
    const trees = woodSquares(before).map(({ squareX, squareY, key }): TerrainPicture => ({ squareX, squareY, painter: 'wood', version: WOOD_PAINTER_VERSION, key, density: 32, images: [{ hash: 'b'.repeat(64), byteLength: 9, width: 1, height: 1 }], pieces: [] }));
    const wood = (terrain: WallTerrain, previous = trees) => repaint(terrain, previous, before).pictures.filter(({ painter }) => painter === 'wood');
    expect(trees.length).toBeGreaterThan(0); expect(wood(before)).toEqual(trees);
    // A field far away from the trees keeps its tiles, as all ground here does, and the forest stays as it is.
    const authoredFarmland = new Uint8Array(cells); authoredFarmland[at(60, 76)] = 1; const field = repaint({ ...before, authoredFarmland }, trees, before);
    expect(field.pictures.filter(({ painter }) => painter === 'wood')).toEqual(trees); expect(field.pictures).toHaveLength(trees.length); expect(field.images).toHaveLength(0);
    expect(() => wood({ ...before, cellParts: new Map([...forest, [at(10, 6), pine]]) })).toThrow(/^terrain_picture_missing_wood:-?\d+,-?\d+$/u);
    expect(wood({ ...before, cellParts: new Map() })).toEqual([]);
  }, 90000);

  it('stages pictures before chunks and never commits a failed painting or upload', async () => {
    const calls: string[] = [], bytes = new Uint8Array([1]);
    const request = { repaint: true, head: { revision: 1, documentJson: '{}' }, expectedRevision: 1, deltaJson: '{}', clientMutationId: 'trial', contentRows: null };
    const port: LiveMapPublicationPort = {
      publishedChunks: async () => ({ revision: 4, contentHashes: new Set(), assetRevision: null, blobs: async () => [] }),
      atlasIndex: async () => '{}', assetRevisionOf: () => 'assets',
      materialize: async () => ({ images: [bytes], row: { mapId: 'live-island', revision: 2, documentJson: '{}', contentHash: 'test' },
        manifestJson: '{}', registryContentHash: 'test', blobs: [{ contentHash: 'new', bytes }] }),
      stagePictures: async () => { calls.push('picture'); }, stageBlob: async () => { calls.push('chunk'); },
      commit: vi.fn(async () => { calls.push('commit'); }),
    };
    const fail = async () => { throw new Error('refused'); };
    for (const change of [{ materialize: fail }, { stagePictures: fail },
      { materialize: async () => ({ ...await port.materialize({ ...request, atlasIndexSource: '{}' }, () => undefined), stalePictures: [{ squareX: 0, squareY: 0 }] }) }]) {
      await expect(publishLiveMapWithChunks(request, { ...port, ...change })).rejects.toThrow();
      expect(calls).toEqual([]);
    }
    await publishLiveMapWithChunks(request, port);
    expect(calls).toEqual(['picture', 'chunk', 'commit']);
    expect(port.commit).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 1, expectedChunkRevision: 4 }));
  });
});
