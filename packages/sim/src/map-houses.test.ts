import { describe, expect, it } from 'vitest';
import { housePartSheet, houseSheet, type HouseLook, type HousePartName } from './house-set.js';
import { HOUSE_TILE_PROPERTIES, housePartProperties, mapHouseFeet, mapHouses } from './map-houses.js';
import { mapObjectCollisionObstacles } from './object-bounds.js';
import { parseObjectPresentation, parseObjectPropertyState, type ObjectPropertyState } from './object-presentation.js';
import { FIXED_UNITS_PER_PIXEL } from './state.js';
import type { MapObjectConnectionRecords } from './connected-objects.js';
import type { MapObjectInstance } from './map-document-v3.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';

const prefab = (id: string, assetName: string, properties?: ReturnType<typeof housePartProperties>): MapPrefabDocumentV2 => ({
  schemaVersion: 2, kind: 'map_prefab', id, title: id, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'test', tags: [], collection: null, behaviors: [],
  ...(properties && { presentation: { properties, rules: [] } }),
  placements: [{ id: 'picture', assetId: 1, assetName, visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }], cells: [],
});
const object = (id: string, prefabId: string, tileX: number, tileY: number, state?: ObjectPropertyState, more: Partial<MapObjectInstance> = {}): MapObjectInstance => ({
  id, prefabId, prefabRevision: 1, tileX, tileY, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true, ...(state && { state }), ...more,
});
const wall = (look: HouseLook = 'old') => prefab(`${look}-house`, houseSheet(look, 'wall'), HOUSE_TILE_PROPERTIES);
const part = (name: HousePartName) => prefab(name, housePartSheet(name, 'old', 'normal'), housePartProperties(name));
const block = (width: number, depth: number, state?: ObjectPropertyState, prefabId = 'old-house', x = 0, y = 0) => Array.from({ length: width * depth }, (_, n) => object(`${prefabId}-${x}-${y}-${n}`, prefabId, x + n % width, y + Math.floor(n / width), state));
const records = (objects: readonly MapObjectInstance[], prefabs: readonly MapPrefabDocumentV2[]): MapObjectConnectionRecords => ({ id: 'test', objects, prefabs });

describe('houses on a map', () => {
  it('declares properties that a map can store', () => {
    expect(parseObjectPresentation({ properties: HOUSE_TILE_PROPERTIES, rules: [] }, []).properties).toEqual(HOUSE_TILE_PROPERTIES);
    for (const name of ['window', 'chimney', 'attic', 'lamp', 'steps'] as const) expect(parseObjectPresentation({ properties: housePartProperties(name), rules: [] }, []).properties).toEqual(housePartProperties(name));
    expect(parseObjectPropertyState({ edge: 'wing', pitch: 'steep', storeys: 4 }, HOUSE_TILE_PROPERTIES)).toEqual({ edge: 'wing', pitch: 'steep', storeys: 4 });
  });

  it('reads the tiles with their defaults and hands every picture to an object of the map', () => {
    const document = records([...block(5, 3), ...block(2, 2, { storeys: 1 }, 'old-house', 20, 20), object('barrel', 'barrel', 9, 9)], [wall(), prefab('barrel', 'prop_barrel')]), houses = mapHouses(document);
    expect(houses.tiles.size).toBe(19); expect(houses.tiles.get('old-house-0-0-0')).toEqual({ tileX: 0, tileY: 0, look: 'old', storeys: 2, pitch: 'normal', edge: 'eaves' });
    const places = new Map(document.objects.map(entry => [entry.id, entry]));
    for (const piece of houses.pieces) expect(places.get(piece.objectId)).toMatchObject({ tileX: piece.tileX, tileY: piece.tileY });
    // The answer is kept as long as the records are the same.
    expect(mapHouses(document)).toBe(houses);
    expect(mapHouses(records([object('barrel', 'barrel', 9, 9)], [prefab('barrel', 'prop_barrel')])).pieces).toEqual([]);
  });

  it('does not join tiles of another layer or height, and forgets what is switched off', () => {
    const joined = mapHouses(records(block(4, 2), [wall()])).pieces, half = block(4, 2).map((entry, n) => (n % 4 < 2 ? entry : { ...entry, elevation: 1 }));
    expect(mapHouses(records(half, [wall()])).pieces.map(piece => piece.frame)).not.toEqual(joined.map(piece => piece.frame));
    expect(mapHouses(records(block(4, 2).map(entry => ({ ...entry, enabled: false })), [wall()])).tiles.size).toBe(0);
  });

  it('puts parts on the wall, in the gable and on the roof, in the stone and under the slope of their house', () => {
    const objects = [...block(6, 3, { storeys: 3, pitch: 'steep' }, 'later-house'), object('window', 'window', 2, 2, { storey: 2, raise: 3, light: 'faint', shift: 2 }), object('chimney', 'chimney', 3, 0, { kind: '3 pots', raise: -14 }), object('dormer', 'dormer', 4, 2)];
    const { pieces, left } = mapHouses(records(objects, [wall('later'), part('window'), part('chimney'), part('dormer')])), of = (id: string) => pieces.find(piece => piece.part === id);
    expect(left).toEqual([]);
    expect(of('window')).toMatchObject({ sheet: 'prop_house_old_window', up: 35, shine: 'dim', shift: 2, objectId: 'window' });
    expect(of('chimney')).toMatchObject({ sheet: 'prop_house_later_chimney', frame: 2, up: 82 });
    expect(of('dormer')).toMatchObject({ sheet: 'prop_house_later_dormer_steep', up: 96 });
    // The pale house knows only one light.
    expect(mapHouses(records([...block(6, 3, undefined, 'pale-house'), object('window', 'window', 2, 2, { light: 'bright' })], [wall('pale'), part('window')])).pieces.find(piece => piece.part)).toMatchObject({ sheet: 'prop_house_pale_window', shine: 'on' });
  });

  it('names the windows that have no room', () => {
    const objects = [...block(6, 3), object('good', 'window', 2, 2), object('behind', 'window', 2, 1), object('too-high', 'window', 3, 2, { storey: 3 })];
    expect(mapHouses(records(objects, [wall(), part('window')])).left).toEqual(['behind', 'too-high']);
  });

  it('blocks the whole tiles of a house and nothing above them; only columns and buttresses reach before the wall', () => {
    const objects = [...block(3, 2, { storeys: 4 }), object('window', 'window', 1, 1), object('columns', 'balcony', 1, 1), object('buttress', 'buttress', 0, 1, { shift: 3 })], document = records(objects, [wall(), part('window'), part('balcony'), part('buttress')]);
    const px = FIXED_UNITS_PER_PIXEL, blocks = (id: string) => mapObjectCollisionObstacles(document, objects.find(entry => entry.id === id)!);
    expect(blocks('old-house-0-0-4')).toEqual([{ left: 16 * px, top: 16 * px, right: 32 * px - 1, bottom: 32 * px - 1 }]);
    expect(blocks('window')).toEqual([]); expect(blocks('columns')).toHaveLength(2);
    expect(blocks('buttress')).toEqual([{ left: 7 * px, top: 32 * px, right: 15 * px - 1, bottom: 38 * px - 1 }]);
    expect(mapHouseFeet(prefab('barrel', 'prop_barrel'), objects[0]!)).toBeNull();
  });
});
