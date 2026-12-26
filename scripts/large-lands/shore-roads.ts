import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim';
import type { Stage } from '../travel-connected.js';
import { QUAY } from './north-quay.js';

// Straight stretches of the painted roads closest to each hunting ground.
// The publication check also covers bends and paths outside this sample.
const walks = [
  ['beacon_cove', 578, 1004, 'KeyD'],
  ['hedges', 582, 862, 'KeyS'],
  ['tin_downs', 490, 911, 'KeyS'],
  ['tower', 747, 909, 'KeyD'],
  ['clover', 795, 849, 'KeyD'],
  ['boar_downs', 837, 874, 'KeyS'],
  ['edge', 896, 867, 'KeyS'],
  ['edge', 881, 871, 'KeyS'],
] as const;

/** An unarmed traveller. Move between roads with the fixture, walk past the
 * camps by keyboard and check the authority's position and notice count. */
export async function shoreRoads(stage: Stage) {
  const who = await stage.join('Ann' + Date.now().toString(36).slice(-4));
  const travel = (x: number, y: number) => who.lever('space', 'space:northern_lands', x, y);
  const seen = () => who.page.evaluate(
    "[...window.__orchardOverworld.snapshot().playerStatistics].some(s => s.statisticKind === 'times_noticed' && s.value > 0)",
  );
  for (const hour of [12, 22]) {
    await travel(QUAY.tileX, QUAY.tileY);
    const calendarTick = BigInt(Math.round((3 + dayProgressAtClockTime(hour)) * AUTHORITY_TICKS_PER_DAY));
    await stage.owner.world.connection.reducers.setWorldTime({ calendarTick });
    await stage.sleep(15000);
    for (const [place, x, y, key] of walks) {
      await travel(x, y);
      await stage.sleep(600);
      await who.settled();
      const distance = () => {
        const at = who.at();
        if (!at || at.spaceId !== 1) return -1;
        return key === 'KeyD' ? at.tileX - x : at.tileY - y;
      };
      await who.page.keyboard.down(key);
      const start = Date.now();
      while (distance() < 3 && Date.now() - start < 5000) await stage.sleep(40);
      await who.page.keyboard.up(key);
      await stage.sleep(900);
      if (distance() < 3 || distance() > 5 || await seen()) throw Error('Road trial failed at ' + [place, x, y, hour, distance()]);
      console.log('Passed unseen', place, hour, x, y, distance());
    }
  }
}
