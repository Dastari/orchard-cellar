vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { farmhandRules, INSIDE_HUT } from '@orchard/sim/farmhands';
import { itemContainerContentResolver } from '@orchard/sim/item-containers';
import { newFarmAnimal, farmLivestock } from '@orchard/sim/livestock';
import { readLabel } from '@orchard/sim/stars';
import { TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim/state';
import { runtimeCropDefinition } from '@orchard/sim/content/runtime';
import { hayIn } from './farm-animals.js';
import { farmhandHuts, FARMHAND_FIRST_NPC_ID, keepFarmhands, workFarmhand, workOnFarm, ownFarmhandRows, storeFarmhand, type FarmhandRow, type FarmhandServices } from './farmhands.js';
import { Identity } from 'spacetimedb';
import type { WorldReducerContext } from './index.js';

const registry = sim.bootstrapContentRegistry(), rules = farmhandRules(registry)!, T = TILE_SIZE_FIXED, SPACE = 10;
const MORNING = BigInt(Math.ceil(sim.dayProgressAtClockTime(9) * sim.AUTHORITY_TICKS_PER_DAY));
class Table<Row extends object> {
  readonly rows = new Map<unknown, Row>();
  constructor(readonly key: keyof Row) {}
  readonly unique = { find: (id: unknown) => this.rows.get(id) ?? null, update: (row: Row) => { if (!this.rows.has(row[this.key])) throw new Error('no row'); this.rows.set(row[this.key], row); return row; }, delete: (id: unknown) => this.rows.delete(id) };
  readonly byPlace = { filter: (spaceId: number) => [...this.rows.values()].filter((row) => (row as { spaceId?: number }).spaceId === spaceId) };
  insert(row: Row) { this.rows.set(row[this.key], row); return row; }
}
const table = <Row extends object>(key: keyof Row) => { const one = new Table<Row>(key); return Object.assign(one, { [key]: one.unique, by_chunk: one.byPlace, by_space: one.byPlace }); };
type Any = Record<string, unknown>;
const placed = (id: bigint, kind: string, tileX: number, tileY = 10, stateJson = '{}'): Any => ({ id, kind, definitionId: `object:${kind}`, tileX, tileY, spaceId: SPACE, stateJson, carriedBy: undefined });

function farm() {
  const db = { world_placeable: table<Any>('id'), farmhand: table<Any>('hutId'), farmhand_work: table<Any>('hutId'), world_npc: table<Any>('id'), world_crop: table<Any>('id'), world_soil: table<Any>('id'), world_resource: table<Any>('id'), world_item: table<Any>('id'), farm_animal: table<Any>('npcId') };
  const chests = new Map<bigint, sim.ContainerSnapshot>(), ctx = { db } as unknown as WorldReducerContext;
  const services: FarmhandServices = {
    registry: () => registry, calendarOffset: () => 0n, greenhouse: () => true, landKind: () => 'meadow', wateredByItself: () => false,
    cropDefinition: (_, __, crop) => runtimeCropDefinition(registry, crop.cropKind), fruitStars: () => 5, expired: () => false,
    chest: (_, { id }) => chests.get(id) ?? null, putChest: (_, { id }, after) => { chests.set(id, after); }, stacks: () => itemContainerContentResolver(registry),
    updateNpc: (_, npc) => { db.world_npc.unique.update(npc as unknown as Any); }, chunkAt: (fixed) => Math.floor(fixed / T / 16),
  };
  db.world_placeable.insert(placed(1n, 'farmhand_hut', 9, 8));
  db.world_placeable.insert(placed(2n, 'chest', 13)); chests.set(2n, { id: 'chest', capacity: 4, slots: [null, null, null, null] });
  keepFarmhands(services, ctx, SPACE, 0n);
  const hand = () => db.farmhand_work.rows.get(1n) as unknown as FarmhandRow, npc = () => db.world_npc.rows.get(hand().npcId) as never as { x: number; y: number; homeX: number; homeY: number; wanderDirection: string };
  const hire = (job: string, purse = 5_000) => db.farmhand_work.unique.update({ ...hand(), job, purse });
  const live = (ticks: number, from = MORNING) => { for (let tick = from; tick < from + BigInt(ticks); tick += 1n) workFarmhand(services, ctx, hand(), npc() as never, { authorityTick: tick, calendarTick: tick, collision: () => ({ width: 64, height: 64, blocked: new Uint8Array(64 * 64) }) as unknown as CollisionMap }); };
  const plant = (id: string, tileX: number, kind: string, ripe: boolean) => {
    const grown = runtimeCropDefinition(registry, kind)!.growthTicks;
    db.world_soil.insert({ id, tileX, tileY: 13, spaceId: SPACE, watered: false, tilledAtTick: 0n, wateredAtTick: 0n });
    db.world_crop.insert({ id, tileX, tileY: 13, spaceId: SPACE, cropKind: kind, owner: 'somebody', plantedAtTick: 0n, growthTicks: ripe ? grown : 0n, growthUpdatedAtTick: 0n, composted: true });
  };
  const stock = () => (chests.get(2n)?.slots ?? []).flatMap((slot) => slot === null ? [] : [[slot.itemKind, slot.quantity, slot.label === undefined ? null : readLabel(slot.label).stars]]);
  return { db, ctx, services, chests, hand, npc, hire, live, plant, stock };
}

describe('a hut and its hand', () => {
  it('shows everybody who works there and at what, and the pay box and the basket only to the people of the farm', () => {
    const { db, ctx, services, hand, live, plant, chests } = farm(), seen = () => db.farmhand.rows.get(1n)!; plant('a', 13, 'carrot', true); chests.delete(2n); db.world_placeable.rows.delete(2n);
    expect(seen()).toEqual({ hutId: 1n, npcId: hand().npcId, spaceId: SPACE, variant: hand().variant, job: 'rest', load: '' });
    storeFarmhand(ctx, { ...hand(), job: 'feed', purse: 900, carryKind: 'egg', carryCount: 3, carryLabel: '2' }); expect(seen()).toMatchObject({ job: 'feed', load: 'goods' }); expect(Object.keys(seen()).sort()).toEqual(['hutId', 'job', 'load', 'npcId', 'spaceId', 'variant']);
    storeFarmhand(ctx, { ...hand(), carryKind: 'hay', carryCount: 5 }); expect(seen()).toMatchObject({ load: 'hay' }); live(1); expect(hand().purse).toBeGreaterThan(0);
    const [owner, member, stranger] = [1n, 2n, 3n].map((n) => new Identity((0xc200n << 240n) + n)) as [Identity, Identity, Identity];
    const by = (one: Identity) => ({ filter: (who: Identity) => who.isEqual(one) ? [{ spaceId: SPACE }] : [] }), as = (sender: Identity) => ownFarmhandRows({ sender, db: { ...db, homestead: { by_owner: by(owner) }, homestead_guest: { by_guest: by(member) } } } as never);
    expect(as(owner)).toEqual([hand()]); expect(as(member)).toEqual([hand()]); expect(as(stranger)).toEqual([]);
    db.world_placeable.rows.delete(1n); keepFarmhands(services, ctx, SPACE, 0n); expect([db.farmhand.rows.size, db.farmhand_work.rows.size]).toEqual([0, 0]);
  });
  it('gives the oldest huts a hand each, and takes the hand away with the hut', () => {
    const { db, ctx, services, hand } = farm(); expect(hand()).toMatchObject({ hutId: 1n, npcId: FARMHAND_FIRST_NPC_ID + 1n, job: 'rest', purse: 0 });
    for (let id = 20n; id < 30n; id += 1n) db.world_placeable.insert(placed(id, 'farmhand_hut', Number(id)));
    expect(farmhandHuts(registry, db.world_placeable.rows.values() as never).map(({ id }) => id)).toEqual([1n, 20n, 21n, 22n]); expect(rules.mostHands).toBe(4);
    keepFarmhands(services, ctx, SPACE, 0n); expect(db.farmhand_work.rows.size).toBe(rules.mostHands); expect(db.world_npc.rows.size).toBe(rules.mostHands);
    db.world_placeable.rows.delete(20n); db.farmhand_work.unique.update({ ...hand(), purse: 77 }); keepFarmhands(services, ctx, SPACE, 0n);
    expect([...db.farmhand_work.rows.keys()]).toEqual([1n, 21n, 22n, 23n]); expect(db.world_npc.unique.find(FARMHAND_FIRST_NPC_ID + 20n)).toBeNull(); expect(hand().purse).toBe(77);
    // The walker is only where the hand is seen: it comes back.
    db.world_npc.rows.clear(); keepFarmhands(services, ctx, SPACE, 0n); expect(db.world_npc.rows.size).toBe(rules.mostHands);
  });
});

describe('the work of a hand', () => {
  it('waters dry beds and lets ripe ones be', () => {
    const { db, hire, live, plant, hand } = farm(); plant('a', 8, 'carrot', false); plant('b', 10, 'carrot', false); plant('c', 12, 'carrot', true); hire('water'); live(500);
    expect([...db.world_soil.rows.values()].map(({ watered }) => watered)).toEqual([true, true, false]); expect(hand()).toMatchObject({ why: 'nothing_to_do', carryCount: 0 });
  });
  it('brings ripe crops into the chest, never with more stars than a hand can', () => {
    const { db, hire, live, plant, stock } = farm(); plant('a', 8, 'carrot', true); plant('b', 10, 'carrot', true); plant('c', 12, 'carrot', false); hire('pick'); live(900);
    expect([...db.world_crop.rows.keys()]).toEqual(['c']); expect(db.world_soil.rows.size).toBe(3);
    const count = runtimeCropDefinition(registry, 'carrot')!.harvestQuantity * 2, [[kind, quantity, stars]] = stock() as [[string, number, number]];
    expect([kind, quantity]).toEqual(['carrot', count]); expect(stars).toBeLessThanOrEqual(rules.mostStars); expect(stars).toBeGreaterThan(0);
  });
  it('takes all that hangs on a tree', () => {
    const { db, hire, live, stock } = farm(), tree = [...registry.resources.values()].find((one) => one.fruitHarvest?.item === 'item:apple')!, before = 0n;
    db.world_resource.insert({ id: 40n, kind: tree.runtimeKind ?? tree.id.slice(9), definitionId: tree.id, tileX: 8, tileY: 14, spaceId: SPACE, depleted: false, health: 3, growthStage: 3, fruitReadyAtTick: before, activationOrdinal: 0 });
    hire('pick'); live(700); const [[kind, quantity, stars]] = stock() as [[string, number, number]];
    expect([kind, stars]).toEqual(['apple', rules.mostStars]); expect(quantity).toBeGreaterThan(1); expect(db.world_resource.rows.get(40n)!['fruitReadyAtTick']).toBeGreaterThan(MORNING);
  });
  it('carries what lies about, but not tools, and not what somebody has just put down', () => {
    const { db, hire, live, stock } = farm(), lie = (id: bigint, itemKind: string, change: Any = {}) => db.world_item.insert({ id, itemKind, quantity: 3, x: 8 * T, y: 13 * T, spaceId: SPACE, droppedAtTick: 0n, durability: 0, reservedFor: undefined, reservedUntilTick: 0n, ...change });
    lie(1n, 'wood'); lie(2n, 'watering_can', { durability: 40, quantity: 1 }); lie(3n, 'stone', { droppedAtTick: MORNING + 300n }); lie(4n, 'stone', { reservedFor: 'somebody', reservedUntilTick: MORNING * 2n });
    hire('carry'); live(420); expect(stock()).toEqual([['wood', 3, null]]); expect([...db.world_item.rows.keys()]).toEqual([2n, 3n, 4n]);
  });
  it('fills the rack from the chest and gathers the eggs', () => {
    const { db, hire, live, stock, chests } = farm(), livestock = farmLivestock(registry)!;
    db.world_placeable.insert(placed(5n, 'hay_rack', 8, 14)); db.world_placeable.insert(placed(6n, 'nest_box', 12, 14)); chests.set(2n, { id: 'chest', capacity: 4, slots: [{ itemKind: 'hay', quantity: 30 }, null, null, null] });
    db.farm_animal.insert({ npcId: 9n, spaceId: SPACE, homeId: 7n, species: 'chicken', variant: 0, ...newFarmAnimal(livestock, 0), bornDay: 0, givenDay: 0 });
    hire('feed'); const DAY = BigInt(sim.AUTHORITY_TICKS_PER_DAY); live(1_400, 3n * DAY + MORNING);
    const capacity = registry.objects.get('object:hay_rack')!.components.farming!.feeder!.capacity;
    expect(hayIn(db.world_placeable.rows.get(5n) as never)).toBe(Math.min(capacity, rules.basket)); expect(stock().find(([kind]) => kind === 'hay')![1]).toBe(30 - Math.min(capacity, rules.basket));
    const eggs = stock().find(([kind]) => kind === 'egg')!; expect(eggs[1]).toBeGreaterThan(0); expect(eggs[2]).toBeLessThanOrEqual(rules.mostStars); expect(db.farm_animal.rows.get(9n)!['givenDay']).toBe(3);
  });
  it('loses nothing when the chest is full: it stands there with its basket', () => {
    const { hire, live, plant, hand, chests } = farm(); chests.set(2n, { id: 'chest', capacity: 1, slots: [{ itemKind: 'stone', quantity: 1 }] }); plant('a', 8, 'carrot', true); hire('pick'); live(700);
    expect(hand()).toMatchObject({ why: 'chest_full', carryKind: 'carrot' }); expect(hand().carryCount).toBeGreaterThan(0);
  });
  it('does not go where another hand goes already, nor farther than its hut reaches', () => {
    const { db, ctx, services, hand, plant, npc } = farm(); plant('a', 8, 'carrot', false); plant('b', 9 + rules.workTiles + 4, 'carrot', false);
    const row = { ...hand(), job: 'water' }, door = { x: npc().homeX, y: npc().homeY }, dry = () => workOnFarm(services, ctx, row, door, MORNING).dry.map(({ id }) => id);
    expect(dry()).toEqual(['a']); db.farmhand_work.insert({ ...row, hutId: 99n, errand: 'crop:a' }); expect(dry()).toEqual([]);
  });
  it('without a wage goes home and does nothing', () => {
    const { db, hire, live, plant, hand, npc } = farm(); plant('a', 8, 'carrot', false); hire('water', rules.wagePerHour - 1); live(400);
    expect(db.world_soil.rows.get('a')!['watered']).toBe(false); expect(hand()).toMatchObject({ why: 'no_pay', purse: rules.wagePerHour - 1 }); expect(npc().wanderDirection).toBe(INSIDE_HUT);
  });
});
