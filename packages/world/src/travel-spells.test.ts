vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOTSTRAP_ITEM_CONTAINER_CONTENT, bootstrapContentRegistry, RESIDENCE_ENTRY_TILE, spellBook, spellNumbers, tileAnchor, TILE_SIZE_FIXED as T } from '@orchard/sim';
import type { SpellMoment } from './spell-kinds.js';
import { blink, home } from './travel-spells.js';
import { createAuthoritySpaceCollisionMap } from './world-rules.js';

type Row = Record<string, unknown>;
const registry = bootstrapContentRegistry(), book = spellBook(registry), HOME = 30_001;
const me = { toHexString: () => 'me', isEqual: (other: unknown) => other === me };
/** The boxes that the collision map of the world has for these trees and rocks, and for nothing else. */
const standing = (trees: readonly Row[]) => {
  const boxes = (rows: readonly Row[]) => createAuthoritySpaceCollisionMap(registry, 0, rows as never).obstacles ?? [];
  return trees.length === 0 ? [] : boxes(trees).slice(boxes([]).length);
};
/** A caster on open ground, twenty tiles from every edge. */
function world() {
  const p: Row = { identity: me, ...tileAnchor(20, 20), spaceId: 0, chunkX: 1, chunkY: 1, moving: false, facing: 'right' };
  const passages: Row[] = [], placeables: Row[] = [], stats = { healthCenti: 1000 }, said: Row[] = [];
  const state = { trade: null as object | null, delve: false, cart: null as object | null, home: { residenceSpaceId: HOME } as object | null, trees: [] as Row[], cargo: [] as { itemKind: string; quantity: number; index: number }[], fought: undefined as bigint | undefined };
  const looks = { count: 0 }, collision = { width: 48, height: 48, blocked: new Uint8Array(48 * 48) }, none = { find: () => null, filter: () => [] as Row[] };
  const db = {
    player_position: { identity: { find: () => p, update: (row: Row) => Object.assign(p, row) } }, player_public: { identity: { find: () => ({ online: true }) } }, rail_rider: { identity: { find: () => state.cart } }, player_seat: { identity: none }, bow_charge: { identity: none }, fishing_cast: { identity: none },
    world_resource: { by_chunk: { filter: ([, x, y]: number[]) => x === 1 && y === 1 ? state.trees : [] } }, world_placeable: { by_chunk: { filter: () => placeables } },
    travel_passage: { insert: (row: Row) => { passages.push(row); return row; }, iter: () => passages.values(), id: none }, travel_cast: { by_owner: none },
    player_travel: { insert: (row: Row) => { said.push(row); return row; }, identity: { find: () => said.at(-1) ?? (state.fought === undefined ? null : { identity: me, fightTick: state.fought, journeyTick: 0n, word: '', wordTick: 0n }), update: (row: Row) => { said.push(row); return row; } } },
  };
  const s = {
    contentRegistry: () => registry, activeItemContainerContent: () => BOOTSTRAP_ITEM_CONTAINER_CONTENT, itemName: (_: unknown, kind: string) => kind, advancePlayerStats: () => stats, tradeForPlayer: () => state.trade, mountedNpcFor: () => null, handsOccupiedFor: () => false,
    rogueRunForIdentity: () => state.delve ? {} : null, spaceIsDelve: () => state.delve, bondedFreight: () => false, hotbarAndBackpackCells: () => state.cargo, everythingCarried: () => state.cargo, collisionForSpace: () => { looks.count += 1; return { ...collision, obstacles: standing(state.trees) }; }, homesteadForOwner: () => state.home, clearBowCharge: () => undefined,
    teleportPlayer: (_: unknown, row: Row, spaceId: number, x: number, y: number) => Object.assign(p, row, { spaceId, x, y }),
  };
  const practised = vi.fn();
  const moment = (spell: string, ranks: Record<string, number> = {}, aim = { x: p.x as number, y: p.y as number }, start = 100n): SpellMoment => {
    const row = book.spells.get(spell)!; return { ctx: { db, sender: me }, s, tick: 100n, player: p, row, numbers: spellNumbers(row, new Map(Object.entries(ranks))), practise: practised, onceToday: () => true, cast: { owner: me, start, spaceId: 0, aimX: aim.x, aimY: aim.y } } as unknown as SpellMoment;
  };
  const block = (tileX: number, tileY: number): void => { collision.blocked[tileY * 48 + tileX] = 1; };
  return { p, state, looks, passages, placeables, said, practised, moment, block, at: () => ({ spaceId: p.spaceId, tileX: Math.floor((p.x as number) / T), tileY: Math.floor(((p.y as number) - 1) / T) }) };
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
