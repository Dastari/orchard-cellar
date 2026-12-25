import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseBalanceDefinition } from './content/definitions.js';
import { villageBoards } from './village-board.js';
import { openVillageWork, planVillageGift, villageRank, villageWorkByKey, villageWorkKey, type VillageWorkState } from './village-gifts.js';

const registry = bootstrapContentRegistry(), board = villageBoards(registry)[0]!, { gifts, thanks, leastGiftBronze } = board.fields, NOW = 77n;
const cost = (index: number) => BigInt(gifts[index]!.costBronze), key = (index: number) => villageWorkKey(board, gifts[index]!);
const give = (amountBronze: bigint, works: readonly VillageWorkState[] = [], givenBefore = 0n, balanceBronze = 1n << 60n) => planVillageGift({ board, works, nowMicros: NOW, amountBronze, balanceBronze, givenBefore });
const done = (index: number): VillageWorkState => ({ id: key(index), givenBronze: cost(index), doneMicros: 1n });

describe('gifts to the village', () => {
  it('are for one wish after the other, and leave the purse whole', () => {
    expect(give(1_000n, [], 0n, 5_000n)).toEqual({ ok: true, works: [{ id: key(0), givenBronze: 1_000n, doneMicros: undefined }], nextBalanceBronze: 4_000n, totalBronze: 1_000n, rank: 0 });
    expect(openVillageWork(board, [])).toBe(gifts[0]); expect(openVillageWork(board, [done(0)])).toBe(gifts[1]); expect(openVillageWork(board, gifts.map((_, index) => done(index)))).toBeNull();
    const last = give(1_000n, [{ id: key(0), givenBronze: cost(0) - 1_000n, doneMicros: undefined }]);
    expect(last.ok && last.works).toEqual([{ id: key(0), givenBronze: cost(0), doneMicros: NOW }]);
  });
  it('go on to the next wish with what is too much, and in the end into the purse of the village', () => {
    const plan = give(cost(0) + cost(1) + 5n); expect(plan.ok && plan.works).toEqual([
      { id: key(0), givenBronze: cost(0), doneMicros: NOW }, { id: key(1), givenBronze: cost(1), doneMicros: NOW }, { id: key(2), givenBronze: 5n, doneMicros: undefined }]);
    // What stands already is never touched again.
    const later = give(5n * 100n, [done(0)]); expect(later.ok && later.works.map(({ id }) => id)).toEqual([key(1)]);
    const all = give(1_000n, gifts.map((_, index) => done(index)), 9n); expect(all).toEqual({ ok: true, works: [], nextBalanceBronze: (1n << 60n) - 1_000n, totalBronze: 1_009n, rank: 0 });
  });
  it('finish a wish that became cheaper, without taking more for it', () => {
    const plan = give(100n, [{ id: key(0), givenBronze: cost(0) + 50n, doneMicros: undefined }]);
    expect(plan.ok && plan.works).toEqual([{ id: key(0), givenBronze: cost(0) + 50n, doneMicros: NOW }, { id: key(1), givenBronze: 100n, doneMicros: undefined }]);
  });
  it('are never more than somebody has, nor next to nothing', () => {
    expect(give(1_001n, [], 0n, 1_000n)).toEqual({ ok: false, code: 'insufficient_funds' });
    expect(give(BigInt(leastGiftBronze) - 1n)).toEqual({ ok: false, code: 'gift_too_small' }); expect(give(0n)).toEqual({ ok: false, code: 'gift_too_small' });
  });
  it('bring a title by all that was ever given', () => {
    const first = BigInt(thanks[0]!.givenBronze), second = BigInt(thanks[1]!.givenBronze);
    expect([0n, first - 1n, first, second, 1n << 60n].map((total) => villageRank(board, total))).toEqual([0, 0, 1, 2, thanks.length]);
    const plan = give(1_000n, [], first - 1_000n); expect(plan.ok && plan.rank).toBe(1);
  });
  it('cost more each time in the content, and stand in the village', () => {
    expect(gifts.map(({ costBronze }) => costBronze)).toEqual(gifts.map(({ costBronze }) => costBronze).sort((left, right) => left - right));
    for (const { things } of gifts) for (const { object } of things) expect(registry.objects.has(object), object).toBe(true);
    const tiles = gifts.flatMap(({ things }) => things.map(({ tileX, tileY }) => `${tileX},${tileY}`)); expect(new Set(tiles).size).toBe(tiles.length);
    expect(villageWorkByKey(registry, key(1))).toEqual({ board, gift: gifts[1] }); expect(villageWorkByKey(registry, 'village_board/nothing')).toBeNull();
  });
});

describe('the content of the wishes', () => {
  const parse = (change: object) => parseBalanceDefinition({ ...board, fields: { ...board.fields, ...change } });
  it('may be left out, as in worlds that have the board already', () => {
    const old = Object.fromEntries(Object.entries(board.fields).filter(([key]) => !['gifts', 'thanks', 'leastGiftBronze'].includes(key))), read = parseBalanceDefinition({ ...board, fields: old });
    expect('profile' in read && read.profile === 'village_board' && [read.fields.gifts, read.fields.thanks]).toEqual([[], []]);
  });
  it('is refused when it cannot work', () => {
    expect(() => parse({ gifts: [gifts[0], gifts[0]] })).toThrow('ids of their own');
    expect(() => parse({ gifts: [{ ...gifts[0], things: [] }] })).toThrow('1 to 16 things');
    expect(() => parse({ gifts: [{ ...gifts[0], price: 3 }] })).toThrow('unknown balance field');
    expect(() => parse({ thanks: [thanks[1], thanks[0]] })).toThrow('from the smallest gift');
  });
});
