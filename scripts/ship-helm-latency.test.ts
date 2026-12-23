import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type Direction } from '@orchard/sim';
import { HEADING_TURN, shipClear, type HelmOrder, type SailingWeather } from '@orchard/sim/sailing';
import { sailingShip } from '@orchard/sim/sailing';
import { ShipHelm } from '../packages/client/src/ship-helm.js';
import { helmTable } from '../packages/world/src/ship-helm.fixture.js';
import { mannedHelm, orderHelm, sailHelm, type ShipHelmRow } from '../packages/world/src/ship-helm.js';

/** World and client of one ship with a line between them that is slow, uneven and now and then stuck. Like the real one it keeps the order. */
const ship = sailingShip('orchard_sloop')!, pilot = Identity.fromString('a'.repeat(64)), boat = { id: 100n, health: 10, rider: pilot };
const sea: CollisionMap = { width: 400, height: 400, blocked: new Uint8Array(160_000) }, weather: SailingWeather = { wind: HEADING_TURN / 4, legs: 1, trim: 1 };
const random = (seed: number) => () => { seed = Math.imul(seed ^ (seed >>> 15), 1 | seed); seed ^= seed + Math.imul(seed ^ (seed >>> 7), 61 | seed); return ((seed ^ (seed >>> 14)) >>> 0) / 2 ** 32; };
interface Line { /** Milliseconds each way. */ readonly delay: number; readonly jitter: number; /** Every so many seconds nothing passes for a while. */ readonly stuckEvery?: number; readonly stuckFor?: number; /** Ticks a second the world really makes. */ readonly rate?: number }

function trip(line: Line, seconds: number, hand: (second: number, next: () => number) => Direction | 'idle', water = sea) {
  const next = random(20261224), table = helmTable();
  let place = { x: 200 * TILE_SIZE_FIXED, y: 200 * TILE_SIZE_FIXED, facing: 'right' as Direction, spaceId: 0 };
  let tick = 1_000n, nextTick = 0, now = 0, upFree = 0, downFree = 0;
  const up: { at: number; sequence: number; order: HelmOrder }[] = [], down: { at: number; row: ShipHelmRow }[] = [];
  const passes = (free: number) => {
    const { delay, jitter, stuckEvery = 0, stuckFor = 0 } = line;
    let at = now + delay + next() * jitter;
    if (stuckEvery > 0 && at % (stuckEvery * 1000) < stuckFor) at += stuckFor - at % (stuckEvery * 1000);
    return Math.max(at, free);
  };
  const report = () => { const row = table.rows.get(boat.id); if (row !== undefined) { downFree = passes(downFree); down.push({ at: downFree, row: { ...row } }); } };
  let sent = 0, row: ShipHelmRow | null = null;
  const client = new ShipHelm((_, sequence, order) => { sent += 1; upFree = passes(upFree); up.push({ at: upFree, sequence, order }); });
  const corrections: number[] = [];
  let leadSum = 0, leads = 0;
  for (let step = 0; step < seconds * 60; step += 1) {
    now = step * 1000 / 60;
    while (up[0] !== undefined && up[0].at <= now) { const { sequence, order } = up.shift()!; orderHelm(table.db, boat, pilot, ship, place, sequence, order, water, [], tick, BigInt(Math.round(now * 1000))); report(); }
    if (now >= nextTick) {
      nextTick += 1000 / (line.rate ?? 20); tick += 1n;
      const helm = mannedHelm(table.db, boat, pilot);
      if (helm !== null) {
        const before = table.writes, state = sailHelm(table.db, helm, ship, place, water, weather, tick, BigInt(Math.round(now * 1000)));
        place = { ...place, x: state.x, y: state.y };
        if (!shipClear(ship, state, water)) throw new Error('the hull is in the land');
        if (table.writes !== before) report();
      }
    }
    while (down[0] !== undefined && down[0].at <= now) row = down.shift()!.row;
    const old = client.state, result = client.update({ boatId: boat.id, kind: 'orchard_sloop', row, mine: row !== null, direction: hand(now / 1000, next), water, keepOpen: [], weather });
    if (result?.correctedFrom != null && old !== null && now > 3_000) {
      // The step the client went on in the same update is not a correction.
      corrections.push(Math.max(0, Math.hypot(result.state!.x - old.x, result.state!.y - old.y) - ship.topSpeed * 1.1 / 256) / FIXED_UNITS_PER_PIXEL);
    }
    if (client.state !== null && now > 3_000) { leadSum += Math.hypot(client.state.x - place.x, client.state.y - place.y) / FIXED_UNITS_PER_PIXEL; leads += 1; }
  }
  corrections.sort((a, b) => a - b);
  return { most: corrections.at(-1) ?? 0, usual: corrections[Math.floor(corrections.length * .95)] ?? 0, sent, client: client.state!, world: table.rows.get(boat.id)!, lead: leadSum / leads };
}
/** Half a minute of a restless hand: a new wish about every 0.6 seconds. */
const restless = () => { let wish: Direction | 'idle' = 'idle', until = 0; return (second: number, next: () => number) => {
  if (second >= until) { until = second + .2 + next() * .8; wish = (['idle', 'up', 'left', 'right', 'upLeft', 'idle', 'down', 'right'] as const)[Math.floor(next() * 8)]!; }
  return wish;
}; };

describe('a ship steered over a slow line', () => {
  it('needs no correction to speak of on an even line, however slow', () => {
    for (const delay of [10, 80, 250]) {
      const { most, lead } = trip({ delay, jitter: 0 }, 30, restless());
      expect(most, `${delay} ms`).toBeLessThan(6);
      if (delay === 250) expect(lead).toBeGreaterThan(20);
    }
  });
  it('stays calm on an uneven line', () => {
    const { usual, most } = trip({ delay: 80, jitter: 60 }, 40, restless());
    expect(usual).toBeLessThan(6); expect(most).toBeLessThan(16);
  });
  it('follows a world that is slower than its clock', () => {
    const { usual, most } = trip({ delay: 60, jitter: 20, rate: 18 }, 40, restless());
    expect(usual).toBeLessThan(8); expect(most).toBeLessThan(24);
    // Long without an order the ship must not run away either.
    const straight = trip({ delay: 60, jitter: 20, rate: 18 }, 40, second => second > 2 && second < 2.3 ? 'up' : 'idle');
    expect(straight.most).toBeLessThan(8); expect(straight.lead).toBeLessThan(60);
  });
  it('finds back after the line was stuck, to the same place as the world', () => {
    const { client, world } = trip({ delay: 60, jitter: 30, stuckEvery: 9, stuckFor: 900 }, 45, (second, next) => second > 38 ? second < 38.2 || (second > 38.5 && second < 38.7) ? 'down' : 'idle' : hand(second, next));
    expect([client.x, client.y, client.heading, client.speed]).toEqual([world.x, world.y, world.heading, 0]);
  });
  it('lowers the sails when the line breaks for longer, and leaves them down', () => {
    const { client, world } = trip({ delay: 60, jitter: 0, stuckEvery: 15, stuckFor: 5_000 }, 24, second => second > 6 && second < 6.3 ? 'up' : 'idle');
    expect(world).toMatchObject({ throttle: 0, speed: 0 });
    expect([client.x, client.y, client.throttle]).toEqual([world.x, world.y, 0]);
  });
  it('sends little', () => {
    // One press, one release and then a sign of life each second.
    expect(trip({ delay: 60, jitter: 0 }, 60, second => second > 3 && second < 3.3 ? 'up' : 'idle').sent).toBeLessThan(65);
  });
  const hand = restless();
});
