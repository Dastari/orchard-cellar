vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { DUES_DAY_MICROS as DAY, farmersUnion } from '@orchard/sim/farmers-union';
import { marketStalls } from '@orchard/sim/market-stalls';
import type { WorldReducerContext } from './index.js';
import { buyGood, layOut, rentStall, takeBack } from './market-stalls.js';

const registry = bootstrapContentRegistry(), rules = marketStalls(registry)!, union = farmersUnion(registry)!, SPACE = registry.spaces.get(rules.space)!.spaceId, RENT = BigInt(rules.rentBronze);
const who = (number: bigint) => new Identity((0xc200n << 240n) + number), ANN = who(1n), BEN = who(2n), CID = who(3n);
const at = (index: number, off = 1) => ({ spaceId: SPACE, tileX: rules.stalls[index]!.tileX, tileY: rules.stalls[index]!.tileY + off });
const TOMATOES = { itemKind: 'tomato', quantity: 10, durability: 0, lit: true, label: '3' };
type Row = Record<string, unknown>;
/** Tables with a key and an index by person, as far as the market needs them. Ann and Ben are paid-up members, Cid is nobody's. */
function market() {
  let now = 1_000n * DAY, next = 1n;
  const table = (key: string, person: string, rows: Row[] = []) => { const all = new Map(rows.map((row) => [String((row[key] as Identity).toHexString?.() ?? row[key]), row])), name = (value: unknown) => String((value as Identity).toHexString?.() ?? value);
    const by = { filter: (one: Identity) => [...all.values()].filter((row) => (row[person] as Identity).isEqual(one)) };
    return { rows: () => [...all.values()], insert: (row: Row) => { const made = row[key] === 0n ? { ...row, [key]: next++ } : row; if (all.has(name(made[key]))) throw new Error('twice'); all.set(name(made[key]), made); return made; }, by_owner: by, by_identity: by,
      [key]: { find: (value: unknown) => all.get(name(value)) ?? null, update: (row: Row) => { all.set(name(row[key]), row); }, delete: (value: unknown) => all.delete(name(value)) } }; };
  const people = [ANN, BEN, CID], db = { market_stall: table('id', 'owner'), market_good: table('id', 'owner'), market_till: table('owner', 'owner'), player_wallet: table('identity', 'identity', people.map((identity) => ({ identity, balanceBronze: 10_000n }))),
    player_public: table('identity', 'identity', people.map((identity, index) => ({ identity, displayName: ['Ann', 'Ben', 'Cid'][index] }))), guild_clock: { id: { find: () => null } },
    player_guild: table('id', 'identity', [ANN, BEN].map((identity) => ({ id: identity.toHexString(), identity, guildId: union.guild, state: 'member', rank: 1, standing: 0, joinedAtMicros: 0n, paidUntilMicros: now + 14n * DAY }))) };
  const as = (sender: Identity) => ({ db, sender, get timestamp() { return { microsSinceUnixEpoch: now }; } }) as unknown as WorldReducerContext;
  const purse = (one: Identity) => (db.player_wallet['identity'] as { find: (one: Identity) => Row }).find(one)['balanceBronze'];
  return { db, purse, wait: (days: number) => { now += BigInt(days) * DAY; }, stalls: () => db.market_stall.rows() as { id: string; ownerName: string }[], till: (one: Identity) => (db.market_till['owner'] as { find: (one: Identity) => Row | null }).find(one)?.['takenBronze'], goods: () => db.market_good.rows() as { id: bigint; quantity: number; label?: string }[],
    rent: (one: Identity, index: number, days = 1) => rentStall(as(one), registry, at(index), days), lay: (one: Identity, index: number, price = 50n, stack = TOMATOES) => layOut(as(one), registry, at(index), stack, price),
    take: (one: Identity, index: number, id: bigint) => takeBack(as(one), registry, at(index), id), buy: (one: Identity, index: number, id: bigint, quantity: number, priceBronze = 50n) => buyGood(as(one), registry, at(index), id, { quantity, priceBronze }) };
}

describe('the market in the world', () => {
  it('keeps the recipe on a drawing sold at a stall and bought back at another', () => {
    const m = market(), sheet = { itemKind: 'drawing_uncommon', quantity: 1, durability: 0, lit: true, label: 'recipe:travellers_pack' };
    m.rent(ANN, 0); m.rent(BEN, 1);
    m.lay(ANN, 0, 50n, sheet);
    const { bought } = m.buy(BEN, 0, m.goods()[0]!.id, 1);
    expect(bought).toEqual(sheet);
    m.lay(BEN, 1, 50n, { ...bought, label: bought.label! });
    expect(m.buy(ANN, 1, m.goods()[0]!.id, 1).bought).toEqual(sheet);
    m.lay(ANN, 0, 50n, sheet);
    expect(m.take(ANN, 0, m.goods()[0]!.id)).toMatchObject(sheet);
  });
  it('lets a stall to a paid-up member for exactly the rent, and to nobody else', () => {
    const m = market(); expect(m.rent(ANN, 0, 3)).toBe(RENT * 3n); expect(m.purse(ANN)).toBe(10_000n - RENT * 3n); expect(m.stalls()).toMatchObject([{ id: rules.stalls[0]!.id, ownerName: 'Ann' }]); expect(m.till(ANN)).toBe(0n);
    expect(() => m.rent(CID, 1)).toThrow('market_members_only'); expect(() => m.rent(BEN, 0)).toThrow('market_stall_taken'); expect(() => m.rent(ANN, 1)).toThrow('market_one_stall');
    expect(() => rentStall({ db: m.db, sender: BEN, timestamp: { microsSinceUnixEpoch: 0n } } as never, registry, { ...at(1), spaceId: SPACE + 1 }, 1)).toThrow('market_out_of_reach');
    // Dues that ran out long ago rent nothing.
    m.wait(30); expect(() => m.rent(BEN, 1)).toThrow('market_members_only');
  });
  it('sells to anybody, moves exactly the price from purse to purse and keeps the stars', () => {
    const m = market(); m.rent(ANN, 0); m.lay(ANN, 0); const [good] = m.goods();
    const sold = m.buy(CID, 0, good!.id, 4); expect(sold).toMatchObject({ bronze: 200n, bought: { itemKind: 'tomato', quantity: 4, label: '3' } });
    expect([m.purse(CID), m.purse(ANN)]).toEqual([9_800n, 10_000n - RENT + 200n]); expect(m.goods()[0]!.quantity).toBe(6); expect([m.till(ANN), m.till(CID)]).toEqual([200n, undefined]);
    // What somebody earns stands in no row that others read; a new lease begins at nothing.
    expect(m.stalls()[0]).not.toHaveProperty('takenBronze'); m.rent(ANN, 0); expect(m.till(ANN)).toBe(200n);
    m.buy(BEN, 0, good!.id, 6); expect(m.goods()).toEqual([]); expect(() => m.buy(BEN, 0, good!.id, 1)).toThrow('market_goods_gone');
  });
  it('refuses a price nobody saw, the seller as buyer, another stall and an empty purse, and nothing changes', () => {
    const m = market(); m.rent(ANN, 0); m.lay(ANN, 0, 5_000n); const id = m.goods()[0]!.id;
    expect(() => m.buy(CID, 0, id, 1, 4_999n)).toThrow('market_price_changed'); expect(() => m.buy(ANN, 0, id, 1, 5_000n)).toThrow('market_own_goods');
    expect(() => m.buy(CID, 1, id, 1, 5_000n)).toThrow('market_goods_gone'); expect(() => m.buy(CID, 0, id, 3, 5_000n)).toThrow('insufficient_funds');
    expect([m.purse(CID), m.goods()[0]!.quantity]).toEqual([10_000n, 10]);
  });
  it('takes goods only from who rents the stall, and no more than fit', () => {
    const m = market(); expect(() => m.lay(ANN, 0)).toThrow('market_not_yours'); m.rent(ANN, 0); expect(() => m.lay(BEN, 0)).toThrow('market_not_yours');
    for (let count = 0; count < rules.mostGoods; count += 1) m.lay(ANN, 0); expect(() => m.lay(ANN, 0)).toThrow('market_stall_full');
  });
  it('loses nothing when the rent ends: the goods wait for their owner alone and can lie on the next stall', () => {
    const m = market(); m.rent(ANN, 0); m.lay(ANN, 0); m.lay(ANN, 0, 60n); const [first, second] = m.goods(); m.wait(2);
    expect(() => m.buy(CID, 0, first!.id, 1)).toThrow('market_goods_gone'); m.rent(BEN, 0); expect(() => m.buy(CID, 0, first!.id, 1)).toThrow('market_goods_gone');
    expect(() => m.take(BEN, 0, first!.id)).toThrow('market_goods_gone'); expect(m.take(ANN, 0, first!.id)).toMatchObject({ itemKind: 'tomato', quantity: 10, label: '3' });
    m.rent(ANN, 1); expect(m.till(ANN)).toBe(0n); expect(m.buy(CID, 1, second!.id, 1, 60n).bronze).toBe(60n); expect(m.till(ANN)).toBe(60n); expect(m.stalls()).toHaveLength(2);
  });
});
describe('the reducers of the market', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), body = (name: string) => { const start = source.indexOf(`export const ${name} =`); expect(start, name).toBeGreaterThan(0); return source.slice(start, source.indexOf('\n});', start)); };
  it('ask who somebody is and where they stand before anything moves', () => {
    for (const name of ['rentMarketStall', 'layOutMarketGood', 'takeMarketGood', 'buyMarketGood']) expect(body(name)).toContain('requirePostUser(ctx)');
    expect(body('layOutMarketGood').indexOf('wholeStackShown(')).toBeLessThan(body('layOutMarketGood').indexOf("itemKind: 'empty'"));
    // Goods that find no room in the bag undo the whole call, coins and all.
    for (const name of ['takeMarketGood', 'buyMarketGood']) expect(body(name)).toContain("false, 'market_no_room')");
  });
});
