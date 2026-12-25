import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim';
import { HEADING_TURN, facingHeading, sailingShip, type HelmOrder, type SailingWeather } from '@orchard/sim/sailing';
import { helmTable } from './ship-helm.fixture.js';
import { HELM_SILENCE_MICROS, keepCourse, layUpShip, mannedHelm, orderHelm, sailHelm, steersTheOldWay, type ShipBerth } from './ship-helm.js';

const ship = sailingShip('orchard_sloop')!, pilot = Identity.fromString('a'.repeat(64)), other = Identity.fromString('b'.repeat(64));
const boat = { id: 100n, health: 10, rider: pilot as Identity | undefined };
const sea: CollisionMap = { width: 100, height: 100, blocked: new Uint8Array(10_000) };
const weather: SailingWeather = { wind: HEADING_TURN / 4, legs: 0, trim: 0 }, TICK = 50_000n;
const berth: ShipBerth = { x: 50 * TILE_SIZE_FIXED, y: 50 * TILE_SIZE_FIXED, facing: 'right', spaceId: 0 };
const order = (some: Partial<HelmOrder> = {}): HelmOrder => ({ throttle: 0, steer: 0, pole: 0, anchor: 0, ...some });

function voyage() {
  const table = helmTable();
  let tick = 10n, place = berth;
  return {
    table, get place() { return place; }, get row() { return table.rows.get(boat.id)!; },
    give: (sequence: number, some: Partial<HelmOrder>, by = pilot, of: typeof boat | null = boat) =>
      orderHelm(table.db, of, by, ship, place, sequence, order(some), () => sea, [], tick, tick * TICK),
    sail(ticks: number, hear = true) {
      for (let at = 0; at < ticks; at += 1) {
        tick += 1n;
        if (hear) this.row.heardAtMicros = tick * TICK;
        const state = sailHelm(table.db, this.row, ship, place, sea, weather, tick, tick * TICK);
        place = { ...place, x: state.x, y: state.y };
      }
      return this.row;
    },
    move(to: Partial<ShipBerth>) { place = { ...place, ...to }; },
  };
}

describe('the helm in the world', () => {
  it('keeps the sails and goes straight on while the pilot looks through a spyglass', () => {
    const trip = voyage(), full = ship.throttle.length - 1;
    trip.give(1, { throttle: full, steer: 1 }); trip.sail(10);
    trip.give(2, keepCourse(trip.row, ship)); trip.sail(30);
    const { heading } = trip.row, from = trip.place.x;
    expect(trip.sail(20)).toMatchObject({ throttle: full, steer: 0, heading, pilot }); expect(trip.place.x).not.toBe(from);
    expect(keepCourse(null, ship)).toEqual(order({ throttle: ship.neutral }));
  });
  it('belongs to whoever is aboard and has given an order', () => {
    const trip = voyage();
    expect(mannedHelm(trip.table.db, boat, pilot)).toBeNull();
    expect(trip.give(1, {}, other)).toBe('not_aboard');
    expect(trip.give(1, {}, pilot, { ...boat, health: 0 })).toBe('not_aboard');
    expect(trip.give(1, {}, pilot, null)).toBe('not_aboard');
    expect(trip.table.rows.size).toBe(0);
    expect(trip.give(1, {})).toBe('taken');
    expect(trip.row).toMatchObject({ heading: facingHeading('right'), speed: 0, sequence: 1, orderTick: 10n });
    expect(mannedHelm(trip.table.db, boat, pilot)).not.toBeNull();
    expect(mannedHelm(trip.table.db, boat, other)).toBeNull();
  });
  it('sails on by itself and takes each order once', () => {
    const trip = voyage();
    trip.give(1, { throttle: 2 });
    const from = trip.place.x;
    trip.sail(60);
    expect(trip.row.throttle).toBe(2);
    expect(trip.place.x - from).toBeGreaterThan(3 * TILE_SIZE_FIXED);
    expect(trip.give(1, { throttle: 0 })).toBe('heard');
    expect(trip.row.throttle).toBe(2);
    expect(trip.give(2, { throttle: 0 })).toBe('taken');
    expect(trip.row.throttle).toBe(0);
  });
  it('lowers the sails when nobody has spoken for three seconds, and stays down when the client is back with an old order', () => {
    const trip = voyage();
    trip.give(1, { throttle: 2, steer: 1 });
    trip.sail(Number(HELM_SILENCE_MICROS / TICK), false);
    expect(trip.row.throttle).toBe(2);
    trip.sail(1, false);
    expect(trip.row).toMatchObject({ throttle: 0, steer: 0 });
    trip.give(1, { throttle: 2, steer: 1 });
    trip.sail(80);
    expect(trip.row).toMatchObject({ throttle: 0, speed: 0 });
  });
  it('sails on while the pilot aims somewhere else', () => {
    const trip = voyage();
    trip.give(1, { throttle: 2 });
    trip.sail(40);
    const { speed } = trip.row;
    trip.move({ facing: 'up' });
    trip.sail(1);
    expect(trip.row.speed).toBeGreaterThanOrEqual(speed);
    trip.give(2, { throttle: 1 });
    expect(trip.row).toMatchObject({ throttle: 1, heading: facingHeading('right') });
    expect(trip.row.speed).toBeGreaterThanOrEqual(speed);
  });
  it('goes by the facing when an old client has turned the empty ship', () => {
    const trip = voyage();
    trip.give(1, {});
    layUpShip(trip.table.db, boat.id, ship, 11n);
    trip.move({ facing: 'down' });
    trip.give(1, {});
    expect(trip.row.heading).toBe(facingHeading('down'));
  });
  it('asks for the map of the water only when the anchor is to go down', () => {
    const { db } = helmTable(); let asked = 0;
    const water = () => { asked += 1; return sea; };
    const orders: readonly Partial<HelmOrder>[] = [{ throttle: 2 }, { steer: 1 }, { pole: -1 }, { anchor: -1 }, {}];
    orders.forEach((some, at) => orderHelm(db, boat, pilot, ship, berth, at + 1, order(some), water, [], 10n, 0n));
    expect(asked).toBe(0);
    orderHelm(db, boat, pilot, ship, berth, orders.length + 1, order({ anchor: 1 }), water, [], 10n, 0n);
    expect(asked).toBe(1);
  });
  it('works a wedged ship free after three seconds with the pole, and not before', () => {
    // A slot just as wide as the hull, open to the right.
    const slot: CollisionMap = { width: 100, height: 100, blocked: Uint8Array.from({ length: 10_000 }, (_, at) => at % 100 < 60 && Math.floor(at / 100) !== 50 ? 1 : 0),
      obstacles: [{ left: 52 * TILE_SIZE_FIXED, right: 53 * TILE_SIZE_FIXED, top: 50 * TILE_SIZE_FIXED, bottom: 51 * TILE_SIZE_FIXED }] };
    const narrow = { ...ship, radius: 120, keel: [-300, 0, 300] }, table = helmTable();
    let place: ShipBerth = { ...berth, x: 55 * TILE_SIZE_FIXED, y: 50.5 * TILE_SIZE_FIXED }, tick = 10n;
    orderHelm(table.db, boat, pilot, narrow, place, 1, order({ pole: -1 }), () => slot, [], tick, 0n);
    const sail = (ticks: number) => { for (let at = 0; at < ticks; at += 1) { tick += 1n; const { x, y } = sailHelm(table.db, table.rows.get(boat.id)!, narrow, place, slot, weather, tick, 0n); place = { ...place, x, y }; } };
    sail(55);
    expect(place.x).toBeLessThan(56 * TILE_SIZE_FIXED);
    sail(60);
    expect(place.x).toBeGreaterThan(60 * TILE_SIZE_FIXED);
    expect(table.rows.get(boat.id)).toMatchObject({ speed: 0, pole: 0, touching: 0 });
  });
  it('writes nothing for a ship at rest', () => {
    const trip = voyage();
    trip.give(1, {});
    trip.sail(1, false);
    const { writes } = trip.table;
    trip.sail(200, false);
    expect(trip.table.writes).toBe(writes);
  });
  it('lies still for the next pilot, with its heading and its anchor', () => {
    const near: CollisionMap = { ...sea, blocked: sea.blocked.map((_, at) => at % 100 > 55 ? 1 : 0) }, trip = voyage();
    trip.give(1, { throttle: 1, steer: 1 });
    trip.sail(20);
    orderHelm(trip.table.db, boat, pilot, ship, trip.place, 2, order({ anchor: 1 }), () => near, [], 40n, 2_000_000n);
    expect(trip.row.anchor).toBe('falling');
    const { heading } = trip.row;
    layUpShip(trip.table.db, boat.id, ship, 41n);
    expect(trip.row).toMatchObject({ pilot: undefined, speed: 0, throttle: 0, steer: 0, anchor: 'down', heading });
    expect(mannedHelm(trip.table.db, boat, pilot)).toBeNull();
    // The world only knows eight directions for an empty ship; the row remembers the exact one.
    const facing = heading > facingHeading('right') + HEADING_TURN / 16 ? 'downRight' : 'right';
    orderHelm(trip.table.db, { ...boat, rider: other }, other, ship, { ...trip.place, facing }, 1, order(), () => near, [], 50n, 2_500_000n);
    expect(trip.row).toMatchObject({ heading, anchor: 'down', sequence: 1 });
  });
  it('is given up for a pilot whose client steers the old way again, but never under way', () => {
    const trip = voyage();
    trip.give(1, {});
    expect([undefined, 'idle', 'left'].map(walking => steersTheOldWay(trip.row, walking))).toEqual([false, false, true]);
    trip.give(2, { throttle: 2 }); trip.sail(10);
    expect(steersTheOldWay(trip.row, 'left')).toBe(false);
  });
  it('begins anew where something else has put the ship', () => {
    const trip = voyage();
    trip.give(1, { throttle: 2 });
    trip.sail(40);
    trip.move({ x: 20 * TILE_SIZE_FIXED, y: 20 * TILE_SIZE_FIXED, facing: 'up' });
    trip.sail(1);
    expect(trip.row).toMatchObject({ x: 20 * TILE_SIZE_FIXED, y: 20 * TILE_SIZE_FIXED, heading: facingHeading('right'), speed: 0, throttle: 0 });
  });
});
