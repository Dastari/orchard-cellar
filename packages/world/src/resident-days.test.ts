import { describe, expect, it, vi } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, TILE_SIZE_FIXED, type CollisionMap, dayProgressAtClockTime, hearthInteriorCollision, roomPlanCollisionForSpace, runtimeLandmarkCampfirePlans, runtimeSpacePortalPlans, type ContentRegistry, type NpcContentDefinition } from '@orchard/sim';
import { villageHousing } from '@orchard/sim/living/harbour';
import { requireHomes, settlePeople } from './content/people-places.js';
import { atHand, calledUp, isAwaited, lateEvening, newRoutine, residentRoster, residentStep } from './residents.js';
import { present, site } from './resident-route.js';
import { rentalFerry } from './resident-housing.js';

const registry = bootstrapContentRegistry(), roster = residentRoster(registry), homes = villageHousing(registry);
const at = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
const person = (id: string) => registry.npcs.get(id as 'npc:marlow')!;
const withPeople = (...people: readonly NpcContentDefinition[]): ContentRegistry => ({ ...registry, npcs: new Map([...registry.npcs, ...people.map((entry) => [entry.id, entry] as const)]) });
const without = (id: string): ContentRegistry => ({ ...registry, npcs: new Map([...registry.npcs].filter(([key]) => key !== id)) });
const planOf = (content: ContentRegistry, id: string) => residentRoster(content).find(({ definition }) => definition === id)!;
const bedOf = (id: string) => { const { interior, bed, storage } = homes.assignments.find(({ actor }) => actor.id === id)!; return { spaceId: interior.spaceId, tileX: bed.tileX, tileY: bed.tileY, cupboard: { tileX: storage.tileX, tileY: storage.tileY } }; };
const free = homes.interiors.flatMap((house) => house.furniture.filter((thing) => thing.kind.endsWith('_bed') && ![...homes.assignments, ...homes.others].some(({ bed }) => bed === thing)).map((bed) => ({ spaceId: house.spaceId, tileX: bed.tileX, tileY: bed.tileY })))[0]!;
const archivistBase = { ...person('npc:willow_archivist') };
delete (archivistBase as { shop?: unknown }).shop;
const tobit: NpcContentDefinition = { ...archivistBase, id: 'npc:tobit_inkle', runtimeId: '77001', displayName: 'Tobit Inkle' };
const open: CollisionMap = { width: 512, height: 512, blocked: new Uint8Array(512 * 512), elevations: new Int16Array(512 * 512), obstacles: [] };
const collision = (space: number) => space === 0 ? open : hearthInteriorCollision(registry, space) ?? roomPlanCollisionForSpace(registry, space);
const portals = runtimeSpacePortalPlans(registry);
const lookup = (id: number) => { const row = portals.find((portal) => portal.runtimeId === id); return row ? { ...row, fromSpace: row.fromSpaceId, toSpace: row.toSpaceId } : null; };

const standing = (id: bigint, where: ReturnType<typeof site>) => ({ ...where, id, health: 100, facing: 'down', moving: false, wanderDirection: 'idle' });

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

describe('the work at the village saw (BUG-263)', () => {
  const saw = planOf(registry, 'npc:furnisher_father'), post = site(0, 148, 393);
  /** What the world writes of them after a few seconds at one hour, from where they stood. The saw and its shaft run by this word alone. */
  const spend = (hour: number, from: ReturnType<typeof site>, hooks: Parameters<typeof residentStep>[10] = {}, paused = false) => {
    let npc: Parameters<typeof residentStep>[1] = standing(saw.id, from); const state = newRoutine(saw.id), words = new Set<string>(); let away = 0;
    for (let tick = 0; tick < 400; tick += 1) { npc = { ...npc, ...residentStep(saw, npc, state, at(hour) + tick, at(hour) + tick, paused, lookup, collision, () => true, 1, hooks) }; if (npc.wanderDirection === 'working' && !present(npc, post)) away += 1; if (tick >= 40) words.add(npc.wanderDirection); }
    return { npc, words, away };
  };
  it('is done at the saw from nine to five, by the clock of the game', () => {
    expect(saw).toMatchObject({ post, facing: 'left', start: at(9), end: at(17) });
    for (const hour of [10, 12, 16]) { const { npc, words } = spend(hour, post); expect([...words], `${hour}:00`).toEqual(['working']); expect(present(npc, post)).toBe(true); expect(npc.facing).toBe('left'); }
  });
  it('is left before the shift, after it and at night, and nobody works from anywhere else', () => {
    for (const hour of [6, 18, 23, 3]) expect(spend(hour, post).words.has('working'), `${hour}:00`).toBe(false);
    expect(spend(23, saw.home!.position).words).toEqual(new Set(['sleep'])); expect(spend(12, saw.home!.position).away).toBe(0);
  });
  it('stops while somebody talks to them', () => { expect(spend(12, post, {}, true).words).toEqual(new Set(['idle'])); });
});

describe('a bed of a person\'s own', () => {
  it('lets somebody new live and work in the world, and keeps their purse out of the village', () => {
    const plan = planOf(withPeople({ ...tobit, home: { ...tobit.home, tileX: tobit.home.tileX + 1 }, day: { bed: free } }), 'npc:tobit_inkle');
    expect(plan.home).not.toBeNull();
    expect(plan.home!.position).toEqual(site(free.spaceId, free.tileX, free.tileY + 1));
    expect(plan).toMatchObject({ role: 'tobit_inkle', start: at(8), end: at(18) });
    // The sixteen of the village, five in the bakery and the school, five in the two cottages, three in the houses on the square, by the river and on the rope walk.
    expect(residentRoster(registry)).toHaveLength(30);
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

describe('those who live where they work, on the main island', () => {
  const AT_HOME = ['npc:marlow', 'npc:farmer_bob', 'npc:fisherman_fin'] as const, ferry = rentalFerry(registry)!;

  it.each(AT_HOME)('%s needs no ferry for the way to work', (id) => {
    const { home, post } = planOf(registry, id);
    expect(home).not.toHaveProperty('ferry');
    // From the door to the place of work it is a few steps.
    expect(Math.abs(home!.exit.toTileX - Math.floor(post.x / TILE_SIZE_FIXED)) + Math.abs(home!.exit.toTileY - Math.floor(post.y / TILE_SIZE_FIXED))).toBeLessThan(12);
  });
  it('leaves the ferry to the one who still lives over the water', () => {
    expect(planOf(registry, 'npc:delve_quartermaster').home!.ferry).toBeTruthy();
  });

  it.each(AT_HOME)('%s comes home from the room over the water: to their own front door, once', (id) => {
    // Families live in the two cottages now; whoever still lies where the rented bed of Bob or Fin stood goes home just the same.
    const rented = planOf(withPeople({ ...person(id), day: {} }), id).home?.position ?? (id === 'npc:farmer_bob' ? site(65_531, 22, 14) : site(65_530, 9, 14)), plan = planOf(registry, id), npc = { ...standing(plan.id, rented), wanderDirection: 'sleep' };
    const step = residentStep(plan, npc, newRoutine(plan.id), at(16), at(16), false, lookup, collision, () => true);
    expect(present({ ...npc, ...step }, site(0, plan.home!.exit.toTileX, plan.home!.exit.toTileY))).toBe(true);
  });
  it.each(AT_HOME)('%s takes the ferry home when they walk about over there', (id) => {
    const plan = planOf(registry, id), npc = standing(plan.id, ferry.outbound.from);
    expect(residentStep(plan, npc, newRoutine(plan.id), at(16), at(16), false, lookup, collision, () => true)).toMatchObject(ferry.outbound.to);
  });

  it('has Marlow at the fire in the hours of the shop, also after a day that left them worn out', () => {
    const plan = planOf(registry, 'npc:marlow'), state = newRoutine(plan.id), day = AUTHORITY_TICKS_PER_DAY, hour = day / 24;
    let npc = standing(plan.id, site(0, plan.home!.exit.toTileX, plan.home!.exit.toTileY));
    state.person.levels.energy = 0;
    // Hours of the shop at the fire and asleep, on the day they come home at one o'clock and on the two after it.
    const worked = [0, 0, 0], asleep = [0, 0, 0], opens = at(6), shuts = at(19);
    let away = 0;
    for (let tick = at(13); tick < day * 3; tick += 1) {
      const time = tick % day, { home, post } = plan;
      npc = { ...npc, ...residentStep(plan, npc, state, time, tick, false, lookup, collision, () => true) };
      // Whatever they do, they do it in the tent or within a few steps of the fire.
      if (npc.spaceId !== home!.position.spaceId && (npc.spaceId !== 0 || Math.abs(npc.x - post.x) + Math.abs(npc.y - post.y) > 12 * TILE_SIZE_FIXED)) away += 1;
      if (time < opens || time >= shuts) continue;
      if (npc.wanderDirection === 'working') worked[Math.floor(tick / day)]! += 1 / hour;
      if (npc.wanderDirection === 'sleep') asleep[Math.floor(tick / day)]! += 1 / hour;
    }
    // Tired to the bone they sleep once, three hours at most, and after that only at noon, as always.
    expect(asleep[0]).toBeLessThan(3); expect(worked[0]).toBeGreaterThan(2.5);
    for (const dayAfter of [1, 2]) { expect(asleep[dayAfter]).toBeLessThan(2.1); expect(worked[dayAfter]).toBeGreaterThan(5); }
    expect(away).toBe(0);
    expect(state.person.urgent).not.toContain('energy');
  }, 60_000);
});

describe('the people of the first quests', () => {
  const FIRST = ['npc:marlow', 'npc:farmer_bob', 'npc:fisherman_fin', 'npc:willow_harbour_guide', 'npc:willow_carpenter'], yes = () => true, no = () => false;
  it('stay up until one while somebody new has not met them, and nobody else does', () => {
    expect(roster.filter(({ late }) => late?.playedTicks !== undefined).map(({ definition }) => definition).sort()).toEqual([...FIRST].sort());
    for (const id of FIRST) {
      const plan = planOf(registry, id);
      expect(lateEvening(plan, plan.end, yes)).toMatchObject({ start: plan.start, end: at(1), bedtime: at(1) });
      for (const same of [lateEvening(plan, plan.end - 1, yes), lateEvening(plan, at(1), yes), lateEvening(plan, plan.end, no), lateEvening(plan, plan.end, undefined)]) expect(same).toBe(plan);
    }
    const smith = planOf(registry, 'npc:willow_smith');
    expect(lateEvening(smith, smith.end, yes)).toBe(smith);
  });
  it('take no break and no nap while somebody new has not met them', () => {
    const plan = planOf(registry, 'npc:marlow'), smith = planOf(registry, 'npc:willow_smith');
    for (const hour of [9, 11, 12, 14]) {
      expect(atHand(plan, at(hour), yes), String(hour)).toMatchObject({ expected: true, start: plan.start, end: plan.end });
      for (const awaited of [no, undefined]) expect(atHand(plan, at(hour), awaited)).toBe(plan);
      const there = (awaited: () => boolean): number => {
        const state = newRoutine(plan.id); let npc = standing(plan.id, plan.post), works = 0;
        for (let tick = 0; tick < 600; tick += 1) { npc = { ...npc, ...residentStep(atHand(plan, at(hour) + tick, awaited), npc, state, at(hour) + tick, at(hour) + tick, false, lookup, collision, () => true) }; if (npc.wanderDirection === 'working') works += 1; }
        return works;
      };
      expect(there(yes), String(hour)).toBeGreaterThan(500); expect(there(no), String(hour)).toBeLessThan(100);
    }
    expect(atHand(plan, at(8), yes)).toBe(plan); expect(atHand(smith, smith.pause, yes)).toBe(smith);
  });
  it('wait for the new only, and only for those who never spoke to them', () => {
    const here = { new: { time_played: 10n, 'quest_npc_talks/2': 0n }, met: { time_played: 10n, 'quest_npc_talks/2': 1n }, old: { time_played: 144_000n, 'quest_npc_talks/2': 0n } } as const;
    const waits = (...who: (keyof typeof here)[]) => isAwaited(who, 2n, 144_000n, (id, kind, subject) => (here[id] as Record<string, bigint>)[subject ? `${kind}/${subject}` : kind] ?? 0n);
    expect(waits('new')).toBe(true); expect(waits('met', 'old', 'new')).toBe(true);
    expect(waits('met', 'old')).toBe(false); expect(waits()).toBe(false);
  });
  it.each(['npc:marlow', 'npc:farmer_bob', 'npc:fisherman_fin'])('%s is there in the late evening, sleeps after it, and works the next day', (id) => {
    const base = planOf(registry, id), state = newRoutine(base.id), day = AUTHORITY_TICKS_PER_DAY, hour = day / 24;
    let npc = standing(base.id, base.post), late = 0, worked = 0, asleep = 0, met = 0;
    for (let tick = base.start; tick < day * 2 + at(22); tick += 1) {
      const time = tick % day, evening = time >= at(22) && time < at(1), waits = tick < day * 2;
      npc = { ...npc, ...residentStep(lateEvening(base, time, () => waits), npc, state, time, tick, false, lookup, collision, () => true) };
      const works = npc.wanderDirection === 'working';
      if (evening && works) late += 1 / hour;
      if (time >= at(1) && npc.wanderDirection === 'sleep') asleep += 1 / hour;
      if (tick >= day && time >= base.start && time < base.end && works) worked += 1 / hour;
      // Once everybody has met them they go home as always.
      if (!waits && time >= base.end + hour && works) met += 1;
    }
    // Two evenings of three hours: they are there for more than half of the time, and eat and rest in between.
    expect({ late, asleep, worked }, JSON.stringify({ late, asleep, worked })).toEqual({ late: expect.toSatisfy((hours: number) => hours > 3), asleep: expect.toSatisfy((hours: number) => hours > 5), worked: expect.toSatisfy((hours: number) => hours > 8) });
    expect(met).toBe(0);
  }, 60_000);
});

describe('shops at night', () => {
  const day = AUTHORITY_TICKS_PER_DAY, hour = day / 24, yes = () => true;
  it.each(['npc:willow_smith', 'npc:willow_carpenter', 'npc:willow_furnisher', 'npc:willow_archivist', 'npc:willow_storekeeper', 'npc:bakery_seller', 'npc:willow_innkeeper'])('%s gets up when called, serves at the counter and lies down again', (id) => {
    const base = planOf(registry, id), state = newRoutine(base.id), calls = at(3), leaves = calls + 2_400;
    let npc = standing(base.id, base.home!.position), there = 0, slept = 0, again = 0;
    // Tired to the bone, and still up when somebody knocks.
    state.person.levels.energy = 60;
    for (let time = at(2); time < leaves + 1_200; time += 1) {
      npc = { ...npc, ...residentStep(calledUp(base, time, () => time >= calls && time < leaves), npc, state, time, time, false, lookup, collision, () => true) };
      if (time < calls && npc.wanderDirection === 'sleep') slept += 1;
      if (there === 0 && time >= calls && npc.wanderDirection === 'working') there = time - calls;
      if (time >= leaves && npc.wanderDirection === 'sleep') again += 1;
    }
    expect(slept).toBeGreaterThan(hour * .9);
    // Half a minute at most from the bed to the counter.
    expect(there, id).toBeGreaterThan(0); expect(there, id).toBeLessThan(600); expect(again, id).toBeGreaterThan(300);
  });
  it('come to the counter whatever the hour, and only when somebody calls', () => {
    const smith = planOf(registry, 'npc:willow_smith');
    expect(calledUp(smith, at(12), yes)).toMatchObject({ start: smith.start, end: smith.end, called: true }); expect(calledUp(smith, at(3), () => false)).toBe(smith); expect(calledUp(smith, at(3), undefined)).toBe(smith);
    expect(calledUp(smith, at(6), yes)).toMatchObject({ start: at(6), called: true });
  });
  it('keep the general store open until one every evening, without wearing the storekeeper out', () => {
    const base = planOf(registry, 'npc:willow_storekeeper'), state = newRoutine(base.id), late = [0, 0, 0, 0], asleep = [0, 0, 0, 0], worked = [0, 0, 0, 0];
    let npc = standing(base.id, base.post);
    for (let tick = base.start; tick < day * 4; tick += 1) {
      const time = tick % day, on = Math.floor(tick / day);
      npc = { ...npc, ...residentStep(lateEvening(base, time, undefined), npc, state, time, tick, false, lookup, collision, () => true) };
      if (npc.wanderDirection === 'working') { if (time >= base.end && time < at(1)) late[on]! += 1 / hour; else if (time < base.end) worked[on]! += 1 / hour; }
      if (npc.wanderDirection === 'sleep') asleep[on]! += 1 / hour;
    }
    const all = JSON.stringify({ late, asleep, worked });
    // After a hard day they lie down before one. Then a word at the counter brings them back, at the price of the day.
    for (const on of [0, 1, 2, 3]) { expect(late[on], all).toBeGreaterThan(1.5); expect(asleep[on], all).toBeGreaterThan(4.5); expect(worked[on], all).toBeGreaterThan(7); }
  }, 60_000);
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
