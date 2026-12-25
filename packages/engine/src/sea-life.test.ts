import { describe, expect, it } from 'vitest';
import { seaLife, type SeaConditions } from './sea-life.js';

const view = { left: 100, top: 100, right: 220, bottom: 190 }, day: SeaConditions = { season: 'summer', hour: 11, foul: false, deep: () => true, fish: [] };
const seen = (here: SeaConditions, seconds = Array.from({ length: 120 }, (_, at) => at * 2)) => seconds.flatMap(second => { const { low, high } = seaLife(view, second, here); return [...low, ...high].map(({ asset }) => asset); });
describe('life on the open sea', () => {
  it('is the same for everybody at the same second', () => { expect(seaLife(view, 1_234.5, day)).toEqual(seaLife(view, 1_234.5, day)); });
  it('shows whales, dolphins and flying fish by day, jellyfish and their glow only by night', () => {
    expect(new Set(seen(day))).toEqual(new Set(['sea_whale', 'sea_dolphin', 'sea_flying_fish'])); expect(seaLife(view, 50, day).glows).toEqual([]);
    const night = { ...day, hour: 23 }; expect(new Set(seen(night))).toEqual(new Set(['sea_whale', 'sea_jellyfish'])); expect(seaLife(view, 50, night).glows.length).toBeGreaterThan(0);
  });
  it('keeps the small ones below in rain and storm, and flying fish away in winter', () => {
    expect(new Set(seen({ ...day, foul: true }))).toEqual(new Set(['sea_whale'])); expect(seen({ ...day, season: 'winter' })).not.toContain('sea_flying_fish');
  });
  it('has nothing where the water is not deep', () => { expect(seen({ ...day, deep: () => false })).toEqual([]); });
  it('draws gulls over fish, by day and in fair weather', () => {
    const fish = [{ x: 160, y: 140, radius: 10 }], gulls = (here: Partial<SeaConditions>) => seaLife(view, 40, { ...day, fish, ...here }).high;
    expect(gulls({}).length).toBeGreaterThan(5); for (const { x, y, up } of gulls({})) { expect(Math.hypot(x - 160, y - 140)).toBeLessThan(13); expect(up).toBeGreaterThan(0); }
    expect([gulls({ hour: 23 }), gulls({ foul: true }), gulls({ fish: [] })]).toEqual([[], [], []]);
  });
});
