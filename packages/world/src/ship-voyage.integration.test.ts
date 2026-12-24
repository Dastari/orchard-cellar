import { Identity } from 'spacetimedb';
import { expect, it, vi } from 'vitest';
import {
  boatPlacementClear, bootstrapContentRegistry, cellFlags, boatLanding, isMountWithinReach, launchesFrom,
  TILE_SIZE_FIXED, cargoChanges, cargoContainer, itemContainerContentResolver,
  moveItemStacks, quickMoveItemStack, runtimeConsumeCraftingRecipe, sortAndStackContainer, runtimeStoredStackCodec,
} from '@orchard/sim';
import { tilePlacementResult } from './world-rules.js';
import { writeHold } from './filled-containers.js';
import { holdTables } from './memory-table.fixture.js';
import { ensureShipHold, pilotHold, recoverShipCargo } from './ship-cargo.js';

const registry = bootstrapContentRegistry();

it('consumes a crafted Wooden Boat in the workbench sloop recipe', () => {
  const plank = { itemKind: 'plank', quantity: 1 };
  const rope = { itemKind: 'rope', quantity: 1 };
  const grid = { id: 'crafting', capacity: 9 };
  const boat = runtimeConsumeCraftingRecipe(registry, {
    ...grid, slots: [plank, null, plank, plank, plank, plank, null, null, null],
  }, 'boat');
  if (!boat.ok) throw Error(boat.code);
  expect(boat.container.slots.every(slot => slot === null)).toBe(true);
  const sloop = runtimeConsumeCraftingRecipe(registry, {
    ...grid, slots: [null, rope, null, rope, plank, rope, plank, boat.crafted, plank],
  }, 'orchard_sloop');
  if (!sloop.ok) throw Error(sloop.code);
  expect(sloop.crafted).toMatchObject({ itemKind: 'orchard_sloop', quantity: 1 });
  expect(sloop.container.slots.every(slot => slot === null)).toBe(true);
});

it('leaves a launch tile within boarding reach beyond the swept hull at a two-tile pier', () => {
  const pier = Array.from({ length: 121 }, (_, i) => i % 11 <= 3 && [4, 5].includes(Math.floor(i / 11)));
  const water = { width: 11, height: 11, blocked: cellFlags(pier) };
  const ground = { ...water, blocked: cellFlags(pier.map(value => !value)) };
  const at = (x: number) => ({ x: (x + 0.5) * TILE_SIZE_FIXED, y: 5.5 * TILE_SIZE_FIXED });
  const shore = at(3);
  const kind = 'orchard_sloop';
  const mount = registry.npcs.get('npc:orchard_sloop')!.mount!;
  expect(boatPlacementClear(at(5), water, kind)).toBe(false);
  expect(tilePlacementResult(shore.x, shore.y, 7, 5, water, false)).toBe('out_of_range');
  expect(tilePlacementResult(shore.x, shore.y, 6, 5, water, true)).toBe('tile_blocked');
  expect(tilePlacementResult(shore.x, shore.y, 6, 5, water, false)).toBe('ok');
  expect(boatPlacementClear(at(6), water, kind)).toBe(true);
  expect(isMountWithinReach(shore, at(6), mount)).toBe(true);
  // A pier is a landing: the ship is launched from it, and its pilot steps off onto it again.
  const sea = { ground, water, biomeAt: () => 'water' as const }, landing = boatLanding({ ...at(6), kind }, 'left', sea);
  expect(landing).toMatchObject({ x: shore.x, kind: 'dock' });
  expect(launchesFrom(shore, { ...at(6), kind }, sea)).toBe(true);
});

it('conserves a split load across two hulls when the first sinks with a visitor aboard', () => {
  type Db = Parameters<typeof ensureShipHold>[0];
  const overflow = vi.fn();
  const db = {
    ...holdTables(),
    inventory_overflow: { insert: overflow },
    inventory_overflow_retry: { identity: { find: () => null } },
  } as unknown as Db;
  const owner = Identity.fromString('a'.repeat(64));
  const guest = Identity.fromString('b'.repeat(64));
  const sloop = { id: 1n, health: 3, rider: owner };
  const boat = { ...sloop, id: 2n };
  ensureShipHold(db, sloop.id, 'orchard_sloop', owner);
  ensureShipHold(db, boat.id, 'boat', owner);
  const first = pilotHold(db, owner, sloop)!;
  const second = pilotHold(db, owner, boat)!;
  const codec = runtimeStoredStackCodec(registry);
  const policy = itemContainerContentResolver(registry);
  const large = cargoContainer(first, codec);
  const small = cargoContainer(second, codec);
  const backpack = { id: 'backpack', capacity: 1, slots: [{ itemKind: 'apple', quantity: 12 }] };
  const split = moveItemStacks({ backpack, [large.id]: large }, {
    fromContainer: 'backpack', fromIndex: 0, toContainer: large.id, toIndex: 15, quantity: 7,
  }, policy);
  if (!split.ok) throw Error(split.code);
  writeHold(db, first, cargoChanges(first, split.containers[large.id]!, codec)!);
  const aboard = { backpack: split.containers.backpack!, [small.id]: small };
  const shift = { fromContainer: 'backpack', fromIndex: 0 };
  expect(quickMoveItemStack(aboard, { ...shift, toContainers: [large.id] }, policy))
    .toMatchObject({ ok: false, code: 'container_not_found' });
  const load = quickMoveItemStack(aboard, { ...shift, toContainers: [small.id] }, policy);
  if (!load.ok) throw Error(load.code);
  expect(load.containers.backpack!.slots).toEqual([null]);
  const sorted = sortAndStackContainer(load.containers[small.id]!, policy);
  if (!sorted.ok) throw Error(sorted.code);
  writeHold(db, second, cargoChanges(second, sorted.container, codec)!);

  ensureShipHold(db, sloop.id, 'orchard_sloop', guest);
  expect(pilotHold(db, guest, { ...sloop, rider: guest })).toBeNull();
  recoverShipCargo(db, sloop.id);
  recoverShipCargo(db, sloop.id);
  expect(overflow).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    identity: owner, itemKind: 'apple', quantity: 7,
  }));
  expect(pilotHold(db, owner, sloop)).toBeNull();
  expect(pilotHold(db, owner, boat)?.cells).toEqual([
    expect.objectContaining({ index: 0, itemKind: 'apple', quantity: 5 }),
  ]);
});
