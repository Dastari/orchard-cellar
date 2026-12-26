import { bootstrapContentRegistry, TILE_SIZE_FIXED, villageBoards } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { boardGifts, boardInteractions, boardModel, boardTimeLeft, besideBoardAt, coinWords, villageTitle, type BoardOrderRow } from './village-board.js';

const registry = bootstrapContentRegistry(), board = villageBoards(registry)[0]!, HOUR = 3_600_000_000n, NOW = 1_000_000n * HOUR;
const order = (list: string, itemKind: string, hours: bigint, done = false): BoardOrderRow => ({ id: `${list}/${itemKind}`, list: `village_board/${list}`, itemKind,
  quantity: 24, totalBronze: 1_500n, untilMicros: NOW + hours * HOUR, done });
const cell = (container: string, itemKind: string, quantity: number) => ({ container, itemKind, quantity });
const at = (tileX: number, tileY: number) => ({ x: (tileX + 0.5) * TILE_SIZE_FIXED, y: (tileY + 0.5) * TILE_SIZE_FIXED });

describe('the notice board in the game', () => {
  it('lists the day before the week, in the order of the content, with names of the live content', () => {
    const model = boardModel(registry, board, [order('works', 'brick', 80n), order('smithy', 'copper_bar', 7n, true), order('field', 'beetroot', 7n), order('gone', 'corn', 7n)], [], NOW);
    expect(model.groups.map(({ title, left, rows }) => [title, left, rows.map(({ itemName, from, done }) => `${itemName} for ${from}${done ? ', brought' : ''}`)])).toEqual([
      ['Today', '7 hours left', ['Beetroot for Tavi', 'Copper Bar for Bram, brought']], ['This week', '3 days left', ['Brick for Rowan']]]);
  });
  it('counts what lies in the bags, not what is worn or stored, and hides an order whose time is over', () => {
    const cells = [cell('hotbar', 'beetroot', 3), cell('backpack', 'beetroot', 20), cell('hearth_stash', 'beetroot', 99)];
    expect(boardModel(registry, board, [order('field', 'beetroot', 1n)], cells, NOW).groups[0]!.rows[0]!.carried).toBe(23);
    expect(boardModel(registry, board, [order('field', 'beetroot', 0n)], cells, NOW).groups).toEqual([]);
  });
  it('says where the post is, at a board that had it', () => {
    const without = { ...board.fields }; delete without.post; expect(boardModel(registry, board, [], [], NOW).post).toContain('post box'); expect(boardModel(registry, { ...board, fields: without }, [], [], NOW).post).toBeUndefined();
  });
  it('says the time that is left in words', () => {
    expect([80n * HOUR, 47n * HOUR, HOUR, HOUR / 2n, 0n].map((left) => boardTimeLeft(NOW + left, NOW))).toEqual(['3 days left', '47 hours left', '1 hour left', '31 minutes left', '1 minute left']);
  });
  it('is read from beside it, on the island only', () => {
    const { tileX, tileY, reachTiles } = board.fields, read = vi.fn();
    expect(boardInteractions(registry, 0, at(tileX, tileY + reachTiles + 1), read)).toEqual([]);
    expect(boardInteractions(registry, 5, at(tileX, tileY + 1), read)).toEqual([]);
    const [found] = boardInteractions(registry, 0, at(tileX, tileY + 1), read);
    found!.activate(); expect(read).toHaveBeenCalledWith(board);
    expect(besideBoardAt(board, at(tileX, tileY + 1))).toBe(true);
  });
  it('shows the wish that is open, what stands, the own gifts and who is thanked', () => {
    const { gifts, thanks } = board.fields, [first, second] = gifts, work = (gift: typeof first, givenBronze: bigint, doneMicros?: bigint) => ({ id: `village_board/${gift!.id}`, givenBronze, doneMicros });
    const facts = { works: [work(first, BigInt(first!.costBronze), 1n), work(second, 700n)], purseBronze: 5n, own: { totalBronze: 60_000n, rank: 1 }, thanks: [{ name: 'Ben', rank: 1, place: 1 }, { name: 'Ann', rank: 2, place: 0 }, { name: 'Old', rank: 99, place: 2 }] };
    expect(boardGifts(board, facts)).toMatchObject({ wish: { name: second!.name, givenBronze: 700n, costBronze: BigInt(second!.costBronze) }, done: [first!.name], purseBronze: 5n,
      you: { totalBronze: 60_000n, title: thanks[0]!.title, next: { title: thanks[1]!.title } }, thanks: [{ name: 'Ann', title: thanks[1]!.title }, { name: 'Ben', title: thanks[0]!.title }] });
    const fresh = boardGifts(board, { works: [], purseBronze: 0n, own: undefined, thanks: [] }); expect(fresh).toMatchObject({ wish: { name: first!.name, givenBronze: 0n }, you: { totalBronze: 0n, title: null } });
    expect(boardGifts(board, { ...facts, works: gifts.map((gift) => work(gift, 1n, 1n)), own: { totalBronze: 1n, rank: thanks.length } })).toMatchObject({ wish: null, you: { next: null } });
    expect(boardGifts({ ...board, fields: { ...board.fields, gifts: [] } }, facts)).toBeUndefined();
    expect([villageTitle(registry, 1), villageTitle(registry, 0), villageTitle(registry, undefined)]).toEqual([thanks[0]!.title, null, null]);
  });
  it('says sums of coins as people do', () => {
    expect([1_000n, 10_000n, 100_000n, 10_203n, 0n].map(coinWords)).toEqual(['10 silver', '1 gold', '10 gold', '1 gold 2 silver 3 bronze', '0 bronze']);
  });
});
