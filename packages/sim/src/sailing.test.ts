import { describe, expect, it } from 'vitest';
import ship from '../../assets/props/ship_sloop.ship.json' with { type: 'json' };
import {
  HEADING_TURN, SHIP_DATA, STUCK_STEPS, TOUCHING_STEPS, anchorRefusal, buildShip, canTurnRound, facingHeading, floatFree, glideLeft, headingBetween, headingFacing, headingPicture,
  leaveHelm, lowerAnchor, orderPole, orderSteer, orderThrottle, raiseAnchor, sailingPermille, sailingShip, shipClear, startSailing, stepSailing, windHeading,
  workFree, type Helm, type Sailing, type SailingWeather, type Ship, type ShipData,
} from './sailing.js';
import { DIRECTIONS, FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap } from './state.js';
import { windVectorForMode } from './weather.js';

const sloopData = SHIP_DATA.orchard_sloop!, sloop = sailingShip('orchard_sloop')!, big = buildShip({ ...sloopData, hull: { length: 90, beam: 35 } });
const steamer = buildShip({ hull: { length: 120, beam: 40 }, hold: 60, speed: 150, neutral: 1, throttle: [{ id: 'astern', permille: -300 }, { id: 'stop', permille: 0 }, { id: 'half', permille: 500 }, { id: 'full', permille: 1000 }],
  speedUpSeconds: 5, slowDownSeconds: 4, steering: 4640, steeringSpeed: .3, rudderSeconds: .5, pole: { speed: 15, turn: 12 } });
const EAST = HEADING_TURN / 4, SOUTH = HEADING_TURN / 2, WEST = EAST * 3;
/** The wind from the side unless a test says otherwise. */
const side: SailingWeather = { wind: 0, legs: 0, trim: 0 };
/** '.' is water. */
const chart = (rows: readonly string[]): CollisionMap => ({ width: rows[0]!.length, height: rows.length, blocked: Uint8Array.from(rows.join(''), cell => cell === '.' ? 0 : 1) });
const sea = chart(Array.from({ length: 200 }, () => '.'.repeat(200)));
const at = (tileX: number, tileY: number, heading = EAST) => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED, heading });
const run = (state: Sailing, steps: number, of: Ship = sloop, water = sea, weather = side, watch?: (state: Sailing) => void) => {
  for (let step = 0; step < steps; step += 1) { state = stepSailing(state, of, water, weather); watch?.(state); }
  return state;
};
const pixels = (from: Sailing, to: Sailing) => Math.hypot(to.x - from.x, to.y - from.y) / FIXED_UNITS_PER_PIXEL;
const full = (of: Ship) => of.throttle.length - 1;

describe('headings', () => {
  it('knows pictures and facings clockwise from north', () => {
    expect([0, EAST, SOUTH, WEST].map(heading => headingPicture(heading, 16))).toEqual([0, 4, 8, 12]);
    expect([0, EAST, SOUTH, WEST].map(heading => headingPicture(heading, 8))).toEqual([0, 2, 4, 6]);
    expect(headingPicture(HEADING_TURN - 1, 16)).toBe(0);
    for (const facing of DIRECTIONS) expect(headingFacing(facingHeading(facing))).toBe(facing);
    expect(headingBetween(HEADING_TURN - 10, 10)).toBe(20);
    expect(headingBetween(10, HEADING_TURN - 10)).toBe(-20);
  });
  it('reads all eight winds of the weather', () => {
    expect((['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const).map(mode => windHeading(windVectorForMode(mode, 0n)) / (HEADING_TURN / 8))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
  it('goes where the bow points, equally fast on every heading', () => {
    for (let part = 0; part < 64; part += 1) {
      const heading = part * HEADING_TURN / 64, start = startSailing(steamer, at(100, 100, heading)), end = run(orderThrottle(start, steamer, full(steamer)), 400, steamer);
      const angle = part * Math.PI / 32;
      expect((end.x - start.x) / 16 / pixels(start, end)).toBeCloseTo(Math.sin(angle), 2);
      expect((start.y - end.y) / 16 / pixels(start, end)).toBeCloseTo(Math.cos(angle), 2);
      expect(pixels(start, end) / 625).toBeCloseTo(1, 1);
    }
  });
});

describe('the ships as data', () => {
  it('has a hull as long and as broad as its drawing', () => {
    const [xs, ys] = [0, 1].map(axis => ship.headings.n.footprint.map(point => point[axis]!)) as [number[], number[]];
    expect(Math.abs(Math.max(...ys) - Math.min(...ys) - sloopData.hull.length)).toBeLessThanOrEqual(1);
    expect(Math.abs(Math.max(...xs) - Math.min(...xs) - sloopData.hull.beam)).toBeLessThanOrEqual(1);
  });
  it('leaves rowing boats alone', () => { expect(sailingShip('boat')).toBeNull(); });
  it.each<[string, Partial<ShipData>]>([['no length', { hull: { length: 0, beam: 0 } }], ['broader than long', { hull: { length: 20, beam: 30 } }], ['no wind at all from ahead', { wind: [1000, 1000, 1000, 500, 0] }],
    ['neutral that moves', { neutral: 1 }], ['throttle out of order', { throttle: [{ id: 'a', permille: 0 }, { id: 'b', permille: 900 }, { id: 'c', permille: 500 }] }]])('refuses %s', (_, wrong) => {
    expect(() => buildShip({ ...sloopData, ...wrong })).toThrow();
  });
});

describe('under sail', () => {
  it('holds its course and speed with nobody pressing anything', () => {
    const cruising = run(orderThrottle(startSailing(sloop, at(20, 100)), sloop, 2), 300), later = run(cruising, 300);
    expect([later.speed, later.heading, later.y]).toEqual([cruising.speed, EAST, cruising.y]);
    expect(pixels(cruising, later)).toBeCloseTo(180 * 1.1 * 5, -1);
  });
  it('speeds up and slows down gently, and glides as far as it says', () => {
    let last = 0;
    const cruising = run(orderThrottle(startSailing(sloop, at(20, 100)), sloop, 2), 200, sloop, sea, side, ({ speed }) => { expect(speed - last).toBeLessThanOrEqual(sloop.speedUp); last = speed; });
    const furled = orderThrottle(cruising, sloop, 0), rest = run(furled, 200);
    expect(run(furled, 30).speed).toBeGreaterThan(0);
    expect(rest.speed).toBe(0);
    expect(Math.abs(pixels(cruising, rest) - glideLeft(cruising, sloop) / 16)).toBeLessThan(3);
    expect(pixels(cruising, rest)).toBeGreaterThan(2 * sloop.length);
  });
  it('is fast with the wind behind or from the side, slow against it and never becalmed', () => {
    const speeds = [0, 45, 90, 135, 180, 225, 270, 315].map(degrees => sailingPermille(sloop, degrees / 360 * HEADING_TURN, side));
    expect(speeds).toEqual([1050, 1100, 1100, 800, 600, 800, 1100, 1100]);
    for (let heading = 0; heading < HEADING_TURN; heading += 97) expect(sailingPermille(sloop, heading, side)).toBeGreaterThanOrEqual(600);
    expect(sailingPermille(steamer, SOUTH, side)).toBe(1000);
  });
  it('Sea Legs always helps, Sail Trim while the wind comes from the side', () => {
    expect([1, 3].map(legs => sailingPermille(sloop, SOUTH, { ...side, legs }))).toEqual([630, 690]);
    expect(sailingPermille(steamer, 0, { ...side, legs: 3, trim: 3 })).toBe(1150);
    expect([EAST, WEST].map(heading => sailingPermille(sloop, heading, { ...side, trim: 3 }))).toEqual([1232, 1232]);
    expect([0, SOUTH].map(heading => sailingPermille(sloop, heading, { ...side, trim: 3 }))).toEqual([1050, 600]);
  });
  it('turns in a curve: tighter when slow, wider for a longer hull', () => {
    const across = (of: Ship, throttle: number) => {
      let state = run(orderThrottle(startSailing(of, at(100, 100)), of, throttle), 300, of), min = Infinity, max = -Infinity;
      state = run(orderSteer(state, 1), 60, of);
      run(state, 900, of, sea, side, ({ x }) => { min = Math.min(min, x); max = Math.max(max, x); });
      return (max - min) / TILE_SIZE_FIXED;
    };
    const [half, whole, bigHalf, bigWhole] = [across(sloop, 1), across(sloop, 2), across(big, 1), across(big, 2)];
    expect(half).toBeLessThan(whole); expect(bigHalf).toBeLessThan(bigWhole); expect(half).toBeLessThan(bigHalf); expect(whole).toBeLessThan(bigWhole);
    expect(half).toBeLessThan(20); expect(bigWhole).toBeLessThan(45);
  });
  it('goes back to straight ahead when the rudder is let go', () => {
    const turning = run(orderSteer(orderThrottle(startSailing(sloop, at(100, 100)), sloop, 2), 1), 200), straight = run(orderSteer(turning, 0), 60);
    expect(turning.rudder).toBe(1000); expect(straight.rudder).toBe(0); expect(run(straight, 60).heading).toBe(straight.heading);
  });
  it('lowers the sails for whoever leaves the helm, and stops', () => {
    const left = leaveHelm(run(orderSteer(orderThrottle(startSailing(sloop, at(100, 100)), sloop, 2), 1), 200), sloop);
    expect([left.throttle, left.steer, left.pole]).toEqual([0, 0, 0]);
    expect(run(left, 200).speed).toBe(0);
  });
  it('goes astern under steam', () => {
    const start = startSailing(steamer, at(100, 100)), end = run(orderThrottle(start, steamer, 0), 600, steamer);
    expect(end.x).toBeLessThan(start.x); expect(end.speed).toBe(-Math.trunc(steamer.topSpeed * .3));
  });
});

describe('the anchor', () => {
  const coast = chart(Array.from({ length: 120 }, (_, y) => (y < 10 ? '#' : '.').repeat(120)));
  it('brings the sails down, glides to a stop over a few lengths and holds', () => {
    const cruising = run(orderThrottle(startSailing(sloop, at(20, 18)), sloop, 2), 250, sloop, coast);
    expect(anchorRefusal(cruising, sloop, coast, [])).toBeNull();
    const falling = lowerAnchor(cruising, sloop), down = run(falling, 120, sloop, coast);
    expect([falling.throttle, falling.anchor, down.anchor, down.speed]).toEqual([0, 'falling', 'down', 0]);
    expect(pixels(cruising, down)).toBeGreaterThan(sloop.length); expect(pixels(cruising, down)).toBeLessThan(4 * sloop.length);
    const held = run(orderSteer(orderPole(orderThrottle(down, sloop, 2), sloop, 1), 1), 600, sloop, coast);
    expect([held.x, held.y, held.throttle, held.pole]).toEqual([down.x, down.y, 0, 0]);
    // It swings until its bow looks into the wind.
    expect(run(down, 12_000, sloop, coast).heading).toBe(SOUTH);
  });
  it('takes a moment to come up', () => {
    const down = run(lowerAnchor(startSailing(sloop, at(20, 18)), sloop), 2, sloop, coast), raising = raiseAnchor(down, sloop);
    expect(run(raising, 179, sloop, coast).anchor).toBe('raising');
    expect(orderThrottle(raising, sloop, 2).throttle).toBe(0);
    expect(run(raising, 180, sloop, coast).anchor).toBe('up');
  });
  it('needs a coast nearby and keeps ferries and harbour mouths open', () => {
    const near = startSailing(sloop, at(60, 15)), out = startSailing(sloop, at(60, 40));
    expect(anchorRefusal(near, sloop, coast, [])).toBeNull();
    expect(anchorRefusal(out, sloop, coast, [])).toBe('too_deep');
    // The edge of the map is not a coast.
    expect(anchorRefusal(startSailing(sloop, at(4, 100)), sloop, coast, [])).toBe('too_deep');
    for (const why of ['ferry', 'harbour_mouth'] as const) {
      expect(anchorRefusal(near, sloop, coast, [{ why, tileX: 62, tileY: 15, radius: 3 }])).toBe(why);
      expect(anchorRefusal(near, sloop, coast, [{ why, tileX: 72, tileY: 15, radius: 3 }])).toBeNull();
    }
    expect(anchorRefusal(near, steamer, coast, [])).toBe('no_anchor');
    expect(anchorRefusal(lowerAnchor(near, sloop), sloop, coast, [])).toBe('busy');
  });
});

describe('the shore', () => {
  const wall = chart(Array.from({ length: 60 }, () => `${'.'.repeat(60)}${'#'.repeat(20)}`));
  it.each([['sloop', sloop], ['bigger sloop', big]])('stops the %s softly, and after a while the sails come down', (_, of) => {
    let state = run(orderThrottle(startSailing(of, at(20, 30)), of, 2), 100, of, wall), hardest = 0;
    while (state.speed > 0 && state.throttle !== 0) { const next = stepSailing(state, of, wall, side); if (state.touching === 0) hardest = Math.max(hardest, state.speed - next.speed); expect(shipClear(of, next, wall)).toBe(true); state = next; }
    expect(hardest).toBeLessThan(of.topSpeed / 5);
    state = run(state, TOUCHING_STEPS + 60, of, wall);
    expect([state.throttle, state.speed]).toEqual([0, 0]);
    // The bow is at the wall.
    expect(60 * 16 - state.x / 16 - of.length / 2).toBeLessThan(4);
    // Two seconds with the pole and it is off again.
    expect(run(orderPole(state, of, -1), 120, of, wall).x / 16).toBeLessThan(state.x / 16 - 30);
  });
  it('slides along a quay it meets at a small angle', () => {
    const quay = chart(Array.from({ length: 60 }, (_, y) => (y < 20 ? '#' : '.').repeat(120)));
    const start = run(orderThrottle(startSailing(sloop, at(10, 24, EAST - HEADING_TURN / 40)), sloop, 2), 60, sloop, quay), end = run(start, 300, sloop, quay);
    expect(shipClear(sloop, end, quay)).toBe(true); expect(pixels(start, end)).toBeGreaterThan(150); expect(end.throttle).toBe(2);
  });
  it('frees a ship that a new map or a bigger hull has caught', () => {
    const caught = at(58, 30);
    expect(shipClear(big, caught, wall)).toBe(false);
    const free = floatFree(big, caught, wall, 6)!;
    expect(shipClear(big, free, wall)).toBe(true); expect(free.heading).toBe(EAST);
    expect(floatFree(big, at(75, 30), wall, 3)).toBeNull();
    // By itself too: back out is allowed, farther in is not.
    const stuck = startSailing(big, caught);
    expect(run(orderPole(stuck, big, 1), 200, big, wall).x).toBeLessThan(stuck.x + 16);
    expect(shipClear(big, run(orderPole(stuck, big, -1), 200, big, wall), wall)).toBe(true);
  });

  it('gets off a quay it lies alongside, out of a corner and out of a slip hardly broader than itself', () => {
    const cases: readonly (readonly [string, CollisionMap, readonly [number, number, number], readonly [Helm, Helm][]])[] = [
      ['quay', chart(Array.from({ length: 40 }, (_, y) => (y < 15 ? '#' : '.').repeat(60))), [30, 17, EAST], [[-1, -1], [-1, 0]]],
      ['corner', chart(Array.from({ length: 40 }, (_, y) => Array.from({ length: 60 }, (_, x) => x < 40 && y > 15 ? '.' : '#').join(''))), [37, 19, EAST - HEADING_TURN / 8], [[-1, 0]]],
      ['slip', chart(Array.from({ length: 40 }, (_, y) => Array.from({ length: 60 }, (_, x) => x < 30 || (y >= 18 && y < 21) ? '.' : '#').join(''))), [40, 19, EAST], [[-1, 0]]],
    ];
    for (const [name, water, [x, y, heading], pushes] of cases) for (const of of [sloop, big]) {
      const berth = floatFree(of, at(x, y, heading), water, 3)!;
      let state = startSailing(of, berth);
      for (const [pole, steer] of [...pushes, ...pushes, ...pushes, ...pushes]) state = run(orderSteer(orderPole(state, of, pole), steer), 240, of, water);
      expect(canTurnRound(of, state, water), `${name} ${of.length}`).toBe(true);
    }
  });
  it('can always be worked free, back to where it could turn round', () => {
    for (let seed = 1; seed <= 30; seed += 1) for (const of of [sloop, big]) {
      const next = random(seed * 104_729), water = rocky(next);
      let state = startSailing(of, at(16, 16, Math.floor(next() * HEADING_TURN)));
      for (let turn = 0; turn < 30; turn += 1) state = run(orderSteer(orderThrottle(state, of, 1 + Math.floor(next() * 2)), Math.floor(next() * 3) - 1 as Helm), 30, of, water);
      const free = workFree(state, of, water)!;
      expect(canTurnRound(of, free, water)).toBe(true); expect([free.x, free.y, free.speed, free.throttle]).toEqual([state.openX, state.openY, 0, 0]);
    }
    expect(workFree({ ...startSailing(sloop, at(75, 30)), openX: 0, openY: 0 }, sloop, chart(['###', '###', '###']))).toBeNull();
    // Pushing in vain is counted, so that the game can offer it.
    const slot = chart(['#######', '#.....#', '#######']), punt = buildShip({ ...sloopData, hull: { length: 78, beam: 14 } });
    const held = run(orderPole(startSailing(punt, at(3, 1)), punt, 1), STUCK_STEPS + 60, punt, slot);
    expect(held.touching).toBeGreaterThanOrEqual(STUCK_STEPS);
  });
  const SEEDS = 8;
  it('lets a sloop that was parked close to a quay with the old hull sail away with the bigger one', () => {
    const quay = chart(Array.from({ length: 60 }, (_, y) => (y < 20 ? '#' : '.').repeat(60)));
    for (let turn = 0; turn < 16; turn += 1) {
      // 31 pixels from the quay: as near as the old rule let it come.
      const parked = { x: 30 * TILE_SIZE_FIXED, y: 20 * TILE_SIZE_FIXED + 31 * 16, heading: turn * HEADING_TURN / 16 };
      let state = startSailing(big, parked);
      for (const steer of [0, 1, 0, 1, 0]) for (const pole of [-1, 1] as const) if (!canTurnRound(big, state, quay)) state = run(orderSteer(orderPole(state, big, pole), steer as Helm), 180, big, quay);
      expect(canTurnRound(big, state, quay), `heading ${turn}`).toBe(true);
    }
  });
  it('lets it sail away under sail and after its anchor is up too, and never into the quay', () => {
    const quay = chart(Array.from({ length: 60 }, (_, y) => (y < 20 ? '#' : '.').repeat(60))), depth = (state: Sailing) => state.y - 20 * TILE_SIZE_FIXED;
    for (let turn = 0; turn < 16; turn += 1) for (const gap of [30, 33, 37]) for (const anchored of [false, true]) {
      const parked = startSailing(sloop, { x: 30 * TILE_SIZE_FIXED, y: 20 * TILE_SIZE_FIXED + gap * 16, heading: turn * HEADING_TURN / 16 }), note = `heading ${turn}, ${gap} pixels, ${anchored ? 'at anchor' : 'under sail'}`;
      let state = parked;
      if (anchored) {
        // The anchor holds, also while the ship swings.
        state = run(lowerAnchor(state, sloop), 300, sloop, quay); expect(state.anchor, note).toBe('down'); expect(pixels(parked, state), note).toBeLessThan(8);
        state = run(raiseAnchor(state, sloop), 600, sloop, quay); expect(state.anchor, note).toBe('up');
      }
      const dry = (now: Sailing) => { expect(depth(now), note).toBeGreaterThan(sloop.radius); };
      // Ahead under sail, then with the pole astern and round, as anybody would.
      state = run(orderSteer(orderThrottle(state, sloop, full(sloop)), 1), 240, sloop, quay, side, dry);
      for (let tries = 0; tries < 6 && !canTurnRound(sloop, state, quay); tries += 1) {
        state = run(leaveHelm(state, sloop), 120, sloop, quay, side, dry);
        state = run(orderSteer(orderPole(state, sloop, tries % 2 === 0 ? -1 : 1), (tries % 3 - 1) as Helm), 240, sloop, quay, side, dry);
      }
      expect(canTurnRound(sloop, state, quay), note).toBe(true);
    }
  });
  /** Small harbours full of rocks. */
  const random = (seed: number) => () => { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ (seed >>> 12)) >>> 0) / 2 ** 32; };
  const rocky = (next: () => number): CollisionMap => {
    const size = 34, map = chart(Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => Math.hypot(x - 16.5, y - 16.5) < 5 || next() > .06 ? '.' : '#').join('')));
    return { ...map, obstacles: Array.from({ length: 6 }, () => { const x = Math.floor(next() * size * 256), y = Math.floor(next() * 11 * 256); return { left: x, top: y, right: x + 100, bottom: y + 60 }; }) };
  };
  const tile = ({ x, y }: { x: number; y: number }) => Math.floor(y / TILE_SIZE_FIXED) * 100 + Math.floor(x / TILE_SIZE_FIXED);
  /** Tiles from the middle for something as broad as the ship. */
  const ways = (of: Ship, water: CollisionMap) => {
    const round = buildShip({ ...sloopData, hull: { length: of.beam, beam: of.beam } }), far = new Map([[tile(at(16, 16)), 0]]), queue = [[16, 16]];
    for (const [x, y] of queue as [number, number][]) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const next = at(x + dx, y + dy); if (far.has(tile(next)) || !shipClear(round, next, water)) continue;
      far.set(tile(next), far.get(tile(at(x, y)))! + 1); queue.push([x + dx, y + dy]);
    }
    return far;
  };
  it.each([['sloop', sloop], ['bigger sloop', big]])('lets the %s out of rocky harbours with the pole alone', (_, of) => {
    let wedged = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const next = random(seed * 7919), water = rocky(next), start = startSailing(of, at(16, 16, Math.floor(next() * HEADING_TURN)));
      let state = start;
      // A careless helmsman.
      for (let turn = 0; turn < 40; turn += 1) {
        state = orderSteer(orderThrottle(state, of, Math.floor(next() * 3)), Math.floor(next() * 3) - 1 as Helm);
        if (next() < .4) state = orderPole(orderThrottle(state, of, 0), of, next() < .5 ? 1 : -1);
        state = run(state, 45, of, water, side, step => { if (!shipClear(of, step, water)) throw new Error(`seed ${seed}: the hull is in the rocks`); });
      }
      state = run(leaveHelm(state, of), 200, of, water);
      // A patient one: tries push after push until the ship lies in the open middle again.
      const open = (place: Sailing) => Math.hypot(place.x - start.x, place.y - start.y) < 40 * 16;
      if (!open(state)) wedged += 1;
      const key = (place: Sailing) => `${Math.round(place.x / 24)}:${Math.round(place.y / 24)}:${Math.round(place.heading / 512)}`;
      // The nearest to the middle first, by the way over water.
      const way = ways(of, water), far = (place: Sailing) => way.get(tile(place)) ?? 99, seen = new Set([key(state)]), lists: Sailing[][] = [];
      const add = (place: Sailing) => { (lists[far(place)] ??= []).push(place); };
      let home = open(state), tries = 0;
      add(state);
      while (!home && tries < 20_000) {
        const from = lists.find(list => list !== undefined && list.length > 0)?.shift(); if (from === undefined) break;
        for (const pole of [-1, 1, 0] as const) for (const steer of [0, -1, 1] as const) {
          const place = run({ ...orderSteer(orderPole(from, of, pole), steer), speed: 0, rudder: steer * 1000 }, 20, of, water); tries += 1;
          if (!seen.has(key(place))) { seen.add(key(place)); add(place); home ||= open(place); }
        }
      }
      expect(home, `seed ${seed}`).toBe(true);
    }
    expect(wedged).toBeGreaterThan(SEEDS / 4);
  });
});

it('gives the same voyage twice, in whole numbers, also when it is cut and sent in between', () => {
  const water = chart(Array.from({ length: 80 }, (_, y) => Array.from({ length: 80 }, (_, x) => (x * 7 + y * 13) % 97 === 0 ? '#' : '.').join('')));
  const voyage = (cut: boolean) => {
    let state = floatFree(sloop, at(40, 40), water, 8) as Sailing;
    state = startSailing(sloop, state);
    for (let part = 0; part < 60; part += 1) {
      state = orderSteer(orderThrottle(state, sloop, part % 3), part % 5 % 3 - 1 as Helm);
      state = run(state, 20, sloop, water, { wind: part % 8 * HEADING_TURN / 8, legs: 2, trim: 1 });
      if (cut) state = JSON.parse(JSON.stringify(state)) as Sailing;
    }
    return state;
  };
  const end = voyage(false);
  expect(voyage(true)).toEqual(end);
  for (const value of Object.values(end)) if (typeof value === 'number') expect(Number.isInteger(value)).toBe(true);
});
