import type { ZoneContentDefinition } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { joinArrivals, ZoneWalk, zoneIsDangerous, zoneLevelsText } from './zone-walk.js';

const zone = (id: string, levels: readonly [number, number]) => ({ id: `zone:${id}`, name: id, levels }) as unknown as ZoneContentDefinition;
const south = zone('south', [8, 14]), north = zone('north', [36, 42]);
const at = (_x: number, y: number) => y < 0 ? null : y < 50 ? north : south;

describe('entering a zone', () => {
  const walk = () => { const own = new ZoneWalk(); return (y: number, now = 0, level = 8) => own.step(at, 10, y, now, ({ levels }) => zoneIsDangerous({ far: 10 }, levels, level)); };
  it('says its name and levels, with a sign when they are far above', () => {
    const step = walk();
    expect(step(55)).toMatchObject({ title: 'south', below: 'Levels 8 to 14', danger: false });
    expect(step(49, 100)).toMatchObject({ title: 'south' });
    expect(step(46, 200)).toMatchObject({ title: 'north', below: 'Levels 36 to 42', danger: true, at: 200 });
  });
  it('keeps quiet along a border and for a minute after it has spoken', () => {
    const step = walk(); step(55);
    for (let turn = 0; turn < 4; turn++) { expect(step(49, turn)).toMatchObject({ title: 'south' }); expect(step(51, turn)).toMatchObject({ title: 'south', at: 0 }); }
    expect(step(40, 1_000)).toMatchObject({ title: 'north', at: 1_000 });
    expect(step(60, 2_000)).toMatchObject({ at: 1_000 }); expect(step(40, 3_000)).toMatchObject({ at: 1_000 });
    step(60, 90_000); expect(step(40, 91_000)).toMatchObject({ title: 'north', at: 91_000 });
  });
  it('is no sign of danger where somebody belongs, and one level reads as one', () => {
    expect(zoneIsDangerous({ far: 10 }, [36, 42], 27)).toBe(false); expect(zoneIsDangerous({ far: 10 }, [36, 42], 26)).toBe(true);
    expect(zoneLevelsText([12, 12])).toBe('Level 12');
  });
  it('is one word with the name of the land when both are entered together', () => {
    const zoned = { id: 'z', title: 'north', below: 'Levels 36 to 42', danger: true, at: 1_000 }, land = { id: 'l', title: 'The Pass', at: 900 };
    expect(joinArrivals(land, zoned)).toMatchObject({ title: 'The Pass', above: 'north', below: 'Levels 36 to 42', danger: true });
    expect(joinArrivals({ ...land, at: 9_000 }, zoned)).toMatchObject({ title: 'The Pass', at: 9_000 });
    expect(joinArrivals(null, zoned)).toBe(zoned); expect(joinArrivals(land, null)).toBe(land);
  });
});
