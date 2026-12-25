import { bootstrapContentRegistry, deckLayer, TILE_SIZE_FIXED, type CollisionMap, type Direction, type ItemStack, type PlayerState } from '@orchard/sim';
import { USUAL_TRAVEL_PACE } from '@orchard/sim/travel-pace';
import { CART_REPAIR, CARTS_OWNED, cartRing, cartSpec } from '@orchard/sim/horse-cart';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCart, carryTeam, cartHold, cartHoldNumber, cartNeeds, cartObstacles, chainOf, coupleCart, harnessedForAnother, haulOf, hitchCart, letOutAbsent, loadLook, placeCart, pullsCart, railBeside, repairCart, staysTied,
  serviceCarts, setDriven, showLoad, standsInShafts, takeCartApart, uncoupleCart, unhitchCart, type CartHands, type CartRow,
} from './horse-carts.js';
import { memoryTable, type Row } from './memory-table.fixture.js';
import { ownHold } from './ship-cargo.js';
import { writeHold } from './filled-containers.js';
import { workshopRow, type WorkshopStore } from './workshop.js';
import { bootstrapMachineCatalogue, createWorks, type Machine } from '@orchard/sim/automation';

vi.mock('spacetimedb/server', () => ({ SenderError: Error, table: () => ({}), t: new Proxy({}, { get: () => () => ({ primaryKey: () => ({ autoInc: () => ({}) }), unique: () => ({}), autoInc: () => ({}), default: () => ({}) }) }) }));
type Db = Parameters<typeof takeCartApart>[0];
const T = TILE_SIZE_FIXED, SIZE = 60, SPACE = 0;
const who = (hex: string) => ({ toHexString: () => hex, isEqual: (other: { toHexString(): string }) => other.toHexString() === hex }) as unknown as CartHands['identity'];
const ann = who('a1'), ben = who('b2'), HORSE = 7n;
const ground = (blocked: (x: number, y: number) => boolean = () => false): CollisionMap => ({
  width: SIZE, height: SIZE, blocked: Uint8Array.from({ length: SIZE * SIZE }, (_, i) => Number(blocked(i % SIZE, Math.floor(i / SIZE)) || i % SIZE === 0 || i < SIZE)), obstacles: [],
});
let db: Db, map: CollisionMap, bag: Map<string, number>, at: { x: number; y: number; spaceId: number; facing: Direction };
const hands = (identity = ann, horse: bigint | null = null, busy = false): CartHands => ({
  identity, position: at, horse: horse === null ? null : { id: horse }, busy, tick: 1n, map: { ...map, obstacles: [...map.obstacles ?? [], ...cartObstacles(db.horse_cart.iter(), true, 1n)] },
  mayBuild: () => undefined, count: item => bag.get(item) ?? 0,
  take: parts => { for (const { item, count } of parts) { const left = (bag.get(item) ?? 0) - count; if (left < 0) throw new Error('took_too_much'); bag.set(item, left); } },
  give: (stacks: readonly ItemStack[]) => { for (const { itemKind, quantity } of stacks) bag.set(itemKind, (bag.get(itemKind) ?? 0) + quantity); },
  stand: (x, y, facing) => { at = { ...at, x, y, facing }; },
});
const cart = (id: bigint): CartRow => db.horse_cart.id.find(id)!;
const stock = (kind: string) => { const spec = cartSpec(kind)!; for (const { item, count } of [{ item: spec.item, count: 1 }, ...spec.steps.flatMap(({ parts }) => parts)]) bag.set(item, (bag.get(item) ?? 0) + count); };
/** A finished cart on this tile, pointing right. */
function made(tileX: number, tileY: number, kind = 'farm', owner = ann): bigint {
  const back = at;
  at = { ...at, x: tileX * T, y: (tileY + 1) * T, facing: 'right' };
  stock(kind);
  const id = placeCart(db, hands(owner), cartSpec(kind)!.item, tileX, tileY);
  while (cart(id).step < cartSpec(kind)!.steps.length) buildCart(db, hands(owner), id);
  at = back;
  return id;
}
const before = (id: bigint) => { at = { ...at, x: cart(id).x + 1.6 * T, y: cart(id).y + 70, facing: 'right' }; };
function ride(direction: Direction, steps: number, mount: bigint | null = HORSE, identity = ann, over: CollisionMap = map): void {
  for (let i = 0; i < steps; i += 1) {
    const haul = haulOf(db, { identity, ...at }, mount, 1n, USUAL_TRAVEL_PACE);
    const player: PlayerState = { position: { x: at.x, y: at.y }, facing: at.facing, moving: false, location: 'estate' };
    const next = haul === null ? player : haul.step(player, direction, over, 'dirt_terrace');
    at = { ...at, x: next.position.x, y: next.position.y, facing: next.facing };
    haul?.store();
  }
}

beforeEach(() => {
  const place = (row: Row) => row['spaceId'];
  db = {
    horse_cart: memoryTable('id', { by_chunk: place, by_lead: row => row['lead'] }), horse_team: memoryTable('lead', { by_person: row => row['person'] ?? '' }, ['horseId']),
    ship_hold: memoryTable('id', { by_owner: row => row['owner'] }, ['boatId']), container: memoryTable('id', { by_owner: row => row['owner'] }, ['number']),
    placeable_container_cell: memoryTable('id', { by_placeable: row => row['placeableId'] }), inventory_overflow: memoryTable('id'), inventory_overflow_retry: memoryTable('identity'),
  } as unknown as Db;
  map = ground(); bag = new Map(); at = { x: 20 * T, y: 20 * T, spaceId: SPACE, facing: 'right' };
});

describe('horse carts in the world', () => {
  it('goes over a deck behind its horse, and nobody reaches it from below', () => {
    const decks = deckLayer([{ id: 'way', tileX: 24, tileY: 17, height: 3, rows: ['....................', '....................', '....................', '....................', '....................'],
      ends: [17, 18, 19, 20, 21].map(tileY => ({ tileX: 24, tileY, side: 'w' as const, way: 'level' as const })) }])!;
    const id = made(20, 19); before(id); hitchCart(db, hands(ann, HORSE), id); setDriven(db, HORSE, true);
    const over = { ...map, decks }; let up = false;
    for (let i = 0; i < 14 * 16; i += 1) {
      const haul = haulOf(db, { identity: ann, ...at }, HORSE, 1n, USUAL_TRAVEL_PACE)!, next = haul.step({ position: { x: at.x, y: at.y }, facing: at.facing, moving: false, location: 'estate', ...(up ? { deck: true as const } : {}) }, 'right', over, 'dirt_terrace');
      at = { ...at, x: next.position.x, y: next.position.y, facing: next.facing }; up = next.deck === true; haul.store();
    }
    expect([up, cart(id).deck, cart(id).x > 26 * T]).toEqual([true, true, true]);
    expect(() => repairCart(db, { ...hands(), map: over }, id)).toThrow('cart_out_of_range');
    // Left up there it bars nobody's way below.
    setDriven(db, HORSE, false); expect(cartObstacles([cart(id)], false, 1n)).toEqual([]); expect(cartObstacles([{ ...cart(id), deck: false }], false, 1n)).toHaveLength(1);
  });

  it('is built on its place, step by step, from what one brings', () => {
    stock('farm');
    const id = placeCart(db, hands(), 'farm_cart_frame', 21, 20), all = new Map(bag);
    expect(bag.get('farm_cart_frame')).toBe(0);
    bag = new Map([['beam', 1]]);
    buildCart(db, hands(ben), id);
    expect([cart(id).step, cartNeeds(cart(id))[0]]).toEqual([0, { item: 'beam', count: 1 }]);
    expect(() => buildCart(db, hands(), id)).toThrow('cart_parts_missing');
    expect(() => hitchCart(db, hands(ann, HORSE), id)).toThrow('cart_unfinished');
    bag = new Map([...all, ['beam', 2]]);
    for (let i = 0; i < 3; i += 1) buildCart(db, hands(), id);
    expect(cart(id).step).toBe(3);
    expect([...bag.values()].every(count => count === 0)).toBe(true);
    expect(() => buildCart(db, hands(), id)).toThrow('cart_built');
  });

  it('is put down only where there is room, within reach, with a frame, and not without end', () => {
    stock('farm');
    expect(() => placeCart(db, hands(), 'farm_cart_frame', 30, 20)).toThrow('cart_out_of_range');
    expect(() => placeCart(db, hands(), 'plank', 21, 20)).toThrow('cart_frame_missing');
    expect(() => placeCart(db, hands(ann, null, true), 'farm_cart_frame', 21, 20)).toThrow('hands_occupied');
    map = ground(x => x === 22);
    expect(() => placeCart(db, hands(), 'farm_cart_frame', 21, 20)).toThrow('cart_no_room');
    map = ground();
    for (let i = 0; i < CARTS_OWNED; i += 1) made(10, 4 + i * 4);
    stock('farm');
    expect(() => placeCart(db, hands(), 'farm_cart_frame', 21, 20)).toThrow('cart_too_many');
  });

  it('goes behind the horse of its owner, and only of its owner', () => {
    const id = made(20, 20);
    before(id);
    expect(() => hitchCart(db, hands(ben, HORSE), id)).toThrow('cart_not_yours');
    hitchCart(db, hands(ann, HORSE), id);
    expect(cart(id)).toMatchObject({ pulledBy: 'horse', horseId: HORSE, driven: true });
    const { x } = cart(id);
    ride('right', 60);
    expect(cart(id).x).toBeGreaterThan(x + 4 * T);
    expect(cart(id).wear).toBeGreaterThan(4 * T);
    expect(harnessedForAnother(db, HORSE, ben)).toBe(true);
    expect(harnessedForAnother(db, HORSE, ann)).toBe(false);
    unhitchCart(db, hands(ann, HORSE), id);
    const stays = cart(id).x;
    ride('right', 20);
    expect([cart(id).x, pullsCart(db, ann, HORSE)]).toEqual([stays, null]);
  });

  it('lets a person pull one cart, and never a chain', () => {
    const id = made(20, 20);
    before(id);
    hitchCart(db, hands(), id);
    expect(pullsCart(db, ann, null)).toBe(id);
    const { x } = cart(id);
    ride('right', 60, null);
    expect(cart(id).x).toBeGreaterThan(x + T);
    const other = made(17, 20);
    expect(() => coupleCart(db, hands(), other)).toThrow('cart_too_heavy');
    letOutAbsent(db, () => true);
    expect(pullsCart(db, ann, null)).toBe(id);
    letOutAbsent(db, () => false);
    expect(pullsCart(db, ann, null)).toBeNull();
  });

  it('chains three, takes any of them off, and what hangs behind it stays with it', () => {
    const [first, second, third, fourth] = [made(30, 20), made(28, 20), made(26, 20), made(24, 20)] as [bigint, bigint, bigint, bigint];
    before(first);
    hitchCart(db, hands(ann, HORSE), first);
    coupleCart(db, hands(ann, HORSE), second);
    coupleCart(db, hands(ann, HORSE), third);
    expect(() => coupleCart(db, hands(ann, HORSE), fourth)).toThrow('cart_chain_full');
    ride('right', 60);
    const xs = [first, second, third].map(id => cart(id).x);
    expect(xs[0]! - xs[1]!).toBeGreaterThan(T);
    expect(xs[1]! - xs[2]!).toBeGreaterThan(T);
    at = { ...at, x: cart(second).x, y: cart(second).y + 70 };
    uncoupleCart(db, hands(ann, null), second);
    expect(chainOf(db, second).map(({ id, place }) => [id, place])).toEqual([[second, 0], [third, 1]]);
    expect(chainOf(db, first).map(({ id }) => id)).toEqual([first]);
    // The two left behind can be taken on again as they are.
    expect(db.horse_team.lead.find(first)!.behind).toHaveLength(1);
  });

  it('does not hang on what is too far off or belongs to somebody else', () => {
    const [first, far, strange] = [made(30, 20), made(20, 20), made(28, 20, 'farm', ben)];
    before(first);
    hitchCart(db, hands(ann, HORSE), first);
    expect(() => coupleCart(db, hands(ann, HORSE), far)).toThrow('cart_too_far');
    expect(() => coupleCart(db, hands(ann, HORSE), strange)).toThrow('cart_not_yours');
  });

  it('lets the horse out when its driver was carried off', () => {
    const id = made(20, 20);
    before(id);
    hitchCart(db, hands(ann, HORSE), id);
    at = { ...at, x: at.x + 5 * T };
    ride('right', 1);
    expect(cart(id).pulledBy).toBe('');
  });

  it('keeps a horse in the shafts while nobody rides it, and lets out one that fell', () => {
    const id = made(20, 20);
    before(id);
    hitchCart(db, hands(ann, HORSE), id);
    expect(standsInShafts(db, { id: HORSE, health: 9 })).toBe(true);
    expect(cart(id).driven).toBe(false);
    expect(cartObstacles(db.horse_cart.iter(), true, 1n)).toHaveLength(1);
    setDriven(db, HORSE, true);
    expect(cartObstacles(db.horse_cart.iter(), true, 1n)).toHaveLength(0);
    expect(standsInShafts(db, { id: 8n, health: 9 })).toBe(false);
    expect(standsInShafts(db, { id: HORSE, health: 0 })).toBe(false);
    expect(cart(id).pulledBy).toBe('');
  });

  it('gives way on shared land when it is left alone, and never on a farm', () => {
    made(20, 20);
    const at = (shared: boolean, tick: bigint) => cartObstacles(db.horse_cart.iter(), shared, tick).length;
    expect([at(true, 1000n), at(true, 5000n), at(false, 5000n)]).toEqual([1, 0, 1]);
  });

  it('comes along through a gate where there is room, and says so where there is none', () => {
    const id = made(20, 20);
    before(id);
    hitchCart(db, hands(ann, HORSE), id);
    const to = { spaceId: 9, x: 40 * T, y: 40 * T, facing: 'up' as const }, stood = cart(id).x;
    expect(carryTeam(db, ann, HORSE, to, ground((x, y) => Math.abs(x - 40) + Math.abs(y - 40) > 1))).toBe(false);
    expect([cart(id).spaceId, cart(id).x]).toEqual([SPACE, stood]);
    expect(carryTeam(db, ann, HORSE, to, ground())).toBe(true);
    at = { ...at, ...to };
    expect(cart(id)).toMatchObject({ spaceId: 9, heading: 90 });
    ride('up', 5);
    expect(cart(id).pulledBy).toBe('horse');
  });

  it('opens its hold to its owner beside it, shows what is on it, and comes apart only when empty', () => {
    const id = made(20, 20), number = cartHoldNumber(id), row = db.ship_hold.boatId.find(number)!;
    at = { ...at, x: cart(id).x, y: cart(id).y + 200 };
    expect(cartHold(db, ben, at, row.id)).toBeNull();
    expect(cartHold(db, ann, { ...at, x: at.x + 20 * T }, row.id)).toBeNull();
    const hold = cartHold(db, ann, at, row.id)!, cells = [0, 1, 2, 3, 4, 5].map(index => ({ index, itemKind: 'wheat', quantity: 9, durability: 0, lit: true, contents: undefined }));
    expect(hold.capacity).toBe(12);
    writeHold(db, hold, cells);
    showLoad(db, bootstrapContentRegistry(), hold, cells);
    expect(cart(id)).toMatchObject({ loadKind: 'crops', loadLevel: 2 });
    expect(() => takeCartApart(db, hands(), id)).toThrow('cart_not_empty');
    writeHold(db, ownHold(db, ann, number)!, []);
    bag = new Map();
    takeCartApart(db, hands(), id);
    expect([bag.get('farm_cart_frame'), bag.get('beam'), bag.get('plank'), bag.get('leather')]).toEqual([1, 3, 12, 2]);
    expect([db.horse_cart.id.find(id), db.ship_hold.boatId.find(number), [...db.container.iter()].length]).toEqual([null, null, 0]);
  });

  it('is repaired with a few boards, and shows a mixed load as mixed', () => {
    const id = made(20, 20);
    at = { ...at, x: cart(id).x, y: cart(id).y + 200 };
    expect(() => repairCart(db, hands(), id)).toThrow('cart_sound');
    db.horse_cart.id.update({ ...cart(id), wear: 99 });
    expect(() => repairCart(db, hands(), id)).toThrow('cart_parts_missing');
    for (const { item, count } of CART_REPAIR) bag.set(item, count);
    repairCart(db, hands(), id);
    expect(cart(id).wear).toBe(0);
    const registry = bootstrapContentRegistry();
    expect(loadLook(registry, [{ itemKind: 'barrel' }, { itemKind: 'wheat' }], 12).loadKind).toBe('mixed');
    expect(loadLook(registry, [], 12)).toEqual({ loadKind: '', loadLevel: 0 });
    expect(cartRing({ kind: 'farm', x: 0, y: 0, heading: 0 }, 'front').x).toBeGreaterThan(0);
  });

  it('keeps a horse at a hitching rail until the rail is gone', () => {
    const chunkOf = (tile: number) => Math.floor(tile / 16);
    const rail = { id: 1n, kind: 'hitching_rail', spaceId: SPACE, tileX: 20, tileY: 20, chunkX: chunkOf(20), chunkY: chunkOf(20), carriedBy: undefined };
    const rows = { world_placeable: memoryTable('id', { by_chunk: row => [row['spaceId'], row['chunkX'], row['chunkY']] }) } as unknown as Parameters<typeof railBeside>[0];
    (rows.world_placeable as unknown as { insert(row: unknown): void }).insert(rail);
    const horse = { id: HORSE, spaceId: SPACE, x: 24 * T, y: 20.5 * T, health: 100, wanderDirection: 'tied' }, check = 200n - HORSE;
    expect(railBeside(rows, horse)).toBe(true);
    expect(railBeside(rows, { ...horse, x: 25 * T })).toBe(false);
    expect(railBeside(rows, { ...horse, spaceId: 9 })).toBe(false);
    expect(staysTied(rows, horse, check)).toBe(true);
    expect(staysTied(rows, { ...horse, wanderDirection: 'graze' }, check)).toBe(false);
    rows.world_placeable.id.delete(1n);
    expect(staysTied(rows, horse, check + 1n)).toBe(true);
    expect(staysTied(rows, horse, check)).toBe(false);
  });

  it('is emptied by the hopper at the workshop of its owner, and wakes the works', () => {
    const id = made(20, 20), registry = bootstrapContentRegistry(), machines = bootstrapMachineCatalogue(), claim = { owner: 'a1', type: 'plot' as const, id: '0' };
    const hopper = { id: 1, kind: 'hopper', spaceId: SPACE, tileX: 20, tileY: 21, direction: 'south', enabled: true, recipe: null, making: null, input: [], output: [], fuel: [], burning: null, progress: 0, cursor: 0, state: 'idle' } as unknown as Machine;
    const works = { ...createWorks('a1'), revision: 1, machines: [hopper] }, made2 = vi.fn();
    const store: WorkshopStore = { claim, spaceId: SPACE, tick: 0n, row: workshopRow(works, '', true), machines, commit: (row, _works, _bag, news) => { store.row = row; made2(news?.made); },
      site: { actor: 'a1', automated: true, loaded: () => true, reachable: () => true, claim: () => claim, terrain: () => 'floor' } };
    const hold = () => ownHold(db, ann, cartHoldNumber(id))!, turn = (tick: bigint, theirs = true) => { store.tick = tick; serviceCarts(db, registry, [SPACE], tick, () => store, () => theirs); };
    const cells = [{ index: 0, itemKind: 'wheat', quantity: 9, durability: 0, lit: false }, { index: 1, itemKind: 'wheat', quantity: 9, durability: 0, lit: false, label: 'stars:2' }];
    writeHold(db, hold(), cells); showLoad(db, registry, { boatId: cartHoldNumber(id), capacity: 12 }, cells);
    const total = () => hold().cells.reduce((sum, { quantity }) => sum + quantity, 0);
    turn(41n); turn(80n, false); expect(total()).toBe(18);
    // It has only just stopped.
    db.horse_cart.id.update({ ...cart(id), authorityTick: 70n }); turn(80n); expect(total()).toBe(18);
    turn(120n); expect([total(), store.row!.sleeping, made2.mock.calls.length]).toEqual([10, false, 1]);
    turn(160n); turn(200n);
    expect(hold().cells.map(({ itemKind, quantity, label }) => [itemKind, quantity, label])).toEqual([['wheat', 9, 'stars:2']]);
    expect(store.row!.stateJson).toContain('wheat');
  });
});
