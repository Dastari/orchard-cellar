import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, closedAreasAt, nightKeepers, TILE_SIZE_FIXED, townLawOf, welcomeTo, type Welcome } from '../packages/sim/src/index.js';
import { islandDoors, villageHousing } from '../packages/sim/src/living/harbour.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { privateLandWithoutWayOut } from '../packages/engine/src/private-land.js';
import { keptIsland } from './willowharbour-village/kept-island.js';

/** The private yards and gardens of the live game, walked on the island as it is kept beside its tools: with its fences, gates and houses. */
const registry = bootstrapContentRegistry(), yards = [...registry.privateAreas.values()].flatMap(area => area.places.flatMap(place => 'land' in place ? [{ area, rows: place.land, ...(place.deck === true ? { deck: true as const } : {}) }] : []));

describe('the private yards and gardens of Willowharbour', () => {
  const map = keptIsland(), { cross, walk } = createIslandWalker(map), stands = (x: number, y: number) => cross(x, y, 0, 0, false) !== null;
  it('let everybody out, whatever fence stands round them', () => {
    expect(yards.map(({ area }) => area.id).sort()).toEqual(['private_area:applewood_orchard', 'private_area:ember_and_iron_yard', 'private_area:foxglove_garden', 'private_area:thread_and_timber_yard']);
    for (const { area, ...land } of yards) expect(privateLandWithoutWayOut(map, land), area.id).toEqual([]);
  });
  it('end a guard\'s way on free ground, from which one gets on', () => {
    for (const { area } of yards) { const { tileX, tileY } = area.out!; expect(stands(tileX, tileY), area.id).toBe(true); expect([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => walk(tileX, tileY, x!, y!)), area.id).toBe(true); }
  });
  it('would name a yard whose gate is walled up', () => {
    // The orchard has a gate at 104,429 and an opening before the cottage. With both shut nobody in it gets out.
    const orchard = yards.find(({ area }) => area.id === 'private_area:applewood_orchard')!, fence = map.objects.find(({ tileX, tileY }) => tileX === 101 && tileY === 429)!;
    const shut = { ...map, objects: [...map.objects, ...[103, 104, 112, 113, 114].map(tileX => ({ ...fence, id: `shut-${tileX}`, tileX }))] };
    expect(privateLandWithoutWayOut(shut, { rows: orchard.rows }).length).toBeGreaterThan(100);
  });
});

describe('whoever has business at a door at night', () => {
  const { walk } = createIslandWalker(keptIsland()), law = townLawOf(registry)!, { edge } = law, hours = Array.from({ length: 24 }, (_, hour) => hour), key = (x: number, y: number) => y * 480 + x;
  const STRANGER: Welcome = { everywhere: false, areas: new Set() }, STREET = law.settle.out;
  /** The tiles of the town that are closed to somebody at this hour. */
  const shut = (hour: number, welcome: Welcome): ReadonlySet<number> => {
    const tiles = new Set<number>();
    for (let y = edge.top; y <= edge.bottom; y += 1) for (let x = edge.left; x <= edge.right; x += 1) if (closedAreasAt(registry, [], { spaceId: 0, x: (x + .5) * TILE_SIZE_FIXED, y: (y + .5) * TILE_SIZE_FIXED }, hour, welcome).length > 0) tiles.add(key(x, y));
    return tiles;
  };
  /** Whether there is a way from one tile of the town to another, step by step, that never enters a closed place. */
  const way = (from: readonly [number, number], to: readonly [number, number], closed: ReadonlySet<number>): boolean => {
    const goal = key(...to), seen = new Set([key(...from)]), next = [from];
    if (closed.has(goal) || closed.has(key(...from))) return false;
    for (let at = next.shift(); at !== undefined; at = next.shift()) {
      if (key(...at) === goal) return true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const x = at[0] + dx, y = at[1] + dy, there = key(x, y);
        if (x < edge.left || x > edge.right || y < edge.top || y > edge.bottom || seen.has(there) || closed.has(there) || !walk(at[0], at[1], dx, dy)) continue;
        seen.add(there); next.push([x, y]);
      }
    }
    return false;
  };
  /** The hours at which not the same tiles are closed. Most of them are alike, and one walk for each is enough. */
  const nights = (welcome: Welcome): readonly { readonly hour: number; readonly closed: ReadonlySet<number> }[] => {
    const found = new Map(hours.map(hour => { const closed = shut(hour, welcome); return [[...closed].join(), { hour, closed }] as const; }));
    return [...found.values()];
  };
  /** From the street to the tile before a door, and back again. Some doors stand in the wall itself, so nobody stands on the door, but it must not be closed either. */
  const reaches = (spaceId: number, night: { readonly closed: ReadonlySet<number> }): boolean => {
    const { enter, exit } = islandDoors(registry, spaceId)!, street = [STREET.tileX, STREET.tileY] as const, before = [exit.toTileX, exit.toTileY] as const;
    return !night.closed.has(key(enter.fromTileX, enter.fromTileY)) && way(street, before, night.closed) && way(before, street, night.closed);
  };
  it('gets to every keeper who can be called by a knock, and away again, without entering a closed place', () => {
    const keepers = nightKeepers(registry).filter(({ call }) => call === 'knock'); expect(keepers.length).toBeGreaterThan(4);
    const missed = nights(STRANGER).flatMap(night => keepers.filter(({ spaceId }) => !reaches(spaceId, night)).map(({ name }) => `${name} at ${night.hour}`));
    expect(missed).toEqual([]);
  });
  it('gets to everybody a quest sends them to, and away again', () => {
    // Where they stand by day, the bed of their own day, and the bed the village gives them.
    const { assignments, others } = villageHousing(registry), beds = new Map([...assignments, ...others].map(({ actor, interior }) => [actor.id as string, interior.spaceId]));
    const doors = new Set<number>(), missed = new Set<string>(), known = new Map<string, readonly { readonly hour: number; readonly closed: ReadonlySet<number> }[]>();
    for (const quest of registry.quests.values()) for (const npc of new Set(JSON.stringify(quest).match(/npc:[a-z0-9_]+/gu))) {
      const person = registry.npcs.get(npc as never);
      if (person === undefined || person.child === true) continue;
      const welcome = welcomeTo(registry, { everywhere: false, business: new Set([BigInt(person.runtimeId!)]), facts: () => ({ statistic: () => 0n, itemCount: () => 0, questState: (id: string) => id === quest.id ? 'active' : 'available' }) as never });
      for (const spaceId of new Set([person.home.spaceId, person.day?.bed?.spaceId ?? 0, beds.get(person.id) ?? 0])) {
        const door = islandDoors(registry, spaceId)?.enter;
        if (spaceId === 0 || door === undefined || door.fromTileX < edge.left || door.fromTileX > edge.right || door.fromTileY < edge.top || door.fromTileY > edge.bottom) continue;
        const lands = [...welcome.areas].sort().join(); if (!known.has(lands)) known.set(lands, nights(welcome)); doors.add(spaceId);
        for (const night of known.get(lands)!) if (!reaches(spaceId, night)) missed.add(`${npc} at ${night.hour}`);
      }
    }
    expect(doors.size).toBeGreaterThan(8); expect([...missed]).toEqual([]);
  });
});
