import { expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { WorldPlaceable } from '@orchard/world-bindings/types';
import { nearestInReach, nearestStation, stationLine, tilesAway } from './station-labels.js';

const registry = bootstrapContentRegistry();
const place = (id: bigint, kind: string, tileX: number, extra: Partial<WorldPlaceable> = {}) => ({ id, kind,
  definitionId: `object:${kind}`, spaceId: 0, tileX, tileY: 20, stateJson: '{}', open: false, lit: false, ...extra }) as WorldPlaceable;

it('reads the nearest furnace, press or barrel within three tiles, and nothing else', () => {
  const at = (rows: readonly WorldPlaceable[]) => nearestStation({ registry, spaceId: 0, rows, x: 10.5, y: 20.5 })?.id ?? null;
  expect(at([place(1n, 'furnace', 12), place(2n, 'fruit_press', 11), place(3n, 'barrel', 13)])).toBe(2n);
  expect(at([place(3n, 'barrel', 12)])).toBe(3n);
  expect(at([place(1n, 'furnace', 13)])).toBeNull();
  expect(at([place(4n, 'chest', 10)])).toBeNull();
  expect(at([place(1n, 'furnace', 11, { spaceId: 1 }), place(2n, 'furnace', 11, { carriedBy: {} as WorldPlaceable['placedBy'] })])).toBeNull();
});

it('has one rule for the nearest, whatever the things are', () => {
  const player = { x: 10.5, y: 20.5 }, tiles = [{ tileX: 12, tileY: 20 }, { tileX: 10, tileY: 21 }, { tileX: 30, tileY: 20 }];
  expect(nearestInReach(tiles, tile => tilesAway(tile, player))).toBe(tiles[1]);
  expect(nearestInReach(tiles, tile => (tile === tiles[1] ? null : tilesAway(tile, player)))).toBe(tiles[0]);
  expect(nearestInReach([tiles[2]!], tile => tilesAway(tile, player))).toBeNull();
});

it('writes one short line', () => {
  expect(stationLine('Furnace', { status: 'In progress', time: '0:34 left' })).toBe('Furnace · In progress · 0:34 left');
  expect(stationLine('Barrel', { status: 'Idle', time: '' })).toBe('Barrel · Idle');
});
