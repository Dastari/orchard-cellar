import { describe, expect, it, vi } from 'vitest';
import { SURVIVAL_BIOMES } from '@orchard/sim';
import { terrainPictureHash, terrainPictureRecord } from '@orchard/sim/terrain-pictures';
import { decodePng } from '../../../tools/src/assets/png.js';
import { repaint } from './repaint.js';
import { squarePng } from './repaint-png.js';
import { publishLiveMapWithChunks, type LiveMapPublicationPort } from './publication.js';
import { fitMapPictures } from './map-pictures.js';
import type { WallTerrain } from './wall-pictures.js';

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
    const partial = repaint(raised, [], terrain);
    expect(partial.pictures.filter(p => p.painter === 'ground').map(p => p.squareX)).toEqual([0, 1]);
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
