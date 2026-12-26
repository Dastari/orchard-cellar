import { describe, expect, it } from 'vitest';
import { CombatRegionPolicy } from './combat-regions.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseEncounterDefinition } from './content/outdoor-encounter-definition.js';
import { parseSpaceContentDefinition } from './content/world-definition.js';
import { TILE_SIZE_FIXED } from './state.js';
import { activeHearthEncounterDefinitions } from './hearth-encounters.js';
import { HEARTH_ISLANDS } from './hearth-archipelago.js';
import { checkSpaceLandAction } from './land-rules.js';
import { isProtectedPlace } from './protected-places.js';
import { LAND_CAMP_REST_TICKS, LAND_CAMP_WAKE_TILES, knockoutPlaces, landCampDue } from './land-camps.js';

const registry = bootstrapContentRegistry(), island = [...registry.spaces.values()].find(({ spaceId }) => spaceId === 0)!;
const land = parseSpaceContentDefinition({ id: 'space:test_land', kind: 'space', schemaVersion: 1, spaceId: 7, name: 'Test land', sizeTiles: 512, generator: 'land', environment: 'outdoor', ambient: 'clock',
  weather: true, audioBed: island.audioBed, knockoutPlaces: [[40, 40], [400, 300, 12]] });
const spaces = { spaces: new Map([[land.id, land]]) };

describe('the rules of a land', () => {
  const here = { ...registry, spaces: new Map([...registry.spaces, [land.id, land]]) } as typeof registry;
  it('is open ground like the island, where one may camp, dig ore and fell trees, and no room', () => {
    for (const action of ['mine', 'fell', 'pick', 'fish', 'hang_rope'] as const) expect(checkSpaceLandAction(here, { spaceId: 7, role: 'visitor', action }), action).toEqual(checkSpaceLandAction(here, { spaceId: 0, role: 'visitor', action }));
    expect(checkSpaceLandAction(here, { spaceId: 0, role: 'visitor', action: 'place' })).toMatchObject({ allowed: false, code: 'island_placement_camp_only' });
    expect(checkSpaceLandAction(here, { spaceId: 7, role: 'visitor', action: 'place' }).allowed).toBe(true);
    expect(checkSpaceLandAction(registry, { spaceId: 7, role: 'visitor', action: 'place' }).allowed).toBe(false);
  });
  it('protects what lies around a peaceful place with a radius, and only that', () => {
    expect([[400, 300], [412, 288], [413, 300], [40, 40]].map(([x, y]) => isProtectedPlace(here, 7, x!, y!))).toEqual([true, true, false, false]);
    expect(checkSpaceLandAction(here, { spaceId: 7, isProtected: true, role: 'visitor', action: 'fight' }).allowed).toBe(false);
  });
});

describe('camps of enemies on a land', () => {
  it('lets the beaten wake at the nearest place of the land they fell on', () => {
    expect(knockoutPlaces(spaces, 7, { tileX: 380, tileY: 250 })[0]).toEqual({ tileX: 400, tileY: 300 });
    expect(knockoutPlaces(spaces, 7, { tileX: 60, tileY: 50 })[0]).toEqual({ tileX: 40, tileY: 40 });
    expect(knockoutPlaces(spaces, 8)).toEqual([]);
  });
  it('leaves the island its one arrival', () => expect(knockoutPlaces(registry, 0, { tileX: 1, tileY: 1 })).toEqual([HEARTH_ISLANDS.cinderwake.arrival]));

  const camp = { tileX: 100, tileY: 100, radiusTiles: 6, runtimeIndex: 23 }, quiet = { activated: false, phase: 'active' };
  const at = (tileX: number) => [{ x: tileX * TILE_SIZE_FIXED, y: 100 * TILE_SIZE_FIXED }];
  it('sleeps while nobody is near', () => {
    expect(landCampDue(camp, at(300), quiet, 7n)).toBe(false);
    expect(landCampDue(camp, at(100 + 6 + LAND_CAMP_WAKE_TILES), quiet, 7n)).toBe(true);
  });
  it('still finishes a fight and the way home, and looks about once in a while on a tick where camps may fill up', () => {
    expect(landCampDue(camp, [], { activated: true, phase: 'active' }, 7n)).toBe(true);
    expect(landCampDue(camp, [], { activated: false, phase: 'returning' }, 7n)).toBe(true);
    const looks = Array.from({ length: Number(LAND_CAMP_REST_TICKS) }, (_, tick) => tick).filter((tick) => landCampDue(camp, [], null, BigInt(tick)));
    expect(looks).toEqual([60]); expect(looks[0]! % 20).toBe(0);
  });

  it('knows the land of a camp, and the island without one', () => {
    const authored = [...registry.encounters.values()].find(({ retired }) => retired !== true)!;
    expect(activeHearthEncounterDefinitions(registry).every(({ spaceId }) => spaceId === 0)).toBe(true);
    const moved = parseEncounterDefinition({ ...authored, spaceId: 7 });
    expect(activeHearthEncounterDefinitions({ ...registry, encounters: new Map([[moved.id, moved]]) })[0]!.spaceId).toBe(7);
  });
  it('asks the regions of a map about the space that map belongs to', () => {
    const policy = new CombatRegionPolicy([{ id: 'all', spaceId: 7, policy: 'hostile', minX: 0, minY: 0, maxX: 511, maxY: 511 }]);
    expect(policy.spaceId).toBe(7); expect(new CombatRegionPolicy([]).spaceId).toBe(0);
    expect(policy.allowsHostileDamage({ spaceId: policy.spaceId, tileX: 5, tileY: 5 })).toBe(true); expect(policy.allowsHostileDamage({ spaceId: 0, tileX: 5, tileY: 5 })).toBe(false);
  });
});
