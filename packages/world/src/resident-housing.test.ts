import { villageHousing } from '../../sim/src/living/harbour.js';
import { atResidentStorage, residentFurniture } from './resident-housing.js';
import { site } from './resident-route.js';
import { it, expect } from 'vitest';
import {
  SURVIVAL_CHUNK_TILES,
  bootstrapContentRegistry,
  hearthLobbyCollision,
  TILE_SIZE_FIXED as tile,
  runtimeSpacePortalPlans,
} from '@orchard/sim';
import { residentStreetRows, residentRoster, residentStep, newRoutine } from './residents.js';
const content = bootstrapContentRegistry();

const portals = runtimeSpacePortalPlans(content);
const lookup = (id: number) => {
  const p = portals.find((p) => p.runtimeId === id);
  return p ? { ...p, fromSpace: p.fromSpaceId, toSpace: p.toSpaceId } : null;
};
it('prefetches the Delve return and both ferry landings even without a player', () => {
  const orrin = residentRoster(content).find((p) => p.role === 'delve_quartermaster')!;
  const home = orrin.home!;
  const ferry = home.ferry!;
  const chunk = (v: number) => Math.floor(v / tile / SURVIVAL_CHUNK_TILES);
  for (const { from, to } of [
    ferry.inbound,
    ferry.outbound,
    { from: orrin.post, to: site(0, home.duty!.exit.toTileX, home.duty!.exit.toTileY) },
  ]) {
    const query = { by_chunk: { filter: ([, x, y]: number[]) => [x + ':' + y] } };
    const ctx = {
      db: {
        world_npc: {
          id: {
            find: (id: bigint) =>
              id === orrin.id ? { ...from, chunkX: chunk(from.x), chunkY: chunk(from.y) } : null,
          },
        },
        world_resource: query,
        world_chest: query,
        world_combat_target: query,
      },
    } as unknown as Parameters<typeof residentStreetRows>[0];
    const rows = residentStreetRows(ctx, content);
    const key = chunk(to.x) + ':' + chunk(to.y);
    expect(rows.chunkScope.has(key)).toBe(true);
    for (const result of [rows.resources, rows.chests, rows.combatTargets]) expect(result).toContain(key);
  }
});

it('holds a tenant on a blocked ferry and rejects mismatched Delve rows', () => {
  const orrin = residentRoster(content).find((p) => p.role === 'delve_quartermaster')!;
  const home = orrin.home!;
  const { from, to } = home.ferry!.outbound;
  const blocked = new Uint8Array(512 ** 2);
  const map = { width: 512, height: 512, blocked };
  blocked[Math.floor(to.y / tile) * 512 + Math.floor(to.x / tile)] = 1;
  const actor = {
    ...from,
    id: orrin.id,
    health: 100,
    moving: false,
    facing: 'down',
    wanderDirection: 'walking',
  };
  const state = newRoutine(orrin.id);
  const step = (find: typeof lookup) =>
    residentStep(
      orrin,
      actor,
      state,
      orrin.start,
      1,
      false,
      find,
      (s) => (s === 0 ? map : hearthLobbyCollision()),
      () => true,
    );
  expect(step(lookup)).toMatchObject({ ...from, wanderDirection: 'blocked' });
  blocked.fill(0);
  expect(
    step((id) => {
      const portal = lookup(id);
      return portal && id === Number(home.duty!.exit.runtimeId) ? { ...portal, toTileY: 0 } : portal;
    }),
  ).toMatchObject({ ...from, wanderDirection: 'blocked' });
  expect(step(lookup)).toMatchObject({ ...to, moving: false });
});

it('retains movement ownership without claiming another room when a wing is absent', () => {
  const tenant = residentRoster(content).find((p) => p.role === 'delve_quartermaster')!;
  const spaces = new Map(content.spaces);
  spaces.delete(tenant.home!.enter.toSpace);
  const rows = residentRoster({ ...content, spaces });
  expect(rows.filter((p) => p.id === tenant.id)).toMatchObject([{ home: null, sites: null }]);
  // The same for whoever has a house of their own: the beds the village once kept for them belong to families now.
  const fin = residentRoster(content).find((p) => p.role === 'fisherman_fin')!, without = new Map(content.spaces);
  expect(fin.home!.ferry).toBeUndefined();
  without.delete(fin.home!.enter.toSpace);
  expect(residentRoster({ ...content, spaces: without }).filter((p) => p.id === fin.id)).toMatchObject([{ home: null, sites: null }]);
});

it('resumes a paused ferry approach from its saved position without boarding early', () => {
  const tenant = residentRoster(content).find((p) => p.role === 'delve_quartermaster')!;
  const { from } = tenant.home!.ferry!.outbound;
  const actor = {
    ...from,
    x: from.x - tile,
    id: tenant.id,
    health: 100,
    moving: false,
    facing: 'down',
    wanderDirection: 'idle',
  };
  const state = newRoutine(tenant.id);
  const street = { width: 512, height: 512, blocked: new Uint8Array(512 ** 2) };
  const walk = (npc: typeof actor, s: typeof state, paused = false) =>
    residentStep(
      tenant,
      npc,
      s,
      tenant.start,
      1,
      paused,
      lookup,
      () => street,
      () => true,
    );
  const first = { ...actor, ...walk(actor, state) };
  expect(first.moving).toBe(true);
  const restored = JSON.parse(JSON.stringify(state));
  const paused = { ...first, ...walk(first, restored, true) };
  expect(paused).toMatchObject({ x: first.x, y: first.y, moving: false });
  expect(walk(paused, restored)).toEqual(walk(first, state));
});

it('requires the assigned tenant at the native cupboard before access', () => {
  const housing = villageHousing(content);
  expect(housing.assignments).toHaveLength(16);
  for (const { runtimeId, storage, interior } of housing.assignments) {
    const actor = {
      ...site(interior.spaceId, storage.tileX, storage.tileY + 1),
      id: BigInt(runtimeId),
      health: 100,
      moving: false,
    };
    expect(atResidentStorage(housing, actor, storage.id)).toBe(true);
    expect(atResidentStorage(housing, { ...actor, moving: true }, storage.id)).toBe(false);
    expect(atResidentStorage(housing, { ...actor, x: actor.x + tile }, storage.id)).toBe(false);
    expect(atResidentStorage(housing, { ...actor, id: -1n }, storage.id)).toBe(false);
    expect(atResidentStorage(housing, actor, 'placeable/1')).toBe(false);
    expect(residentFurniture(housing, 'other', interior)).not.toContain(storage);
  }
});
