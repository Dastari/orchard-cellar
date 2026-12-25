import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { passageNow, passageTrack, type SeaPassage } from '@orchard/sim/sea-passage';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import { describe, expect, it } from 'vitest';
import { passageParts, rideHeight } from './passage-rides.js';
import { aboardAt, passageCrafts, passageOffer } from './passages.js';

type Line = readonly (readonly [number, number])[];
const ride = (craft: SeaPassage['craft'], line: Line, high: readonly number[], more: { readonly look?: string; readonly oneWay?: true } = {}) => ({
  id: 'ride', name: 'Ride', open: true, craft, look: more.look ?? 'plain', price: 0, takes: 10, waits: 5, places: 1, ...(more.oneWay === undefined ? {} : { oneWay: more.oneWay }),
  ends: [{ name: 'here', at: line[0]! }, { name: 'there', at: line.at(-1)! }] as const, legs: [{ space: 'space:island', line, high }],
});
/** The game's own way from a row of content to a passage. */
const world = (data: ReturnType<typeof ride>) => ({ seas: new Map([['sea:trial', { passages: [data] }]]), spaces: new Map([['space:island', { spaceId: 0 }]]) }) as never;
const at = (second: number): number => second * AUTHORITY_HZ, rider = (toEnd = 1) => ({ identity: { toHexString: () => 'a' }, passage: 'ride', toEnd, place: 0 });
const seen = (content: never, second: number) => { const { passage, now } = passageCrafts(content, 0, at(second), null)[0]!; return { passage, now, parts: passageParts(passage, now, second, false) }; };
/** Where a part is drawn, in world pixels: the lower the number, the higher in the picture. */
const drawn = ({ sight, high }: ReturnType<typeof passageParts>[number]): number => sight.y * 16 - sight.up - high * 16;

describe('crafts that go high over the ground', () => {
  const baskets = world(ride('basket', [[8, 8], [26, 8]], [3, 3])), lift = world(ride('cage', [[11, 13], [11, 13]], [0, 5])), slide = world(ride('slide', [[14, 7], [26, 14]], [5, 1], { oneWay: true })), train = world(ride('train', [[8, 6], [24, 6], [24, 16]], [0, 0, 0]));
  it('keep the height of their line, whatever lies below', () => {
    for (let second = 0; second < 30; second += .5) { const { now, parts } = seen(baskets, second); expect(now.high).toBe(3); for (const { high } of parts) expect(high).toBe(3); }
    expect(aboardAt(baskets, rider(), 0, at(10))).toMatchObject({ lift: 48, craft: 'basket' });
  });
  it('raise a cage up the wall as fast as its weight comes down, and never above the edge', () => {
    let cage = Infinity, weight = -Infinity;
    for (let second = 5; second <= 15; second += .1) {
      const { parts } = seen(lift, second), own = (name: string) => drawn(parts.find(({ sight }) => sight.asset === `prop_north_${name}`)!);
      expect(own('lift_cage')).toBeLessThanOrEqual(cage); expect(own('lift_weight')).toBeGreaterThanOrEqual(weight); cage = own('lift_cage'); weight = own('lift_weight');
      // The floor stops level with the ground above; no rope reaches higher than the edge.
      for (const part of parts) if (/lift_rope|zip_down/u.test(part.sight.asset)) expect(drawn(part) - 16).toBeGreaterThanOrEqual(13 * 16 - 80);
    }
    expect(cage).toBe(13 * 16 - 80); expect(weight).toBeLessThanOrEqual(13 * 16);
  });
  it('take the shorter cage on a low wall', () => {
    const names = seen(world(ride('cage', [[4, 9], [4, 9]], [0, 2], { look: 'low' })), 0).parts.map(({ sight }) => sight.asset);
    expect(names).toContain('prop_north_lift_cage_low'); expect(names).not.toContain('prop_north_lift_cage'); expect(names).not.toContain('prop_north_lift_rope');
  });
  it('slide down a rope that is steep first and flat below, with the rider in the seat', () => {
    const heights = Array.from({ length: 21 }, (_, step) => { const { passage, now } = seen(slide, 5 + step / 2); return now.y * 16 - now.high * 16 - rideHeight(passage, now); });
    for (let step = 1; step <= 20; step += 1) expect(heights[step]!).toBeGreaterThan(heights[step - 1]!);
    const { passage, now } = seen(slide, 10), half = rideHeight(passage, now), [start, end] = [heights[0]!, heights[20]!]; expect(now.y * 16 - now.high * 16 - half).toBeGreaterThan((start + end) / 2 + 4);
  });
  it('are boarded at the end where one stands, though the other lies just above it', () => {
    const cage = ride('cage', [[11, 13], [11, 13]], [0, 5]), tower = world({ ...cage, ends: [cage.ends[0], { name: 'there', at: [11, 12] }] }), offer = (tileY: number, second: number) => passageOffer(tower, null, { x: 11.5 * TILE_SIZE_FIXED, y: tileY * TILE_SIZE_FIXED }, 0, at(second));
    expect(offer(13.1, 1)).toMatchObject({ kind: 'board', prompt: '[E] Ride to there: free, leaves in 0:04' }); expect(offer(12.9, 1)).toMatchObject({ kind: 'away' });
    expect(offer(12.9, 16)).toMatchObject({ kind: 'board', prompt: '[E] Ride to here: free, leaves in 0:04' }); expect(offer(13.1, 16)).toMatchObject({ kind: 'away' }); expect(offer(18, 1)).toBeNull();
  });
  it('are left with words that fit them', () => {
    expect(passageOffer(lift, rider(), { x: 0, y: 0 }, 0, at(1))).toMatchObject({ kind: 'ashore', prompt: '[E] Get out again. To there in 0:04', done: 'You get out' });
  });
  it('let nobody ride up a slide', () => {
    const place = (tileX: number, tileY: number) => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED });
    expect(passageOffer(slide, null, place(14, 7), 0, at(1))).toMatchObject({ kind: 'board', prompt: '[E] Ride to there: free, leaves in 0:04' });
    // The seat lies at the lower end now, and still nobody boards.
    expect(passageOffer(slide, null, place(26, 14), 0, at(16))).toMatchObject({ kind: 'away' }); expect(passageOffer(train, null, place(24, 16), 0, at(16))).toMatchObject({ kind: 'board' });
  });
  it('lead every car of a train round the same corner, and push it back again', () => {
    for (let second = 0; second < 30; second += .25) {
      const { parts, now } = seen(train, second); expect(parts).toHaveLength(4);
      for (const { sight: { x, y, group } } of parts) { const across = Math.abs(y - 7) < 1e-6, down = Math.abs(x - 24.5) < 1e-6, dir = group.replace('run_', ''); expect(across || down).toBe(true); if (across !== down) expect(dir).toBe(down ? 's' : 'e'); }
      expect(passageTrack({ legs: seen(train, 0).passage.legs }, now.way, 0)).toMatchObject({ x: now.x, y: now.y });
    }
    expect(seen(train, 0).parts.map(({ sight }) => sight.x)).toEqual([11, 8.5, 6.5, 4.9]);
  });
  it('light the lamp of the engine by night', () => {
    const { passage, now } = seen(train, 8); expect(passageParts(passage, now, 1, true)[0]!.sight.asset).toBe('prop_north_mine_engine_lit'); expect(passageParts(passage, now, 1, false)[0]!.sight.asset).toBe('prop_north_mine_engine');
  });
});
