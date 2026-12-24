import { describe, expect, it } from 'vitest';
import { HEADING_TURN, STREAM_GAIN, buildShip, headingBetween, headingOf, orderThrottle, sailingPermille, sailingShip, startSailing, stepSailing, windAt, type SailingWeather, type ShipData } from './sailing.js';
import { LIVE_ISLAND_STREAMS, buildSeaStreams, liveIslandStreams, streamAt } from './sea-streams.js';
import { TILE_SIZE_FIXED, type CollisionMap } from './state.js';

const EAST = HEADING_TURN / 4, SOUTH = HEADING_TURN / 2, WEST = EAST * 3, sloop = sailingShip('orchard_sloop')!;
const at = (x: number, y: number) => ({ x: Math.round(x * TILE_SIZE_FIXED), y: Math.round(y * TILE_SIZE_FIXED) });
/** East along row 50, then south along column 100. */
const bend = buildSeaStreams([{ id: 'bend', name: 'Bend', halfWidth: 8, line: [[20, 50], [100, 50], [100, 120]] }]);
const sea: CollisionMap = { width: 200, height: 200, blocked: new Uint8Array(40_000) };
const calm: SailingWeather = { wind: WEST, legs: 0, trim: 0 }, windy: SailingWeather = { ...calm, streams: place => streamAt(bend, place) };

describe('headings of a way', () => {
  it('is the angle, clockwise from north', () => {
    expect([[0, -5], [5, 0], [0, 5], [-5, 0]].map(([x, y]) => headingOf(x!, y!))).toEqual([0, EAST, SOUTH, WEST]);
    for (let part = 0; part < 360; part += 7) {
      const turn = part * Math.PI / 180;
      expect(Math.abs(headingBetween(headingOf(Math.round(Math.sin(turn) * 1e6), Math.round(-Math.cos(turn) * 1e6)), Math.round(part * HEADING_TURN / 360)))).toBeLessThan(30);
    }
  });
});

describe('a wind stream', () => {
  it('is full inside, fades over four tiles, and ends', () => {
    expect([0, 3.9, 6, 7, 8, 30].map(off => streamAt(bend, at(60, 50 + off))?.part ?? 0)).toEqual([1000, 1000, 500, 250, 0, 0]);
    expect(streamAt(bend, at(60, 50))).toMatchObject({ heading: EAST, stream: { id: 'bend' } });
    expect(streamAt(bend, at(11, 50))).toBeNull();
  });
  it('turns through a bend without a jump', () => {
    let last = streamAt(bend, at(80, 53))!.heading;
    expect(last).toBe(EAST);
    for (let step = 1; step <= 400; step += 1) {
      const turn = step / 400, { heading } = streamAt(bend, step <= 200 ? at(80 + turn * 34, 53) : at(97, 53 + (turn - .5) * 40))!;
      if (step !== 201) expect(Math.abs(headingBetween(last, heading))).toBeLessThan(HEADING_TURN / 100);
      last = heading;
    }
    expect(last).toBe(SOUTH);
  });
  it('takes the place of the wind of the day, little by little', () => {
    const seen = [9, 7.9, 7, 6, 5, 3].map(off => windAt({ ...windy, wind: SOUTH }, at(60, 50 + off)).wind);
    expect(seen[0]).toBe(SOUTH);
    expect(seen.at(-1)).toBe(EAST);
    expect([...seen].sort((a, b) => b - a)).toEqual(seen);
    expect(windAt(calm, at(60, 50))).toEqual({ wind: WEST, stream: null });
  });
  it('gives up to 30 per cent, only as far as the ship goes with it, and nothing to an engine', () => {
    const stream = streamAt(bend, at(60, 50))!, gain = (heading: number, of = sloop) => sailingPermille(of, heading, { ...calm, wind: EAST }, stream) / sailingPermille(of, heading, { ...calm, wind: EAST });
    expect(STREAM_GAIN).toBe(300);
    expect(gain(EAST)).toBeCloseTo(1.3, 2);
    expect(gain(EAST + HEADING_TURN / 6)).toBeCloseTo(1.15, 2);
    expect([SOUTH, WEST, 0].map(heading => gain(heading))).toEqual([1, 1, 1]);
    const steam: ShipData = { hull: { length: 120, beam: 40 }, speed: 150, neutral: 0, throttle: [{ id: 'stop', permille: 0 }, { id: 'full', permille: 1000 }], speedUpSeconds: 5, slowDownSeconds: 4, steering: 4640, steeringSpeed: .3, rudderSeconds: .5, pole: { speed: 15, turn: 12 } };
    expect(gain(EAST, buildShip(steam))).toBe(1);
  });
  it('carries a ship further against the wind of the day, and a step done again comes out the same', () => {
    const start = orderThrottle(startSailing(sloop, { ...at(30, 50), heading: EAST }), sloop, sloop.throttle.length - 1), sail = (weather: SailingWeather) => { const way = [start]; for (let step = 0; step < 600; step += 1) way.push(stepSailing(way.at(-1)!, sloop, sea, weather)); return way; };
    const without = sail(calm), within = sail(windy);
    expect(within[240]!.speed / without[240]!.speed).toBeCloseTo(1.05 * 1.3 / .6, 1);
    expect(within.at(-1)!.x).toBeGreaterThan(without.at(-1)!.x);
    let again = within[250]!;
    for (let step = 250; step < 600; step += 1) again = stepSailing(again, sloop, sea, windy);
    expect(again).toEqual(within.at(-1));
    expect(Object.values(again).every(value => typeof value !== 'number' || Number.isInteger(value))).toBe(true);
  });
  it('refuses a line without a way and a stream that is all edge', () => {
    expect(() => buildSeaStreams([{ id: 'dot', name: '', halfWidth: 8, line: [[1, 1]] }])).toThrow('sea_stream_invalid:dot');
    expect(() => buildSeaStreams([{ id: 'same', name: '', halfWidth: 8, line: [[1, 1], [1, 1]] }])).toThrow('sea_stream_invalid:same');
    expect(() => buildSeaStreams([{ id: 'thin', name: '', halfWidth: 4, line: [[1, 1], [9, 1]] }])).toThrow('sea_stream_invalid:thin');
  });
});

describe('the streams round the home island', () => {
  it('are four, and never touch, so the wind cannot flip between two of them', () => {
    expect(LIVE_ISLAND_STREAMS.map(({ id }) => id)).toEqual(['harbour_road', 'north_road', 'cinder_road', 'homeward_road']);
    for (let y = 180; y < 530; y += 2) for (let x = 200; x < 640; x += 2) expect(LIVE_ISLAND_STREAMS.filter(stream => streamAt([stream], at(x, y)) !== null).length).toBeLessThan(2);
  });
  it('blow out to the north and east, and home again', () => {
    const heading = (x: number, y: number) => liveIslandStreams(at(x, y))!.heading;
    expect(Math.abs(headingBetween(heading(240, 440), 0))).toBeLessThan(HEADING_TURN / 32);
    expect(Math.abs(headingBetween(heading(535, 244), EAST))).toBeLessThan(HEADING_TURN / 16);
    expect(Math.abs(headingBetween(heading(380, 229), WEST))).toBeLessThan(HEADING_TURN / 32);
    expect(liveIslandStreams(at(221, 404))).toBeNull();
  });
});
