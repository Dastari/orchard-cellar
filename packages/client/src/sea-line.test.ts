import { describe, expect, it } from 'vitest';
import type { ContentRegistry } from '@orchard/sim/content/registry';
import { parseSpaceContentDefinition } from '@orchard/sim/content/world-definition';
import { SeaLine } from './sea-line.js';

const space = (spaceId: number, sizeTiles: number, more: object = {}) => parseSpaceContentDefinition({ id: `space:s${spaceId}`, kind: 'space', schemaVersion: 1, spaceId,
  name: 'Sea', sizeTiles, generator: spaceId === 0 ? 'island' : 'land', environment: 'outdoor', ambient: 'clock', weather: true, audioBed: 'estate', ...more });
const spaces = [space(0, 832), space(1, 896, { seaJoin: [0, 'south', 736, -64, -704] }), space(2, 64)];
const registry = { spaces: new Map(spaces.map((row) => [row.id, row])) } as unknown as ContentRegistry;
const at = (spaceId: number, tileX: number, tileY: number) => ({ spaceId, x: tileX * 256, y: tileY * 256 });

describe('the line between two seas, for the one who sails over it', () => {
  it('asks for the water beyond once for each stretch, again until it is known, and again after going away', () => {
    const asked: string[] = []; let known = false;
    const line = new SeaLine((...place) => { asked.push(place.join(',')); return known; });
    line.approach(registry, at(0, 336, 400)); expect(asked).toEqual([]);
    line.approach(registry, at(0, 336, 100)); known = true; line.approach(registry, at(0, 336, 99)); line.approach(registry, at(0, 336, 98)); line.approach(registry, at(0, 350, 98));
    expect(asked).toEqual(['1,400,736', '1,400,736']);
    line.approach(registry, at(0, 400, 90)); expect(asked.at(-1)).toBe('1,464,736');
    line.approach(registry, at(0, 400, 400)); line.approach(registry, at(0, 400, 90)); expect(asked).toHaveLength(4);
  });
  it('carries the ship over in the picture, and leaves every other journey its fade', () => {
    const there = SeaLine.carried(registry, 1, 0, at(1, 400, 737))!;
    expect(there).toEqual({ x: 336 * 256, y: 33 * 256 });
    expect([SeaLine.near(there, at(0, 336, 34)), SeaLine.near(there, at(0, 500, 300))]).toEqual([true, false]);
    expect([SeaLine.carried(registry, 0, 2, at(0, 1, 1)), SeaLine.carried(registry, 0, 0, at(0, 1, 1)), SeaLine.carried(registry, 0, 1, undefined)]).toEqual([null, null, null]);
  });
});
