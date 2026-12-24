import { expect, it } from 'vitest';
import { HEADING_TURN } from '@orchard/sim/sailing';
import { ShipViews, shipArtOf, type SeenHelm } from './ship-view.js';

const EAST = HEADING_TURN / 4, boat = { id: 7n, kind: 'orchard_sloop', facing: 'right', rider: undefined as unknown };
const helm = (some: Partial<SeenHelm> = {}): SeenHelm => ({ heading: EAST, throttle: 1, speed: 0, anchor: 'up', ...some });
const old = { facing: 'right', moving: false } as const;

it('draws a ship from its helm, and one that is moved the old way from how it faces', () => {
  const views = new ShipViews(), south = HEADING_TURN / 2;
  expect(views.pose(boat, helm({ heading: EAST + 4_096, throttle: 2, speed: 90, pilot: {}, anchor: 'falling' }), south, old, true, 3))
    .toEqual({ heading: 5, sails: 2, side: 'starboard', anchor: 'falling', moving: true, loaded: true, boat: true, seconds: 3 });
  expect(views.pose(boat, helm({}), south, old, false, 0, false)).toMatchObject({ boat: false });
  expect(views.pose(boat, null, south, { facing: 'upLeft', moving: true }, false, 0)).toMatchObject({ heading: 14, sails: 2, anchor: 'up', moving: true });
  // Somebody sails on with the old keys: what the helm said last no longer counts.
  expect(views.pose({ ...boat, rider: {} }, helm({ heading: 0, anchor: 'down' }), south, old, false, 0)).toMatchObject({ heading: 4, sails: 0, anchor: 'up' });
  expect(views.pose(boat, helm({ anchor: 'down', throttle: 0 }), south, old, false, 0)).toMatchObject({ heading: 4, anchor: 'down' });
  expect(views.pose(boat, helm({ heading: 0 }), south, old, false, 0)).toMatchObject({ heading: 4 });
});
it('swings the sails away from the wind and leaves them alone while it comes from right behind or ahead', () => {
  const views = new ShipViews(), side = (wind: number, id = 7n) => views.pose({ ...boat, id }, helm({ pilot: {} }), (wind + HEADING_TURN) % HEADING_TURN, old, false, 0).side;
  expect([side(EAST + 9_000), side(EAST), side(EAST - 500), side(EAST - 9_000), side(EAST + 500), side(EAST + HEADING_TURN / 2), side(EAST, 8n)])
    .toEqual(['starboard', 'starboard', 'starboard', 'port', 'port', 'port', 'starboard']);
});
it('knows the ships from the rowing boats', () => { expect([shipArtOf('orchard_sloop') !== null, shipArtOf('boat')]).toEqual([true, null]); });
