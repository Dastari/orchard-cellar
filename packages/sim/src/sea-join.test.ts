import { describe, expect, it } from 'vitest';
import type { ContentRegistry } from './content/registry.js';
import { parseSpaceContentDefinition } from './content/world-definition.js';
import { seaAhead, seaCrossing, seaShift } from './sea-join.js';

const space = (spaceId: number, sizeTiles: number, more: object = {}) => parseSpaceContentDefinition({ id: `space:s${spaceId}`, kind: 'space', schemaVersion: 1, spaceId,
  name: 'Sea', sizeTiles, generator: spaceId === 0 ? 'island' : 'land', environment: 'outdoor', ambient: 'clock', weather: true, audioBed: 'estate', ...more });
const spaces = [space(0, 832), space(1, 896, { seaJoin: [0, 'south', 736, -64, -704] })];
const registry = { spaces: new Map(spaces.map((row) => [row.id, row])) } as unknown as ContentRegistry;
const at = (spaceId: number, tileX: number, tileY: number) => ({ spaceId, x: tileX * 256, y: tileY * 256 });

describe('sailing between a land and the island', () => {
  it('goes on at the same water of the other side, and back', () => {
    expect(seaCrossing(registry, at(1, 400, 738))).toEqual(at(0, 336, 34));
    expect(seaCrossing(registry, at(0, 336, 30))).toEqual(at(1, 400, 734));
  });
  it('leaves whoever tacks along the line where they are', () => {
    for (const row of [735, 736, 737.9]) expect(seaCrossing(registry, at(1, 400, row))).toBeNull();
    for (const row of [30.1, 32, 33]) expect(seaCrossing(registry, at(0, 336, row))).toBeNull();
  });
  it('never puts anybody outside the other side, nor moves them in another space', () => {
    expect(seaCrossing(registry, at(1, 20, 740))).toBeNull();
    expect(seaCrossing(registry, at(7, 400, 740))).toBeNull();
  });
  it('knows which two spaces share a sea, and how far a tile moves', () => {
    expect([seaShift(registry, 1, 0), seaShift(registry, 0, 1), seaShift(registry, 0, 7)]).toEqual([{ x: -64 * 256, y: -704 * 256 }, { x: 64 * 256, y: 704 * 256 }, null]);
    const there = seaCrossing(registry, at(1, 400, 738))!, shift = seaShift(registry, 1, 0)!;
    expect([400 * 256 + shift.x, 738 * 256 + shift.y]).toEqual([there.x, there.y]);
  });
  it('names the water beyond the line to whoever comes near it, from both sides', () => {
    expect(seaAhead(registry, at(1, 400, 700), 40)).toEqual({ spaceId: 0, tileX: 336, tileY: 32 });
    expect(seaAhead(registry, at(0, 336, 70), 40)).toEqual({ spaceId: 1, tileX: 400, tileY: 736 });
    expect([seaAhead(registry, at(1, 400, 690), 40), seaAhead(registry, at(0, 336, 80), 40), seaAhead(registry, at(7, 400, 736), 40)]).toEqual([null, null, null]);
  });
  it('refuses a join that names no edge', () => {
    expect(() => space(2, 128, { seaJoin: [0, 'up', 10, 0, 0] })).toThrow();
  });
});
