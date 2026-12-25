/**
 * The world's own look at a content change before it takes it (BUG-161): no definition may go, or be retired, while a player still carries, wears,
 * stores or sends the thing, or while it stands or grows in the world. Without its definition a thing is stuck: it cannot be moved, used, dropped
 * or picked up, and a chest cannot be opened. It reads every table, also those nobody else may read, for a change and for taking one back alike,
 * and there is no way round it. The answer names things and numbers, never players.
 *
 * A quest holds a change back while somebody is in the middle of it: it would stand in their log with nobody to hand it in to, and what was given for
 * it would be lost. Who has finished it has their reward and lets it go. What else somebody knows (recipes, spells) is no belonging and does not hold
 * a change back; neither does the stock of the towns.
 */
import {
  isPlantedFruitTreeId, runtimeItemDefinition, runtimeNpcDefinition, runtimeNpcMount, runtimeObjectDefinition, runtimeResourceDefinition, runtimeUpgradeDefinition,
  type ContentRegistry,
} from '@orchard/sim';
import type { CommercialShipment, DeliveryLedger, WarehouseState } from '@orchard/sim/living/freight';
import { legacyPlayerStorage } from '../container-cells.js';
import type { WorldReducerContext } from '../index.js';

type Db = Pick<WorldReducerContext['db'], 'player_container_cell' | 'inventory_cursor' | 'inventory_overflow' | 'player_trade_offer' | 'player_cooking_job' | 'bookbinding_job' | 'outdoor_reward_claim'
  | 'inventory_migration' | 'player_survival' | 'inventory_slot' | 'hearth_stash_slot' | 'placeable_container_cell' | 'placeable_container_copy' | 'world_placeable_slot'
  | 'world_chest' | 'world_chest_slot' | 'chest_migration_mapping' | 'world_item' | 'world_projectile' | 'ship_hold' | 'parcel' | 'container' | 'freight_lot' | 'workshop' | 'rail_network'
  | 'world_placeable' | 'player_quest' | 'world_combat_target' | 'world_crop' | 'world_resource' | 'world_npc' | 'homestead_upgrade'> & {
  readonly player_guild?: Pick<WorldReducerContext['db']['player_guild'], 'iter'>;
};

/** Where things are, in the words of the answer. */
export type InUsePlace = 'carried' | 'worn' | 'in storage' | 'on the ground' | 'on ships' | 'on the way or in a warehouse' | 'in workshops' | 'on trains' | 'offered in a trade' | 'being made' | 'waiting to be collected'
  | 'placed' | 'growing' | 'bought for a homestead' | 'under way' | 'joined';
export interface ContentInUse { readonly id: string; readonly name: string; readonly places: ReadonlyMap<InUsePlace, number> }

interface Goods { readonly itemKind: string; readonly quantity: number }
interface Named { readonly id: string; readonly displayName: string }

/** Every pile of goods in the stored state of a workshop or a railway, also in the forms of earlier versions: `{ kind, count }`, however deep. */
function* piles(value: unknown): Generator<Goods> {
  if (typeof value !== 'object' || value === null) return;
  const { kind, count } = value as { readonly kind?: unknown; readonly count?: unknown };
  if (typeof kind === 'string' && typeof count === 'number') yield { itemKind: kind, quantity: count };
  for (const inner of Object.values(value)) yield* piles(inner);
}

/** Goods of a freight row that lie in no other table: the stock of a warehouse, or a load on the cart. A load on a ship is in its hold. */
function freightGoods(ledger: string): readonly Goods[] {
  const row = JSON.parse(ledger) as Partial<WarehouseState> & Partial<CommercialShipment> & Partial<DeliveryLedger>;
  if (row.stock !== undefined) return row.stock.map(({ itemKind, available, reserved }) => ({ itemKind, quantity: available + reserved }));
  if (row.kind === 'commercial_shipment') return row.status === 'cart_in_transit' || row.status === 'returning_by_cart' ? [{ itemKind: row.itemKind!, quantity: row.quantity! }] : [];
  const { bins = [], jobs = [] } = row;
  return [...bins.map(({ item, units }) => ({ itemKind: item, quantity: units })),
    ...jobs.filter(({ phase }) => phase === 'carrying' || phase === 'returning').map(({ source, quantity }) => ({ itemKind: bins.find(({ id }) => id === source)?.item ?? '', quantity }))];
}

/** Everything that the change takes the definition from although it is in use, with where it is and how many. Empty when the change may be taken. */
export function contentInUse(db: Db, before: ContentRegistry, after: ContentRegistry): readonly ContentInUse[] {
  // Only what is gone or newly retired can hold a change back. Most changes take nothing away: then not one table is read.
  const gone = new Set([...before.definitions.values()].filter(({ id, retired }) => { const next = after.definitions.get(id); return retired !== true && (next === undefined || next.retired === true); }).map(({ id }) => id as string));
  if (gone.size === 0) return [];
  const found = new Map<string, { readonly name: string; readonly places: Map<InUsePlace, number> }>();
  const add = ({ id, displayName }: Named, where: InUsePlace, many: number): void => {
    const thing = found.get(id) ?? { name: displayName, places: new Map<InUsePlace, number>() }; found.set(id, thing); thing.places.set(where, (thing.places.get(where) ?? 0) + many);
  };
  const some = (kind: string): boolean => [...gone].some(id => id.startsWith(`${kind}:`));
  const things = new Map<string, Named | null>();
  const goods = (rows: Iterable<Goods>, where: InUsePlace): void => {
    for (const { itemKind, quantity } of rows) {
      if (quantity <= 0) continue;
      let thing = things.get(itemKind);
      if (thing === undefined) { const id = `item:${itemKind}`, item = gone.has(id) ? runtimeItemDefinition(before, itemKind) : null; thing = item === null ? null : { id, displayName: item.displayName }; things.set(itemKind, thing); }
      if (thing !== null) add(thing, where, quantity);
    }
  };
  /** A row whose definition was found before and is not found now. A row may still be read by its older name, so both are asked the same way as the game asks. */
  const stands = (was: Named | null, is: unknown, where: InUsePlace): void => { if (was !== null && gone.has(was.id) && is === null) add(was, where, 1); };

  if (some('item')) {
    for (const row of db.player_container_cell.iter()) goods([row], row.container === 'stash' ? 'in storage' : row.container === 'equipment' ? 'worn' : 'carried');
    goods(db.inventory_cursor.iter(), 'carried');
    goods(db.inventory_overflow.iter(), 'waiting to be collected');
    // Somebody who has not been here since the storage was rebuilt still has everything in the old tables; for everybody else those are copies.
    for (const { identity } of legacyPlayerStorage(db)) { goods(db.inventory_slot.by_identity.filter(identity), 'carried'); goods(db.hearth_stash_slot.by_identity.filter(identity), 'in storage'); }
    goods(db.placeable_container_cell.iter(), 'in storage');
    for (const row of db.world_placeable_slot.iter()) if (db.placeable_container_copy.placeableId.find(row.placeableId) === null) goods([row], 'in storage');
    for (const row of db.world_chest_slot.iter()) if (db.chest_migration_mapping.chestId.find(row.chestId) === null) goods([row], 'in storage');
    goods(db.world_item.iter(), 'on the ground');
    for (const { ammunitionItemKind } of db.world_projectile.iter()) goods([{ itemKind: ammunitionItemKind, quantity: 1 }], 'on the ground');
    // A hold with a number has its goods in the shared table; the list in its row is a copy of them.
    for (const { cells, container } of db.ship_hold.iter()) if (container === undefined) goods(cells, 'on ships');
    for (const { ledger } of db.freight_lot.iter()) goods(freightGoods(ledger), 'on the way or in a warehouse');
    // A parcel is the sender's or the friend's until somebody takes it out of the post.
    goods(db.parcel.iter(), 'on the way or in a warehouse');
    goods(db.player_trade_offer.iter(), 'offered in a trade');
    for (const { inputKind, outputKind, quantity } of db.player_cooking_job.iter()) goods([...new Set([inputKind, outputKind])].map(itemKind => ({ itemKind, quantity })), 'being made');
    for (const { outputItemKind, inputsJson } of db.bookbinding_job.iter()) {
      goods([{ itemKind: outputItemKind, quantity: 1 }, ...(JSON.parse(inputsJson) as Goods[])], 'being made');
    }
    for (const { claimed, itemsJson } of db.outdoor_reward_claim.iter()) if (!claimed) goods(JSON.parse(itemsJson) as Goods[], 'waiting to be collected');
    for (const { stateJson } of db.rail_network.iter()) goods(piles((JSON.parse(stateJson) as { readonly trains?: unknown }).trains), 'on trains');
  }
  if (some('item') || some('machine')) for (const { stateJson } of db.workshop.iter()) {
    const { machines = [] } = JSON.parse(stateJson) as { readonly machines?: readonly { readonly kind: string }[] };
    goods(piles(machines), 'in workshops');
    for (const { kind } of machines) { const machine = before.machines.get(`machine:${kind}`); if (machine !== undefined && gone.has(machine.id)) add(machine, 'placed', 1); }
  }
  if (some('object')) {
    for (const row of db.world_placeable.iter()) stands(runtimeObjectDefinition(before, row), runtimeObjectDefinition(after, row), row.carriedBy === undefined ? 'placed' : 'carried');
    // Packed: it is a thing in a slot now and comes back as this object.
    for (const { kind, stateJson } of db.container.iter()) if (kind === 'packed') {
      const row = JSON.parse(stateJson) as { readonly kind: string; readonly definitionId: string };
      stands(runtimeObjectDefinition(before, row), runtimeObjectDefinition(after, row), 'in storage');
    }
    for (const row of db.world_combat_target.iter()) stands(runtimeObjectDefinition(before, row), runtimeObjectDefinition(after, row), row.carriedBy === undefined ? 'placed' : 'carried');
    for (const row of db.world_chest.iter()) if (db.chest_migration_mapping.chestId.find(row.id) === null) stands(runtimeObjectDefinition(before, { kind: 'chest' }), runtimeObjectDefinition(after, { kind: 'chest' }), row.carriedBy === undefined ? 'placed' : 'carried');
  }
  if (some('crop')) for (const { cropKind } of db.world_crop.iter()) {
    const crop = before.crops.get(`crop:${cropKind}`); if (crop !== undefined && gone.has(crop.id)) add(crop, 'growing', 1);
  }
  // The trees and rocks of the wild come from the map and belong to nobody. A tree that a player planted is theirs.
  if (some('resource')) for (const row of db.world_resource.iter()) if (isPlantedFruitTreeId(row.id)) stands(runtimeResourceDefinition(before, row), runtimeResourceDefinition(after, row), 'growing');
  if (some('npc')) for (const row of db.world_npc.iter()) if (runtimeNpcMount(before, row)?.adapter === 'boat') stands(runtimeNpcDefinition(before, row), runtimeNpcDefinition(after, row), 'placed');
  if (some('upgrade')) for (const { upgradeKind } of db.homestead_upgrade.iter()) stands(runtimeUpgradeDefinition(before, upgradeKind), runtimeUpgradeDefinition(after, upgradeKind), 'bought for a homestead');
  // Taken and not yet handed in, also when everything is done.
  if (some('quest')) for (const { questId, state } of db.player_quest.iter()) {
    const quest = before.quests.get(`quest:${questId}`); if (state !== 'turned_in' && quest !== undefined && gone.has(quest.id)) add({ id: quest.id, displayName: quest.title }, 'under way', 1);
  }
  if (some('guild') && db.player_guild !== undefined) for (const { guildId, state } of db.player_guild.iter()) {
    const guild = before.guilds.get(guildId); if (state !== 'none' && guild !== undefined && gone.has(guild.id)) add({ id: guild.id, displayName: guild.displayName }, 'joined', 1);
  }
  return [...found].map(([id, { name, places }]) => ({ id, name, places })).sort((a, b) => a.id.localeCompare(b.id));
}

export const CONTENT_IN_USE = 'content_in_use: ';
/** Enough to see what is wrong; the rest is counted. */
const NAMED = 12;
/** "content_in_use: Try apple (9 carried, 7 in storage); Try chest (1 carried, 1 placed)". The chest in the bag and the one that stands are one thing to a reader. */
export function contentInUseRefusal(things: readonly ContentInUse[]): string {
  const byName = new Map<string, Map<InUsePlace, number>>();
  for (const { name, places } of things) { const all = byName.get(name) ?? new Map<InUsePlace, number>(); byName.set(name, all); for (const [where, many] of places) all.set(where, (all.get(where) ?? 0) + many); }
  const said = [...byName].map(([name, places]) => `${name} (${[...places].map(([where, many]) => `${many} ${where}`).join(', ')})`), more = said.length - NAMED;
  return CONTENT_IN_USE + said.slice(0, NAMED).join('; ') + (more > 0 ? `; and ${more} more` : '');
}

/** Throws the clear answer when the change takes something away that is in use. */
export function requireContentUnused(db: Db, before: ContentRegistry, after: ContentRegistry, refuse: (message: string) => Error): void {
  const things = contentInUse(db, before, after);
  if (things.length > 0) throw refuse(contentInUseRefusal(things));
}
