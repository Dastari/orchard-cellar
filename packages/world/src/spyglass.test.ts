vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, SPYGLASS, tileAnchor, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { lookThroughGlass, lowerGlass, steersBlind, stepSpyglasses } from './spyglass.js';
import type { TravelServices, WorldReducerContext } from './index.js';

type Row = Record<string, unknown>;
const me = { toHexString: () => 'me' };
function table() {
  const rows: Row[] = [], at = (identity: unknown) => rows.findIndex(row => row.identity === identity || row.id === identity);
  const key = { find: (id: unknown) => rows[at(id)] ?? null, delete: (id: unknown) => { if (at(id) >= 0) rows.splice(at(id), 1); }, update: (row: Row) => { rows[at(row.identity)] = { ...row }; return row; } };
  return { rows, identity: key, id: key, iter: () => rows.values(), insert: (row: Row) => { rows.push({ ...row }); return row; } };
}
function world() {
  const scenes: { state: string }[] = [];
  const db = { spyglass_look: table(), player_scene: { by_identity: { filter: () => scenes } }, player_position: table(), player_public: table(), player_travel: table(), player_seat: table(), rail_rider: table(), bow_charge: table(), fishing_cast: table(), world_clock: table() };
  db.player_position.insert({ identity: me, spaceId: TOPSIDE_SPACE_ID, chunkX: 0, chunkY: 0, ...tileAnchor(5, 5), moving: false });
  db.player_public.insert({ identity: me, online: true }); db.world_clock.insert({ id: 0, authorityTick: 1000n });
  const size = 20, elevations = new Int8Array(size * size).fill(1), state = { boat: false, horse: false, busy: false, health: 100, bag: [{ itemKind: 'spyglass', quantity: 1 }], trade: null as object | null };
  const services = {
    contentRegistry: () => registry, hotbarAndBackpackCells: () => state.bag, advancePlayerStats: () => ({ healthCenti: state.health }), handsOccupiedFor: () => state.busy, tradeForPlayer: () => state.trade,
    mountedNpcFor: () => state.boat ? { kind: 'orchard_sloop' } : state.horse ? { kind: 'horse' } : null, collisionForSpace: () => ({ width: size, height: size, blocked: new Uint8Array(size * size), elevations }),
  } as unknown as TravelServices;
  const ctx = { db, sender: me } as unknown as WorldReducerContext, clock = db.world_clock.rows[0]!, tick = () => clock.authorityTick as bigint;
  return { db, scenes, state, elevations, tick, look: (way = 0) => lookThroughGlass(ctx, services, way), lower: () => lowerGlass(ctx, ctx.sender), blind: () => steersBlind(ctx.db, ctx.sender),
    row: () => db.spyglass_look.rows[0], at: () => db.player_position.rows[0]!,
    run: (ticks = 1) => { for (let i = 0; i < ticks; i += 1) { clock.authorityTick = tick() + 1n; stepSpyglasses(ctx, services, tick()); } } };
}
const registry = bootstrapContentRegistry();
let w: ReturnType<typeof world>; beforeEach(() => { w = world(); });

describe('a spyglass in the world', () => {
  it('goes up on a hill and stays up for as long as one stands there', () => {
    w.look(3); w.run(500);
    expect(w.row()).toMatchObject({ way: 3, aboard: false, spaceId: TOPSIDE_SPACE_ID });
    w.lower(); expect(w.row()).toBeUndefined(); expect(() => w.lower()).not.toThrow();
  });
  it('needs the glass, a hill or a ship, and free hands', () => {
    const refused = (words: string) => { expect(() => w.look()).toThrow(words); expect(w.row()).toBeUndefined(); };
    w.elevations.fill(0); refused('Climb a hill'); w.elevations.fill(1);
    w.at().spaceId = 7; refused('nothing far away'); w.at().spaceId = TOPSIDE_SPACE_ID;
    w.at().moving = true; refused('Stand still'); w.at().moving = false;
    w.state.horse = true; refused('Dismount'); w.state.horse = false;
    w.scenes.push({ state: 'plays' }); refused('Not now'); w.scenes.length = 0;
    w.state.busy = true; refused('Put down'); w.state.busy = false;
    w.state.trade = {}; refused('trade'); w.state.trade = null;
    w.db.fishing_cast.insert({ identity: me }); refused('hands are not free'); w.db.fishing_cast.rows.length = 0;
    w.state.bag = [{ itemKind: 'watch', quantity: 1 }]; refused('no spyglass');
    expect(() => w.look(16)).toThrow('invalid_spyglass_way');
  });
  it('turns twice a second at most', () => {
    w.look(0); w.run(SPYGLASS.turnTicks); w.look(4); expect(w.row()!.way).toBe(4);
    w.run(SPYGLASS.turnTicks - 1); w.look(5); expect(w.row()!.way).toBe(4);
    w.run(); w.look(5); expect(w.row()).toMatchObject({ way: 5, start: 1000n });
  });
  it('turns the body with the glass, but not the one at the helm', () => {
    w.look(4); expect(w.at().facing).toBe('right'); w.run(SPYGLASS.turnTicks); w.look(9); expect(w.at().facing).toBe('down'); w.run(); expect(w.row()).toBeDefined();
    w.lower(); w.state.boat = true; w.look(12); expect(w.at().facing).toBe('down');
  });
  it.each([
    ['a step', () => { w.at().x = (w.at().x as number) + 1; }], ['a hit', () => { w.db.player_travel.insert({ identity: me, fightTick: w.tick() + 1n }); }],
    ['a door', () => { w.at().spaceId = 7; }], ['going away', () => { w.db.player_public.rows[0]!.online = false; }], ['a knock-out', () => { w.state.health = 0; }],
    ['going aboard', () => { w.state.boat = true; }], ['leaving the world', () => { w.db.player_position.rows.length = 0; }],
  ])('is lowered by %s', (_, happens) => {
    w.look(); w.run(2); expect(w.row()).toBeDefined(); happens(); w.run(); expect(w.row()).toBeUndefined();
  });
  it('is lowered within a second when the glass leaves the bag', () => { w.look(); w.state.bag = []; w.run(20); expect(w.row()).toBeUndefined(); });
  it('goes along with a ship, and takes the hands off the helm', () => {
    w.elevations.fill(0); w.state.boat = true; w.at().moving = true; w.look(8);
    expect(w.blind()).toBe(true);
    w.at().x = (w.at().x as number) + 5000; w.at().chunkX = 1; w.run(3);
    expect(w.row()).toMatchObject({ way: 8, aboard: true, chunkX: 1 });
    w.state.boat = false; w.run(); expect(w.row()).toBeUndefined(); expect(w.blind()).toBe(false);
  });
  it('does not hold the feet on land', () => { w.look(); expect(w.blind()).toBe(false); });
});
