import { expect, it } from 'vitest';
import {
  playerHitboxBounds,
  bootstrapContentRegistry,
  hearthInteriorCollision,
  runtimeSpacePortalPlans,
} from '@orchard/sim';
import { newRoutine, residentAttending, residentRoster, residentStep } from './residents.js';
import { present, site } from './resident-route.js';

const registry = bootstrapContentRegistry();
const roster = residentRoster(registry);
const mara = roster.find((row) => row.role === 'innkeeper')!;
const fern = roster.find((row) => row.role === 'resident_gardener')!;
const actor = {
  ...mara.post,
  id: mara.id,
  health: 100,
  facing: 'down',
  moving: false,
  wanderDirection: 'working',
};
const collision = (space: number) => hearthInteriorCollision(registry, space);
const portals = runtimeSpacePortalPlans(registry);
const lookup = (id: number) => {
  const row = portals.find((p) => p.runtimeId === id);
  return row ? { ...row, fromSpace: row.fromSpaceId, toSpace: row.toSpaceId } : null;
};

it('Mara holds her position during dialogue and cannot simultaneously supply labour', () => {
  const state = newRoutine(mara.id);
  const paused = residentStep(mara, actor, state, mara.end, mara.end, true, lookup, collision, () => true);
  expect(present(paused, actor)).toBe(true);
  expect(paused.wanderDirection).toBe('idle');
  expect(state.bed).toBe('');
  const resumed = residentStep(
    mara,
    { ...actor, ...paused },
    state,
    mara.end + 1,
    mara.end + 1,
    false,
    lookup,
    collision,
    () => true,
  );
  expect(resumed.moving).toBe(true);
  let talking = false;
  const npc = { ...actor };
  const ctx = {
    db: {
      world_npc: { id: { find: () => npc } },
      active_dialogue: { by_npc: { filter: () => (talking ? [{}] : []) } },
    },
  } as unknown as Parameters<typeof residentAttending>[0];
  const attending = () => residentAttending(ctx, registry, mara.id, BigInt(mara.start));
  expect(attending()).toBe(true);
  talking = true;
  expect(attending()).toBe(false);
  talking = false;
  npc.x++;
  expect(attending()).toBe(false);
  npc.x--;
  npc.health = 0;
  expect(attending()).toBe(false);
});

it('does not cross missing doors, enter an unavailable map or claim a missing bed', () => {
  const npc = { ...actor, id: fern.id, ...fern.home!.position };
  for (const portal of [lookup, () => null]) {
    const state = newRoutine(fern.id);
    let current = { ...npc };
    for (let i = 0; i < 300; i++) {
      current = {
        ...current,
        ...residentStep(
          fern,
          current,
          state,
          fern.start + i,
          i,
          false,
          portal,
          (space) => (space === 0 ? null : collision(space)),
          () => true,
        ),
      };
    }
    expect(current.spaceId).toBe(fern.home!.position.spaceId);
    expect(current.wanderDirection).toBe('blocked');
    expect(state.bed).toBe('');
  }
  const state = newRoutine(mara.id);
  expect(
    residentStep({ ...mara, home: null }, actor, state, mara.start, 1, false, lookup, collision, () => true)
      .wanderDirection,
  ).toBe('idle');
  expect(state.bed).toBe('');
});

it('puts a resident caught inside a redesigned wall back on the doormat, then lets them walk to their post', () => {
  const inn = mara.post.spaceId;
  const stuck = { ...actor, ...site(inn, 13, 10) }; // her post before the rooms were redesigned
  const state = newRoutine(mara.id);
  const rescued = residentStep(mara, stuck, state, mara.start, 1, false, lookup, collision, () => true);
  expect(present(rescued, site(inn, 16, 26))).toBe(true);
  let current = { ...stuck, ...rescued };
  for (let i = 2; i < 900 && !present(current, mara.post); i++)
    current = { ...current, ...residentStep(mara, current, state, mara.start + i, i, false, lookup, collision, () => true) };
  expect(present(current, mara.post)).toBe(true);
});

it('rechecks saved routes against new obstacles and cannot work through an urgent break', () => {
  const state = newRoutine(mara.id);
  state.person.levels.hydration = 0;
  const first = residentStep(mara, actor, state, mara.start, 1, false, lookup, collision, () => true);
  expect(first.moving).toBe(true);
  const box = playerHitboxBounds(first);
  const barrier =
    first.facing === 'down'
      ? { ...box, top: box.bottom + 1, bottom: box.bottom + 2 }
      : first.facing === 'up'
        ? { ...box, top: box.top - 2, bottom: box.top - 1 }
        : first.facing === 'right'
          ? { ...box, left: box.right + 1, right: box.right + 2 }
          : { ...box, left: box.left - 2, right: box.left - 1 };
  const blocked = residentStep(
    mara,
    { ...actor, ...first },
    JSON.parse(JSON.stringify(state)),
    mara.start + 1,
    2,
    false,
    lookup,
    (space) => ({ ...collision(space)!, obstacles: [...collision(space)!.obstacles!, barrier] }),
    () => true,
  );
  expect(blocked.wanderDirection).toBe('blocked');
  expect(present(first, blocked)).toBe(true);
});

it('retains Fin’s fishing animation only during attended service', () => {
  const fin = roster.find((row) => row.role === 'fisherman_fin')!;
  const npc = { ...actor, ...fin.post, id: fin.id, wanderDirection: 'fish_cast' };
  const waterFront = { width: 512, height: 512, blocked: new Uint8Array(512 ** 2) };
  const step = (paused: boolean) =>
    residentStep(
      fin,
      npc,
      newRoutine(fin.id),
      fin.start,
      1,
      paused,
      lookup,
      () => waterFront,
      () => true,
    );
  expect(step(false)).toMatchObject({ ...fin.post, wanderDirection: 'fish_cast' });
  expect(step(true)).toMatchObject({ ...fin.post, wanderDirection: 'idle' });
  const ctx = {
    db: { world_npc: { id: { find: () => npc } }, active_dialogue: { by_npc: { filter: () => [] } } },
  } as unknown as Parameters<typeof residentAttending>[0];
  expect(residentAttending(ctx, registry, fin.id, BigInt(fin.start))).toBe(true);
  expect(residentAttending(ctx, registry, fin.id, BigInt(fin.end))).toBe(false);
});

it('keeps one writer per runtime identity and ignores retired rentals', () => {
  const npcs = new Map(registry.npcs);
  const bob = npcs.get('npc:farmer_bob')!;
  const fin = npcs.get('npc:fisherman_fin')!;
  npcs.set(bob.id, { ...bob, runtimeId: String(mara.id) });
  npcs.set(fin.id, { ...fin, retired: true });
  const rows = residentRoster({ ...registry, npcs });
  expect(rows.filter((row) => row.id === mara.id).map((row) => row.role)).toEqual(['innkeeper']);
  expect(rows.some((row) => row.id === BigInt(fin.runtimeId))).toBe(false);
});
