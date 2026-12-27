import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import type { PrivateAreaDefinition } from './content/private-area-definition.js';
import { villageHousing } from './living/harbour.js';
import { areaIsOpen, closedAreasAt, welcomeTo, type AreaSpot, type Welcome } from './private-areas.js';
import { TILE_SIZE_FIXED } from './state.js';

/** The private places of the live game: where they lie, and what must never be closed by them. The rules themselves are tested in `private-areas.test.ts`. */
const registry = bootstrapContentRegistry(), all = [...registry.privateAreas.values()], hours = Array.from({ length: 24 }, (_, hour) => hour), LAND = 0;
const STRANGER: Welcome = { everywhere: false, areas: new Set() };
const spaceOf = (space: string): number => registry.spaces.get(`space:${space}`)!.spaceId, tile = (spaceId: number, x: number, y: number): AreaSpot => ({ spaceId, x: (x + .5) * TILE_SIZE_FIXED, y: (y + .5) * TILE_SIZE_FIXED });
const names = (areas: readonly PrivateAreaDefinition[]) => areas.map(({ id }) => id.slice('private_area:'.length));
const closed = (spot: AreaSpot, hour: number, welcome = STRANGER) => names(closedAreasAt(registry, [], spot, hour, welcome));
/** Somebody in the middle of these quests, with these people waiting for them. */
const onQuest = (quests: ReadonlySet<string>, people: readonly string[]): Welcome => welcomeTo(registry, {
  everywhere: false, business: new Set(people.map(npc => BigInt(registry.npcs.get(npc as never)!.runtimeId!))),
  facts: () => ({ statistic: () => 0n, itemCount: () => 0, questState: (quest: string) => quests.has(`quest:${quest}`) ? 'active' : 'available' }) as never,
});

describe('the homes, yards and gardens of Willowharbour', () => {
  it.each([
    ['the farmhouse', 'willow_farmhouse', 16, 24, 'orchard_farmhouse', 9, 13, 'orchard_farmhouse_rooms'],
    ['Foxglove Cottage', 'willow_garden_cottage', 16, 24, 'foxglove_cottage', 11, 13, 'foxglove_cottage_rooms'],
    ['Applewood Cottage', 'willow_orchard_cottage', 16, 24, 'applewood_cottage', 11, 13, 'applewood_cottage_rooms'],
  ] as const)('%s is open from 7 to 21, and its bedroom never', (_name, space, x, y, house, bedX, bedY, bedroom) => {
    for (const hour of hours) {
      expect(closed(tile(spaceOf(space), x, y), hour), `${hour}`).toEqual(hour >= 7 && hour < 21 ? [] : [house]);
      expect(closed(tile(spaceOf(space), bedX, bedY), hour), `${hour}`).toContain(bedroom);
    }
  });
  it.each([
    ['the yard of the smithy', 'ember_and_iron_yard', [[187, 420], [190, 427], [194, 422], [195, 427]], [[185, 418], [198, 427], [189, 413], [185, 421], [184, 426], [187, 425]]],
    ['the yard of the furnisher', 'thread_and_timber_yard', [[161, 423], [172, 424], [159, 419]], [[166, 427], [166, 425], [156, 420], [164, 423], [165, 424]]],
    ['the garden behind the picket fence', 'foxglove_garden', [[125, 385], [118, 372], [127, 387]], [[124, 388], [124, 390], [130, 380]]],
    ['the orchard', 'applewood_orchard', [[104, 424], [101, 417], [117, 428], [113, 428]], [[113, 429], [104, 429], [113, 431], [119, 420]]],
  ] as const)('%s is free by day and closed at night, and what lies outside it is always free, the way to the door of a shop too', (_name, id, inside, outside) => {
    for (const hour of hours) {
      for (const [x, y] of inside) expect(closed(tile(LAND, x, y), hour), `${x},${y} at ${hour}`).toEqual(hour >= 7 && hour < 21 ? [] : [id]);
      for (const [x, y] of outside) expect(closed(tile(LAND, x, y), hour), `${x},${y} at ${hour}`).toEqual([]);
    }
  });
  it('are quiet for whoever is on the quest in the orchard at night, and only there', () => {
    const picking = onQuest(new Set(['quest:buttons_for_pears']), []);
    expect(closed(tile(LAND, 104, 424), 23, picking)).toEqual([]); expect(closed(tile(LAND, 125, 385), 23, picking)).toEqual(['foxglove_garden']);
  });
});

describe('nothing that has to stay open is ever closed', () => {
  it('lets every quest be done where it plays, at every hour', () => {
    let places = 0;
    for (const quest of registry.quests.values()) {
      const written = JSON.stringify(quest), people = [...new Set(written.match(/npc:[a-z0-9_]+/gu))].filter(npc => registry.npcs.has(npc as never)), welcome = onQuest(new Set([quest.id]), people);
      const spots: AreaSpot[] = [];
      const walk = (part: unknown): void => {
        if (Array.isArray(part)) { part.forEach(walk); return; }
        if (part === null || typeof part !== 'object') return;
        const goal = part as Record<string, unknown>;
        if (typeof goal['spaceId'] === 'number') {
          if (typeof goal['x'] === 'number' && typeof goal['y'] === 'number') spots.push({ spaceId: goal['spaceId'], x: goal['x'], y: goal['y'] });
          else if (typeof goal['tileX'] === 'number' && typeof goal['tileY'] === 'number') spots.push(tile(goal['spaceId'], goal['tileX'], goal['tileY']));
        }
        Object.values(goal).forEach(walk);
      };
      walk(JSON.parse(written)); places += spots.length;
      // Whoever they are to talk to stands at their place by day and beside their bed at night. A child's quest waits for the afternoon, when all of them play outside.
      for (const npc of people) {
        const { home, day, child } = registry.npcs.get(npc as never) as unknown as { readonly child?: boolean; readonly home?: { readonly spaceId: number; readonly tileX: number; readonly tileY: number }; readonly day?: { readonly bed?: { readonly spaceId: number; readonly tileX: number; readonly tileY: number } } };
        if (child !== true) for (const at of [home, day?.bed]) if (at !== undefined) spots.push(tile(at.spaceId, at.tileX, at.tileY));
      }
      for (const spot of spots) for (const hour of hours) expect(closed(spot, hour, welcome), `${quest.id} at ${hour}, ${spot.spaceId} ${spot.x / TILE_SIZE_FIXED},${spot.y / TILE_SIZE_FIXED}`).toEqual([]);
    }
    expect(places, 'the walk through the quests finds their places').toBeGreaterThan(15);
  });
  it('keeps the first hour of a new player without any line', () => {
    for (const space of ['fin_hut', 'marlow_tent']) expect(all.filter(({ places }) => places.some(place => 'space' in place && place.space === `space:${space}`)), space).toEqual([]);
    const fresh: Welcome = { ...STRANGER, newcomer: true };
    const house = spaceOf('bob_farmhouse');
    for (const hour of hours) {
      expect(closed(tile(house, 10, 8), hour)).toEqual([]);
      expect(closed(tile(house, 4, 8), hour, fresh)).toEqual([]);
      expect(closed(tile(house, 4, 8), hour)).toEqual(['bob_chamber']);
    }
    for (const area of all) expect(area.answer, area.id).not.toBe('strike');
    for (const hour of hours) for (const [x, y] of [[194, 422], [125, 385], [104, 424]] as const) expect(closed(tile(LAND, x, y), hour, fresh)).toEqual([]);
  });
});

describe('nobody is led from one closed place into the next', () => {
  it('ends every way out where one may stand, at every hour at which the place is closed', () => {
    const doors = [...registry.spaces.values()].filter(space => space.retired !== true).flatMap(space => space.portals ?? []);
    /** Every door to the land that a house has, also by way of its other floors. */
    const outside = (from: string): readonly (typeof doors)[number][] => {
      const rooms = [from]; for (const room of rooms) for (const door of doors) if (door.fromSpace === room && door.toSpace !== 'space:island' && !rooms.includes(door.toSpace)) rooms.push(door.toSpace);
      return doors.filter(door => door.toSpace === 'space:island' && rooms.includes(door.fromSpace));
    };
    for (const area of all) for (const place of area.places) {
      const spots = area.out !== undefined ? [tile(area.out.space === undefined ? LAND : registry.spaces.get(area.out.space)!.spaceId, area.out.tileX, area.out.tileY)] : 'space' in place ? outside(place.space).map(door => tile(LAND, door.toTileX, door.toTileY)) : [];
      expect(spots.length, area.id).toBeGreaterThan(0);
      for (const spot of spots) for (const hour of hours) if (!areaIsOpen(area, hour)) expect(closed(spot, hour), `${area.id} at ${hour}`).toEqual([]);
    }
  });
  it('forgets nobody who has a bed in Willowharbour: every bedroom there is private', () => {
    // These three live on the main island, where new players begin. Their rooms are a matter of their own.
    const elsewhere = new Set(['npc:farmer_bob', 'npc:fisherman_fin', 'npc:marlow']), { assignments, others } = villageHousing(registry), homes = [...assignments, ...others].filter(({ actor }) => !elsewhere.has(actor.id));
    expect(homes.length).toBeGreaterThan(25);
    for (const { actor, interior, bed } of homes) expect(closed(tile(interior.spaceId, bed.tileX, bed.tileY), 12), actor.id).toHaveLength(1);
  });
});
