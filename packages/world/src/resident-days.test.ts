import { describe, expect, it, vi } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, TILE_SIZE_FIXED, dayProgressAtClockTime, hearthInteriorCollision, runtimeLandmarkCampfirePlans, runtimeSpacePortalPlans, type ContentRegistry, type NpcContentDefinition } from '@orchard/sim';
import { villageHousing } from '@orchard/sim/living/harbour';
import { requireHomes, settlePeople } from './content/people-places.js';
import { newRoutine, residentRoster, residentStep } from './residents.js';
import { present, site } from './resident-route.js';

const registry = bootstrapContentRegistry(), roster = residentRoster(registry), homes = villageHousing(registry);
const at = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
const person = (id: string) => registry.npcs.get(id as 'npc:marlow')!;
const withPeople = (...people: readonly NpcContentDefinition[]): ContentRegistry => ({ ...registry, npcs: new Map([...registry.npcs, ...people.map((entry) => [entry.id, entry] as const)]) });
const without = (id: string): ContentRegistry => ({ ...registry, npcs: new Map([...registry.npcs].filter(([key]) => key !== id)) });
const planOf = (content: ContentRegistry, id: string) => residentRoster(content).find(({ definition }) => definition === id)!;
const bedOf = (id: string) => { const { interior, bed, storage } = homes.assignments.find(({ actor }) => actor.id === id)!; return { spaceId: interior.spaceId, tileX: bed.tileX, tileY: bed.tileY, cupboard: { tileX: storage.tileX, tileY: storage.tileY } }; };
const free = homes.interiors.flatMap((house) => house.furniture.filter((thing) => thing.kind.endsWith('_bed') && !homes.assignments.some(({ bed }) => bed === thing)).map((bed) => ({ spaceId: house.spaceId, tileX: bed.tileX, tileY: bed.tileY })))[0]!;
const archivistBase = { ...person('npc:willow_archivist') };
delete (archivistBase as { shop?: unknown }).shop;
const tobit: NpcContentDefinition = { ...archivistBase, id: 'npc:tobit_inkle', runtimeId: '77001', displayName: 'Tobit Inkle' };
const collision = (space: number) => hearthInteriorCollision(registry, space);
const portals = runtimeSpacePortalPlans(registry);
const lookup = (id: number) => { const row = portals.find((portal) => portal.runtimeId === id); return row ? { ...row, fromSpace: row.fromSpaceId, toSpace: row.toSpaceId } : null; };

describe('hours of a person\'s own', () => {
  it('changes only the shift of the one who has them', () => {
    const now = residentRoster(withPeople({ ...person('npc:willow_smith'), day: { hours: { from: 7, to: 15, rest: 10 } } }));
    expect(now.find(({ role }) => role === 'smith')).toMatchObject({ start: at(7), end: at(15), pause: at(10) });
    expect(now.filter(({ role }) => role !== 'smith')).toEqual(roster.filter(({ role }) => role !== 'smith'));
    expect(planOf(withPeople({ ...person('npc:willow_smith'), day: { hours: { from: 9, to: 14 } } }), 'npc:willow_smith').pause).toBe(at(11));
  });
  it('leaves the hours of a fire to the fire', () => {
    expect(planOf(withPeople({ ...person('npc:marlow'), day: { hours: { from: 10, to: 12 } } }), 'npc:marlow')).toMatchObject({ start: at(6), end: at(19) });
  });
  it('stands beside the fire, never in front of it', () => {
    const fire = runtimeLandmarkCampfirePlans(registry).find(({ automation }) => automation?.actor === 'npc:marlow')!, { post } = planOf(registry, 'npc:marlow');
    expect(post).toEqual(site(fire.spaceId, fire.tileX + 1, fire.tileY));
  });
});

describe('a bed of a person\'s own', () => {
  it('lets somebody new live and work in the world, and keeps their purse out of the village', () => {
    const plan = planOf(withPeople({ ...tobit, home: { ...tobit.home, tileX: tobit.home.tileX + 1 }, day: { bed: free } }), 'npc:tobit_inkle');
    expect(plan.home).not.toBeNull();
    expect(plan.home!.position).toEqual(site(free.spaceId, free.tileX, free.tileY + 1));
    expect(plan).toMatchObject({ role: 'tobit_inkle', start: at(8), end: at(18) });
    expect(residentRoster(registry)).toHaveLength(16);
  });

  it('brings somebody home whose house became another one while they were indoors', () => {
    const next = withPeople({ ...person('npc:willow_resident_gardener'), day: { bed: bedOf('npc:willow_resident_orchard') } }, { ...person('npc:willow_resident_orchard'), day: { bed: bedOf('npc:willow_resident_gardener') } });
    const before = planOf(registry, 'npc:willow_resident_gardener'), plan = planOf(next, 'npc:willow_resident_gardener');
    const npc = { ...before.home!.position, id: plan.id, health: 100, facing: 'down', moving: false, wanderDirection: 'sleep' };
    const state = newRoutine(plan.id), step = residentStep(plan, npc, state, at(12), at(12), false, lookup, collision, () => true);
    const { exit } = plan.home!;
    expect(present({ ...npc, ...step }, site(0, exit.toTileX, exit.toTileY))).toBe(true);
    // While somebody talks to them they stay.
    expect(residentStep(plan, npc, newRoutine(plan.id), at(12), at(12), true, lookup, collision, () => true)).toMatchObject({ x: npc.x, y: npc.y, wanderDirection: 'idle' });
  });

  it('gives the ferry to whoever works on the other side of the water', () => {
    const far = { ...tobit, home: { ...tobit.home, spaceId: 0, tileX: 334, tileY: 359 }, day: { bed: free } };
    expect(planOf(withPeople(far), 'npc:tobit_inkle').home!.ferry).toMatchObject({ inbound: expect.anything(), outbound: expect.anything() });
    expect(planOf(withPeople({ ...person('npc:willow_smith'), day: { bed: free } }), 'npc:willow_smith').home).not.toHaveProperty('ferry');
  });

  it('is a home too in a room without a door to the island, for those who work in it', () => {
    const inner = withPeople({ ...tobit, home: { spaceId: free.spaceId, tileX: free.tileX, tileY: free.tileY + 2 }, day: { bed: free } });
    const island = [...inner.spaces.values()].find(({ spaceId }) => spaceId === 0)!, room = [...inner.spaces.values()].find(({ spaceId }) => spaceId === free.spaceId)!;
    // The same door, but it leads to another room, as a stair does.
    const upstairs = { ...inner, spaces: new Map([...inner.spaces].map(([id, space]) => [id, { ...space, portals: (space.portals ?? []).map((portal) => (
      portal.toSpace === room.id && portal.fromSpace === island.id ? { ...portal, fromSpace: 'space:willow_inn' as const } : portal.fromSpace === room.id && portal.toSpace === island.id ? { ...portal, toSpace: 'space:willow_inn' as const } : portal)) }])) } as ContentRegistry;
    expect(planOf(upstairs, 'npc:tobit_inkle').home).toMatchObject({ within: true, position: site(free.spaceId, free.tileX, free.tileY + 1) });
  });
});

describe('a change of content that goes live', () => {
  const fail = (message: string) => new Error(message);
  it('is refused with names when it takes somebody\'s bed, and not for what was wrong before', () => {
    const taken = withPeople({ ...tobit, day: { bed: bedOf('npc:willow_smith') } });
    expect(() => requireHomes(registry, taken, fail)).toThrow(/^person_without_home: Bram has a bed that belongs to somebody else$/u);
    expect(() => requireHomes(taken, taken, fail)).not.toThrow();
    expect(() => requireHomes(registry, withPeople({ ...tobit, day: { bed: free } }), fail)).not.toThrow();
  });

  const world = (rows: readonly { readonly id: bigint }[]) => {
    const gone: string[] = [], remove = (name: string) => (key: unknown) => { gone.push(`${name}:${String(key)}`); return true; };
    const db = { world_npc: { id: { find: (id: bigint) => rows.find((row) => row.id === id) ?? null, delete: remove('npc') } }, world_merchant: { npcId: { delete: remove('merchant') } },
      resident_routine: { role: { delete: remove('day') } }, town_routine: { key: { delete: remove('routine') } }, active_dialogue: { by_npc: { filter: () => [{ identity: 'somebody' }] }, identity: { delete: remove('talk') } } };
    return { db: db as unknown as Parameters<typeof settlePeople>[0], gone };
  };
  const row = (definition: NpcContentDefinition) => ({ id: BigInt(definition.runtimeId), ...site(definition.home.spaceId, definition.home.tileX, definition.home.tileY), facing: 'down', moving: false, wanderDirection: 'idle', rider: undefined });

  it('puts those who only stand at their new place, and lets the others walk', () => {
    const before = withPeople(tobit), moved = { ...tobit, home: { ...tobit.home, tileX: tobit.home.tileX - 2 }, facing: 'left' as const };
    const smith = { ...person('npc:willow_smith'), home: { ...person('npc:willow_smith').home, tileX: 12 } }, write = vi.fn();
    settlePeople(world([row(tobit), row(person('npc:willow_smith'))]).db, before, withPeople(moved, smith), write);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![0]).toMatchObject({ id: 77001n, spaceId: tobit.home.spaceId, x: (moved.home.tileX + .5) * TILE_SIZE_FIXED, facing: 'left' });
    write.mockClear(); settlePeople(world([row(tobit)]).db, before, before, write); expect(write).not.toHaveBeenCalled();
  });

  it('takes a person out of the world who is gone from the content', () => {
    const { db, gone } = world([row(tobit)]), write = vi.fn();
    settlePeople(db, withPeople(tobit), registry, write);
    expect(gone).toEqual(['talk:somebody', 'merchant:77001', expect.stringContaining('77001'), 'day:tobit_inkle', 'npc:77001']); expect(write).not.toHaveBeenCalled();
    const horse = world([{ id: 1n }]); settlePeople(horse.db, registry, without('npc:horse'), write); expect(horse.gone).toEqual([]);
  });
});
