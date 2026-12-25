import { describe, expect, it } from 'vitest';
import { authoredMapObstacles } from './authored-map-obstacles.js';
import { collisionMapForCompiledMapDocument, compileMapDocument } from './map-compiler.js';
import { createMapDocumentDelta, applyMapDocumentDelta } from './map-document-delta.js';
import { createEmptyMapDocument } from './terrain-lab.js';
import { bridgePrefab } from './bridge-prefabs.js';
import { migrateMapDocumentV2, parseMapDocumentV3, serializeMapDocumentV3, terrainDocumentForMapV3, type MapDocumentV3 } from './map-document-v3.js';
import { mapTraversalChannels } from './map-traversal.js';
import { standsOnDeck, worldChunkMapDecks, type MapDeck } from './map-decks.js';

const DECK: MapDeck = { id: 'bridge', tileX: 3, tileY: 4, height: 0, rows: ['....'], ends: [{ tileX: 3, tileY: 4, side: 'w', way: 'level' }, { tileX: 6, tileY: 4, side: 'e', way: 'level' }] };
const blank = migrateMapDocumentV2(createEmptyMapDocument({ id: 'two-levels', title: 'Two levels', width: 10, height: 10 }));
const withDecks = (...decks: readonly MapDeck[]): MapDocumentV3 => ({ ...blank, decks });
const compile = (document: MapDocumentV3) => compileMapDocument(terrainDocumentForMapV3(document));

describe('decks in a map', () => {
  it('leave the text of a map without one as it was', () => {
    expect(serializeMapDocumentV3(withDecks())).toBe(serializeMapDocumentV3(blank));
    expect(serializeMapDocumentV3(blank)).not.toContain('decks');
    expect(compile(blank)).not.toHaveProperty('decks'); expect(collisionMapForCompiledMapDocument(compile(blank))).not.toHaveProperty('decks');
  });

  it('come back from the text as they went in, and a broken one is refused', () => {
    const document = withDecks({ ...DECK, id: 'z' }, { ...DECK, id: 'a', tileY: 7, ends: DECK.ends.map(end => ({ ...end, tileY: 7 })) });
    const read = parseMapDocumentV3(serializeMapDocumentV3(document));
    expect(read.decks?.map(({ id }) => id)).toEqual(['a', 'z']); expect(serializeMapDocumentV3(read)).toBe(serializeMapDocumentV3(document));
    expect(() => parseMapDocumentV3(JSON.stringify(withDecks({ ...DECK, ends: DECK.ends.map(end => ({ ...end, tileX: end.tileX + 20 })) })))).toThrow('end');
    // Half drawn it may be kept; the check of the map asks for a way up.
    expect(parseMapDocumentV3(JSON.stringify(withDecks({ ...DECK, ends: [] }))).decks?.[0]?.ends).toEqual([]);
    expect(() => parseMapDocumentV3(JSON.stringify(withDecks(DECK, { ...DECK, id: 'b' })))).toThrow('overlap');
  });

  it('travel one by one in a change of the map', () => {
    const other = { ...DECK, id: 'other', tileY: 8, ends: DECK.ends.map(end => ({ ...end, tileY: 8 })) }, from = withDecks(DECK), to = { ...withDecks(DECK, other), revision: blank.revision + 1 };
    const delta = createMapDocumentDelta(from, to);
    expect(Object.keys(delta.collections?.decks ?? {})).toEqual(['other']);
    expect(parseMapDocumentV3(applyMapDocumentDelta(from, delta)).decks?.map(({ id }) => id)).toEqual(['bridge', 'other']);
  });

  it('close the ground right below them, and leave it open where one can pass', () => {
    const low = compile(withDecks(DECK)), high = compile(withDecks({ ...DECK, height: 2 })), at = 4 * 10 + 4;
    expect([low.blocked[at], low.blocked[at + 10], high.blocked[at]]).toEqual([1, 0, 0]);
    expect(collisionMapForCompiledMapDocument(high).decks?.decks).toHaveLength(1);
    // Nobody can be let in there by a gift either.
    const document = withDecks(DECK), forced = { ...document, cells: { '4,4': { collision: 'force_walk' as const } } };
    expect(mapTraversalChannels(document, low).solidBlocked[at]).toBe(1); expect(mapTraversalChannels(forced, compile(forced)).solidBlocked[at]).toBe(1);
    expect(mapTraversalChannels(blank, compile(blank)).solidBlocked[at]).toBe(0);
  });

  it('leave the water below open to boats and swimmers', () => {
    const document = { ...withDecks(DECK), cells: { '4,4': { surface: 'water' as const, collision: 'force_walk' as const } } }, compiled = compile(document), at = 4 * 10 + 4;
    expect(compiled.blocked[at]).toBe(1); expect(compiled.surfaces[at]).toBe('water'); expect(mapTraversalChannels(document, compiled).solidBlocked[at]).toBe(0);
  });

  it('carry what stands on them, so that it blocks nobody below', () => {
    const document = withDecks({ ...DECK, height: 2 });
    expect([standsOnDeck(document.decks, { tileX: 4, tileY: 4, elevation: 2 }), standsOnDeck(document.decks, { tileX: 4, tileY: 4, elevation: 0 }), standsOnDeck(document.decks, { tileX: 4, tileY: 5, elevation: 2 }), standsOnDeck(undefined, { tileX: 4, tileY: 4, elevation: 2 })]).toEqual([true, false, false, false]);
    const wall = bridgePrefab({ asset: 'prop_bridge_stone_1', frame: 0, layer: 'objects', solid: true }, () => ({ assetId: 1, revision: 1 }) as never);
    const stone = (elevation: number): MapDocumentV3 => ({ ...document, prefabs: [wall], objects: [{ id: 'stone-1', prefabId: wall.id, prefabRevision: 1, tileX: 4, tileY: 4, elevation, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true }] });
    expect(authoredMapObstacles(stone(0), 'ground')).toHaveLength(16); expect(authoredMapObstacles(stone(2), 'ground')).toHaveLength(0);
  });

  it('are read from a published map', () => {
    const manifest = { metadata: { document: { decks: [DECK] } } } as never;
    expect(worldChunkMapDecks(manifest)).toBe(worldChunkMapDecks(manifest)); expect(worldChunkMapDecks(manifest)).toHaveLength(1);
    expect(worldChunkMapDecks({ metadata: {} })).toBe(worldChunkMapDecks({ metadata: { document: null } }));
  });
});
