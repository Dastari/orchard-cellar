import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { compare, groups, random, reel, scenes } from './sound-review/reels.mjs';

describe('offline sound comparison', () => {
  it('covers thirty cuts in twelve numbers, separate from live names', () => {
    const clips = [...groups.flatMap(group => group[2]), ...scenes.map(scene => scene[4])];
    expect(new Set(clips).size).toBe(30);
    expect(groups.length + scenes.length).toBe(12);
    const manifest = JSON.parse(readFileSync(new URL('../packages/assets/sfx/recordings/rights.json', import.meta.url), 'utf8'));
    for (const name of clips) expect(manifest.some((entry: { file: string }) => entry.file === name + '_1.mp3')).toBe(false);
  });

  it('changes only the selected family without shifting the performance', () => {
    for (const group of groups) {
      const job = reel(group);
      const selected = group[2][0];
      const [a, b] = compare(job, group[2], selected);
      expect(a.events).toEqual(job.events);
      expect(a.seconds).toBe(b.seconds);
      for (const [index, [time, event]] of a.events.entries()) {
        expect(time).toBeLessThan(job.seconds);
        expect(b.events[index]).toEqual([time, { ...event, recording: event.recording === selected ? 'new_' + selected : event.recording }]);
      }
    }
  });

  it('repeats the same variations and preserves controls when a take is missing', () => {
    expect(Array.from({ length: 20 }, random(33))).toEqual(Array.from({ length: 20 }, random(33)));
    const [a, b] = compare(reel(groups[2]), []);
    expect(a.events).toEqual(b.events);
  });
});

it('applies measured trim only to the featured ambience and keeps all other events fixed', () => {
  const job = { name: 'cave', seconds: 40, events: [
    [1.5, { action: 'detail', recording: 'stream', x: -3, cave: true }],
    [4.5, { action: 'step', recording: 'slab', gain: .72 }],
  ] };
  const [a, b] = compare(job, ['stream', 'slab'], 'stream');
  expect(a.events).toEqual(job.events);
  expect(b.events[0][1]).toMatchObject({ recording: 'new_stream', x: -3, cave: true });
  expect(b.events[0][1].gain).toBeCloseTo(10 ** (4.85 / 20));
  expect(b.events[1]).toEqual(a.events[1]);
});
