import type { SeaSight } from '@orchard/engine/sea-life';
import { describe, expect, it } from 'vitest';
import { SeaVoices } from './sea-sounds.js';

const sight = (asset: string, frame = 0, group = 'red', x = 10): SeaSight => ({ asset, group, frame, x, y: 5, up: 0, alpha: 1 });
const none = { low: [], high: [], standing: [] };
const heard = (voices: SeaVoices, seconds: number, sea: Partial<typeof none> | Record<string, readonly SeaSight[]>, ferries: Parameters<SeaVoices['hear']>[2] = []) => voices.hear(seconds, { ...none, ...sea }, ferries).map(({ event }) => event.recording);

describe('voices of the sea', () => {
  it('rings a buoy now and then, not on every frame and not as it comes into sight', () => {
    const voices = new SeaVoices(() => .5), standing = [sight('sea_buoy')]; let strokes = 0;
    expect(heard(voices, 0, { standing })).toEqual([]);
    for (let at = 1; at <= 70 * 60; at += 1) strokes += heard(voices, at / 60, { standing }).length;
    expect(strokes).toBe(10);
  });
  it('tells the two sides of a channel apart by ear', () => {
    const pitch = (group: string) => { const voices = new SeaVoices(); voices.hear(0, { ...none, standing: [sight('sea_buoy', 0, group)] }, []); return voices.hear(8, { ...none, standing: [sight('sea_buoy', 0, group)] }, [])[0]!.event.pitch!; };
    expect(pitch('red')).toBeLessThan(pitch('green'));
  });
  it('splashes once as a dolphin leaves the water and once as it falls back, also when frames are skipped', () => {
    const voices = new SeaVoices(), sounds = [0, 0, 2, 3, 5, 8, 10, 12, 12, 13].map(frame => heard(voices, 0, { low: [sight('sea_dolphin', frame)] }).length);
    expect(sounds).toEqual([0, 0, 1, 0, 0, 0, 0, 1, 0, 0]); expect(heard(new SeaVoices(), 0, { low: [sight('sea_dolphin', 7)] })).toEqual([]);
  });
  it('lets one gull cry at a time, seconds apart', () => {
    const voices = new SeaVoices(() => .5), high = [sight('sea_gull'), sight('sea_gull', 0, 'fly_n', 20)]; let cries = 0;
    for (let at = 0; at < 60 * 60; at += 1) cries += heard(voices, at / 60, { high }).length;
    expect(cries).toBeGreaterThan(6); expect(cries).toBeLessThan(13);
  });
  it('rings the ferry out of the quay and in again, and is still for one that is already under way', () => {
    const voices = new SeaVoices(), ferry = (lying: boolean) => [{ id: 'packet', x: 1, y: 1, lying }];
    expect(heard(voices, 0, {}, ferry(true))).toEqual([]); expect(heard(voices, 1, {}, ferry(false))).toEqual(['bell', 'bell']); expect(heard(voices, 2, {}, ferry(false))).toEqual([]); expect(heard(voices, 3, {}, ferry(true))).toEqual(['bell', 'bell']);
  });
});
