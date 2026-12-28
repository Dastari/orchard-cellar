import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, isAuthoredHearthResourceSiteId, resourceIsOpen, runtimeResourcePickupPresentation, wildPlantSites, type CollisionMap } from '@orchard/sim';
import { FARM_PLOT, type FarmPlotPlace } from '@orchard/sim/farm-land-plots';
import { farmPlotOfMarker } from '@orchard/sim/farm-site';
import { describe, expect, it, vi } from 'vitest';
import { isScattered } from '@orchard/sim/wild-plants';
import { stepWildPlants, WILD_SWEEP_TICKS } from './wild-herbs.js';

const registry = bootstrapContentRegistry(), sites = wildPlantSites(registry);
type Row = Record<string, unknown> & { id: bigint; tileX: number; tileY: number; depleted: boolean; respawnAtTick: bigint; activationOrdinal: number };

function island() {
  const rows = new Map<bigint, Row>(), things: { tileX: number; tileY: number }[] = [], farms: FarmPlotPlace[] = [];
  const farmPlots = vi.fn(() => farms.slice());
  const ground = { width: 832, height: 832, blocked: new Uint8Array(832 * 832) } as unknown as CollisionMap;
  const ctx = { db: {
    world_resource: { insert: (row: Row) => rows.set(row.id, row), id: { find: (id: bigint) => rows.get(id) ?? null, delete: (id: bigint) => rows.delete(id), update: (row: Row) => rows.set(row.id, row) } },
    world_placeable: { by_chunk: { filter: () => things } }, world_chest: { by_chunk: { filter: () => [] } } } };
  const fresh = (resource: { id: number; kind: string; tileX: number; tileY: number }) => ({ ...resource, id: BigInt(resource.id), definitionId: `resource:${resource.kind}`,
    chunkX: 0, chunkY: 0, health: 1, depleted: false, respawnAtTick: 0n, activationOrdinal: 0 });
  const step = (tick: bigint) => stepWildPlants(ctx as never, tick, ground, registry, fresh as never, farmPlots);
  /** Every place gets its turn once. */
  const round = (from: bigint) => { for (let i = 0n; i < BigInt(WILD_SWEEP_TICKS); i += 1n) step(from + i); };
  return { rows, things, farms, farmPlots, ground, step, round };
}

describe('wild herbs', () => {
  it('has twelve places of each herb and food near the first camp, each with an id and a tile of its own', () => {
    const count = (kind: string) => sites.filter(({ definition }) => definition.runtimeKind === kind).length;
    expect(['wild_fireleaf', 'wild_moonwort', 'wild_graveroot', 'wild_mushroom', 'wild_berries'].map(count)).toEqual([12, 12, 12, 12, 10]);
    expect(sites).toHaveLength(58 + 726);
    expect(new Set(sites.map(({ id }) => id)).size).toBe(sites.length);
    expect(new Set(sites.map(({ tileX, tileY }) => `${tileX}:${tileY}`)).size).toBe(sites.length);
    const { tileX: startX, tileY: startY } = registry.places.get('place:first_steps')!.at as { tileX: number; tileY: number };
    for (const { tileX, tileY, definition } of sites) if (definition.tags.includes('resource.wild_food') && !isScattered(definition)) {
      expect(Math.hypot(tileX - startX, tileY - startY), definition.id).toBeLessThan(24);
      expect(registry.items.get(`item:${definition.runtimeKind}`)?.food?.restoreCenti).toBeGreaterThan(0);
    }
    // The rebuild of the generated resources must leave these rows alone.
    expect(sites.every(({ id }) => isAuthoredHearthResourceSiteId(registry, id))).toBe(true);
    expect(runtimeResourcePickupPresentation(registry, 'wild_moonwort')).toEqual({ promptLabel: 'Moonwort', feedbackLabel: 'Moonwort', itemId: 'item:moonwort' });
  });
  it('has mushrooms of four colours all over the island: the brown ones are food, the others are for the alchemist', () => {
    const scattered = sites.filter(({ definition }) => isScattered(definition)), given = new Map<string, number>();
    for (const { definition } of scattered) {
      const loot = registry.loots.get(`loot:resource_${definition.runtimeKind}`)!, item = JSON.stringify(loot).match(/item:(\w+_mushroom)/u)![1]!;
      given.set(item, (given.get(item) ?? 0) + 1);
      expect(definition.wild!.regrowTicks, definition.id).toBe(72_000);
      expect(definition.tags.includes('resource.wild_food'), definition.id).toBe(item === 'wild_mushroom');
    }
    expect(Object.fromEntries(given)).toEqual({ red_mushroom: 195, purple_mushroom: 161, blue_mushroom: 184, wild_mushroom: 186 });
    for (const colour of ['red', 'purple', 'blue']) {
      const item = registry.items.get(`item:${colour}_mushroom`)!;
      expect(item.food).toBeUndefined(); expect(item.tags).toContain('alchemy.ingredient');
      expect(JSON.stringify(item.onUse)).toContain('"queasy"');
    }
    expect(registry.effects.get('effect:queasy')!.durationTicks).toBe(400);
  });
  it('grows them once the island is known, and only on open ground', () => {
    const land = island(), closed = sites[3]!;
    land.ground.blocked[closed.tileY * 832 + closed.tileX] = 1;
    stepWildPlants({} as never, 100n, undefined, registry, (() => { throw new Error('unused'); }) as never, () => []);
    land.round(200n); expect(land.rows.size).toBe(sites.length - 1); expect(land.rows.has(closed.id)).toBe(false);
    land.ground.blocked[sites[0]!.tileY * 832 + sites[0]!.tileX] = 1;
    land.round(300n); expect(land.rows.size).toBe(sites.length - 2);
  });
  it('looks at a few places in each tick', () => {
    const land = island(); land.step(100n);
    expect(land.rows.size).toBe(Math.ceil(sites.length / WILD_SWEEP_TICKS)); expect(land.rows.size).toBeLessThan(10);
    land.step(101n); expect(land.rows.has(sites[1]!.id)).toBe(true); expect(land.rows.has(sites[2]!.id)).toBe(false);
  });
  it('reads the farm plots once per tick with open ground and skips them on blocked ground', () => {
    const land = island();
    land.step(100n);
    expect(land.farmPlots).toHaveBeenCalledTimes(1);
    land.ground.blocked.fill(1);
    land.step(101n);
    expect(land.farmPlots).toHaveBeenCalledTimes(1);
  });
  it('brings a picked herb back after its time, unless something stands there', () => {
    const land = island(); land.round(100n);
    const { id, tileX, tileY } = sites[0]!;
    land.rows.set(id, { ...land.rows.get(id)!, depleted: true, health: 0, respawnAtTick: 500n });
    land.round(400n); expect(land.rows.get(id)!.depleted).toBe(true);
    land.things.push({ tileX, tileY }); land.round(500n); expect(land.rows.get(id)!.depleted).toBe(true);
    land.things.pop(); land.round(600n);
    expect(land.rows.get(id)).toMatchObject({ depleted: false, health: 1, activationOrdinal: 1, respawnAtTick: 0n });
  });
  it('gives way to a farm and comes back when it is gone', () => {
    const land = island(); land.round(100n);
    const { id, tileX, tileY } = sites.find(({ definition }) => isScattered(definition))!;
    land.farms.push(farmPlotOfMarker({ overworldTileX: tileX, overworldTileY: tileY }));
    land.round(200n);
    const radius = FARM_PLOT >> 1;
    const covered = sites.filter(site => Math.abs(site.tileX - tileX) <= radius && Math.abs(site.tileY - tileY) <= radius);
    expect(sites.filter(site => !land.rows.has(site.id))).toEqual(covered);
    land.farms.pop();
    land.round(300n);
    expect(land.rows.size).toBe(sites.length);
    expect(land.rows.get(id)).toMatchObject({ depleted: false, health: 1 });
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
