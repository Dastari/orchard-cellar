import { describe, expect, it } from 'vitest';
import { plantAt, STAND_IN, standIn, type HidingPlaceSource } from './hiding-places.js';
import { mapObjectCollisionObstacles } from './object-bounds.js';
import { TILE_SIZE_FIXED } from './state.js';

const at = (x: number, y: number) => ({ x: x * TILE_SIZE_FIXED, y: y * TILE_SIZE_FIXED });
const plant = (assetName: string, tileX: number, tileY: number, more: object = {}): HidingPlaceSource => ({
  objects: [{ id: `${assetName}-${tileX}`, prefabId: assetName, prefabRevision: 1, tileX, tileY, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false, enabled: true, ...more }],
  prefabs: [{ id: assetName, revision: 1, width: 1, height: 2, pivot: { tileX: 0, tileY: 1 }, cells: [], placements: [
    { id: 'behind', assetName: assetName.replace('_front', '_back'), tileX: 0, tileY: 0, quarterTurns: 0, flipX: false, visual: { kind: 'state', name: 'base', frameIndex: 0 } },
    { id: 'front', assetName, tileX: 0, tileY: 1, quarterTurns: 0, flipX: false, visual: { kind: 'state', name: 'base', frameIndex: 0 } },
  ] }],
}) as never;
const BUSH = 'prop_hide_bush_berries_front', GRASS = 'prop_hide_grass_green_front';

describe('a plant to stand in', () => {
  it('has somebody inside while their foot line lies between its halves', () => {
    const bush = plant(BUSH, 20, 20);
    expect(plantAt(bush, at(20.5, 20.7))).toBe('bush');
    expect(plantAt(bush, at(19.4, 20.7))).toBe('bush');
    for (const [x, y] of [[20.5, 19.9], [20.5, 21], [18.9, 20.7], [22.1, 20.7]] as const) expect(plantAt(bush, at(x, y)), `${x},${y}`).toBeNull();
  });
  it('is found from the next chunk too, where its leaves reach over the border', () => {
    const bush = plant(BUSH, 32, 32);
    expect(plantAt(bush, at(31.9, 32.7))).toBe('bush');
    expect(plantAt(bush, at(32.5, 32.7))).toBe('bush');
  });
  it('knows bush from grass, and nothing that was cut or lies on its side', () => {
    expect(plantAt(plant(GRASS, 20, 20), at(20.5, 20.7))).toBe('tall_grass');
    expect(plantAt(plant(BUSH, 20, 20, { enabled: false }), at(20.5, 20.7))).toBeNull();
    expect(plantAt(plant(BUSH, 20, 20, { quarterTurns: 1 }), at(20.5, 20.7))).toBeNull();
    const [bush, grass] = [plant(BUSH, 20, 20), plant(GRASS, 20, 20)];
    expect(plantAt({ objects: [...grass.objects, ...bush.objects], prefabs: [...grass.prefabs, ...bush.prefabs] }, at(20.5, 20.7))).toBe('bush');
  });
  it('blocks nobody', () => {
    for (const name of Object.keys(STAND_IN)) {
      const map = plant(name, 20, 20);
      expect(mapObjectCollisionObstacles({ id: 'm', ...map } as never, map.objects[0]!), name).toEqual([]);
    }
  });
  it('is named by its front half only', () => {
    expect(standIn('prop_hide_bush_berries_back')).toBeNull();
    expect(standIn('toString')).toBeNull();
  });
});
