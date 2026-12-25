import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED } from '../state.js';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './bootstrap-registry.js';
import { parsePlaceDefinition } from './definitions.js';
import { placeArea, placeAreas, placeContains } from './place-definition.js';
import { validateContentDefinitions } from './validate.js';

const bridge = { id: 'place:mill_bridge', kind: 'place', schemaVersion: 1, name: 'The Mill Bridge', space: 'space:island', at: { tileX: 399, tileY: 402 }, radius: 4, shown: 'found' };
const wood = { ...bridge, id: 'place:l_shaped_wood', name: 'The bent wood', radius: undefined, at: { tileX: 11, tileY: 11 }, outline: [[10, 10], [20, 10], [20, 12], [12, 12], [12, 20], [10, 20]].map(([tileX, tileY]) => ({ tileX, tileY })) };
const at = (tileX: number, tileY: number, spaceId = 0) => ({ spaceId, x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 });

describe('named places', () => {
  it('are read as they are written, and refuse what they do not know', () => {
    expect(parsePlaceDefinition(bridge)).toEqual(bridge);
    expect(() => parsePlaceDefinition({ ...bridge, near: 3 })).toThrow('unknown field');
    expect(() => parsePlaceDefinition({ ...bridge, outline: wood.outline })).toThrow('either a radius or an outline');
    expect(() => parsePlaceDefinition({ ...bridge, radius: undefined })).toThrow('either a radius or an outline');
    expect(() => parsePlaceDefinition({ ...bridge, shown: 'sometimes' })).toThrow('expected always, found, never');
    expect(() => parsePlaceDefinition({ ...bridge, radius: 0 })).toThrow('whole number from 1');
  });

  it('are round, or as bent as their corners', () => {
    const round = placeArea(parsePlaceDefinition(bridge), 0), bent = placeArea(parsePlaceDefinition(wood), 0);
    expect([at(399, 402), at(403, 402), at(404, 402), at(399, 402, 5)].map((spot) => placeContains(round, spot))).toEqual([true, true, false, false]);
    expect([at(11, 11), at(19, 11), at(11, 19), at(15, 15), at(9, 11), at(20, 11)].map((spot) => placeContains(bent, spot))).toEqual([true, true, true, false, false, false]);
  });

  it('must lie in a space that is there, and inside their own corners', () => {
    const errors = (place: object) => validateContentDefinitions([...bootstrapContentDefinitions(), parsePlaceDefinition(place)], { authoredIds: 'all' }).errors.map(({ code, path }) => [code, path]);
    expect(errors(bridge)).toEqual([]); expect(errors(wood)).toEqual([]);
    expect(errors({ ...bridge, space: 'space:moon' })).toEqual([['unresolved_reference', 'space']]);
    expect(errors({ ...bridge, at: { tileX: 900, tileY: 2 } })).toEqual([['invalid_place_definition', 'at']]);
    expect(errors({ ...wood, at: { tileX: 15, tileY: 15 } })).toEqual([['invalid_place_definition', 'at']]);
  });

  it('each stand in the space they are written for', () => {
    const registry = bootstrapContentRegistry(), areas = placeAreas(registry);
    expect(registry.places.size).toBeGreaterThan(5);
    for (const { id, space, at: { tileX, tileY } } of registry.places.values()) expect(placeContains(areas(id)!, at(tileX, tileY, registry.spaces.get(space)!.spaceId)), id).toBe(true);
    expect(areas('place:nowhere')).toBeUndefined();
  });
});
