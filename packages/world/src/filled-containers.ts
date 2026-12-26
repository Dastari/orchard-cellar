import {
  buildDenseContainer,
  containerCellStack,
  diffDenseContainer,
  GRIMOIRE_CHAPTER_TAG,
  insertItemStackPartial,
  isVacantCellStack,
  runtimeItemContainerSize,
  runtimeItemDefinition,
  runtimeItemHolds,
  runtimeStoredStackCodec,
  type ContainerCellRow,
  type ContainerCellStack,
  type ContainerSnapshot,
  type ContentRegistry,
  type ItemContainerContentResolver,
  type ItemHolds,
  type ItemStack,
  type SparseContainerBuild,
  type StoredStackCodec,
} from '@orchard/sim';
import { applyPlaceableContainerWrites, hasContents, placeableCellRows, putPlaceableCell, type PlaceableCellRow } from './container-cells.js';
import type { WorldReducerContext } from './index.js';

/**
 * Storage inside storage (Craft-D5): how a container keeps what lies in it while it is carried, packed or shipped.
 *
 * The contents never move, only their name does. Goods are `placeable_container_cell` rows under a number; the stack
 * that is the container says that number in `contents`. Packing a chest deletes its `world_placeable` row and leaves
 * its goods where they are, and setting it down brings the row back under the same number. So no move copies goods.
 *
 * Errors are plain `Error(code)`; the world rethrows them as `SenderError`. A refused reducer writes nothing at all.
 */

type Db = WorldReducerContext['db'];
type Identity = WorldReducerContext['sender'];
type PlaceableRow = NonNullable<ReturnType<Db['world_placeable']['id']['find']>>;
type HoldRow = NonNullable<ReturnType<Db['ship_hold']['id']['find']>>;
export type ContainerRow = NonNullable<ReturnType<Db['container']['id']['find']>>;
export type ContainerKind = 'packed' | 'pouch' | 'hold';

function fail(code: string): never { throw new Error(code); }

/** Numbers of everything that was never a placed object, far above every `world_placeable` id. */
export const CONTAINER_NUMBER_BASE = 1n << 62n;

type NumberDb = Pick<Db, 'container'>;

function insertContainer(db: NumberDb, row: Omit<ContainerRow, 'id'>): ContainerRow {
  if (db.container.number.find(row.number) !== null) fail('container_number_taken');
  return db.container.insert({ id: 0n, ...row });
}

/** A new number for a pouch or a hold. It is made from the row's own id, so it is never given out twice. */
export function newContainer(db: NumberDb, kind: Exclude<ContainerKind, 'packed'>, itemKind: string, owner: Identity): bigint {
  const row = insertContainer(db, { number: 0n, kind, itemKind, owner, stateJson: '{}' });
  const number = CONTAINER_NUMBER_BASE + row.id;
  db.container.id.update({ ...row, number });
  return number;
}

/** Gives a number back. Only an empty container may lose it. */
export function endContainer(db: Pick<Db, 'container' | 'placeable_container_cell'>, number: bigint): void {
  if (placeableCellRows(db, number).length > 0) fail('container_not_empty');
  const row = db.container.number.find(number);
  if (row === null) fail('container_missing');
  db.container.id.delete(row.id);
}

// --- packed objects ---

type PackDb = Pick<Db, 'container' | 'placeable_container_cell' | 'world_placeable' | 'world_placeable_damage'
  | 'world_placeable_build' | 'active_placeable' | 'object_lifecycle_state' | 'entity_timer' | 'station_fire'>;

interface PackedState {
  readonly kind: string;
  readonly definitionId: string;
  readonly facing: string;
  readonly lit: boolean;
  readonly stateJson: string;
  readonly hits?: number;
  /** The space and the tick it was built in, for objects that keep a build record. */
  readonly built?: { readonly spaceId: number; readonly tick: string };
}

/** Something is being made in it, or it runs by a clock of its own: it cannot be packed. */
export function objectAtWork(db: Pick<PackDb, 'object_lifecycle_state' | 'entity_timer' | 'station_fire'>, row: PlaceableRow): boolean {
  return row.barrelSealedTick !== undefined || row.cookStartTick !== undefined || row.smeltStartTick !== undefined
    || row.processStartTick !== undefined || db.station_fire.placeableId.find(row.id) !== null
    || db.object_lifecycle_state.placeableId.find(row.id) !== null
    || [...db.entity_timer.by_entity.filter(row.id)].length > 0;
}

/** Takes a placed or carried object out of the world and returns it as a stack. Its goods stay where they are, under
 * its number. The caller has made sure that its cells are the live ones and that it may be taken at all. An empty one
 * is an ordinary item, without a number. */
export function packObject(db: PackDb, row: PlaceableRow, itemKind: string): ItemStack {
  if (objectAtWork(db, row)) fail('container_at_work');
  const filled = placeableCellRows(db, row.id).some(cell => !isVacantCellStack(cell));
  const damage = db.world_placeable_damage.placeableId.find(row.id);
  const build = db.world_placeable_build.placeableId.find(row.id);
  if (filled) {
    const state: PackedState = {
      kind: row.kind, definitionId: row.definitionId, facing: row.facing, lit: row.lit, stateJson: row.stateJson,
      ...(damage === null ? {} : { hits: damage.hits }),
      ...(build === null ? {} : { built: { spaceId: build.spaceId, tick: build.placedAtTick.toString() } }),
    };
    insertContainer(db, { number: row.id, kind: 'packed', itemKind, owner: row.placedBy, stateJson: JSON.stringify(state) });
  }
  for (const active of [...db.active_placeable.by_placeable.filter(row.id)]) db.active_placeable.identity.delete(active.identity);
  if (damage !== null) db.world_placeable_damage.placeableId.delete(row.id);
  if (build !== null) db.world_placeable_build.placeableId.delete(row.id);
  db.world_placeable.id.delete(row.id);
  return { itemKind, quantity: 1, lit: true, ...(filled ? { contents: row.id } : {}) };
}

export interface ArmsPosition {
  readonly identity: Identity;
  readonly tileX: number;
  readonly tileY: number;
  readonly chunkX: number;
  readonly chunkY: number;
  readonly spaceId: number;
}

/** Puts a packed object back into the world, into the arms of whoever takes it. The caller deletes the stack. */
export function unpackObject(db: PackDb, number: bigint, { identity, ...place }: ArmsPosition): PlaceableRow {
  const row = db.container.number.find(number);
  if (row === null || row.kind !== 'packed') fail('container_missing');
  if (db.world_placeable.id.find(number) !== null) fail('container_number_taken');
  const state = JSON.parse(row.stateJson) as PackedState;
  const placed = db.world_placeable.insert({
    id: number, kind: state.kind, definitionId: state.definitionId, ...place, carriedBy: identity,
    placedBy: row.owner, facing: state.facing, open: false, lit: state.lit, stateJson: state.stateJson,
    smeltStartTick: undefined, barrelSealedTick: undefined, barrelSealedBy: undefined,
    cookStartTick: undefined, cookStartedBy: undefined, cookInputKind: undefined,
    processStartTick: undefined, processStartedBy: undefined, processInputKind: undefined,
  });
  if (state.hits !== undefined) db.world_placeable_damage.insert({ placeableId: number, hits: state.hits });
  if (state.built !== undefined) {
    db.world_placeable_build.insert({
      placeableId: number, spaceId: state.built.spaceId, placedBy: row.owner, placedAtTick: BigInt(state.built.tick),
    });
  }
  db.container.id.delete(row.id);
  return placed;
}

// --- pouches ---

/** The id of a pouch that lies in a slot of another container, such as `pouch:hotbar:3`. Nothing is stored for it: who
 * may use the slot may look into the pouch, and whoever takes the pouch away takes its window away too. */
export function pouchAddress(container: string, index: number): string {
  return `pouch:${container}:${index}`;
}

export function pouchPlace(address: string): { readonly container: string; readonly index: number } | null {
  const match = /^pouch:(.+):(\d{1,9})$/u.exec(address);
  return match === null ? null : { container: match[1]!, index: Number(match[2]) };
}

export interface OpenPouch {
  readonly place: { readonly container: string; readonly index: number };
  /** The pouch itself, as it lay in its slot. */
  readonly stack: ItemStack;
  readonly container: ContainerSnapshot;
  readonly build: SparseContainerBuild<PlaceableCellRow>;
}

/** Looks into the pouch at `address`, or null when nothing there can be opened. A small container without a list of
 * what it takes stays shut. */
export function loadPouch(
  db: Pick<Db, 'placeable_container_cell'>, address: string, containers: Readonly<Record<string, ContainerSnapshot>>,
  registry: ContentRegistry,
): OpenPouch | null {
  const place = pouchPlace(address);
  const holder = place === null ? undefined : containers[place.container];
  const stack = place === null ? null : holder?.slots[place.index] ?? null;
  if (place === null || holder === undefined || stack === null || stack.quantity !== 1) return null;
  const size = runtimeItemContainerSize(registry, stack.itemKind), holds = runtimeItemHolds(registry, stack.itemKind);
  if (size !== 'small' || holds?.places === undefined || holds.takes === undefined) return null;
  const build = buildDenseContainer({
    id: address, capacity: holds.places, size, goods: holds, codec: runtimeStoredStackCodec(registry),
    cells: stack.contents === undefined ? [] : placeableCellRows(db, stack.contents),
  });
  return { place, stack, build, container: { ...build.container, lyingIn: holder.size ?? null } };
}

/** Whether the goods in a part that only changes while its player rests are others than before. Putting them in another
 * order is no change. */
function changesAtRest(before: ContainerSnapshot, after: ContainerSnapshot): boolean {
  let first = 0;
  for (const part of (before.goods as ItemHolds | undefined)?.parts ?? []) {
    const goods = ({ slots }: ContainerSnapshot) => slots.slice(first, first + part.places)
      .flatMap(slot => slot === null ? [] : [`${slot.itemKind} ${slot.quantity} ${slot.durability ?? 0} ${slot.contents ?? ''}`]).sort().join();
    if (part.resting === true && goods(before) !== goods(after)) return true;
    first += part.places;
  }
  return false;
}

/** Stores what changed in open pouches and returns the containers they lie in with the pouches' numbers brought up to
 * date: the first thing in gives a pouch its number, the last one out takes it away. An open pouch does not move.
 * `resting` answers whether the player rests now; only then may something go into a part that asks for it, or out of it. */
export function settlePouches(
  db: Pick<Db, 'container' | 'placeable_container_cell'>, pouches: readonly OpenPouch[],
  containers: Readonly<Record<string, ContainerSnapshot>>, owner: Identity, codec: StoredStackCodec, resting: () => boolean,
): Readonly<Record<string, ContainerSnapshot>> {
  let next = containers;
  for (const { place, stack, build, container } of pouches) {
    const after = next[container.id], holder = next[place.container], now = holder?.slots[place.index];
    if (after === undefined || holder === undefined) fail('container_not_found');
    if (now == null || now.itemKind !== stack.itemKind || now.contents !== stack.contents || now.quantity !== 1) fail('slot_rejects_item');
    const writes = diffDenseContainer(build, after, codec);
    if (writes.upserts.length === 0 && writes.deletes.length === 0) continue;
    if (changesAtRest(container, after) && !resting()) fail('not_resting');
    // Goods past the last place, after a pouch became smaller, stay in it until they are taken out.
    const filled = after.slots.some(slot => slot !== null) || build.spill.length > 0;
    const number = stack.contents ?? newContainer(db, 'pouch', stack.itemKind, owner);
    applyPlaceableContainerWrites(db, number, writes);
    if (!filled) endContainer(db, number);
    const slots = [...holder.slots];
    const holding: ItemStack = { ...now, contents: number };
    if (!filled) delete (holding as { contents?: bigint }).contents;
    slots[place.index] = holding;
    next = { ...next, [place.container]: { ...holder, slots } };
  }
  return next;
}

/** The first pouch in these containers that gathers such goods by itself and has room, and what lies in it then. */
export function gatheringPouch(
  db: Pick<Db, 'placeable_container_cell'>, containers: Readonly<Record<string, ContainerSnapshot>>, registry: ContentRegistry, stack: ItemStack, content: ItemContainerContentResolver,
): { readonly pouch: OpenPouch; readonly after: ContainerSnapshot; readonly taken: number } | null {
  if (stack.contents !== undefined) return null;
  for (const [id, { slots }] of Object.entries(containers)) for (const [index, holder] of slots.entries()) {
    if (holder === null || runtimeItemHolds(registry, holder.itemKind)?.gathers !== true) continue;
    const pouch = loadPouch(db, pouchAddress(id, index), containers, registry);
    const put = pouch === null ? null : insertItemStackPartial(pouch.container, stack, content);
    if (pouch !== null && put?.ok === true) return { pouch, after: put.container, taken: put.insertedQuantity };
  }
  return null;
}

/** The goods in the pouches among `rows`, pouch by pouch, of one kind or of every kind: what somebody can use up without
 * opening them, such as the arrows for a bow. */
export function pouchGoods<Row extends { readonly itemKind: string; readonly contents?: bigint | undefined }>(
  db: Pick<SightDb, 'placeable_container_cell'>, registry: ContentRegistry, rows: Iterable<Row>, itemKind?: string,
): { readonly pouch: Row; readonly cell: PlaceableCellRow }[] {
  const goods: { readonly pouch: Row; readonly cell: PlaceableCellRow }[] = [];
  for (const pouch of rows) {
    if (pouch.contents === undefined || runtimeItemContainerSize(registry, pouch.itemKind) !== 'small') continue;
    const cells = [...db.placeable_container_cell.by_placeable.filter(pouch.contents)].sort((left, right) => left.index - right.index);
    for (const cell of cells) if ((itemKind === undefined || cell.itemKind === itemKind) && cell.quantity > 0) goods.push({ pouch, cell });
  }
  return goods;
}

/** True when a filled pouch/grimoire holds any bound chapter (`spell.chapter`): it cannot be traded until taken out. */
export function containerHoldsSpellChapter(
  db: Pick<Db, 'placeable_container_cell'>, registry: ContentRegistry, contents: bigint | undefined,
): boolean {
  if (contents === undefined) return false;
  for (const cell of db.placeable_container_cell.by_placeable.filter(contents)) {
    if (cell.quantity > 0 && runtimeItemDefinition(registry, cell.itemKind)?.tags.includes(GRIMOIRE_CHAPTER_TAG) === true) {
      return true;
    }
  }
  return false;
}

/** Uses up some of the goods in a pouch. True when that was the last of them: then the number is gone, and the caller
 * takes it off the pouch. */
export function useFromPouch(db: Pick<Db, 'container' | 'placeable_container_cell'>, cell: PlaceableCellRow, quantity: number): boolean {
  if (quantity > cell.quantity) fail('insufficient_items');
  putPlaceableCell(db, cell.placeableId, cell.index, quantity === cell.quantity ? null : { ...cell, quantity: cell.quantity - quantity });
  if (placeableCellRows(db, cell.placeableId).length > 0) return false;
  endContainer(db, cell.placeableId);
  return true;
}

// --- holds ---

type HoldDb = Pick<Db, 'ship_hold' | 'container' | 'placeable_container_cell' | 'inventory_overflow' | 'inventory_overflow_retry'>;
export type HoldCell = ContainerCellRow;
/** A hold with everything that lies in it, whatever the stored list says. */
export type OpenHold = Omit<HoldRow, 'cells'> & { readonly cells: HoldCell[]; readonly container: bigint };

function plainCells(cells: readonly HoldCell[]): HoldRow['cells'] {
  return cells.filter(cell => cell.contents === undefined)
    .map(({ index, itemKind, quantity, durability, lit }) => ({ index, itemKind, quantity, durability, lit }));
}

function samePlainCells(left: HoldRow['cells'], right: HoldRow['cells']): boolean {
  const key = (cells: HoldRow['cells']) => JSON.stringify([...cells].sort((a, b) => a.index - b.index)
    .map(({ index, itemKind, quantity, durability, lit }) => [index, itemKind, quantity, durability, lit]));
  return key(left) === key(right);
}

function storedHoldCells(db: Pick<Db, 'placeable_container_cell'>, number: bigint): HoldCell[] {
  return placeableCellRows(db, number).map(row => ({ index: row.index, ...containerCellStack(row) }));
}

/** What lies in a hold, without writing anything. */
export function readHoldCells(db: Pick<Db, 'placeable_container_cell'>, hold: HoldRow): readonly HoldCell[] {
  return hold.container === undefined ? hold.cells : storedHoldCells(db, hold.container);
}

function toOverflow(db: Pick<HoldDb, 'inventory_overflow' | 'inventory_overflow_retry'>, owner: Identity, cells: readonly ContainerCellStack[]): void {
  for (const { itemKind, quantity, durability, lit, contents, label } of cells) {
    db.inventory_overflow.insert({ id: 0n, identity: owner, itemKind, quantity, durability, lit, contents, label });
  }
  if (cells.length > 0 && db.inventory_overflow_retry.identity.find(owner) !== null) db.inventory_overflow_retry.identity.delete(owner);
}

/** Every use of a hold begins here. The first one moves its goods from the list inside the row to cells under a number
 * of its own, once. The list stays and is kept up to date (`writeHold`), so an older version of the game still finds
 * the plain goods. If such a version has run since and changed the list, its list counts for the plain goods, and what
 * is filled stays; what has lost its place to them waits in the owner's overflow. */
export function openHold(db: HoldDb, hold: HoldRow, itemKind = 'ship'): OpenHold {
  if (hold.container === undefined) {
    const number = newContainer(db, 'hold', itemKind, hold.owner);
    for (const cell of hold.cells) putPlaceableCell(db, number, cell.index, cell);
    const moved = { ...hold, container: number };
    db.ship_hold.id.update(moved);
    return { ...moved, cells: storedHoldCells(db, number) };
  }
  const number = hold.container;
  const cells = storedHoldCells(db, number);
  if (samePlainCells(plainCells(cells), hold.cells)) return { ...hold, container: number, cells };
  const taken = new Set(hold.cells.map(cell => cell.index));
  for (const cell of cells) if (cell.contents === undefined || taken.has(cell.index)) putPlaceableCell(db, number, cell.index, null);
  for (const cell of hold.cells) putPlaceableCell(db, number, cell.index, cell);
  toOverflow(db, hold.owner, cells.filter(cell => cell.contents !== undefined && taken.has(cell.index)));
  return { ...hold, container: number, cells: storedHoldCells(db, number) };
}

/** Stores the goods of an open hold: the changed cells, and the list for an older version. */
export function writeHold(db: HoldDb, hold: OpenHold, cells: readonly HoldCell[]): void {
  const before = new Map(hold.cells.map(cell => [cell.index, cell]));
  const after = new Set(cells.map(cell => cell.index));
  for (const index of before.keys()) if (!after.has(index)) putPlaceableCell(db, hold.container, index, null);
  for (const cell of cells) putPlaceableCell(db, hold.container, cell.index, cell);
  db.ship_hold.id.update({ ...hold, cells: plainCells(cells) });
}

/** The ship is gone: its goods wait for the owner, filled containers with everything in them. */
export function recoverHold(db: HoldDb, row: HoldRow): void {
  const hold = openHold(db, row);
  toOverflow(db, hold.owner, hold.cells);
  for (const cell of hold.cells) putPlaceableCell(db, hold.container, cell.index, null);
  endContainer(db, hold.container);
  db.ship_hold.id.delete(hold.id);
}

// --- railway wagons ---

/** The part of a freight car that has to do with chests. Its counted goods stay in `cargo`, where every loader finds
 * them, with one place less for each chest. */
export interface WagonHold {
  hold?: string;
  readonly cargo: { slots: number; readonly stacks: readonly unknown[] };
}
type WagonDb = Pick<Db, 'container' | 'placeable_container_cell'>;

const FREIGHT_CAR = 'freight_car';

/** Puts a chest into a car. The first one gives the car its number. */
export function stowInWagon(db: WagonDb, car: WagonHold, stack: ContainerCellStack, places: number, owner: Identity): void {
  if (car.cargo.stacks.length >= car.cargo.slots) fail('container_full');
  const number = car.hold === undefined ? newContainer(db, 'hold', FREIGHT_CAR, owner) : BigInt(car.hold);
  const taken = new Set(placeableCellRows(db, number).map(cell => cell.index));
  const place = Array.from({ length: places }, (_, index) => index).find(index => !taken.has(index));
  if (place === undefined) fail('container_full');
  putPlaceableCell(db, number, place, stack);
  car.hold = number.toString();
  car.cargo.slots -= 1;
}

/** Takes a chest out of a car. The last one takes the car's number with it. */
export function takeFromWagon(db: WagonDb, car: WagonHold, place: number): ContainerCellStack {
  const number = car.hold === undefined ? null : BigInt(car.hold);
  const cell = number === null ? undefined : placeableCellRows(db, number).find(row => row.index === place);
  if (number === null || cell === undefined) fail('container_missing');
  putPlaceableCell(db, number, place, null);
  car.cargo.slots += 1;
  if (placeableCellRows(db, number).length === 0) {
    endContainer(db, number);
    delete car.hold;
  }
  return containerCellStack(cell);
}

// --- what everybody can check ---

type EveryStackDb = Pick<Db, 'player_container_cell' | 'placeable_container_cell' | 'inventory_overflow' | 'inventory_cursor'
  | 'player_trade_offer' | 'ship_hold' | 'rail_network' | 'container' | 'world_placeable'>;

/** The numbers of the holds in one stored railway. */
export function wagonHolds(stateJson: string): readonly bigint[] {
  const { trains = [] } = JSON.parse(stateJson) as { readonly trains?: readonly { readonly cars: readonly { readonly hold?: string }[] }[] };
  return trains.flatMap(train => train.cars.flatMap(car => car.hold === undefined ? [] : [BigInt(car.hold)]));
}

/** How often each number is named: by a stack, a ship or a wagon. */
export function containerClaims(db: Omit<EveryStackDb, 'container' | 'world_placeable'>): Map<bigint, number> {
  const claims = new Map<bigint, number>();
  const claim = (number: bigint | undefined) => { if (number !== undefined) claims.set(number, (claims.get(number) ?? 0) + 1); };
  for (const table of [db.player_container_cell, db.placeable_container_cell, db.inventory_overflow, db.inventory_cursor, db.player_trade_offer]) {
    for (const row of table.iter() as Iterable<{ readonly contents: bigint | undefined }>) claim(row.contents);
  }
  for (const { container } of db.ship_hold.iter()) claim(container);
  for (const { stateJson } of db.rail_network.iter()) wagonHolds(stateJson).forEach(claim);
  return claims;
}

/** Everything that is wrong with the numbers in the world; empty when every number is named once and every row of goods
 * belongs to a container that exists. */
export function filledContainerFaults(db: EveryStackDb): readonly string[] {
  const faults: string[] = [];
  const claims = containerClaims(db);
  const numbers = new Set<bigint>();
  for (const { number, kind } of db.container.iter()) {
    numbers.add(number);
    if (claims.get(number) !== 1) faults.push(`${kind} ${number} is named ${claims.get(number) ?? 0} times`);
    if (db.world_placeable.id.find(number) !== null) faults.push(`${kind} ${number} is also a placed object`);
  }
  for (const number of claims.keys()) if (!numbers.has(number)) faults.push(`${number} is named but does not exist`);
  const goods = new Set<bigint>();
  for (const { placeableId } of db.placeable_container_cell.iter()) goods.add(placeableId);
  for (const number of goods) {
    if (!numbers.has(number) && db.world_placeable.id.find(number) === null) faults.push(`goods under ${number} belong to nobody`);
  }
  for (const { number, kind } of db.container.iter()) if (kind !== 'hold' && !goods.has(number)) faults.push(`${kind} ${number} is empty`);
  return faults;
}

// --- what a player may see ---

/** The goods in every filled container among `stacks`, and in those that lie in one of them: a chest in a hold and the
 * pouches in that chest. The size rule ends it there. */
export function* cellsInside(
  db: { readonly placeable_container_cell: { readonly by_placeable: { filter(id: bigint): Iterable<PlaceableCellRow> } } },
  stacks: Iterable<{ readonly contents: bigint | undefined }>, depth = 3,
): Generator<PlaceableCellRow> {
  if (depth === 0) return;
  for (const { contents } of stacks) {
    if (contents === undefined) continue;
    const rows = [...db.placeable_container_cell.by_placeable.filter(contents)];
    yield* rows;
    yield* cellsInside(db, rows, depth - 1);
  }
}

type Filled = { readonly contents: bigint | undefined };
interface Listed<Key, Row> { filter(key: Key): Iterable<Row> }
/** The tables a player's own containers are found in. Views read them, so this asks for no more than finding. */
export interface SightDb {
  readonly placeable_container_cell: { readonly by_placeable: Listed<bigint, PlaceableCellRow> };
  readonly player_container_cell: { readonly by_identity: Listed<Identity, Filled> };
  readonly inventory_overflow: { readonly by_identity: Listed<Identity, Filled> };
  readonly inventory_cursor: { readonly identity: { find(identity: Identity): Filled | null } };
  readonly active_placeable: { readonly identity: { find(identity: Identity): { readonly placeableId: bigint } | null } };
  readonly ship_hold: { readonly by_owner: Listed<Identity, { readonly container: bigint | undefined }> };
  readonly player_trade_offer: { readonly by_trade: Listed<string, Filled> };
  readonly container: { readonly by_owner: Listed<Identity, { readonly number: bigint; readonly kind: string; readonly itemKind: string }> };
}

/** All goods in filled containers that `viewer` may see. Both sides of a trade see what is in an offered pouch, or
 * nobody could tell a full one from one with a single arrow in it. `keeper` is the account the freight cars belong to. */
export function filledCellsInSight(db: SightDb, viewer: Identity, trade: string | undefined, keeper: Identity): PlaceableCellRow[] {
  const cursor = db.inventory_cursor.identity.find(viewer), open = db.active_placeable.identity.find(viewer);
  const shipped = [...db.ship_hold.by_owner.filter(viewer)].flatMap(({ container }) => (container === undefined ? []
    : [...db.placeable_container_cell.by_placeable.filter(container)].filter(hasContents)));
  const cars = [...db.container.by_owner.filter(keeper)].filter(({ kind, itemKind }) => kind === 'hold' && itemKind === FREIGHT_CAR);
  return [...shipped, ...cellsInside(db, [
    ...shipped,
    ...cars.flatMap(({ number }) => [...db.placeable_container_cell.by_placeable.filter(number)]),
    ...db.player_container_cell.by_identity.filter(viewer),
    ...(cursor === null ? [] : [cursor]),
    ...db.inventory_overflow.by_identity.filter(viewer),
    ...(trade === undefined ? [] : db.player_trade_offer.by_trade.filter(trade)),
    ...(open === null ? [] : db.placeable_container_cell.by_placeable.filter(open.placeableId)),
  ])];
}
