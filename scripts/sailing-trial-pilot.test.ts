import { expect, it } from 'vitest';
import type { CollisionMap } from '@orchard/sim';
import { HEADING_TURN, sailingShip, startSailing } from '@orchard/sim/sailing';
import { ShipHelm } from '../packages/client/src/ship-helm.js';
import { tileCenterFixed } from './freight-voyage-helpers.js';
import { TrialPilot } from './sailing-trial-pilot.js';

it('sails round a headland to its place in every wind, with a player\'s keys alone', () => {
  const ship = sailingShip('orchard_sloop')!, water: CollisionMap = { width: 80, height: 60, blocked: Uint8Array.from({ length: 4800 }, (_, at) => at % 80 >= 36 && at % 80 <= 42 && at >= 80 * 20 ? 1 : 0) };
  for (let wind = 0; wind < 8; wind += 1) {
    const row = { ...startSailing(ship, { ...tileCenterFixed(20, 45), heading: HEADING_TURN / 2 }), sequence: 1, orderTick: 0n, authorityTick: 0n };
    // The world answers with what the helm itself works out.
    const helm = new ShipHelm(() => undefined), pilot = new TrialPilot([[30, 14], [48, 14], [60, 40]].map(([x, y]) => tileCenterFixed(x!, y!)));
    let world = row, tick = 0n;
    for (let step = 0; step < 3600 && !pilot.arrived; step += 1) {
      const { state } = helm;
      if (step % 3 === 0 && state !== null) { tick += 1n; world = { ...row, ...state, sequence: 1_000, authorityTick: tick, orderTick: tick }; }
      helm.update({ boatId: 1n, ship: sailingShip('orchard_sloop'), row: world, mine: true, direction: state === null ? 'idle' : pilot.hold(helm, state, ship), water, keepOpen: [], weather: { wind: wind * HEADING_TURN / 8, legs: 0, trim: 0 } });
    }
    expect(pilot.arrived, `wind ${wind}`).toBe(true);
  }
});
