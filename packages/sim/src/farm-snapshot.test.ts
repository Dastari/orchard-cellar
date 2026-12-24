import { describe, expect, it } from 'vitest';
import { decodeFarmSnapshot, encodeFarmSnapshot, farmSnapshotThing, FARM_SNAPSHOT_MAX_LENGTH } from './farm-snapshot.js';

describe('farm layout text', () => {
  it('keeps kinds and tiles, and the same farm always gives the same text', () => {
    const things = [{ look: 'object:barn', x: 5, y: 8 }, { look: 'crop:tomato/3', x: 9, y: 20 }, { look: 'crop:tomato/3', x: 9, y: 21 }, { look: 'soil', x: 31, y: 0 }];
    const text = encodeFarmSnapshot(things);
    expect(text).toBe('crop:tomato/3 9k9l;object:barn 58;soil v0');
    expect(encodeFarmSnapshot([...things, things[0]!].reverse())).toBe(text);
    expect(decodeFarmSnapshot(text)).toEqual(expect.arrayContaining(things));
    expect(decodeFarmSnapshot(text)).toHaveLength(things.length);
  });
  it('leaves out what stands in the woods around the land', () => {
    expect(farmSnapshotThing('soil', 48, 79)).toEqual({ look: 'soil', x: 0, y: 31 });
    for (const [x, y] of [[47, 60], [80, 60], [60, 47], [60, 80]] as const) expect(farmSnapshotThing('soil', x, y)).toBeNull();
    expect(farmSnapshotThing('Not a look;x', 50, 50)).toBeNull();
  });
  it('reads past what it does not understand', () => {
    expect(decodeFarmSnapshot('')).toEqual([]);
    expect(decodeFarmSnapshot('soil;object:barn 5!58;<b> 11;new:thing/9 0a')).toEqual([{ look: 'object:barn', x: 5, y: 8 }, { look: 'new:thing/9', x: 0, y: 10 }]);
  });
  it('stays small on the fullest farm: a different crop in every stage on every tile', () => {
    const things = Array.from({ length: 1024 }, (_, i) => ({ x: i % 32, y: i >> 5 }));
    const text = encodeFarmSnapshot(things.flatMap((at, i) => [{ look: 'soil', ...at }, { look: `crop:kind_${i % 40}/${i % 4}`, ...at }]));
    expect(text.length).toBeLessThan(5_000);
    expect(encodeFarmSnapshot(things.map((at, i) => ({ look: `object:${'long_name_'.repeat(6)}${i}`, ...at }))).length).toBeLessThanOrEqual(FARM_SNAPSHOT_MAX_LENGTH);
  });
  it('reaches over the forty tiles of a farm on the land of the island', () => {
    const corner = farmSnapshotThing('object:barn', 119, 80, true)!;
    expect([corner.x, corner.y]).toEqual([39, 0]);
    expect(farmSnapshotThing('object:barn', 120, 80, true)).toBeNull();
    expect(farmSnapshotThing('object:barn', 80, 48)).toBeNull();
    expect(decodeFarmSnapshot(encodeFarmSnapshot([corner]))).toEqual([corner]);
  });
});
