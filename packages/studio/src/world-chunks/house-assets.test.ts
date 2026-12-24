import { bootstrapContentRegistry, createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3 } from '@orchard/sim';
import { HouseBrush, withHouseChange } from '@orchard/sim/house-brush';
import { mapHouses } from '@orchard/sim/map-houses';
import { decodeWorldChunk, WORLD_CHUNK_AUTHORITY_CHANNELS, WORLD_CHUNK_SIZE } from '@orchard/sim/world-chunk';
import { describe, expect, it } from 'vitest';
import { materializeWorldChunks, type WorldChunkSnapshot } from './materialize.js';

describe('world chunk house sheet dependencies', () => {
  it('lists derived roof and part sheets for painted houses in chunk assetIds and atlasPackIds', () => {
    const empty = normalizeMapDocumentV3(migrateMapDocumentV2(createEmptyMapDocument({
      id: 'house-chunks', title: 'Houses', width: WORLD_CHUNK_SIZE, height: WORLD_CHUNK_SIZE,
    })));
    const pictures = () => ({ assetId: 1, revision: 'a'.repeat(20) });

    const wallBrush = new HouseBrush(
      { document: empty, pictures, elevationAt: () => 0, stamp: 'w1' },
      { kind: 'house', choice: { look: 'pale', storeys: 2, pitch: 'normal', edge: 'eaves' }, shape: 'field' },
    );
    wallBrush.begin({ tileX: 10, tileY: 10 });
    wallBrush.drag({ tileX: 15, tileY: 13 });
    const wallStroke = wallBrush.end();
    if (!wallStroke.ok) throw new Error(wallStroke.why);
    let document = withHouseChange(empty, wallStroke.change);

    const doorBrush = new HouseBrush(
      { document, pictures, elevationAt: () => 0, stamp: 'p1' },
      { kind: 'part', name: 'door' },
    );
    doorBrush.begin({ tileX: 12, tileY: 13, x: 12 * 16 + 8, y: 14 * 16 - 12 });
    const doorStroke = doorBrush.end();
    if (!doorStroke.ok) throw new Error(doorStroke.why);
    document = withHouseChange(document, doorStroke.change);

    const expectedSheets = [...new Set(mapHouses(document).pieces.map(piece => piece.sheet))];
    expect(expectedSheets).toContain('prop_house_pale_door');
    expect(expectedSheets.some(sheet => sheet.startsWith('prop_house_pale_roof_normal'))).toBe(true);

    const size = WORLD_CHUNK_SIZE * WORLD_CHUNK_SIZE;
    const authorityChannels = Object.fromEntries(Object.entries(WORLD_CHUNK_AUTHORITY_CHANNELS).map(([name, type]) => [
      name,
      type === 'i16' ? new Int16Array(size) : new Uint8Array(size),
    ]));
    const snapshot = {
      terrain: { width: WORLD_CHUNK_SIZE, height: WORLD_CHUNK_SIZE, spaceId: 0 },
      document,
      channels: { medium: new Uint8Array(size), solidBlocked: new Uint8Array(size), ...authorityChannels },
      records: document.objects.map((value, ordinal) => ({ kind: 'objects', ordinal, tileX: value.tileX, tileY: value.tileY, value })),
      metadata: {
        channels: {
          medium: { type: 'u8' },
          solidBlocked: { type: 'u8' },
          ...Object.fromEntries(Object.entries(WORLD_CHUNK_AUTHORITY_CHANNELS).map(([name, type]) => [name, { type }])),
        },
        collisions: {},
      },
    } as unknown as WorldChunkSnapshot;

    const { blobs } = materializeWorldChunks(
      snapshot,
      { mapId: 'house-chunks', revision: 1, contentHash: '00000000', documentJson: JSON.stringify(document) },
      bootstrapContentRegistry(),
      { atlasPackIdsForAssets: ids => ids.map(id => `pack:${id}`) },
    );

    const chunk = decodeWorldChunk(blobs[0]!);
    for (const sheet of expectedSheets) {
      expect(chunk.assetIds, sheet).toContain(sheet);
      expect(chunk.atlasPackIds, sheet).toContain(`pack:${sheet}`);
    }
  });
});
