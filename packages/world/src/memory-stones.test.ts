vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOTSTRAP_ITEM_CONTAINER_CONTENT, bootstrapContentRegistry, lodestoneNetwork, MEMORY, spellBook, spellNumbers, tileAnchor, TRAVEL } from '@orchard/sim';
import type { SpellMoment } from './spell-kinds.js';
import { mark, recall, tendMemoryStone } from './memory-stones.js';

type Row = Record<string, unknown>;
const registry = bootstrapContentRegistry(), book = spellBook(registry), network = lodestoneNetwork(registry)!, LAND = network.spaceId, FARM = 30_000, HOUSE = 30_001, middle = network.byId.get('middle')!;
const who = (name: string) => { const self = { toHexString: () => name, isEqual: (other: unknown) => other === self }; return self; };
const me = who('me'), other = who('other');
function world() {
  const p: Row = { identity: me, ...tileAnchor(middle.tileX, middle.tileY + 2), spaceId: LAND, chunkX: 1, chunkY: 1, moving: false, facing: 'down' }, marks: Row[] = [], passages: Row[] = [], said: Row[] = [];
  const cells: Row[] = [{ container: 'hotbar', index: 0, itemKind: 'memory_stone', quantity: 1, durability: 10 }, { container: 'backpack', index: 4, itemKind: 'arcane_essence', quantity: 12, durability: 0 }];
  const state = { trade: null as object | null, hostile: false, open: true, delve: false, farm: { spaceId: FARM, residenceSpaceId: HOUSE } as object | null, woken: true, tick: 5000n };
  const collision = { width: 832, height: 832, blocked: new Uint8Array(832 * 832) }, none = { find: () => null, filter: () => [] as Row[] };
  const db = {
    player_position: { identity: { find: () => p } }, player_public: { identity: { find: () => ({ online: true }) } }, rail_rider: { identity: none }, player_seat: { identity: none }, bow_charge: { identity: none }, fishing_cast: { identity: none },
    world_clock: { id: { find: () => ({ authorityTick: state.tick }) } }, player_lodestone: { id: { find: () => state.woken ? {} : null } }, travel_passage: { insert: (row: Row) => { passages.push(row); return row; } },
    player_travel: { insert: (row: Row) => { said.push(row); }, identity: { find: () => said.at(-1) ?? null, update: (row: Row) => { said.push(row); } } },
    chance_key: { id: { find: () => null } }, memory_mark: { insert: (row: Row) => { marks.push(row); return row; }, by_owner: { filter: (owner: unknown) => marks.filter(row => row.owner === owner) },
      number: { find: (number: number) => marks.find(row => row.number === number) ?? null, update: (row: Row) => { marks[marks.findIndex(({ number }) => number === row.number)] = row; }, delete: (number: number) => { const at = marks.findIndex(row => row.number === number); if (at >= 0) marks.splice(at, 1); } } },
  };
  const s = {
    contentRegistry: () => registry, activeItemContainerContent: () => BOOTSTRAP_ITEM_CONTAINER_CONTENT, itemName: (_: unknown, kind: string) => kind, advancePlayerStats: () => ({ healthCenti: 1000 }), tradeForPlayer: () => state.trade, mountedNpcFor: () => null, handsOccupiedFor: () => false,
    rogueRunForIdentity: () => state.delve ? {} : null, spaceIsDelve: () => state.delve, bondedFreight: () => false, hotbarAndBackpackCells: () => cells.filter(cell => (cell.quantity as number) > 0).map(cell => ({ ...cell })), everythingCarried: () => cells, collisionForSpace: () => collision,
    homesteadForOwner: () => state.farm, homesteadForSpace: (_: unknown, space: number) => space === LAND ? null : { spaceId: FARM, residenceSpaceId: HOUSE }, liveIslandCombatPolicy: () => ({ allowsHostileDamage: () => state.hostile }), landIsOpen: () => state.open, clearBowCharge: () => undefined,
    writeInventorySlot: (_: unknown, row: Row) => { cells[cells.findIndex(({ container, index }) => container === row.container && index === row.index)] = row; }, teleportPlayer: (_: unknown, __: unknown, spaceId: number, x: number, y: number) => Object.assign(p, { spaceId, x, y }),
  };
  const practised = vi.fn(), ctx = { db, sender: me };
  const moment = (spell: 'mark' | 'recall', subject: string, start = state.tick): SpellMoment => ({ ctx, s, tick: state.tick, player: p, row: book.spells.get(spell)!, numbers: spellNumbers(book.spells.get(spell)!, new Map()), practise: practised, onceToday: () => true, cast: { owner: me, start, spaceId: p.spaceId, subject } }) as never;
  const go = (tileX: number, tileY: number, spaceId = LAND): void => { Object.assign(p, tileAnchor(tileX, tileY), { spaceId }); };
  const essence = (): unknown => cells.find(({ itemKind }) => itemKind === 'arcane_essence')?.quantity ?? 0;
  const tend = (wipe: boolean, index = 0, container = 'hotbar'): void => tendMemoryStone(ctx as never, s as never, { stone: 'middle', container, index, wipe });
  return { p, marks, cells, state, passages, said, practised, collision, moment, go, essence, tend, word: () => said.at(-1)?.word };
}
let w: ReturnType<typeof world>; beforeEach(() => { w = world(); });
const store = (): Row => { expect(mark.refuse!(w.moment('mark', 'hotbar:0'))).toBeNull(); mark.release(w.moment('mark', 'hotbar:0')); return w.marks.at(-1)!; };
const number = (): string => String(w.cells[0]!.durability);

describe('Mark', () => {
  it('puts the place into the stone, which shows the land and keeps its journeys', () => {
    w.cells[0]!.durability = 7; const row = store(); expect(row).toMatchObject({ owner: me, spaceId: LAND, tileX: middle.tileX, tileY: middle.tileY + 2, look: 'grass', journeys: 7, markedTick: 5000n });
    expect(w.cells[0]).toMatchObject({ itemKind: 'memory_stone_home', quantity: 1, durability: row.number }); expect(row.number).toBeGreaterThan(0); expect(row.number).toBeLessThan(MEMORY.numbers); expect(w.word()).toBe('The stone remembers this place: By the Middle Stone'); expect(w.practised).toHaveBeenCalledOnce();
  });
  it('takes a new place for the old one without a new number or new journeys', () => {
    const first = { ...store() }; w.marks[0]!.journeys = 3; const ash = network.byId.get('ash')!; w.go(ash.tileX, ash.tileY + 3); w.state.tick += 400n; store();
    expect(w.marks).toHaveLength(1); expect(w.marks[0]).toMatchObject({ number: first.number, tileX: ash.tileX, look: 'ash', journeys: 3 }); expect(w.cells[0]!.itemKind).toBe('memory_stone_ash');
  });
  it('says why a place cannot be kept', () => {
    const why = (): string | null => mark.refuse!(w.moment('mark', 'hotbar:0'));
    w.state.hostile = true; expect(why()).toBe('No stone remembers a place where enemies rule'); w.state.hostile = false; w.state.delve = true; expect(why()).toMatch(/delve/u); w.state.delve = false;
    w.collision.blocked[(middle.tileY + 2) * 832 + middle.tileX] = 1; expect(why()).toMatch(/open ground/u); w.collision.blocked.fill(0);
    w.go(20, 20, HOUSE); expect(why()).toBe('A stone remembers only places under the open sky'); w.go(20, 20, FARM); expect(why()).toBeNull(); w.state.farm = null; expect(why()).toBe('This farm is not yours');
  });
  it('wants a stone from the own bag, and none that somebody else has marked', () => {
    for (const subject of ['', 'hotbar:3', 'backpack:4', 'equipment:0', 'hotbar:-1']) expect(mark.refuse!(w.moment('mark', subject)), subject).toBe('Choose a memory stone from your bag');
    store(); w.marks[0]!.owner = other; expect(mark.refuse!(w.moment('mark', 'hotbar:0'))).toMatch(/Somebody else/u); w.marks.length = 0; expect(mark.refuse!(w.moment('mark', 'hotbar:0'))).toMatch(/forgotten/u);
  });
  it('lets the oldest place go when there are too many', () => {
    for (let i = 0; i < MEMORY.marks; i += 1) w.marks.push({ number: 100_000 + i, owner: me, markedTick: BigInt(i + 1), journeys: 1 }); store(); expect(w.marks).toHaveLength(MEMORY.marks); expect(w.marks.some(row => row.number === 100_000)).toBe(false);
  });
});
describe('Recall', () => {
  const far = (): void => { w.go(middle.tileX + 60, middle.tileY + 60); };
  it('brings its caster back for one Essence and one journey, and everyone sees which land it is', () => {
    store(); far(); const chosen = w.moment('recall', number()), place = recall.place!(chosen); expect(place).toMatchObject({ subject: `${number()}:grass` }); const moment = w.moment('recall', (place as { subject: string }).subject);
    expect(recall.refuse!(moment)).toBeNull(); expect([w.essence(), w.marks[0]!.journeys]).toEqual([12, 10]); recall.release(moment);
    expect(w.p).toMatchObject({ spaceId: LAND, ...tileAnchor(middle.tileX, middle.tileY + 2) }); expect([w.essence(), w.marks[0]!.journeys]).toEqual([11, 9]); expect(w.passages.map(({ kind, coming }) => [kind, coming])).toEqual([['recall', false], ['recall', true]]);
    far(); expect(recall.refuse!(w.moment('recall', number()))).toBe('You have just travelled. Wait 2 minutes');
  });
  it('comes out beside a wall that was built since, or not at all, and then takes nothing', () => {
    store(); far(); const { tileX, tileY } = w.marks[0] as { tileX: number; tileY: number }, block = (reach: number): void => { for (let y = -reach; y <= reach; y += 1) for (let x = -reach; x <= reach; x += 1) w.collision.blocked[(tileY + y) * 832 + tileX + x] = 1; };
    block(7); expect(recall.refuse!(w.moment('recall', number(), 1n))).toMatch(/no free ground/u); expect(w.word()).toMatch(/Nothing was paid/u); expect([w.essence(), w.marks[0]!.journeys]).toEqual([12, 10]);
    w.collision.blocked.fill(0); block(1); recall.release(w.moment('recall', number())); expect(Math.hypot((w.p.x as number) / 256 - tileX, (w.p.y as number) / 256 - tileY)).toBeLessThan(TRAVEL.landingTiles + 1); expect(w.essence()).toBe(11);
  });
  it('fades with its last journey, and then leads nowhere until it is filled', () => {
    store(); w.marks[0]!.journeys = 1; far(); recall.release(w.moment('recall', number())); expect(w.cells[0]!.itemKind).toBe('memory_stone_worn'); w.state.tick += 5000n; far(); expect(recall.refuse!(w.moment('recall', number()))).toBe('The stone is empty. Fill it at a lodestone');
    w.go(middle.tileX, middle.tileY + 2); w.tend(false); expect(w.cells[0]).toMatchObject({ itemKind: 'memory_stone_home' }); expect(w.marks[0]!.journeys).toBe(10); expect(w.essence()).toBe(6);
  });
  it('keeps the rules of every journey', () => {
    store(); far(); const why = (): string | null => recall.refuse!(w.moment('recall', number()));
    w.state.trade = {}; expect(why()).toMatch(/trade/u); w.state.trade = null; w.cells[1]!.quantity = 0; expect(why()).toBe('You need 1 Essence'); w.cells[1]!.quantity = 5; w.cells.push({ container: 'backpack', index: 9, itemKind: 'stone', quantity: 400, durability: 0 }); expect(why()).toMatch(/Leave \d+ stone behind/u);
  });
  it('works only for whoever marked the stone, and no longer for a farm that is lost', () => {
    w.go(20, 20, FARM); store(); far(); expect(recall.refuse!(w.moment('recall', number()))).toBeNull(); w.state.farm = null; expect(recall.refuse!(w.moment('recall', number()))).toBe('That farm is not yours any more');
    w.marks[0]!.owner = other; expect(recall.place!(w.moment('recall', number()))).toMatch(/Somebody else/u); expect(recall.place!(w.moment('recall', '77'))).toBe('Choose a marked stone from your bag');
  });
});
describe('at a lodestone', () => {
  it('fills an empty stone for five Essence, and not one that is full', () => {
    expect(() => w.tend(false)).toThrow('This stone is full'); w.cells[0]!.durability = 2; w.tend(false); expect(w.cells[0]!.durability).toBe(10); expect(w.essence()).toBe(7); w.cells[0]!.durability = 2; w.cells[1]!.quantity = 4; expect(() => w.tend(false)).toThrow('You need 5 Essence'); expect(w.cells[0]!.durability).toBe(2);
  });
  it('wipes a stone, which gives no journeys back', () => {
    store(); w.marks[0]!.journeys = 4; w.tend(true); expect(w.marks).toEqual([]); expect(w.cells[0]).toMatchObject({ itemKind: 'memory_stone', durability: 4 });
    store(); w.marks.length = 0; w.tend(true); expect(w.cells[0]).toMatchObject({ itemKind: 'memory_stone', durability: 0 });
  });
  it('wants an awake stone in reach and a memory stone', () => {
    w.state.woken = false; expect(() => w.tend(true)).toThrow('still sleeps'); w.state.woken = true; expect(() => w.tend(true, 4, 'backpack')).toThrow('Choose a memory stone'); w.go(middle.tileX + 9, middle.tileY); expect(() => w.tend(true)).toThrow('Go closer');
  });
});
