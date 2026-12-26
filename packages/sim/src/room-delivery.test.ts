import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeSpaceDefinition } from './content/runtime.js';
import { knownPlaces, parsePrivatePlace, placeWithDoors, privateDoors, privatePlaceProblems, registryWithPlaces, wayBack } from './private-places.js';
import { openTile, OPEN_SPACE_ID, SAMPLE, sample, samplePlaces, SECOND, second } from './private-places.fixture.js';
import { roomPlanCollisionForSpace } from './room-plan-space.js';

const open = bootstrapContentRegistry(), at = openTile(open), places = samplePlaces(open), whole = registryWithPlaces(open, places), doors = privateDoors(whole, places);
const doorsOf = (place: number) => doors.filter((door) => door.place === place), known = (...found: number[]) => knownPlaces(doors.filter(({ id }) => found.includes(id)), doorsOf);

describe('private places', () => {
  it('stand among the spaces of the content, which stays as it was', () => {
    expect(runtimeSpaceDefinition(whole, SAMPLE.spaceId)?.name).toBe('Sample One'); expect(roomPlanCollisionForSpace(whole, SAMPLE.spaceId)).not.toBeNull();
    expect(runtimeSpaceDefinition(open, SAMPLE.spaceId)).toBeUndefined(); expect(open.definitions.has('space:sample_one')).toBe(false);
    expect(whole.contentHash).toBe(open.contentHash); expect(registryWithPlaces(open, [])).toBe(open);
  });
  it('never cover what is in the open', () => {
    const cover = [{ ...places[0]!, id: 'space:mage_tower_cellar' as const }, { ...places[0]!, spaceId: OPEN_SPACE_ID }];
    expect(registryWithPlaces(open, cover)).toBe(open);
  });
  it('reveal the next place only after a separate discovery', () => {
    expect(known()).toEqual(new Map());
    expect(known(SAMPLE.in)).toEqual(new Map([[SAMPLE.spaceId, new Set([SAMPLE.in, SAMPLE.out])]]));
    expect(known(SAMPLE.in, SAMPLE.on)).toEqual(new Map<number, Set<number>>([[SAMPLE.spaceId, new Set([SAMPLE.in, SAMPLE.out, SAMPLE.on])], [SECOND.spaceId, new Set([SECOND.back])]]));
    const hidden = parsePrivatePlace({ ...sample(at), portals: sample(at).portals.filter(({ runtimeId }) => runtimeId !== String(SAMPLE.on)) });
    const behind = parsePrivatePlace({ ...second(), portals: [...second().portals, sample(at).portals.find(({ runtimeId }) => runtimeId === String(SAMPLE.on))!] });
    const other = privateDoors(registryWithPlaces(open, [hidden, behind]), [hidden, behind]);
    // The same door in the file of the place behind it has to be found by itself.
    expect([...knownPlaces(other.filter(({ id }) => id === SAMPLE.in), (place) => other.filter((door) => door.place === place)).keys()]).toEqual([SAMPLE.spaceId]);
  });
  it('are sent without the doors that are not known, and tell the way back in', () => {
    const out = doors.find(({ id }) => id === SAMPLE.out)!;
    expect(placeWithDoors(places[0]!, new Set([SAMPLE.out])).portals!.map(({ runtimeId }) => runtimeId)).toEqual([String(SAMPLE.out)]);
    expect(wayBack(doors, out)?.id).toBe(SAMPLE.in); expect(wayBack(doors, { ...out, toTileX: out.toTileX + 3 })).toBeUndefined();
  });
});

describe('what does not fit', () => {
  const wrong = (change: object, more: readonly object[] = [second()]) => privatePlaceProblems(open, [{ ...sample(at), ...change }, ...more].map(parsePrivatePlace)).join('\n');
  it('is nothing for the samples', () => { expect(privatePlaceProblems(open, places)).toEqual([]); });
  it('is a number or an id that something else has', () => {
    expect(wrong({ spaceId: OPEN_SPACE_ID })).toMatch(/is taken[\s\S]*must be 64000/u); expect(wrong({}, [sample(at)])).toContain('the id is taken');
    expect(wrong({ portals: sample(at).portals.map((door) => ({ ...door, runtimeId: '5' })) })).toMatch(/door number 5 is taken/u);
  });
  it('is a place that would be sent to everybody, or that one cannot leave', () => {
    expect(wrong({ surfaces: [] })).toContain('surfaces would be sent to everybody'); expect(wrong({ portals: [] })).toContain('no way out');
    expect(wrong({ portals: [{ ...second().portals[0]!, fromSpace: 'space:mage_tower_first', toSpace: 'space:mage_tower_second' }] })).toContain('must lead in or out');
  });
  it('rejects isolated cycles and noncanonical numbers', () => {
    expect(wrong({ portals: sample(at).portals.slice(2) })).toContain('no way out');
    expect(wrong({ portals: sample(at).portals.slice(1) })).toContain('no way in');
    expect(wrong({ portals: sample(at).portals.map(door => ({ ...door, runtimeId: '0' + door.runtimeId })) })).toContain('must be');
  });
  it('is a door into a wall, or to a place that is not there', () => {
    expect(wrong({}, [])).toContain('space:sample_two');
    const [into, ...rest] = sample(at).portals;
    expect(wrong({ portals: [{ ...into!, toTileX: 1, toTileY: 1 }, ...rest] })).toContain(`nobody can stand at the door ${SAMPLE.in}`);
    expect(wrong({ portals: [{ ...into!, toTileX: 90 }, ...rest] })).toContain('lies outside');
  });
});
