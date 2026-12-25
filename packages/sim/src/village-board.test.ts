import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from './content/bootstrap-registry.js';
import { parseContentDefinition } from './content/definitions.js';
import { buildContentRegistry } from './content/registry.js';
import { validateContentDefinitions } from './content/validate.js';
import { runtimeItemEconomy } from './content/runtime.js';
import type { ContainerSnapshot, ItemStack } from './item-containers.js';
import {
  besideBoard, boardListByKey, boardListKey, boardOrderPrice, boardTurn, openBoardTurn, planBoardDelivery, storeAfterDelivery, villageBoards,
  type BoardOrder, type VillageStoreStock,
} from './village-board.js';

const sources = bootstrapContentDefinitions();
const { registry } = buildContentRegistry(sources.map((json) => ({ id: json.id, kind: json.kind, json })));
const board = villageBoards(registry)[0]!, DAY = 86_400_000_000n;
/** Thursday 24 December 2026, 12:00 UTC. */
const NOON = BigInt(Date.UTC(2026, 11, 24, 12)) * 1_000n;
const list = (id: string) => board.fields.lists.find((entry) => entry.id === id)!;
const open = (id: string, stocks: readonly VillageStoreStock[] = [], now = NOON) => openBoardTurn(registry, boardListKey(board, list(id)), list(id), stocks, now);
/** Plays days on a list; `help` says how many orders of each kind on the board are brought each day. */
function days(id: string, count: number, help: number) {
  let stocks: readonly VillageStoreStock[] = [];
  return Array.from({ length: count }, (_, day) => {
    const turn = open(id, stocks, NOON + BigInt(day) * DAY);
    stocks = turn.stocks.map((stock) => {
      const order = turn.orders.find(({ itemKind }) => itemKind === stock.itemKind);
      return order === undefined ? stock : storeAfterDelivery(list(id), stock, order.quantity * help);
    });
    return turn.orders;
  });
}

describe('the orders of the notice board', () => {
  it('change at midnight UTC, those of the week on Monday', () => {
    const at = (micros: bigint) => new Date(Number(micros / 1_000n)).toISOString().slice(0, 16);
    expect([boardTurn({ days: 1 }, NOON).sinceMicros, boardTurn({ days: 1 }, NOON).untilMicros].map(at)).toEqual(['2026-12-24T00:00', '2026-12-25T00:00']);
    expect([boardTurn({ days: 7 }, NOON).sinceMicros, boardTurn({ days: 7 }, NOON).untilMicros].map(at)).toEqual(['2026-12-21T00:00', '2026-12-28T00:00']);
  });

  it('are the same for everybody and stay as they are for the whole turn', () => {
    expect(open('field')).toEqual(open('field', [], NOON + DAY / 3n));
    expect(open('field').orders).toHaveLength(2);
    expect(new Set(days('field', 30, 1).flat().map(({ id }) => id)).size).toBe(60);
  });

  it('ask for what the village is shortest of', () => {
    const goods = list('spit').choices.map(({ item }) => item.slice('item:'.length));
    const stocks = goods.map((itemKind) => ({ itemKind, quantity: itemKind === 'raw_pork' ? 8 : 60, sinceMicros: boardTurn({ days: 1 }, NOON).sinceMicros, askedMicros: 0n }));
    expect(open('spit', stocks).orders.map(({ itemKind }) => itemKind)).toEqual(['raw_pork']);
  });

  it('ask for everything in turn while nobody helps', () => {
    const all = list('pantry').choices.length;
    expect(new Set(days('pantry', all, 0).flat().map(({ itemKind }) => itemKind)).size).toBe(all);
  });

  it('pay more for an empty store than for a full one, and never outside the two percents', () => {
    const field = list('field'), beetroot = field.choices.find(({ item }) => item === 'item:beetroot')!;
    const whole = runtimeItemEconomy(registry, 'beetroot')!.sellPriceBronze * beetroot.quantity + beetroot.bonusBronze;
    const paid = [0, 36, 72, 144, 9_999].map((stored) => Number(boardOrderPrice(registry, field, beetroot, stored)));
    expect(paid).toEqual([1.5, 1.4, 1.25, 1, 1].map((share) => Math.floor(whole * share)));
  });

  it('get cheaper while many bring the same, and dearer again when the store runs down', () => {
    const field = list('field'), first = open('field'), kind = first.orders[0]!.itemKind;
    const filled = first.stocks.map((stock) => stock.itemKind === kind ? storeAfterDelivery(field, stock, 100_000) : stock);
    expect(filled.find(({ itemKind }) => itemKind === kind)!.quantity).toBe(field.fullOrders * first.orders[0]!.quantity);
    const later = (turns: bigint) => openBoardTurn(registry, 'board/field', field, filled, NOON + turns * DAY).stocks.find(({ itemKind }) => itemKind === kind)!.quantity;
    expect([0n, 1n, 6n, 5_000n].map(later)).toEqual([6, 5, 0, 0].map((orders) => orders * first.orders[0]!.quantity));
  });

  it('forget a good the content no longer names and start a new one empty', () => {
    const turn = open('spit', [{ itemKind: 'moon_cheese', quantity: 5, sinceMicros: 0n, askedMicros: 0n }]);
    expect(turn.stocks.map(({ itemKind }) => itemKind)).toEqual(list('spit').choices.map(({ item }) => item.slice('item:'.length)));
    expect(turn.stocks.every(({ quantity }) => quantity === 0)).toBe(true);
  });

  it('are a small income beside a cellar: the whole board, always at its best price, stays under a twelfth of a day of wine', () => {
    const perDay = board.fields.lists.reduce((sum, entry) => {
      const best = [...entry.choices].map((choice) => Number(boardOrderPrice(registry, entry, choice, 0))).sort((left, right) => right - left);
      return sum + best.slice(0, entry.posted).reduce((total, value) => total + value, 0) / entry.days;
    }, 0);
    // The shops take 24 bottles a day at the full price, then 48 more for less: 231,000 bronze.
    expect(perDay).toBeGreaterThan(8_000); expect(perDay).toBeLessThan(231_000 / 12);
  });

  it('can be told apart by board and list, and read only from beside the board', () => {
    expect(boardListByKey(registry, boardListKey(board, list('works')))?.list.id).toBe('works');
    expect(boardListByKey(registry, 'village_board/nothing')).toBeNull();
    const { tileX, tileY, reachTiles } = board.fields;
    expect([0, reachTiles, reachTiles + 1].map((away) => besideBoard(board, { tileX: tileX - away, tileY }))).toEqual([true, true, false]);
  });
});

describe('bringing an order', () => {
  const order: BoardOrder = { ...boardTurn({ days: 1 }, NOON), id: 'x', list: 'village_board/field', itemKind: 'beetroot', quantity: 24, totalBronze: 1_524n };
  const bags = (...stacks: readonly ItemStack[]): Record<string, ContainerSnapshot> => Object.fromEntries((['hotbar', 'backpack'] as const).map((id) => [id,
    { id, capacity: 8, slots: Array.from({ length: 8 }, (_, index) => id === 'backpack' ? stacks[index] ?? null : null) } as ContainerSnapshot]));
  const bring = (change: Partial<Parameters<typeof planBoardDelivery>[0]> = {}) => planBoardDelivery({ registry, order, done: false, nowMicros: NOON,
    expectedTotalBronze: 1_524n, balanceBronze: 10n, containers: bags({ itemKind: 'beetroot', quantity: 20 }, { itemKind: 'beetroot', quantity: 9 }), ...change });

  it('takes exactly the goods and pays the price on the board', () => {
    const plan = bring();
    if (!plan.ok) throw new Error(plan.code);
    expect(plan.nextBalanceBronze).toBe(1_534n);
    expect(plan.containers['backpack']!.slots.reduce((sum, stack) => sum + (stack?.quantity ?? 0), 0)).toBe(5);
  });

  it('is refused a second time, after its day, at another price, without the goods and with a full purse', () => {
    const code = (change: Parameters<typeof bring>[0]) => { const plan = bring(change); return plan.ok ? 'ok' : plan.code; };
    expect(code({ done: true })).toBe('board_order_done');
    expect(code({ nowMicros: order.untilMicros })).toBe('board_order_over');
    expect(code({ expectedTotalBronze: 1_600n })).toBe('order_quote_changed');
    expect(code({ containers: bags({ itemKind: 'beetroot', quantity: 23 }) })).toBe('sale_quantity_missing');
    expect(code({ balanceBronze: (1n << 64n) - 100n })).toBe('wallet_full');
  });
});

describe('what a board may ask for', () => {
  const source = sources.find(({ id }) => id === board.id)!;
  type Fields = { lists: { id: string; npc: string; posted: number; choices: { item: string }[] }[] };
  const changed = (change: (fields: Fields) => void) => {
    const json = JSON.parse(JSON.stringify(source)) as { fields: Fields };
    change(json.fields); return json;
  };
  const problems = (change: (fields: Fields) => void) => validateContentDefinitions(
    sources.map((entry) => parseContentDefinition(entry.kind, entry.id === board.id ? changed(change) : entry))).errors.filter(({ definitionId }) => definitionId === board.id).map(({ code }) => code);

  it('is nothing from a shop, nothing that wears out and nothing a finer cellar makes dearer', () => {
    expect(problems(() => undefined)).toEqual([]);
    for (const item of ['item:wool', 'item:ash_staff', 'item:cherry_wine']) {
      expect(problems(({ lists }) => { lists[0]!.choices[0]!.item = item; }), item).toContain('invalid_economy_price');
    }
    expect(problems(({ lists }) => { lists[0]!.npc = 'npc:nobody'; })).toContain('unresolved_reference');
  });

  it('is written down whole: enough goods, no list twice', () => {
    expect(() => parseContentDefinition('balance', changed(({ lists }) => { lists[0]!.posted = 8; lists[0]!.choices.length = 3; }))).toThrow('enough different goods');
    expect(() => parseContentDefinition('balance', changed(({ lists }) => { lists[1]!.id = lists[0]!.id; }))).toThrow('ids of their own');
  });
});
