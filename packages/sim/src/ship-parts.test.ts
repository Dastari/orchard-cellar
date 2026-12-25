import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED } from './state.js';
import { SHIP_DATA, mostSail, GALE, sailingShip, startSailing, stepSailing, takeOrder, type Ship } from './sailing.js';
import { SHIP_PARTS, fittedShip, holdLevel, netOut, shipPartOf, sternLight } from './ship-parts.js';
import { boardingTiles } from './boats.js';
import { USUAL_TRAVEL_PACE, mountedPermille } from './travel-pace.js';
import { shipCargoCapacity } from './ship-cargo.js';
import { buildSea, groundAt, groundOpen } from './sea-streams.js';

const sea = { width: 400, height: 400, blocked: new Uint8Array(160_000) }, start = { x: 200 * TILE_SIZE_FIXED, y: 200 * TILE_SIZE_FIXED, heading: 0 };
/** Fixed units a ship covers in so many steps with the wind from the side. */
function run(ship: Ship, steps: number, swell = 0, steer: -1 | 0 | 1 = 0) {
  const weather = { wind: 16_384, legs: 0, trim: 0, swell: () => swell };
  let state = takeOrder(startSailing(ship, start), ship, { throttle: 2, steer, pole: 0, anchor: 0 }, () => sea, []);
  for (let step = 0; step < steps; step += 1) state = stepSailing(state, ship, sea, weather);
  return { way: Math.hypot(state.x - start.x, state.y - start.y), state };
}

describe('ships that differ in their work', () => {
  const way = (kind: string, swell = 0) => run(sailingShip(kind)!, 480, swell).way;
  it('makes the cutter the fastest on a calm sea and the ketch the best in high waves for its size', () => {
    expect(way('mail_cutter')).toBeGreaterThan(way('orchard_sloop')); expect(way('orchard_sloop')).toBeGreaterThan(way('trading_ketch')); expect(way('orchard_sloop')).toBeGreaterThan(way('fishing_smack'));
    const kept = (kind: string) => way(kind, GALE - 1) / way(kind);
    expect(kept('trading_ketch')).toBeGreaterThan(kept('orchard_sloop')); expect(kept('orchard_sloop')).toBeGreaterThan(kept('mail_cutter'));
  });
  it('gives the trader the largest hold and lets the ship without a boat land at a beach', () => {
    expect(['trading_ketch', 'orchard_sloop', 'fishing_smack', 'mail_cutter', 'boat'].map(shipCargoCapacity)).toEqual([40, 16, 12, 6, 8]);
    expect(sailingShip('fishing_smack')!.landsAt).toContain('beach'); expect(sailingShip('trading_ketch')!.landsAt).toEqual(['dock']);
  });
  it('lets people step over from as far as half the ship and one tile', () => {
    for (const [kind, { hull }] of Object.entries(SHIP_DATA)) expect(boardingTiles(sailingShip(kind)!) * 16, kind).toBeGreaterThan(hull.length / 2 + 8);
    expect(mountedPermille({ ...USUAL_TRAVEL_PACE, sailing: 1_000 }, 'mail_cutter')).toBe(4_000);
  });
});

describe('parts for a ship', () => {
  it('knows them by their item, and an unknown one changes nothing', () => {
    expect(Object.values(SHIP_PARTS).map(({ item }) => shipPartOf(item))).toEqual(Object.keys(SHIP_PARTS)); expect(shipPartOf('rope')).toBeNull();
    expect(fittedShip('orchard_sloop', ['gone'])).toEqual(sailingShip('orchard_sloop')); expect(fittedShip('boat', ['storm_sail'])).toBeNull();
  });
  it('sails faster with a sheathed hull, turns faster with a broad rudder, and keeps all its sail in high waves with a storm sail', () => {
    const plain = sailingShip('orchard_sloop')!, storm = fittedShip('orchard_sloop', ['storm_sail'])!;
    expect(run(fittedShip('orchard_sloop', ['copper_sheathing'])!, 480).way).toBeGreaterThan(run(plain, 480).way * 1.04);
    expect(run(fittedShip('orchard_sloop', ['broad_rudder'])!, 60, 0, 1).state.heading).toBeGreaterThan(run(plain, 60, 0, 1).state.heading);
    expect([mostSail(plain, GALE), mostSail(storm, GALE)]).toEqual([1, 2]); expect(run(storm, 480, 1_000).way).toBeGreaterThan(run(plain, 480, 1_000).way * 1.3);
  });
  it('is one ship whatever order the parts were fitted in, or world and client would drift apart', () => {
    expect(fittedShip('orchard_sloop', ['storm_sail', 'copper_sheathing'])).toBe(fittedShip('orchard_sloop', ['copper_sheathing', 'storm_sail']));
    expect([sternLight(), sternLight(['storm_sail']), sternLight(['stern_lantern'])]).toEqual([0, 0, 7]);
  });
});

it('shows a hold by thirds', () => { expect([0, 1, 13, 14, 26, 27, 40].map(stacks => holdLevel(stacks, 40))).toEqual([0, 1, 1, 2, 2, 3, 3]); });
it('tows the net under half sail and moving ahead, and only on the ship that has one', () => {
  const helm = { throttle: 1, speed: 90, anchor: 'up' };
  expect([netOut('fishing_smack', helm), netOut('fishing_smack', { ...helm, throttle: 2 }), netOut('fishing_smack', { ...helm, speed: 0 }), netOut('fishing_smack', { ...helm, anchor: 'down' }), netOut('orchard_sloop', helm), netOut('fishing_smack', null)])
    .toEqual([true, false, false, false, false, false]);
});
it('has the fish at a ground in its seasons and hours, past midnight too', () => {
  const night = { id: 'bank', name: 'Bank', at: [100, 50], radius: 6, seasons: ['autumn'], from: 21, until: 4 } as const, waters = buildSea({ name: 'Sea', streams: [], swells: [], grounds: [night] });
  expect([20, 21, 23, 0, 3, 4].map(hour => groundOpen(night, { season: 'autumn', hour }))).toEqual([false, true, true, true, true, false]);
  const place = { x: 104 * TILE_SIZE_FIXED, y: 50 * TILE_SIZE_FIXED };
  expect(groundAt(waters, place, { season: 'autumn', hour: 22 })?.id).toBe('bank'); expect(groundAt(waters, place, { season: 'summer', hour: 22 })).toBeNull();
  expect(groundAt(waters, { ...place, x: 108 * TILE_SIZE_FIXED }, { season: 'autumn', hour: 22 })).toBeNull(); expect(groundAt(null, place, { season: 'autumn', hour: 22 })).toBeNull();
});
