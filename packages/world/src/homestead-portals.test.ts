import { homesteadMarkerPlacementTiles, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { expect, it } from 'vitest';
import { homesteadBlocksPortal } from './homestead-portals.js';

const door = {
  id: 42, fromSpace: TOPSIDE_SPACE_ID, fromTileX: 149, fromTileY: 405,
  toSpace: 65522, toTileX: 6, toTileY: 8,
};
const exit = {
  id: 43, fromSpace: 65522, fromTileX: 6, fromTileY: 9,
  toSpace: TOPSIDE_SPACE_ID, toTileX: 149, toTileY: 406,
};
function blocked(portals: typeof door[], movingSpace?: number) {
  return homesteadBlocksPortal(portals.values(), homesteadMarkerPlacementTiles(149, 407), 149, 407, movingSpace);
}

it('protects both sides of the Carpenter doorway from the tent at (149,407)', () => {
  expect(blocked([door])).toBe(true);
  expect(blocked([exit])).toBe(true);
  expect(blocked([{ ...door, fromSpace: 123 }])).toBe(false);
});

it('keeps approach tiles clear even for one-way arrivals beside the homestead exit', () => {
  expect(blocked([{ ...exit, toTileX: 150, toTileY: 410 }])).toBe(true);
  expect(blocked([{ ...exit, toTileY: 411 }])).toBe(false);
  expect(blocked([{ ...door, fromTileX: 147, fromTileY: 404 }])).toBe(true);
  expect(blocked([{ ...door, fromTileX: 146 }])).toBe(false);
});

it('ignores only the moving home’s own portal pair during relocation', () => {
  const home = [{ ...door, id: 20000, toSpace: 10000 }, { ...exit, id: 20001, fromSpace: 10000 }];
  expect(blocked(home)).toBe(true);
  expect(blocked(home, 10000)).toBe(false);
  expect(blocked([...home, exit], 10000)).toBe(true);
});
