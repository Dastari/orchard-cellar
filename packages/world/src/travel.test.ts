vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOTSTRAP_ITEM_CONTAINER_CONTENT, bootstrapContentRegistry, lodestoneNetwork, lodestoneObstacles, tileAnchor, TRAVEL } from '@orchard/sim';
import { enterPortal, findDelveEssence, interruptTravel, isResting, noteFight, openPortal, portalLanding, ownTravelSnapshot, stepTravel, takeDelveEssence, touchLodestone, travelReady } from './travel.js';
import type { TravelServices, WorldReducerContext } from './index.js';

type Row = Record<string, unknown>;
interface FakeKey { find(value: unknown): Row | null; delete(value: unknown): boolean; update(row: Row): Row; filter(value: unknown): Row[] }
type FakeTable = { readonly rows: Row[]; insert(row: Row): Row } & { readonly [key in 'id' | 'identity' | 'by_owner' | 'by_identity' | 'by_chunk' | 'by_door']: FakeKey };
/** A table in memory with the primary key and the indexes that travel uses. */
function table(key: string, index?: string, field?: string) {
  const rows: Row[] = []; let next = 1n; const same = (a: unknown, b: unknown): boolean => a === b;
  const api: Record<string, unknown> = {
    insert: (row: Row) => { const kept = row[key] === 0n ? { ...row, [key]: next++ } : { ...row }; rows.push(kept); return kept; }, iter: () => rows.values(), rows,
    [key]: { find: (value: unknown) => rows.find(row => same(row[key], value)) ?? null, delete: (value: unknown) => { const at = rows.findIndex(row => same(row[key], value)); if (at >= 0) rows.splice(at, 1); return at >= 0; },
      update: (row: Row) => { rows[rows.findIndex(old => same(old[key], row[key]))] = { ...row }; return row; } },
  };
  if (index) api[index] = { filter: (value: unknown) => rows.filter(row => same(row[field!], value)) };
  return api as unknown as FakeTable;
}
const registry = bootstrapContentRegistry(), network = lodestoneNetwork(registry)!, [middle, , moss, falls, ash] = network.stones as [typeof network.stones[0], never, typeof network.stones[0], typeof network.stones[0], typeof network.stones[0]];
const me = { toHexString: () => 'me', isEqual: (other: unknown) => other === me };
function world() {
  const start = tileAnchor(middle.tileX, middle.tileY + 2);
  const db = { player_position: table('identity'), player_public: table('identity'), player_seat: table('identity'), rail_rider: table('identity'), bow_charge: table('identity'), fishing_cast: table('identity'), world_clock: table('id'),
    chance_key: { id: { find: () => null } }, world_resource: table('id', 'by_chunk', 'none'), player_lodestone: table('id', 'by_identity', 'identity'), player_travel: table('identity'), travel_cast: table('id', 'by_owner', 'owner'), travel_passage: table('id'), memory_mark: table('number', 'by_owner', 'owner'), travel_portal: table('id', 'by_door', 'door'), delve_essence: table('identity') };
  db.player_position.insert({ identity: me, ...start, spaceId: 0, chunkX: 0, chunkY: 0, moving: false }); db.player_public.insert({ identity: me, online: true }); db.world_clock.insert({ id: 0, authorityTick: 5000n });
  const state = { trade: null as object | null, mount: null as object | null, carrying: false, delve: false, bonded: false, health: 1000, open: true, quests: new Set<string>(), xp: 0n, elsewhere: [] as { itemKind: string; quantity: number }[] };
  const cells: { itemKind: string; quantity: number; index: number }[] = [{ itemKind: 'arcane_essence', quantity: 5, index: 0 }];
  const size = 832, collision = { width: size, height: size, blocked: new Uint8Array(size * size), obstacles: lodestoneObstacles(network) };
  const services = {
    contentRegistry: () => registry, activeItemContainerContent: () => BOOTSTRAP_ITEM_CONTAINER_CONTENT, itemName: (_: unknown, kind: string) => kind, advancePlayerStats: () => ({ healthCenti: state.health }),
    tradeForPlayer: () => state.trade, mountedNpcFor: () => state.mount, handsOccupiedFor: () => state.carrying, rogueRunForIdentity: () => state.delve ? {} : null, spaceIsDelve: () => state.delve, bondedFreight: () => state.bonded,
    everythingCarried: () => [...cells, ...state.elsewhere],
    hotbarAndBackpackCells: () => cells.filter(cell => cell.quantity > 0).map(cell => ({ ...cell })), writeInventorySlot: (_: unknown, row: typeof cells[0]) => { Object.assign(cells.find(cell => cell.index === row.index)!, row); },
    collisionForSpace: () => collision, liveIslandCombatPolicy: () => undefined, landIsOpen: () => state.open, questDone: (_: unknown, __: unknown, quest: string) => state.quests.has(quest), clearBowCharge: () => undefined,
    grantSkillExperience: (_: unknown, __: unknown, ___: unknown, amount: bigint) => { state.xp += amount; },
    teleportPlayer: (_: unknown, p: Row, spaceId: number, x: number, y: number) => db.player_position.identity.update({ ...p, spaceId, x, y }),
  } as unknown as TravelServices;
  const ctx = { db, sender: me } as unknown as WorldReducerContext, clock = () => db.world_clock.rows[0]!.authorityTick as bigint;
  /** Lets time run, tick by tick. */
  const run = (ticks: number): void => { for (let i = 0; i < ticks; i += 1) { db.world_clock.rows[0]!.authorityTick = clock() + 1n; stepTravel(ctx, services, clock()); } };
  const wake = (...ids: string[]): void => { for (const id of ids) db.player_lodestone.insert({ id: `me:${id}`, identity: me, stone: id, wokenTick: 1n }); };
  return { db, state, cells, services, ctx, run, wake, clock, at: () => db.player_position.identity.find(me) as { x: number; y: number }, own: () => ownTravelSnapshot(db as never, me as never), essence: () => cells.reduce((sum, cell) => cell.itemKind.endsWith('essence') ? sum + cell.quantity : sum, 0),
    touch: (stone: string, to = '') => touchLodestone(ctx, services, { stone, to }), ready: () => { for (const cast of db.travel_cast.rows) travelReady(ctx, cast.id as bigint); } };
}
let w: ReturnType<typeof world>; beforeEach(() => { w = world(); });

describe('waking a stone', () => {
  it('takes three seconds, happens once and is kept', () => {
    w.touch('middle'); w.run(59); expect(w.own().stones).toEqual([]); w.run(1); expect(w.own().stones).toEqual(['middle']); expect(w.state.xp).toBeGreaterThan(0n);
    const xp = w.state.xp; w.touch('middle'); w.run(80); expect(w.state.xp).toBe(xp); expect(w.essence()).toBe(5);
  });
  it('breaks off when the hand is taken away, and needs one to stand there', () => {
    w.touch('middle'); w.run(20); w.db.player_position.rows[0]!.x = w.at().x + 40; w.run(60); expect(w.own().stones).toEqual([]); expect(w.own().word).toContain('You moved');
    expect(() => w.touch('moss')).toThrow('Go closer'); w.state.mount = {}; expect(() => w.touch('middle')).toThrow('Animals stay behind');
  });
});
describe('from stone to stone', () => {
  const fail = (text: string, to = 'moss'): void => { expect(() => w.touch('middle', to)).toThrow(text); expect(w.essence()).toBe(5); };
  it('pays, moves and rests in one tick, and everyone near both ends sees it', () => {
    w.wake('middle', 'moss'); w.touch('middle', 'moss'); w.ready(); w.run(59); expect(w.essence()).toBe(5); const before = { ...w.at() }; w.run(1);
    expect(w.essence()).toBe(4); const end = tileAnchor(moss.tileX, moss.tileY + 2); expect({ x: w.at().x, y: w.at().y }).toEqual(end); expect(w.own().journeyReady).toBe(w.clock() + BigInt(TRAVEL.journeyRest));
    expect(w.db.travel_passage.rows.map(row => [row.coming, row.x])).toEqual([[false, before.x], [true, end.x]]); w.run(80); expect(w.db.travel_passage.rows).toEqual([]);
  });
  it('costs 2 to another land, waits for the far land to load, but not for ever', () => {
    w.wake('middle', 'falls'); w.touch('middle', 'falls'); w.run(100); expect(w.essence()).toBe(5); w.run(TRAVEL.farPatience); expect(w.essence()).toBe(3); expect(w.at().x).toBe(tileAnchor(falls.tileX, 0).x);
  });
  it('wants both stones awake, enough essence and a rest', () => {
    fail('still sleeps'); w.wake('middle'); fail('have not woken the Moss Stone'); w.wake('moss', 'ash'); w.cells[0]!.quantity = 1; expect(() => w.touch('middle', 'ash')).toThrow('You need 2 Essence'); w.cells[0]!.quantity = 5;
    w.touch('middle', 'moss'); w.ready(); w.run(60); w.db.player_position.identity.update({ ...w.at(), ...tileAnchor(middle.tileX, middle.tileY + 2) }); expect(() => w.touch('middle', 'moss')).toThrow('You have just travelled. Wait 2 minutes');
  });
  it('is no way out of a fight, a trade, a delve or a saddle', () => {
    w.wake('middle', 'moss'); noteFight(w.ctx, me as never, w.clock()); fail('Not in a fight. Wait 10 seconds'); w.run(200); w.state.trade = {}; fail('Finish the trade'); w.state.trade = null; w.state.delve = true; fail('No journey leads out of a delve'); w.state.delve = false; w.state.mount = {}; fail('Animals stay behind');
  });
  it('leaves cargo behind and says what', () => {
    w.wake('middle', 'moss'); w.cells.push({ itemKind: 'barrel', quantity: 1, index: 1 }); fail('barrel cannot come along'); w.cells[1] = { itemKind: 'stone', quantity: 250, index: 1 }; fail('Leave 52 stone behind'); w.cells.pop();
    // Neither the crafting grid nor the hand is a way around it.
    w.state.elsewhere = [{ itemKind: 'stone', quantity: 250 }]; fail('Leave 52 stone behind'); w.state.elsewhere = [];
    w.state.carrying = true; fail('Put down what you carry'); w.state.carrying = false; w.state.bonded = true; fail('Bonded goods go by ship');
  });
  it('breaks off when the traveller is hit, and checks the load again at the end', () => {
    w.wake('middle', 'moss'); w.touch('middle', 'moss'); w.ready(); w.run(10); noteFight(w.ctx, me as never, w.clock()); w.run(60); expect(w.own().word).toContain('You were hit'); expect(w.essence()).toBe(5); w.run(200);
    w.touch('middle', 'moss'); w.ready(); w.run(10); w.cells.push({ itemKind: 'boat', quantity: 1, index: 1 }); const { x } = w.at(); w.run(60); expect(w.at().x).toBe(x); expect(w.essence()).toBe(5); expect(w.own().word).toContain('cannot come along');
  });
  it('does not go to an island that is not open yet, and ends with the connection', () => {
    w.wake('middle', 'ash'); w.state.open = false; fail('Ash Stone cannot be reached yet', ash.id); w.state.open = true; w.touch('middle', ash.id); interruptTravel(w.ctx); w.run(200); expect(w.essence()).toBe(5);
  });
});
it('says who rests: no hit for as long as the balance says, and no cast', () => {
  const rests = (more: Record<string, unknown>[] = []) => isResting({ db: { ...w.db, magic_cast: { by_owner: { filter: () => more } } } } as never, me as never, w.clock(), 10);
  expect([rests(), rests([{ release: w.clock() + 1n }]), rests([{ release: w.clock() }])]).toEqual([true, false, true]);
  noteFight(w.ctx, me as never, w.clock()); w.run(199); expect(rests()).toBe(false); w.run(1); expect(rests()).toBe(true);
  w.wake('middle', 'moss'); w.touch('middle', 'moss'); expect(rests()).toBe(false);
});
it('hands out the essence of a descent once', () => {
  for (let i = 0; i < 400; i += 1) findDelveEssence(w.ctx, me as never, BigInt(i), 7n);
  const found = takeDelveEssence(w.ctx, me as never); expect(found).toBeGreaterThan(25); expect(found).toBeLessThan(80); expect(takeDelveEssence(w.ctx, me as never)).toBe(0);
});
describe('a door of light', () => {
  /** A door two steps to the right that leads to the Moss Stone, opened by this player or anybody else. */
  const open = (stone = moss): bigint => { const p = w.db.player_position.rows[0]!, far = portalLanding(w.ctx, w.services, network, stone); if (typeof far === 'string') throw new Error(far); openPortal(w.ctx, p as never, network, stone, { x: w.at().x + 512, y: w.at().y }, far, w.clock()); return w.db.travel_portal.rows.at(-2)!.id as bigint; };
  it('takes in whoever presses the key, awake stone or not, and sets them down before the other end', () => {
    const door = open(); expect(w.db.travel_portal.rows).toHaveLength(2); w.db.player_position.rows[0]!.moving = true;
    enterPortal(w.ctx, w.services, door); w.ready(); w.run(TRAVEL.doorTicks); expect(Math.abs(w.at().x - tileAnchor(moss.tileX + 4, 0).x)).toBeLessThan(400); expect(w.own().stones).toEqual([]);
    expect(w.db.travel_portal.rows.map(row => row.guests)).toEqual([7, 7]); expect(w.db.travel_passage.rows.map(row => row.kind)).toEqual(['door', 'door']); expect(w.own().journeyReady).toBeGreaterThan(w.clock()); expect(w.essence()).toBe(5);
  });
  it('sets eight people down on eight tiles and lets no ninth through', () => {
    const start = w.at(), door = open(), seen = new Set<string>();
    for (let i = 0; i < 8; i += 1) { enterPortal(w.ctx, w.services, door); w.ready(); w.run(TRAVEL.doorTicks); seen.add(`${w.at().x},${w.at().y}`); Object.assign(w.db.player_position.rows[0]!, start); w.db.player_travel.rows[0]!.journeyTick = 0n; }
    expect(seen.size).toBe(8); expect(() => enterPortal(w.ctx, w.services, door)).toThrow('nobody else');
  });
  it('keeps every rule of a journey: gates, rest, fights, freight and distance', () => {
    const door = open({ ...falls }); const own = network.byId.get('falls') as { gate: string }, tell = (text: string): void => { expect(() => enterPortal(w.ctx, w.services, door)).toThrow(text); };
    noteFight(w.ctx, me as never, w.clock()); tell('Not in a fight'); w.db.player_travel.rows[0]!.fightTick = 0n; w.db.player_travel.rows[0]!.journeyTick = w.clock(); tell('just travelled'); w.db.player_travel.rows[0]!.journeyTick = 0n;
    w.cells.push({ itemKind: 'stone', quantity: 400, index: 1 }); tell('Leave'); w.cells[1]!.quantity = 0; w.db.player_position.rows[0]!.x = w.at().x - 3000; tell('Go closer'); expect(own.gate).toBeDefined();
    expect(() => enterPortal(w.ctx, w.services, w.db.travel_portal.rows[1]!.id as bigint)).toThrow('closed');
  });
  it('shuts after thirty seconds, but not on somebody who is on the threshold', () => {
    const door = open(); w.run(TRAVEL.portal.openTicks - 3); enterPortal(w.ctx, w.services, door); w.ready(); w.run(TRAVEL.doorTicks); expect(w.own().journeyReady).toBeGreaterThan(w.clock());
    w.run(120); expect(w.db.travel_portal.rows).toHaveLength(0);
    const second = (() => { Object.assign(w.db.player_position.rows[0]!, tileAnchor(middle.tileX, middle.tileY + 2)); return open(); })(); w.run(TRAVEL.portal.openTicks); expect(() => enterPortal(w.ctx, w.services, second)).toThrow('closed');
  });
});
