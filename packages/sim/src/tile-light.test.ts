import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED } from './state.js';
import { AUTHORITY_TICKS_PER_DAY } from './time.js';
import { brightnessOf, placedLamp, radiance, skyRadiance, tileLight, type TileLamp } from './tile-light.js';

const day = BigInt(AUTHORITY_TICKS_PER_DAY);
/** The day starts at six in the morning. */
const at = (hour: number, days = 0): bigint => BigInt(days) * day + BigInt(Math.round((hour - 6 + 24) % 24 / 24 * AUTHORITY_TICKS_PER_DAY));
const spot = { x: 10 * TILE_SIZE_FIXED, y: 10 * TILE_SIZE_FIXED };
const lamp = (tiles: number, extra: Partial<TileLamp> = {}): TileLamp => ({
  x: spot.x + tiles * TILE_SIZE_FIXED, y: spot.y, reach: 6 * TILE_SIZE_FIXED, radiance: 210, byClock: false, ...extra,
});

describe('the light of a tile', () => {
  it('is full at noon and next to nothing on a night without a moon', () => {
    expect(brightnessOf(skyRadiance(at(12)))).toBeGreaterThan(.95);
    const nights = Array.from({ length: 30 }, (_, index) => brightnessOf(skyRadiance(at(0, index))));
    expect(Math.min(...nights)).toBeLessThan(.02);
    // A full moon takes about a fifth of the dark away, never more than a quarter.
    expect(Math.max(...nights)).toBeGreaterThan(.12);
    expect(Math.max(...nights)).toBeLessThan(.25);
  });

  it('is brightest by the lamp, falls off, and ends at its reach', () => {
    const night = skyRadiance(at(0));
    const light = (tiles: number) => tileLight(spot, night, [lamp(tiles)], true, () => false);
    expect(light(0)).toBeGreaterThan(.7);
    expect(light(2)).toBeLessThan(light(0));
    expect(light(4)).toBeLessThan(light(2));
    expect(light(6)).toBe(brightnessOf(night));
  });

  it('stops at a wall, and asks for walls only when the lamp matters', () => {
    const night = skyRadiance(at(0));
    let asked = 0;
    const wall = () => { asked += 1; return true; };
    expect(tileLight(spot, night, [lamp(1)], true, wall)).toBe(brightnessOf(night));
    expect(asked).toBe(1);
    tileLight(spot, skyRadiance(at(12)), [lamp(1)], true, wall);
    tileLight(spot, night, [lamp(9)], true, wall);
    tileLight(spot, night, [lamp(1, { byClock: true })], false, wall);
    expect(asked).toBe(1);
  });

  it('takes the light of a placed thing from its own state', () => {
    const definition = { id: 'object:test_lamp', kind: 'object', name: 'Test lamp', components: {
      states: { lit: { type: 'bool', default: true } },
      light: { color: [255, 217, 160], radiusTiles: 5, profile: 'steady', when: { state: 'lit', equals: true } },
    } } as never;
    const row = { tileX: 3, tileY: 4, lit: true, stateJson: '{}' };
    expect(placedLamp(definition, row)).toMatchObject({ reach: 5 * TILE_SIZE_FIXED, x: 3.5 * TILE_SIZE_FIXED, y: 5 * TILE_SIZE_FIXED });
    expect(placedLamp(definition, row)!.radiance).toBeCloseTo(radiance({ r: 255, g: 217, b: 160 }));
    expect(placedLamp(definition, { ...row, lit: false })).toBeNull();
    expect(placedLamp(undefined, row)).toBeNull();
  });
});
