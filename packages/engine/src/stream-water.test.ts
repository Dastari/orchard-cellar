import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it, vi } from 'vitest';
import { HEADING_TURN, headingBetween } from '@orchard/sim/sailing';
import { buildSeaStreams, streamAt } from '@orchard/sim/sea-streams';
import { StreamWater, chopPicture, streakPicture, streamMark, type StreamMark } from './stream-water.js';

const roads = buildSeaStreams([{ id: 'east', name: 'East', open: true, halfWidth: 8, gain: 300, line: [[0, 20], [200, 20]] }]);
const at = (x: number, y: number) => streamAt(roads, { x: Math.round(x * 256), y: Math.round(y * 256) }), NORTH = 0;
const marks = (kind: StreamMark['kind']): StreamMark[] => Array.from({ length: 3_600 }, (_, n) => streamMark(kind, n % 60 + 10, Math.floor(n / 60), at, NORTH)).filter(mark => mark !== null);
const off = (mark: StreamMark, heading: number): number => Math.abs(headingBetween(Math.round(mark.turn / 48 * HEADING_TURN), heading));

describe('how a stream looks', () => {
  it('has streaks that all run with it, only inside', () => {
    const streaks = marks('streak');
    expect(streaks.length).toBeGreaterThan(100);
    for (const streak of streaks) { expect(off(streak, HEADING_TURN / 4)).toBeLessThan(HEADING_TURN / 24); expect(Math.abs(streak.y / 16 - 20)).toBeLessThan(8); }
  });
  it('has short waves only at its edge, from the stream and from the wind of the day', () => {
    const chops = marks('chop');
    for (const chop of chops) expect(Math.abs(chop.y / 16 - 20)).toBeGreaterThan(5);
    const day = chops.filter(chop => off(chop, NORTH) < HEADING_TURN / 24).length, stream = chops.filter(chop => off(chop, HEADING_TURN / 4) < HEADING_TURN / 24).length;
    expect(Math.min(day, stream)).toBeGreaterThan(20);
    expect(day + stream).toBe(chops.length);
  });
  it('swells and fades, and is the same every time', () => {
    const strength = (pose: number): number => Math.max(...streakPicture(12, 1, pose).data.filter((_, n) => n % 4 === 3));
    expect(strength(2)).toBeGreaterThan(strength(0));
    expect(chopPicture(3, true, 2).data).toEqual(chopPicture(3, true, 2).data);
  });
  it('draws nothing where no stream is near, and everything after a few frames where one is', () => {
    const water = new StreamWater(() => createCanvas(1, 1) as unknown as HTMLCanvasElement), context = createCanvas(320, 180).getContext('2d') as unknown as CanvasRenderingContext2D, ask = vi.fn(at);
    expect(water.draw(context, roads, ask, NORTH, 0, 1_000, 1, 320, 180, 0)).toBe(0);
    expect(ask).not.toHaveBeenCalled();
    const frame = () => water.draw(context, roads, ask, NORTH, 100, 230, 1, 320, 180, 0, true), first = frame(), asked = ask.mock.calls.length;
    for (let n = 0; n < 60; n += 1) frame();
    expect(frame()).toBeGreaterThan(first);
    // A place is asked about once.
    expect(ask.mock.calls.length).toBe(asked);
  });
});
