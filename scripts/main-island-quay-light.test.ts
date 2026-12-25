import { expect, it } from 'vitest';
import { bootstrapContentRegistry, createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { isClockLampAsset } from '../packages/sim/src/streetlamp.js';
import { seaOf } from '../packages/sim/src/sea-streams.js';
import { mapCollision } from '../packages/engine/src/island-walker.js';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { positionCollides } from '../packages/sim/src/movement.js';
import { TILE_SIZE_FIXED } from '../packages/sim/src/state.js';
import { buildQuayLight, LIGHT_REACHES, LIGHT_THINGS, QUAY_LIGHT } from './main-island/quay-light.js';

/** The beach at the North Quay, with the sea north and east of it. */
function beach(): MapDocumentV3 {
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'live-island', title: 'Quay', width: 500, height: 340 })), cells: Record<string, MapDocumentV3['cells'][string]> = { ...empty.cells };
  for (let y = 285; y <= 300; y += 1) for (let x = 428; x <= 442; x += 1) cells[`${x},${y}`] = { surface: 'sand', biome: 'beach', elevation: 0 };
  return normalizeMapDocumentV3({ ...empty, cells });
}
const art = LIGHT_THINGS.map(({ art: name }, index) => ({ assetId: 100 + index, name })), before = beach(), after = buildQuayLight(before, art, 'art');

it('stands on the beach and is a change the world takes, there and back', () => {
  expect(after.objects.filter(({ id }) => id.startsWith('main-island-quay-light-'))).toHaveLength(LIGHT_THINGS.length);
  expect([terrainPlacementRefusal(before, after), terrainPlacementRefusal(after, before)]).toEqual([null, null]);
  const survey = (map: MapDocumentV3) => surveyMapDocument(map, { minX: 422, minY: 276, maxX: 456, maxY: 304 }).length; expect(survey(after)).toBe(survey(before));
  expect(() => buildQuayLight(after, art, 'art')).toThrow('there already');
  expect(() => buildQuayLight(normalizeMapDocumentV3({ ...before, cells: { ...before.cells, '436,288': { surface: 'water', biome: 'water', elevation: 0 } } }), art, 'art')).toThrow('not as it was drawn');
});
it('blocks with its foot, leaves the quay and its door free, and stands where its beam comes from', () => {
  const ground = { ...mapCollision(after), obstacles: liveMapObjectCollisionObstacles(after) }, hits = ([x, y]: readonly [number, number]) => positionCollides({ x: (x + .5) * TILE_SIZE_FIXED, y: (y + .5) * TILE_SIZE_FIXED }, ground), tower = LIGHT_THINGS.find(({ art: name }) => name === QUAY_LIGHT)!;
  expect(hits(tower.at)).toBe(true); expect(LIGHT_REACHES.filter(hits)).toEqual([]);
  expect(seaOf(bootstrapContentRegistry(), 0)!.beacons.find(({ id }) => id === 'quay_light')!.at).toEqual(tower.at); expect(isClockLampAsset(QUAY_LIGHT)).toBe(true);
});
