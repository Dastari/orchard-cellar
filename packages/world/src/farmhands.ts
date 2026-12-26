import { steadyCalendarAt, type CalendarLead } from '@orchard/sim/calendar-pace';
import { table, t } from 'spacetimedb/server';
import { cropGrowthAt, winterCover, type CropDefinition } from '@orchard/sim/crops';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
import { runtimeMaxStack, runtimeResourceDefinition } from '@orchard/sim/content/runtime';
import type { ContentRegistry } from '@orchard/sim/content/registry';
import {
  basketWith, basketWithout, farmhandRules, INSIDE_HUT, newFarmhand, stepFarmhand, type Errand, type FarmhandState, type FarmWork,
} from '@orchard/sim/farmhands';
import { insertItemStackPartial, type ContainerSnapshot, type ItemStack } from '@orchard/sim/item-containers';
import { animalGoods, barnDoor, calendarDay, givenAnimal } from '@orchard/sim/livestock';
import type { NpcFacing } from '@orchard/sim/npc';
import { fruitTaken, hangingFruit } from '@orchard/sim/orchard-harvest';
import { cropStars, takesStars, writeLabel } from '@orchard/sim/stars';
import { TILE_SIZE_FIXED, type CollisionMap, type Vec2Fixed } from '@orchard/sim/state';
import { accountOf } from './account-characters.js';
import { eggsInNest, feeders, hayIn, hensOfNest, livestockOf, rackPoint, withHay, type FarmAnimalRow } from './farm-animals.js';
import type { WorldReducerContext as Context } from './index.js';

/** Hired hands of the farms (`farmhands.ts` of the sim). One row for each hut; where the hand walks is its row in
 * `world_npc`, which is made again whenever it is missing. A hand has no level of its own and brings no experience. */
export const farmhand = table(
  { name: 'farmhand', public: true, indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }] },
  /** As anybody on the farm sees it: who, at what work, and whether it carries nothing, hay or a basket of something. */
  { hutId: t.u64().primaryKey(), npcId: t.u64(), spaceId: t.u16(), variant: t.u8(), job: t.string(), load: t.string() },
);
/** The same hand with its pay box, its basket and its errand. Only the farm's own people read it, through `own_farmhands`. */
export const farmhand_work = table(
  { name: 'farmhand_work', public: false, indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }] },
  {
    hutId: t.u64().primaryKey(), npcId: t.u64(), spaceId: t.u16(), variant: t.u8(),
    job: t.string(), purse: t.u32(), paidHour: t.i32(), why: t.string(),
    carryKind: t.string(), carryCount: t.u16(), carryLabel: t.string(),
    errand: t.string(), errandX: t.i32(), errandY: t.i32(), sinceTick: t.f64(), busyUntil: t.f64(),
  },
);
export interface FarmhandRow extends FarmhandState { readonly hutId: bigint; readonly npcId: bigint; readonly spaceId: number; readonly variant: number }
/** Above the animals of the farms. The number of the hut follows. */
export const FARMHAND_FIRST_NPC_ID = 5_000_000_000n;
export const FARMHAND_VARIANTS = 6;
/** Goods that somebody has only just let fall are left to them. */
const LEFT_LYING_TICKS = 200n;

type Rows = Context['db'];
type Row<Name extends 'world_placeable' | 'world_crop' | 'world_soil' | 'world_resource' | 'world_item' | 'world_npc'> = NonNullable<ReturnType<Rows[Name]['id']['find']>>;
/** What the farm itself knows better: its crops, its fruit and its chests. */
export interface FarmhandServices {
  readonly registry: (ctx: Context) => ContentRegistry;
  readonly cropDefinition: (ctx: Context, spaceId: number, crop: Row<'world_crop'>) => CropDefinition | null;
  readonly wateredByItself: (ctx: Context, spaceId: number, tileX: number, tileY: number) => boolean;
  readonly greenhouse: (ctx: Context, spaceId: number) => boolean;
  readonly calendarOffset: (ctx: Context) => CalendarLead;
  readonly landKind: (ctx: Context, spaceId: number, tileX: number, tileY: number) => string | null;
  /** The stars of a fruit that somebody without any skill picks. */
  readonly fruitStars: (ctx: Context, tree: Row<'world_resource'>, fruitKind: string, tick: bigint) => number;
  readonly expired: (ctx: Context, item: Row<'world_item'>, tick: bigint) => boolean;
  /** The goods in a chest, or null for everything that is none. */
  readonly chest: (ctx: Context, placeable: Row<'world_placeable'>) => ContainerSnapshot | null;
  readonly putChest: (ctx: Context, placeable: Row<'world_placeable'>, after: ContainerSnapshot) => void;
  readonly stacks: (ctx: Context) => Parameters<typeof insertItemStackPartial>[2];
  readonly updateNpc: (ctx: Context, npc: Row<'world_npc'>) => void;
  readonly chunkAt: (fixed: number) => number;
}

export interface FarmhandHut { readonly id: bigint; readonly door: Vec2Fixed }
/** The huts that have a hand: the oldest, as many as a farm may have. */
export function farmhandHuts(registry: ContentRegistry, placed: Iterable<{ readonly id: bigint; readonly kind: string; readonly definitionId: string; readonly tileX: number; readonly tileY: number; readonly carriedBy?: unknown }>): readonly FarmhandHut[] {
  const most = farmhandRules(registry)?.mostHands ?? 0;
  return [...placed].flatMap((row) => {
    if (row.carriedBy !== undefined) return [];
    const object = placeableObjectDefinition(registry, row), size = object?.components.placement?.footprint;
    return object?.components.farming?.hut !== true || size === undefined ? [] : [{ id: row.id, door: barnDoor(row, { width: size[0]!.length, height: size.length }) }];
  }).sort((one, two) => one.id < two.id ? -1 : 1).slice(0, most);
}

const placedOn = (ctx: Context, spaceId: number) => [...ctx.db.world_placeable.by_chunk.filter(spaceId)];
const loadOf = ({ carryKind }: FarmhandState): string => carryKind === '' || carryKind === 'hay' ? carryKind : 'goods';
/** Keeps a hand, and what others see of it wherever that has changed. */
export function storeFarmhand(ctx: Context, row: FarmhandRow): void {
  if (ctx.db.farmhand_work.hutId.find(row.hutId) === null) ctx.db.farmhand_work.insert({ ...row }); else ctx.db.farmhand_work.hutId.update({ ...row });
  const { hutId, npcId, spaceId, variant, job } = row, seen = ctx.db.farmhand.hutId.find(hutId), next = { hutId, npcId, spaceId, variant, job, load: loadOf(row) };
  if (seen === null) ctx.db.farmhand.insert(next); else if (seen.job !== next.job || seen.load !== next.load) ctx.db.farmhand.hutId.update(next);
}
export function removeFarmhand(ctx: Context, { hutId, npcId }: Pick<FarmhandRow, 'hutId' | 'npcId'>): void {
  ctx.db.world_npc.id.delete(npcId); ctx.db.farmhand_work.hutId.delete(hutId); ctx.db.farmhand.hutId.delete(hutId);
}
/** The hands of one's own farm and of the farms one belongs to. */
export function ownFarmhandRows(ctx: Pick<Context, 'db' | 'sender'>) {
  const account = accountOf(ctx.sender), farms = new Set([...ctx.db.homestead.by_owner.filter(account), ...ctx.db.homestead_guest.by_guest.filter(account)].map(({ spaceId }) => spaceId));
  return [...farms].flatMap((spaceId) => [...ctx.db.farmhand_work.by_space.filter(spaceId)]);
}

/** Once a second for every farm somebody is on: a hand for each hut, and none for a hut that is gone. */
export function keepFarmhands(services: FarmhandServices, ctx: Context, spaceId: number, authorityTick: bigint): void {
  const registry = services.registry(ctx), rows = [...ctx.db.farmhand_work.by_space.filter(spaceId)], huts = farmhandHuts(registry, placedOn(ctx, spaceId));
  for (const row of rows) if (!huts.some(({ id }) => id === row.hutId)) removeFarmhand(ctx, row);
  for (const { id, door } of huts) {
    const npcId = FARMHAND_FIRST_NPC_ID + id;
    if (!rows.some(({ hutId }) => hutId === id)) storeFarmhand(ctx, { hutId: id, npcId, spaceId, variant: Number(id % BigInt(FARMHAND_VARIANTS)), ...newFarmhand() });
    if (ctx.db.world_npc.id.find(npcId) !== null) continue;
    ctx.db.world_npc.insert({
      id: npcId, kind: 'farmhand', displayName: 'Farmhand', x: door.x, y: door.y, homeX: door.x, homeY: door.y, chunkX: services.chunkAt(door.x), chunkY: services.chunkAt(door.y),
      facing: 'down', moving: false, rider: undefined, wanderDirection: 'stand', nextDecisionTick: authorityTick + 40n, authorityTick,
      health: 100, spaceId, lastHitCritical: false, panicUntilTick: undefined, panicSource: undefined, panicSourceX: 0, panicSourceY: 0, residentAction: '', residentMood: '', deck: false,
    });
  }
}

const middle = (tile: number): number => tile * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
const growthOf = (services: FarmhandServices, ctx: Context, crop: Row<'world_crop'>, soil: Row<'world_soil'>, definition: CropDefinition, tick: bigint) =>
  cropGrowthAt(definition, crop.growthTicks, crop.growthUpdatedAtTick, soil.wateredAtTick, tick, soil.watered,
    services.wateredByItself(ctx, crop.spaceId, crop.tileX, crop.tileY), services.calendarOffset(ctx), winterCover(services.greenhouse(ctx, crop.spaceId), crop));
/** A hand never brings in the finest: the best stars are the farmer's own. */
const labelOf = (registry: ContentRegistry, itemKind: string, stars: number, most: number): string =>
  takesStars(registry, itemKind) ? writeLabel({ stars: Math.min(stars, most) }) ?? '' : '';
const eggsOf = (registry: ContentRegistry, hen: FarmAnimalRow, day: number, most: number) => {
  const laid = animalGoods(registry, livestockOf(registry, hen.species)!, hen, day, { farmingLevel: 0, herdKeeper: 0 });
  return laid === null ? null : { itemKind: laid.itemKind, quantity: laid.quantity, label: labelOf(registry, laid.itemKind, laid.stars, most) };
};

/** Everything this hand could go to now. Only what its job needs is looked at, and nothing another hand is on its way to. */
export function workOnFarm(services: FarmhandServices, ctx: Context, row: FarmhandRow, door: Vec2Fixed, tick: bigint): FarmWork {
  const registry = services.registry(ctx), rules = farmhandRules(registry)!, { spaceId, job } = row;
  const near = (x: number, y: number, tiles: number) => Math.abs(x - door.x) <= tiles * TILE_SIZE_FIXED && Math.abs(y - door.y) <= tiles * TILE_SIZE_FIXED;
  const taken = new Set([...ctx.db.farmhand_work.by_space.filter(spaceId)].flatMap((other) => other.hutId === row.hutId ? [] : [other.errand]));
  const free = <Place extends Errand>(places: readonly Place[]) => places.filter(({ kind, id, x, y }) => near(x, y, rules.workTiles) && !taken.has(`${kind}:${id}`));
  const placed = placedOn(ctx, spaceId).filter(({ carriedBy }) => carriedBy === undefined);
  const day = calendarDay(steadyCalendarAt(services.calendarOffset(ctx), tick));
  const crops = job !== 'water' && job !== 'pick' ? [] : [...ctx.db.world_crop.by_chunk.filter(spaceId)].flatMap((crop) => {
    if (!near(middle(crop.tileX), middle(crop.tileY), rules.workTiles)) return [];
    const soil = ctx.db.world_soil.id.find(crop.id), definition = services.cropDefinition(ctx, spaceId, crop);
    if (soil === null || definition === null || definition.tags?.includes('crop.quest') === true) return [];
    return [{ crop, soil, definition, growth: growthOf(services, ctx, crop, soil, definition, tick), kind: 'crop' as const, id: crop.id, x: middle(crop.tileX), y: middle(crop.tileY) }];
  });
  const ripe = job !== 'pick' ? [] : [
    ...crops.filter(({ growth }) => growth.mature).map(({ crop, soil, definition, kind, id, x, y }) => ({ kind, id, x, y, item: definition.harvestItemKind,
      label: cropLabel(services, ctx, crop, soil, definition, tick) })),
    ...[...ctx.db.world_resource.by_chunk.filter(spaceId)].flatMap((tree) => {
      const harvest = near(middle(tree.tileX), middle(tree.tileY), rules.workTiles) ? runtimeResourceDefinition(registry, tree)?.fruitHarvest : undefined;
      if (harvest === undefined || hangingFruit(tree, harvest, tick, services.calendarOffset(ctx)) < 1) return [];
      const item = harvest.item.slice('item:'.length);
      return [{ kind: 'tree' as const, id: String(tree.id), x: middle(tree.tileX), y: middle(tree.tileY), item, label: labelOf(registry, item, services.fruitStars(ctx, tree, item, tick), rules.mostStars) }];
    }),
  ];
  const dropped = job !== 'carry' ? [] : [...ctx.db.world_item.by_chunk.filter(spaceId)].flatMap((item) => {
    // Tools, lights and what belongs to somebody stay where they are.
    if ((runtimeMaxStack(registry, item.itemKind) ?? 1) < 2 || item.durability !== 0 || tick < item.droppedAtTick + LEFT_LYING_TICKS
      || (item.reservedFor !== undefined && item.reservedUntilTick > tick) || services.expired(ctx, item, tick)
      || registry.items.get(`item:${item.itemKind}`)?.tags.includes('item.quest') === true) return [];
    return [{ kind: 'drop' as const, id: String(item.id), x: item.x, y: item.y, item: item.itemKind, label: item.label ?? '' }];
  });
  const animals = job !== 'feed' ? [] : [...ctx.db.farm_animal.by_space.filter(spaceId)];
  const nests = job !== 'feed' ? [] : placed.flatMap((nest) => {
    if (placeableObjectDefinition(registry, nest)?.components.farming?.nest === undefined) return [];
    const hens = hensOfNest(registry, animals, placed, nest.id);
    if (eggsInNest(registry, hens, steadyCalendarAt(services.calendarOffset(ctx), tick)) < 1) return [];
    return [...new Map(hens.flatMap((hen) => { const eggs = eggsOf(registry, hen, day, rules.mostStars); return eggs === null ? [] : [[`${eggs.itemKind}|${eggs.label}`, eggs] as const]; })).values()]
      .map(({ itemKind, label }) => ({ kind: 'nest' as const, id: String(nest.id), x: middle(nest.tileX), y: middle(nest.tileY), item: itemKind, label }));
  });
  const racks = job !== 'feed' || animals.length === 0 ? [] : feeders(registry, placed).flatMap((rack) => {
    const { capacity } = placeableObjectDefinition(registry, rack)!.components.farming!.feeder!;
    return hayIn(rack) * 4 > capacity * 3 ? [] : [{ kind: 'rack' as const, id: String(rack.id), ...rackPoint(rack) }];
  });
  const chests = placed.flatMap((chest) => {
    if (!near(middle(chest.tileX), middle(chest.tileY), rules.chestTiles)) return [];
    const goods = services.chest(ctx, chest);
    return goods === null ? [] : [{ goods, kind: 'chest' as const, id: String(chest.id), x: middle(chest.tileX), y: middle(chest.tileY) }];
  });
  const stack = carried(row);
  return {
    dry: free(crops.filter(({ growth }) => !growth.mature && !growth.watered && growth.inSeason).map(({ kind, id, x, y }) => ({ kind, id, x, y }))),
    ripe: free(ripe), dropped: free(dropped), nests: free(nests), racks: free(racks),
    hay: job !== 'feed' ? [] : chests.filter(({ goods }) => goods.slots.some((slot) => slot?.itemKind === 'hay')).map(({ id, x, y }) => ({ kind: 'hay' as const, id, x, y })),
    chests: chests.filter(({ goods }) => stack === null || insertItemStackPartial(goods, stack, services.stacks(ctx)).ok).map(({ kind, id, x, y }) => ({ kind, id, x, y })),
    anyChest: chests.length > 0,
  };
}
const carried = (row: FarmhandState): ItemStack | null => row.carryCount < 1 ? null
  : { itemKind: row.carryKind, quantity: row.carryCount, ...(row.carryLabel === '' ? {} : { label: row.carryLabel }) };
function cropLabel(services: FarmhandServices, ctx: Context, crop: Row<'world_crop'>, soil: Row<'world_soil'>, definition: CropDefinition, tick: bigint): string {
  const registry = services.registry(ctx);
  return labelOf(registry, definition.harvestItemKind, cropStars(registry, {
    definition, plantedAtTick: crop.plantedAtTick, growthTicks: crop.growthTicks, growthUpdatedAtTick: crop.growthUpdatedAtTick, composted: crop.composted, strawAtTick: crop.strawAtTick,
    watered: soil.watered, wateredAtTick: soil.wateredAtTick, automaticallyWatered: services.wateredByItself(ctx, crop.spaceId, crop.tileX, crop.tileY),
    calendarOffsetTicks: services.calendarOffset(ctx), greenhouse: services.greenhouse(ctx, crop.spaceId), land: services.landKind(ctx, crop.spaceId, crop.tileX, crop.tileY),
    farmingLevel: 0, authorityTick: tick,
  }).stars, farmhandRules(registry)!.mostStars);
}

/** What a hand has finished happens now, if it still can: somebody else may have been faster. */
function finish(services: FarmhandServices, ctx: Context, row: FarmhandRow, done: Errand, tick: bigint): FarmhandRow {
  const registry = services.registry(ctx), rules = farmhandRules(registry)!, room = rules.basket - row.carryCount;
  const into = (item: string, count: number, label: string): FarmhandRow | null => { const next = basketWith(row, item, count, label); return next === null ? null : { ...row, ...next }; };
  if (done.kind === 'crop') {
    const crop = ctx.db.world_crop.id.find(done.id), soil = ctx.db.world_soil.id.find(done.id);
    const definition = crop === null ? null : services.cropDefinition(ctx, row.spaceId, crop);
    if (crop === null || soil === null || definition === null) return row;
    const growth = growthOf(services, ctx, crop, soil, definition, tick);
    if (row.job === 'water') {
      if (growth.mature || growth.watered) return row;
      ctx.db.world_crop.id.update({ ...crop, growthTicks: growth.growthTicks, growthUpdatedAtTick: tick });
      ctx.db.world_soil.id.update({ ...soil, watered: true, wateredAtTick: tick });
      return row;
    }
    const next = !growth.mature ? null : into(definition.harvestItemKind, definition.harvestQuantity, cropLabel(services, ctx, crop, soil, definition, tick));
    if (next === null) return row;
    ctx.db.world_crop.id.delete(crop.id);
    ctx.db.world_soil.id.update({ ...soil, tilledAtTick: tick });
    return next;
  }
  if (done.kind === 'tree') {
    const tree = ctx.db.world_resource.id.find(BigInt(done.id)), harvest = tree === null ? undefined : runtimeResourceDefinition(registry, tree)?.fruitHarvest;
    const count = tree === null || harvest === undefined ? 0 : Math.min(room, hangingFruit(tree, harvest, tick, services.calendarOffset(ctx)));
    if (tree === null || harvest === undefined || count < 1) return row;
    const item = harvest.item.slice('item:'.length), next = into(item, count, labelOf(registry, item, services.fruitStars(ctx, tree, item, tick), rules.mostStars));
    if (next === null) return row;
    ctx.db.world_resource.id.update(fruitTaken(tree, harvest, tick, count));
    return next;
  }
  if (done.kind === 'drop') {
    const item = ctx.db.world_item.id.find(BigInt(done.id));
    if (item === null || services.expired(ctx, item, tick)) return row;
    const count = Math.min(room, item.quantity), next = count < 1 ? null : into(item.itemKind, count, item.label ?? '');
    if (next === null) return row;
    if (count === item.quantity) ctx.db.world_item.id.delete(item.id); else ctx.db.world_item.id.update({ ...item, quantity: item.quantity - count });
    return next;
  }
  const place = ctx.db.world_placeable.id.find(BigInt(done.id));
  if (place === null || place.carriedBy !== undefined) return row;
  if (done.kind === 'nest') {
    const day = calendarDay(steadyCalendarAt(services.calendarOffset(ctx), tick));
    let next = row;
    for (const hen of hensOfNest(registry, [...ctx.db.farm_animal.by_space.filter(row.spaceId)], placedOn(ctx, row.spaceId), place.id)) {
      const eggs = eggsOf(registry, hen, day, rules.mostStars), more = eggs === null || next.carryCount + eggs.quantity > rules.basket ? null : basketWith(next, eggs.itemKind, eggs.quantity, eggs.label);
      if (more === null) continue;
      ctx.db.farm_animal.npcId.update({ ...givenAnimal(hen, day) });
      next = { ...next, ...more };
    }
    return next;
  }
  if (done.kind === 'rack') {
    const capacity = placeableObjectDefinition(registry, place)?.components.farming?.feeder?.capacity ?? 0;
    const put = row.carryKind === 'hay' ? Math.min(row.carryCount, capacity - hayIn(place)) : 0;
    if (put < 1) return row;
    ctx.db.world_placeable.id.update(withHay(place, hayIn(place) + put));
    return { ...row, ...basketWithout(row, put) };
  }
  const goods = services.chest(ctx, place);
  if (goods === null) return row;
  if (done.kind === 'hay') {
    let count = 0;
    const slots = goods.slots.map((slot) => {
      if (slot?.itemKind !== 'hay' || count >= room) return slot;
      const take = Math.min(slot.quantity, room - count); count += take;
      return take === slot.quantity ? null : { ...slot, quantity: slot.quantity - take };
    });
    const next = count < 1 ? null : into('hay', count, '');
    if (next === null) return row;
    services.putChest(ctx, place, { ...goods, slots });
    return next;
  }
  const stack = carried(row), put = stack === null ? null : insertItemStackPartial(goods, stack, services.stacks(ctx));
  if (put === null || !put.ok) return row;
  services.putChest(ctx, place, put.container);
  return { ...row, ...basketWithout(row, put.insertedQuantity) };
}

/** One hand, one tick. Rows are written only when something about them changed. */
export function workFarmhand(services: FarmhandServices, ctx: Context, row: FarmhandRow, npc: Row<'world_npc'>, step: { readonly authorityTick: bigint; readonly calendarTick: bigint; readonly wageTick?: bigint; readonly collision: () => CollisionMap }): boolean {
  const rules = farmhandRules(services.registry(ctx));
  if (rules === null) return false;
  const door = { x: npc.homeX, y: npc.homeY };
  const next = stepFarmhand(rules, row, { id: npc.id, position: { x: npc.x, y: npc.y }, facing: npc.facing as NpcFacing, moving: npc.moving, activity: npc.wanderDirection, nextDecisionTick: Number(npc.nextDecisionTick) },
    { authorityTick: Number(step.authorityTick), calendarTick: step.calendarTick, ...(step.wageTick === undefined ? {} : { wageTick: step.wageTick }), door, get collision() { return step.collision(); }, work: () => workOnFarm(services, ctx, row, door, step.authorityTick) });
  const hand = { ...row, ...next.hand }, after = next.done === null ? hand : finish(services, ctx, hand, next.done, step.authorityTick);
  if (next.hand !== row || next.done !== null) storeFarmhand(ctx, after);
  const { walker } = next;
  if (walker.position.x === npc.x && walker.position.y === npc.y && walker.facing === npc.facing && walker.moving === npc.moving
    && walker.activity === npc.wanderDirection && walker.nextDecisionTick === Number(npc.nextDecisionTick)) return false;
  services.updateNpc(ctx, { ...npc, x: walker.position.x, y: walker.position.y, chunkX: services.chunkAt(walker.position.x), chunkY: services.chunkAt(walker.position.y),
    facing: walker.facing, moving: walker.moving, wanderDirection: walker.activity, nextDecisionTick: BigInt(walker.nextDecisionTick), authorityTick: step.authorityTick });
  return true;
}
export { INSIDE_HUT };
