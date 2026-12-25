import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './bootstrap-registry.js';
import { parseZoneDefinition } from './definitions.js';
import { buildContentRegistry } from './registry.js';
import { validateContentDefinitions } from './validate.js';
import { zoneAt, type ZoneContentDefinition } from './zone-definition.js';

const low = { id: 'zone:test_low', kind: 'zone', schemaVersion: 1, name: 'The low land', space: 'space:island', levels: [10, 14], biome: 'moor',
  areas: [[[10, 20], [30, 20], [30, 40], [20, 30], [10, 40]]] };
/** Shares the slanted border of the low land, corner for corner. */
const high = { ...low, id: 'zone:test_high', name: 'The high land', levels: [15, 20], biome: 'snow', areas: [[[10, 40], [20, 30], [30, 40], [30, 50], [10, 50]]] };
const isle = { ...low, id: 'zone:test_isle', name: 'The isle', levels: [3, 3], areas: [[[100, 100], [110, 100], [110, 110], [100, 110]], [[103, 103], [107, 103], [107, 107], [103, 107]], [[120, 100], [122, 100], [122, 101], [120, 101]]] };
const asked = (...zones: object[]) => {
  const parsed = zones.map((zone) => parseZoneDefinition(zone));
  return { zones: new Map(parsed.map((zone) => [zone.id, zone])), spaces: new Map([['space:island', { spaceId: 0 }]]) };
};
const errors = (...zones: object[]) => validateContentDefinitions([...bootstrapContentDefinitions(), ...zones.map((zone) => parseZoneDefinition(zone))], { authoredIds: 'all' })
  .errors.map(({ code, path, message }) => [code, path, message]);

/** The plain rule, tile by tile: the middle of the tile lies inside. */
function inside(zone: ZoneContentDefinition, tileX: number, tileY: number): boolean {
  const x = tileX + 0.5, y = tileY + 0.5; let result = false;
  for (const area of zone.areas) area.forEach(([bx, by], index) => {
    const [ax, ay] = area[(index + area.length - 1) % area.length]!;
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) result = !result;
  });
  return result;
}

describe('zones', () => {
  it('are read as they are written, and refuse what they do not know', () => {
    expect(parseZoneDefinition(low)).toEqual(low);
    expect(() => parseZoneDefinition({ ...low, danger: 3 })).toThrow('unknown field');
    expect(() => parseZoneDefinition({ ...low, levels: [14, 10] })).toThrow('the lowest level comes first');
    expect(() => parseZoneDefinition({ ...low, levels: [0, 10] })).toThrow('whole number from 1');
    expect(() => parseZoneDefinition({ ...low, levels: [1, 101] })).toThrow('to 100');
    expect(() => parseZoneDefinition({ ...low, biome: 'High Moor' })).toThrow('expected a slug');
    expect(() => parseZoneDefinition({ ...low, areas: [[[1, 1], [2, 2]]] })).toThrow('expected 3 to');
    expect(() => parseZoneDefinition({ ...low, areas: [] })).toThrow('expected 1 to');
    expect(() => parseZoneDefinition({ ...low, areas: [[[1, 1], [2, 2.5], [1, 3]]] })).toThrow('whole number');
  });

  it('answer for every tile as the plain rule does, with holes and more than one piece', () => {
    const content = asked(low, high, isle), all = [...content.zones.values()];
    for (let y = 15; y < 115; y++) for (let x = 5; x < 125; x++) {
      const wanted = all.filter((zone) => inside(zone, x, y)).map(({ id }) => id);
      expect(wanted.length, `${x},${y}`).toBeLessThan(2);
      expect(zoneAt(content, 0, x, y)?.id, `${x},${y}`).toBe(wanted[0]);
    }
    expect(zoneAt(content, 0, 105, 105)).toBeNull();
    expect(zoneAt(content, 0, 121.9, 100.2)?.id).toBe('zone:test_isle');
  });

  it('leave no gap and share no tile along a slanted border', () => {
    const content = asked(low, high);
    for (let y = 20; y < 50; y++) for (let x = 10; x < 30; x++) expect(zoneAt(content, 0, x, y), `${x},${y}`).not.toBeNull();
    expect(errors(low, high)).toEqual([]);
  });

  it('have nothing to say outside, in another space, or where there is no number', () => {
    const content = asked(low);
    expect([zoneAt(content, 0, 9, 25), zoneAt(content, 0, 30, 25), zoneAt(content, 0, 15, -1), zoneAt(content, 7, 15, 25), zoneAt(content, 0, NaN, 25), zoneAt(content, 0, 15, Infinity)]).toEqual([null, null, null, null, null, null]);
    expect(zoneAt(asked(), 0, 15, 25)).toBeNull();
  });

  it('must lie in a space that is there, hold a tile, and keep off each other', () => {
    expect(errors({ ...low, space: 'space:moon' })).toEqual([['unresolved_reference', 'space', 'space reference does not resolve: space:moon']]);
    expect(errors({ ...low, areas: [[[830, 10], [833, 10], [833, 20]]] })).toEqual([['invalid_zone_definition', 'areas[0]', 'lies outside its space']]);
    expect(errors({ ...low, areas: [[[5, 5], [9, 5], [7, 5]]] })).toEqual([['invalid_zone_definition', 'areas', 'holds no tile']]);
    expect(errors(low, { ...high, areas: [[[29, 30], [40, 30], [40, 50], [29, 50]]] })).toEqual([['invalid_zone_definition', 'areas', 'shares tile 29,30 with zone:test_low']]);
  });

  it('come out of the registry of the game, where today there are none', () => {
    expect(bootstrapContentRegistry().zones.size).toBe(0);
    const { registry } = buildContentRegistry([...bootstrapContentDefinitions(), parseZoneDefinition(low)].map((entry) => ({ id: entry.id, kind: entry.kind, json: JSON.stringify(entry) })));
    expect(zoneAt(registry, 0, 12, 22)?.levels).toEqual([10, 14]);
  });
});
