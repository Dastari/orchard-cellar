import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, objectBounds, type MapDocumentV3, type MapPrefabDocumentV2 } from '../packages/sim/src/index.js';
import { cartRoadFaults, cartTiles } from './willowharbour-village/cart-road.js';
import { buildHero, type HeroArt, type HeroFacts } from './willowharbour-village/heroes.js';

/** The hero places in the order in which they go live. A new place belongs here. */
const PLACES = ['green', 'harbour', 'basin', 'cart', 'works'] as const;
const factsOf = (place: string) => JSON.parse(readFileSync(new URL(`./willowharbour-village/heroes/${place}.json`, import.meta.url), 'utf8')) as HeroFacts;
/** Some prefabs stand only in the world's map: older pieces, whose name is in their id. Whatever has feet by now is solid. */
function older(id: string): MapPrefabDocumentV2 {
  const name = id.replace(/^hearth-village-/u, 'building-cf-hearth-').replace(/^(?:manual-)?hearth-|^willow-industry-/u, '').replace(/-[0-9a-f]{8}$/u, '').replaceAll('-', '_');
  return {
    schemaVersion: 2, kind: 'map_prefab', id, title: name, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'art', tags: [], collection: { id: 'village', label: 'Village', color: '#d8b38a' }, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId: 1, assetName: name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
    cells: (objectBounds(name)?.feet.length ?? 0) === 0 ? [] : [{ id: 'foot', tileX: 0, tileY: 0, elevation: 0, collisionMask: 65535 }],
  };
}
/** The island as it is kept beside its tools, alone in the sea. Feet come from today's `object-bounds.json`. */
function island(): MapDocumentV3 {
  const { cells, prefabs, objects, transitions } = JSON.parse(gunzipSync(readFileSync(new URL('./willowharbour-village/island.json.gz', import.meta.url))).toString()) as Pick<MapDocumentV3, 'cells' | 'prefabs' | 'objects' | 'transitions'>;
  const here = new Set(prefabs.map(({ id }) => id)), absent = [...new Set(objects.map(({ prefabId }) => prefabId))].filter(id => !here.has(id));
  return normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'cart-road', title: 'Cart road', width: 480, height: 480 })), cells, prefabs: [...prefabs, ...absent.map(older)], objects, transitions });
}
const art: HeroArt[] = [...new Set(PLACES.flatMap(place => { const { swaps, things } = factsOf(place); return [...swaps, ...things].map(({ art: name }) => name); }))].map((name, i) => ({ assetId: 90_000 + i, name, states: ['base'], animations: /_fountain$|_smoke/u.test(name) ? { base: [] } : {}, variants: {} }));

describe('the road of the freight cart in Willowharbour', () => {
  it('is driven from the stable over the packing yard to the quay and back', () => {
    const tiles = new Set(cartTiles().map(tile => tile.join(',')));
    for (const tile of ['110,444', '113,440', '149,430', '153,446', '155,415', '197,407', '201,407']) expect(tiles.has(tile), tile).toBe(true);
  });

  it('is free on the island with all its hero places, whatever feet its things have by now (BUG-190)', () => {
    let map = island(); expect(cartRoadFaults(map)).toEqual(['113,440: willow-industry-building-cf-shed-115-443 at 115,443 stands in it']);
    for (const place of PLACES) { const before = cartRoadFaults(map); map = buildHero(map, factsOf(place), art, 'art').document; expect(cartRoadFaults(map).filter(line => !before.includes(line)), place).toEqual([]); }
    expect(cartRoadFaults(map)).toEqual([]);
  });

  it('names what stops the cart: a thing, other ground, a step in the ground', () => {
    const map = island(), on = (tile: string, cell: Partial<MapDocumentV3['cells'][string]>) => cartRoadFaults({ ...map, cells: { ...map.cells, [tile]: { ...map.cells[tile]!, ...cell } } });
    expect(on('170,415', { surface: 'grass', biome: 'meadow' })).toContain('170,415: meadow instead of paving');
    expect(on('170,415', { elevation: 1, cliffFamily: 'stone_1' })).toContain('170,415: not level');
  });
});
