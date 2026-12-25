import { describe, expect, it } from 'vitest';
import { HEADING_TURN, SHIP_DATA, buildShip, headingBetween, headingOf, mostSail, orderThrottle, sailingPermille, sailingShip, startSailing, stepSailing, windAt, type SailingWeather, type ShipData } from './sailing.js';
import seas from '../../assets/content/seas.json' with { type: 'json' };
import { parseContentDefinition } from './content/definitions.js';
import type { SeaContentDefinition } from './content/sea-definition.js';
import { buildSea, buildSeaStreams, sailingWeather, seaOf, streamAt } from './sea-streams.js';
import { TILE_SIZE_FIXED, type CollisionMap } from './state.js';

const EAST = HEADING_TURN / 4, SOUTH = HEADING_TURN / 2, WEST = EAST * 3, sloop = sailingShip('orchard_sloop')!;
const at = (x: number, y: number) => ({ x: Math.round(x * TILE_SIZE_FIXED), y: Math.round(y * TILE_SIZE_FIXED) });
/** East along row 50, then south along column 100. */
const bend = buildSeaStreams([{ id: 'bend', name: 'Bend', open: true, gain: 300, halfWidth: 8, line: [[20, 50], [100, 50], [100, 120]] }]);
const sea: CollisionMap = { width: 200, height: 200, blocked: new Uint8Array(40_000) };
const storm: ShipData = SHIP_DATA.orchard_sloop!;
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
    expect(gain(EAST)).toBeCloseTo(1.3, 2);
    expect(gain(EAST + HEADING_TURN / 6)).toBeCloseTo(1.15, 2);
    expect([SOUTH, WEST, 0].map(heading => gain(heading))).toEqual([1, 1, 1]);
    const steam: ShipData = { hull: { length: 120, beam: 40 }, hold: 60, speed: 150, neutral: 0, throttle: [{ id: 'stop', permille: 0 }, { id: 'full', permille: 1000 }], speedUpSeconds: 5, slowDownSeconds: 4, steering: 4640, steeringSpeed: .3, rudderSeconds: .5, pole: { speed: 15, turn: 12 } };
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
    const some = { name: '', open: true, gain: 300, halfWidth: 8 };
    expect(() => buildSeaStreams([{ ...some, id: 'dot', line: [[1, 1]] }])).toThrow('sea_line_invalid:dot');
    expect(() => buildSeaStreams([{ ...some, id: 'same', line: [[1, 1], [1, 1]] }])).toThrow('sea_line_invalid:same');
    expect(() => buildSeaStreams([{ ...some, id: 'thin', halfWidth: 4, line: [[1, 1], [9, 1]] }])).toThrow('sea_stream_invalid:thin');
  });
});

describe('a sea', () => {
  const row = parseContentDefinition('sea', seas[0]) as SeaContentDefinition;
  const swell = { id: 'high', name: 'High', open: true, halfWidth: 20, fade: 10, fair: 400, foul: 1_000, line: [[0, 50], [200, 50]] as const };
  const rough = buildSea({ name: 'Test', streams: [], swells: [swell] });
  it('carries nobody in a stream that is still closed, and opens it by data alone', () => {
    const closed = { ...row, streams: row.streams.map(stream => ({ ...stream, open: false })) }, at240 = at(240, 440);
    expect(buildSea(closed).streamAt(at240)).toBeNull();
    expect(buildSea({ ...closed, streams: closed.streams.map(stream => ({ ...stream, open: stream.id === 'harbour_road' })) }).streamAt(at240)).toMatchObject({ gain: 300, part: 1000 });
  });
  it('is found by its space, once for each set of content', () => {
    const content = { seas: new Map([[row.id, row]]), spaces: new Map([['space:island', { spaceId: 0 }]]) };
    expect(seaOf(content, 0)!.name).toBe('Home Waters');
    expect(seaOf(content, 0)).toBe(seaOf(content, 0));
    expect(seaOf(content, 7)).toBeNull();
    expect(seaOf({ spaces: content.spaces }, 0)).toBeNull();
  });
  it('has waves that grow towards the middle, and higher ones in foul weather', () => {
    expect([50, 60, 65, 70, 90].map(y => rough.swellAt(at(100, y), true))).toEqual([1000, 1000, 500, 0, 0]);
    expect([50, 65].map(y => rough.swellAt(at(100, y), false))).toEqual([400, 200]);
  });
  it('slows a ship in high waves, and takes in the sail it cannot carry there', () => {
    const start = orderThrottle(startSailing(sloop, { ...at(30, 50), heading: EAST }), sloop, 2), run = (swellHere: number, throttle = 2) => {
      let state = { ...start, throttle };
      for (let step = 0; step < 300; step += 1) state = stepSailing(state, sloop, sea, { ...calm, wind: EAST, swell: () => swellHere });
      return state;
    };
    expect(run(0).throttle).toBe(2);
    expect(run(500).speed / run(0).speed).toBeCloseTo(.9, 2);
    expect([699, 700, 1000].map(swellHere => run(swellHere).throttle)).toEqual([2, 1, 1]);
    expect(run(1000).speed / run(0, 1).speed).toBeCloseTo(.8, 2);
    expect(mostSail(buildShip({ ...storm, waves: { slow: 50, sail: 2 } }), 1_000)).toBe(2);
  });
  it('asks the calendar for wind and rain, the same for the world and the prediction', () => {
    const skills = { legs: 1, trim: 2 }, dry = sailingWeather(rough, 'clear', 'e', 0n, skills), wet = sailingWeather(rough, 'rain', 'e', 0n, skills);
    expect([dry, wet].map(({ swell: ask }) => ask!(at(100, 50)))).toEqual([400, 1000]);
    expect(dry).toMatchObject({ wind: EAST, legs: 1, trim: 2 });
    expect(dry.streams).toBeUndefined();
    expect(sailingWeather(null, 'rain', 'n', 0n, skills)).toEqual({ wind: 0, legs: 1, trim: 2 });
  });
  it('says what is wrong with a row', () => {
    const read = (some: object) => () => parseContentDefinition('sea', { ...row, ...some });
    expect(read({})).not.toThrow();
    expect(read({ streams: [row.streams[0], row.streams[0]] })).toThrow('is there twice');
    expect(read({ streams: [{ ...row.streams[0], halfWidth: 4 }] })).toThrow('halfWidth');
    expect(read({ streams: [{ ...row.streams[0], line: [[1, 1], [1, 1]] }] })).toThrow('is the same as the point before');
    expect(read({ swells: [{ ...swell, foul: 1_001 }] })).toThrow('foul');
    expect(read({ colour: 'blue' })).toThrow('unknown field');
  });
});

describe('the streams round the home island', () => {
  const live = buildSea(seas[0] as unknown as SeaContentDefinition), every = buildSeaStreams((seas[0] as unknown as SeaContentDefinition).streams);
  it('are four, and never touch, so the wind cannot flip between two of them', () => {
    expect(live.streams.map(({ id }) => id)).toEqual(['harbour_road', 'north_road', 'cinder_road', 'homeward_road']);
    for (let y = -80; y < 530; y += 2) for (let x = 200; x < 640; x += 2) expect(every.filter(stream => streamAt([stream], at(x, y)) !== null).length).toBeLessThan(2);
  });
  it('blow out to the north and east, and home again', () => {
    const heading = (x: number, y: number) => live.streamAt(at(x, y))!.heading;
    expect(Math.abs(headingBetween(heading(240, 440), 0))).toBeLessThan(HEADING_TURN / 32);
    expect(Math.abs(headingBetween(heading(535, 244), EAST))).toBeLessThan(HEADING_TURN / 16);
    expect(Math.abs(headingBetween(heading(380, 229), WEST))).toBeLessThan(HEADING_TURN / 32);
    expect(live.streamAt(at(221, 404))).toBeNull();
  });
});
