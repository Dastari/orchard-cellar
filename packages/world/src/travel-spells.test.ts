vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOTSTRAP_ITEM_CONTAINER_CONTENT, bootstrapContentRegistry, lodestoneNetwork, RESIDENCE_ENTRY_TILE, spellBook, spellNumbers, tileAnchor, TILE_SIZE_FIXED as T, TRAVEL } from '@orchard/sim';
import type { SpellMoment } from './spell-kinds.js';
import { blink, home, portal } from './travel-spells.js';
import { createAuthoritySpaceCollisionMap } from './world-rules.js';

type Row = Record<string, unknown>;
const registry = bootstrapContentRegistry(), book = spellBook(registry), HOME = 30_001, LAND = lodestoneNetwork(registry)!.spaceId;
const me = { toHexString: () => 'me', isEqual: (other: unknown) => other === me };
/** The boxes that the collision map of the world has for these trees and rocks, and for nothing else. */
const standing = (trees: readonly Row[]) => {
  const boxes = (rows: readonly Row[]) => createAuthoritySpaceCollisionMap(registry, 0, rows as never).obstacles ?? [];
  return trees.length === 0 ? [] : boxes(trees).slice(boxes([]).length);
};
/** A caster on open ground, twenty tiles from every edge. */
function world() {
  const p: Row = { identity: me, ...tileAnchor(20, 20), spaceId: 0, chunkX: 1, chunkY: 1, moving: false, facing: 'right' };
  const passages: Row[] = [], placeables: Row[] = [], doors: Row[] = [], stats = { healthCenti: 1000 }, said: Row[] = [];
  const state = { trade: null as object | null, delve: false, cart: null as object | null, home: { residenceSpaceId: HOME } as object | null, trees: [] as Row[], cargo: [] as { itemKind: string; quantity: number; index: number }[], fought: undefined as bigint | undefined };
  const woken = new Set<string>(), quests = new Set<string>(), gates: Row[] = [], npcs: Row[] = [];
  const looks = { count: 0 }, collision = { width: 832, height: 832, blocked: new Uint8Array(832 * 832) }, none = { find: () => null, filter: () => [] as Row[] };
  const db = {
    player_position: { identity: { find: () => p, update: (row: Row) => Object.assign(p, row) } }, player_public: { identity: { find: () => ({ online: true }) } }, rail_rider: { identity: { find: () => state.cart } }, player_seat: { identity: none }, bow_charge: { identity: none }, fishing_cast: { identity: none },
    world_resource: { by_chunk: { filter: ([, x, y]: number[]) => x === 1 && y === 1 ? state.trees : [] } }, world_placeable: { by_chunk: { filter: () => placeables } },
    world_clock: { id: { find: () => ({ authorityTick: 100n }) } }, space_portal: { iter: () => gates.values() }, world_npc: { by_chunk: { filter: () => npcs } }, world_merchant: { npcId: { find: () => ({ shopId: 'seeds' }) } },
    player_lodestone: { by_identity: { filter: () => [...woken].map(stone => ({ stone })) }, id: { find: (id: string) => [...woken].some(stone => id.endsWith(`:${stone}`)) ? {} : null } },
    travel_portal: { iter: () => doors.values(), insert: (row: Row) => { const kept = { ...row, id: BigInt(doors.length + 1) }; doors.push(kept); return kept; }, id: { update: (row: Row) => { doors[doors.findIndex(({ id }) => id === row.id)] = row; return row; } } },
    travel_passage: { insert: (row: Row) => { passages.push(row); return row; }, iter: () => passages.values(), id: none }, travel_cast: { by_owner: none },
    player_travel: { insert: (row: Row) => { said.push(row); return row; }, identity: { find: () => said.at(-1) ?? (state.fought === undefined ? null : { identity: me, fightTick: state.fought, journeyTick: 0n, word: '', wordTick: 0n }), update: (row: Row) => { said.push(row); return row; } } },
  };
  const s = {
    contentRegistry: () => registry, activeItemContainerContent: () => BOOTSTRAP_ITEM_CONTAINER_CONTENT, itemName: (_: unknown, kind: string) => kind, advancePlayerStats: () => stats, tradeForPlayer: () => state.trade, mountedNpcFor: () => null, handsOccupiedFor: () => false,
    rogueRunForIdentity: () => state.delve ? {} : null, spaceIsDelve: () => state.delve, bondedFreight: () => false, hotbarAndBackpackCells: () => state.cargo, everythingCarried: () => state.cargo, collisionForSpace: () => { looks.count += 1; return { ...collision, obstacles: standing(state.trees) }; }, homesteadForOwner: () => state.home, homesteadForSpace: () => null, liveIslandCombatPolicy: () => undefined, landIsOpen: () => true, questDone: (_: unknown, __: unknown, quest: string) => quests.has(quest),
    writeInventorySlot: (_: unknown, row: typeof state.cargo[0]) => { state.cargo[state.cargo.findIndex(({ index }) => index === row.index)] = row; }, clearBowCharge: () => undefined,
    teleportPlayer: (_: unknown, row: Row, spaceId: number, x: number, y: number) => Object.assign(p, row, { spaceId, x, y }),
  };
  const practised = vi.fn();
  const moment = (spell: string, ranks: Record<string, number> = {}, aim = { x: p.x as number, y: p.y as number }, start = 100n, subject = ''): SpellMoment => {
    const row = book.spells.get(spell)!; return { ctx: { db, sender: me }, s, tick: 100n, player: p, row, numbers: spellNumbers(row, new Map(Object.entries(ranks))), practise: practised, onceToday: () => true, cast: { owner: me, start, spaceId: 0, aimX: aim.x, aimY: aim.y, subject } } as unknown as SpellMoment;
  };
  const block = (tileX: number, tileY: number): void => { collision.blocked[tileY * 832 + tileX] = 1; };
  return { p, state, looks, passages, placeables, doors, woken, gates, npcs, said, practised, moment, block, at: () => ({ spaceId: p.spaceId, tileX: Math.floor((p.x as number) / T), tileY: Math.floor(((p.y as number) - 1) / T) }) };
}
let w: ReturnType<typeof world>; beforeEach(() => { w = world(); });
const tile = (tileX: number, tileY = 20) => ({ x: (tileX + .5) * T, y: (tileY + .5) * T });

describe('Blink', () => {
  it('moves three tiles at once, four with the second rank, and shows both ends', () => {
    const moment = w.moment('blink', { magic_ways_blink: 1 }, tile(23)); expect(blink.refuse!(moment)).toBeNull(); blink.release(moment);
    expect(w.at()).toEqual({ spaceId: 0, tileX: 23, tileY: 20 }); expect(w.passages.map(({ kind, coming }) => [kind, coming])).toEqual([['blink', false], ['blink', true]]); expect(w.practised).toHaveBeenCalledOnce();
    const [one, two] = [1, 2].map(rank => Math.floor(spellNumbers(book.spells.get('blink')!, new Map([['magic_ways_blink', rank]])).range / 16)); expect([one, two]).toEqual([3, 4]);
  });
  it.each(['tree', 'tree_oak', 'rock_large'])('goes over a %s as the world really has it', (kind) => {
    w.state.trees = [{ id: 1n, kind, tileX: 21, tileY: 20, spaceId: 0, depleted: false }];
    expect(standing(w.state.trees)).toHaveLength(1);
    const moment = w.moment('blink', {}, tile(23)); expect(blink.refuse!(moment)).toBeNull(); blink.release(moment);
    expect(w.at().tileX).toBeGreaterThanOrEqual(22);
    // Checked and gone in one tick, with one look at the land.
    expect(w.looks.count).toBe(1);
  });
  it('stops before a wall and does not start against one', () => {
    for (let y = 0; y < 48; y += 1) w.block(22, y);
    const far = w.moment('blink', {}, tile(23)); expect(blink.refuse!(far)).toBeNull(); blink.release(far); expect(w.at().tileX).toBe(21);
    expect(blink.refuse!(w.moment('blink', {}, tile(24)))).toBe('There is no way through');
  });
  it('works in a fight and in a delve, but not from a rail cart', () => {
    w.state.delve = true; w.state.fought = 99n; expect(blink.refuse!(w.moment('blink', {}, tile(22)))).toBeNull();
    w.state.cart = {}; expect(blink.refuse!(w.moment('blink', {}, tile(22)))).toBe('Get off the cart first');
  });
});

describe('Hearth Recall', () => {
  const arrive = (): void => { const moment = w.moment('hearth_recall'); expect(home.refuse!(moment)).toBeNull(); home.release(moment); };
  it('brings the caster before their own hearth, or inside the door when there is none', () => {
    arrive(); expect(w.at()).toEqual({ spaceId: HOME, ...RESIDENCE_ENTRY_TILE });
    w = world(); w.placeables.push({ kind: 'furniture_rustic_hearth', tileX: 9, tileY: 4 }); arrive(); expect(w.at()).toEqual({ spaceId: HOME, tileX: 9, tileY: 5 });
    expect(w.passages.map(({ kind }) => kind)).toEqual(['hearth', 'hearth']);
  });
  it('needs a home, and says so', () => {
    w.state.home = null; expect(home.refuse!(w.moment('hearth_recall'))).toBe('You have no hearth of your own yet');
    w.state.home = { residenceSpaceId: 0 }; expect(home.refuse!(w.moment('hearth_recall'))).toBe('You are at home');
  });
  it('is a journey: not out of a delve, a fight or a trade, and not with cargo', () => {
    const why = () => home.refuse!(w.moment('hearth_recall'));
    w.state.delve = true; expect(why()).toMatch(/delve/u); w.state.delve = false;
    w.state.trade = {}; expect(why()).toMatch(/trade/iu); w.state.trade = null;
    w.state.cargo = [{ itemKind: 'stone', quantity: 250, index: 1 }]; expect(why()).toMatch(/Leave 52 stone behind/u); w.state.cargo = [];
    w.state.fought = 60n; expect(why()).toMatch(/fight/iu);
  });
  it('tells whoever has waited for it why it broke, and that nothing was paid', () => {
    w.state.delve = true; home.refuse!(w.moment('hearth_recall', {}, undefined, 0n)); expect(JSON.stringify(w.said, (_, value: unknown) => typeof value === 'bigint' ? String(value) : value)).toContain('Nothing was paid');
  });
});

describe('Portal', () => {
  const ESSENCE = TRAVEL.portal.essence, ready = (): void => { for (const id of ['middle', 'moss', 'falls']) w.woken.add(id); w.state.cargo = [{ itemKind: 'arcane_essence', quantity: ESSENCE + 1, index: 0 }]; };
  const cast = (to = 'moss', aim?: { x: number; y: number }, start?: bigint) => w.moment('portal', {}, aim, start, to);
  beforeEach(ready);
  it('opens a pair of doors two steps before the caster, for thirty seconds and eight people, and takes the essence once', () => {
    const place = portal.place!(cast()); expect(place).toEqual(tileAnchor(22, 20)); if (typeof place === 'string') return;
    const moment = cast('moss', place, 40n); expect(portal.place!(moment)).toEqual(place); expect(portal.refuse!(moment)).toBeNull(); expect(w.state.cargo[0]!.quantity).toBe(ESSENCE + 1); portal.release(moment);
    expect(w.doors.map(({ door, entrance, stone, opened, closes, guests }) => ({ door, entrance, stone, opened, closes, guests }))).toEqual([true, false].map(entrance => ({ door: 1n, entrance, stone: 'moss', opened: 100n, closes: 700n, guests: 8 })));
    const [near, far] = w.doors as [Row, Row]; expect([near.x, near.y, near.otherX, near.otherY]).toEqual([place.x, place.y, far.x, far.y]); expect([far.spaceId, far.otherSpace, far.otherX]).toEqual([LAND, 0, place.x]);
    expect(w.state.cargo[0]!.quantity).toBe(1); expect(w.practised).toHaveBeenCalledOnce(); expect(w.at()).toEqual({ spaceId: 0, tileX: 20, tileY: 20 });
  });
  it('wants three stones awake, the chosen one among them, and enough essence', () => {
    expect(portal.refuse!(cast('nowhere'))).toBe('Choose a lodestone'); expect(portal.refuse!(cast('ash'))).toMatch(/not woken/u);
    w.state.cargo[0]!.quantity = ESSENCE - 1; expect(portal.refuse!(cast())).toMatch(/Essence/iu);
    w.woken.delete('falls'); expect(portal.refuse!(cast())).toBe('Wake 3 lodestones first');
  });
  it('is torn in no delve, but may be in a fight, because going through is what a fight forbids', () => {
    w.state.fought = 99n; expect(portal.refuse!(cast())).toBeNull(); w.state.delve = true; expect(portal.refuse!(cast())).toBe('No door leads out of a delve');
  });
  it('keeps three tiles from doors, beds, counters, shopkeepers and other doors of light', () => {
    const near = 'Too near to a door, a bed, a shop or a lodestone', free = tileAnchor(22, 20), at = () => portal.place!(cast('moss', free, 40n));
    expect(at()).toEqual(free);
    for (const kind of ['furniture_rustic_bed', 'cottage_door', 'market_stall']) { w.placeables.push({ kind, tileX: 24, tileY: 20 }); expect(at(), kind).toBe(near); w.placeables.length = 0; }
    w.placeables.push({ kind: 'cottage_door', tileX: 25, tileY: 20 }); expect(at()).toEqual(free); w.placeables.length = 0;
    w.npcs.push({ id: 1n, ...tileAnchor(23, 21) }); expect(at()).toBe(near); w.npcs.length = 0;
    w.gates.push({ fromSpace: 0, fromTileX: 21, fromTileY: 18, toSpace: 9, toTileX: 1, toTileY: 1 }); expect(at()).toBe(near); w.gates.length = 0;
    w.doors.push({ id: 9n, spaceId: 0, ...tileAnchor(23, 19) }); expect(at()).toBe(near);
  });
  it('looks for free ground elsewhere before the cast, but does not wander once it gathers', () => {
    for (let y = 0; y < 48; y += 1) w.block(22, y); const place = portal.place!(cast()); expect(typeof place).toBe('object'); expect(place).not.toEqual(tileAnchor(22, 20));
    expect(portal.place!(cast('moss', tileAnchor(22, 20), 40n))).toBe('There is no free ground for a door here'); expect(JSON.stringify(w.said, (_, value: unknown) => typeof value === 'bigint' ? String(value) : value)).toContain('Nothing was paid');
  });
});
