import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, isAuthoredHearthResourceSiteId, resourceIsOpen, runtimeResourcePickupPresentation, wildPlantSites, type CollisionMap } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { stepWildPlants } from './wild-herbs.js';

const registry = bootstrapContentRegistry(), sites = wildPlantSites(registry);
type Row = Record<string, unknown> & { id: bigint; tileX: number; tileY: number; depleted: boolean; respawnAtTick: bigint; activationOrdinal: number };

function island() {
  const rows = new Map<bigint, Row>(), things: { tileX: number; tileY: number }[] = [];
  const ground = { width: 832, height: 832, blocked: new Uint8Array(832 * 832) } as unknown as CollisionMap;
  const ctx = { db: {
    world_resource: { insert: (row: Row) => rows.set(row.id, row), id: { find: (id: bigint) => rows.get(id) ?? null, delete: (id: bigint) => rows.delete(id), update: (row: Row) => rows.set(row.id, row) } },
    world_placeable: { by_chunk: { filter: () => things } }, world_chest: { by_chunk: { filter: () => [] } } } };
  const fresh = (resource: { id: number; kind: string; tileX: number; tileY: number }) => ({ ...resource, id: BigInt(resource.id), definitionId: `resource:${resource.kind}`,
    chunkX: 0, chunkY: 0, health: 1, depleted: false, respawnAtTick: 0n, activationOrdinal: 0 });
  return { rows, things, ground, step: (tick: bigint, map: CollisionMap | undefined = ground) => stepWildPlants(ctx as never, tick, map, registry, fresh as never) };
}

describe('wild herbs', () => {
  it('has twelve places of each herb and food near the first camp, each with an id and a tile of its own', () => {
    const count = (kind: string) => sites.filter(({ definition }) => definition.runtimeKind === kind).length;
    expect(['wild_fireleaf', 'wild_moonwort', 'wild_graveroot', 'wild_mushroom', 'wild_berries'].map(count)).toEqual([12, 12, 12, 12, 10]);
    expect(sites).toHaveLength(58);
    expect(new Set(sites.map(({ id }) => id)).size).toBe(58);
    expect(new Set(sites.map(({ tileX, tileY }) => `${tileX}:${tileY}`)).size).toBe(58);
    const { tileX: startX, tileY: startY } = registry.places.get('place:first_steps')!.at as { tileX: number; tileY: number };
    for (const { tileX, tileY, definition } of sites) if (definition.tags.includes('resource.wild_food')) {
      expect(Math.hypot(tileX - startX, tileY - startY), definition.id).toBeLessThan(24);
      expect(registry.items.get(`item:${definition.runtimeKind}`)?.food?.restoreCenti).toBeGreaterThan(0);
    }
    // The rebuild of the generated resources must leave these rows alone.
    expect(sites.every(({ id }) => isAuthoredHearthResourceSiteId(registry, id))).toBe(true);
    expect(runtimeResourcePickupPresentation(registry, 'wild_moonwort')).toEqual({ promptLabel: 'Moonwort', feedbackLabel: 'Moonwort', itemId: 'item:moonwort' });
  });
  it('grows them once the island is known, and only on open ground', () => {
    const land = island(), closed = sites[3]!;
    land.ground.blocked[closed.tileY * 832 + closed.tileX] = 1;
    stepWildPlants({} as never, 100n, undefined, registry, (() => { throw new Error('unused'); }) as never);
    land.step(101n); expect(land.rows.size).toBe(0);
    land.step(200n); expect(land.rows.size).toBe(sites.length - 1); expect(land.rows.has(closed.id)).toBe(false);
    land.ground.blocked[sites[0]!.tileY * 832 + sites[0]!.tileX] = 1;
    land.step(300n); expect(land.rows.size).toBe(sites.length - 2);
  });
  it('brings a picked herb back after its time, unless something stands there', () => {
    const land = island(); land.step(100n);
    const { id, tileX, tileY } = sites[0]!;
    land.rows.set(id, { ...land.rows.get(id)!, depleted: true, health: 0, respawnAtTick: 500n });
    land.step(400n); expect(land.rows.get(id)!.depleted).toBe(true);
    land.things.push({ tileX, tileY }); land.step(500n); expect(land.rows.get(id)!.depleted).toBe(true);
    land.things.pop(); land.step(600n);
    expect(land.rows.get(id)).toMatchObject({ depleted: false, health: 1, activationOrdinal: 1, respawnAtTick: 0n });
  });
  it('closes Moonwort and Graveroot by day', () => {
    const open = (kind: string, tick: bigint) => resourceIsOpen(registry, { kind, definitionId: `resource:${kind}` }, tick);
    // 1_000n is daytime (~06:26); 36_800n is 22:00 on the 46-min day (night).
    expect(['wild_fireleaf', 'wild_moonwort', 'wild_graveroot', 'loose_stone'].map(kind => [open(kind, 1_000n), open(kind, 36_800n)]))
      .toEqual([[true, true], [false, true], [false, true], [true, true]]);
    const gather = readFileSync(new URL('./index.ts', import.meta.url), 'utf8').split('export const gatherWorldResource =')[1]!;
    expect(gather.indexOf("'resource_closed'")).toBeGreaterThan(0);
    expect(gather.indexOf("'resource_closed'")).toBeLessThan(gather.indexOf('registeredLifecycleLoot('));
    expect(gather).toContain('respawnAtTick: clock.authorityTick + BigInt(definition.wild.regrowTicks)');
  });
});
