import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeCropDefinition, runtimeMerchantOffers } from './content/runtime.js';
import { DUES_DAY_MICROS as DAY, farmersUnion, memberBuyPrice, memberSale, openShelves, paidRank, periodsOpen, planDues, unionBonus, unionDues, unionDuties, unionState, type UnionMember } from './farmers-union.js';
import { planShopSale } from './shop-appetite.js';

const registry = bootstrapContentRegistry(), rules = farmersUnion(registry)!, guild = registry.guilds.get(rules.guild)!;
const NOW = 1_800_000_000_000_000n, PERIOD = BigInt(rules.duesDays) * DAY;
const member = (paidUntilMicros: bigint, rank = 1, state: UnionMember['state'] = 'member'): UnionMember => ({ guildId: rules.guild, state, rank, paidUntilMicros });
const vendors = rules.vendors.map((id) => BigInt(registry.npcs.get(id)!.runtimeId)), STRANGER = BigInt(registry.npcs.get('npc:willow_smith')!.runtimeId);

describe('the dues of the farmers’ union', () => {
  it('are good for a time, remind before it ends, wait some days and then let the membership rest', () => {
    const at = (days: number) => unionState(rules, member(NOW + BigInt(days) * DAY), NOW);
    expect(unionState(rules, undefined, NOW)).toBe('none');
    expect([rules.remindDays + 1, rules.remindDays, 1, 0, 1 - rules.graceDays, -rules.graceDays, -400].map(at)).toEqual(['paid', 'soon', 'soon', 'late', 'late', 'rests', 'rests']);
    // The days of grace count as paid; a rest does not, and somebody who left has nothing.
    expect(paidRank(rules, [member(NOW - DAY, 3)], NOW)).toBe(3);
    expect(paidRank(rules, [member(NOW - 100n * DAY)], NOW)).toBe(0);
    expect(paidRank(rules, [member(NOW + 9n * DAY, 1, 'left')], NOW)).toBe(0);
  });

  it('follow on what is paid, and after a rest begin anew without a debt', () => {
    expect(planDues(rules, undefined, 1, NOW)).toEqual({ ok: true, bronze: BigInt(rules.duesByRank[0]!), paidUntilMicros: NOW + PERIOD });
    expect(planDues(rules, member(NOW + DAY), 2, NOW)).toMatchObject({ bronze: BigInt(rules.duesByRank[0]!) * 2n, paidUntilMicros: NOW + DAY + PERIOD * 2n });
    // Late, but within the days of grace: the missed days are part of the next period.
    expect(planDues(rules, member(NOW - DAY), 1, NOW)).toMatchObject({ paidUntilMicros: NOW - DAY + PERIOD });
    expect(planDues(rules, member(NOW - 90n * DAY), 1, NOW)).toEqual({ ok: true, bronze: BigInt(rules.duesByRank[0]!), paidUntilMicros: NOW + PERIOD });
  });

  it('can be paid ahead, up to a limit, and are not lost by leaving', () => {
    expect(planDues(rules, member(NOW), 0, NOW)).toEqual({ ok: false, code: 'guild_dues_invalid' });
    expect(planDues(rules, undefined, 0, NOW)).toEqual({ ok: false, code: 'guild_dues_invalid' });
    expect(planDues(rules, undefined, 1.5, NOW)).toEqual({ ok: false, code: 'guild_dues_invalid' });
    expect(planDues(rules, undefined, rules.mostPeriods + 1, NOW)).toEqual({ ok: false, code: 'guild_dues_too_far' });
    expect(periodsOpen(rules, undefined, NOW)).toBe(rules.mostPeriods);
    expect(periodsOpen(rules, member(NOW + PERIOD), NOW)).toBe(rules.mostPeriods - 1);
    const full = NOW + PERIOD * BigInt(rules.mostPeriods);
    expect(planDues(rules, member(full), 1, NOW)).toEqual({ ok: false, code: 'guild_dues_too_far' });
    expect(planDues(rules, member(full, 3, 'left'), 0, NOW)).toEqual({ ok: true, bronze: 0n, paidUntilMicros: full });
  });

  it('grow with the rank, one amount for each', () => {
    expect(rules.duesByRank).toHaveLength(guild.ranks.length);
    expect(guild.ranks.map((_, index) => unionDues(rules, index + 1))).toEqual(rules.duesByRank);
    expect(planDues(rules, member(NOW - 100n * DAY, 4), 1, NOW)).toMatchObject({ bronze: BigInt(rules.duesByRank[3]!) });
  });
});

describe('what a member of the farmers’ union has', () => {
  const buy = (kind: string, npc: bigint, rank: number) => memberBuyPrice(registry, kind, npc, rank, registry.items.get(`item:${kind}`)!.economy.buy!);
  /** What a hundred of them bring, to the bronze. */
  const sell = (kind: string, npc: bigint | undefined, rank: number, quantity = 100) => memberSale(registry, [{ itemKind: kind, quantity, unitPriceBronze: registry.items.get(`item:${kind}`)!.economy.sell }], npc, rank).reduce((sum, line) => sum + line.quantity * line.unitPriceBronze, 0);

  it('cheaper seeds and produce, at people of the union alone', () => {
    for (const npc of vendors) { expect(buy('tomato_seeds', npc, 1)).toBe(25); expect(buy('apple', npc, 1)).toBe(11); expect(buy('hoe', npc, 1)).toBe(registry.items.get('item:hoe')!.economy.buy); }
    expect(buy('tomato_seeds', STRANGER, 1)).toBe(28);
  });

  it('a better price by rank for what a farm gives, but not for dishes and wine', () => {
    for (const npc of vendors) { expect([1, 2, 3, 4, 5].map((rank) => sell('grape', npc, rank))).toEqual([1575, 1590, 1605, 1620, 1650]); expect(sell('egg', npc, 5)).toBe(2640); }
    for (const kind of ['date_cake', 'bottles', 'grape_wine', 'copper_bar', 'flour']) expect(sell(kind, vendors[0], 5), kind).toBe(sell(kind, vendors[0], 0));
    expect(sell('grape', STRANGER, 5)).toBe(1500); expect(sell('grape', undefined, 5)).toBe(1500);
  });

  it('a bonus that is right to the bronze and never loses goods', () => {
    for (const [quantity, price] of [[1, 7], [3, 7], [19, 8], [400, 3]] as const) for (const rank of [1, 4, 5]) {
      const lines = memberSale(registry, [{ itemKind: 'potato', quantity, unitPriceBronze: price, label: '2' }], vendors[0], rank);
      expect(lines.reduce((sum, line) => sum + line.quantity, 0)).toBe(quantity); expect(lines.every((line) => line.quantity > 0 && line.label === '2')).toBe(true);
      expect(lines.reduce((sum, line) => sum + line.quantity * line.unitPriceBronze, 0)).toBe(quantity * price + Math.floor(quantity * price * unionBonus(rules, rank) / 100));
    }
  });

  it('while everybody else pays and gets what it says in the content', () => {
    for (const { id, economy } of registry.items.values()) for (const npc of [...vendors, STRANGER]) {
      const kind = id.slice('item:'.length);
      if (economy.buy !== null) expect(memberBuyPrice(registry, kind, npc, 0, economy.buy), id).toBe(economy.buy);
      expect(sell(kind, npc, 0), id).toBe(economy.sell * 100);
      // A member never pays more and never gets less.
      if (economy.buy !== null) expect(memberBuyPrice(registry, kind, npc, 5, economy.buy), id).toBeLessThanOrEqual(economy.buy);
      expect(sell(kind, npc, 5), id).toBeGreaterThanOrEqual(economy.sell * 100);
    }
  });

  it('nothing to win by buying from one and selling to the next', () => {
    for (const vendor of rules.vendors) {
      const { shop, runtimeId } = registry.npcs.get(vendor)!;
      for (const { item } of registry.shops.get(shop!)!.offers) {
        const { economy } = registry.items.get(item)!, kind = item.slice('item:'.length);
        if (economy.buy !== null) for (const other of vendors) expect(buy(kind, BigInt(runtimeId), 5) * 100, item).toBeGreaterThan(sell(kind, other, 5));
      }
    }
  });

  it('a shelf of their own, only while the dues are paid', () => {
    const rare = ['saffron_seeds', 'valerian_seeds', 'union_sign'];
    for (const shop of ['farmer_supplies', 'willow_storekeeper']) {
      const all = registry.shops.get(`shop:${shop}`)!.offers.map(({ item }) => item.slice('item:'.length)), shown = (records: UnionMember[]) => runtimeMerchantOffers(registry, shop, openShelves(registry, records, NOW));
      expect(shown([member(NOW + PERIOD)]), shop).toEqual(all);
      for (const records of [[], [member(NOW - 100n * DAY)], [member(NOW + PERIOD, 1, 'left')]]) expect(shown(records), shop).toEqual(all.filter((kind) => !rare.includes(kind)));
      expect(all, shop).toEqual(expect.arrayContaining(rare));
    }
    // Another guild has no dues: whoever belongs to it sees its shelf.
    expect(openShelves(registry, [{ guildId: 'guild:other', state: 'member', rank: 1 }], NOW)).toEqual(['guild:other']);
  });

  it('standing for whole deliveries of goods from a farm', () => {
    const goods = (quantity: number, itemKind = 'potato') => ({ itemKind, quantity });
    expect(unionDuties(registry, [goods(rules.dutyGoods - 1)])).toBe(0);
    expect(unionDuties(registry, [goods(rules.dutyGoods - 5), goods(5, 'egg')])).toBe(1);
    expect(unionDuties(registry, [goods(400, 'copper_bar')])).toBe(0);
  });

  it('dues that a small farm earns back about three times over', () => {
    // Twenty tomatoes, picked and sown again once a day for as long as one payment lasts.
    const tomato = runtimeCropDefinition(registry, 'tomato')!, count = 20 * rules.duesDays, fruit = count * tomato.harvestQuantity;
    const more = sell('tomato', vendors[0], 1, fruit) - sell('tomato', vendors[0], 0, fruit) + count * (28 - buy('tomato_seeds', vendors[0]!, 1));
    expect(more / rules.duesByRank[0]!).toBeGreaterThan(3); expect(more / rules.duesByRank[0]!).toBeLessThan(4);
  });
});

it('a sale at a union shop fills the shop as any other does, only dearer', () => {
  const lines = [{ itemKind: 'potato', quantity: 100, unitPriceBronze: 100 }], state = { meters: [], spared: {}, vintageRank: 0, nowMicros: NOW };
  const plain = planShopSale(registry, lines, { ...state, buyer: vendors[0]! }), dearer = planShopSale(registry, memberSale(registry, lines, vendors[0], 5), { ...state, buyer: vendors[0]! });
  expect([plain.totalBronze, dearer.totalBronze]).toEqual([10_000n, 11_000n]);
});

it('grants each trial rank once, teaches the Grower Clear Spirit and Wine Yeast, and the Steward Animal Tonic', () => {
  guild.ranks.slice(1).forEach((rank, index) => {
    const quest = registry.quests.get(rank.trialQuest!)!;
    expect(quest.offerWhen, rank.id).toContainEqual({ standing: { with: guild.id, atLeast: rank.requiredStanding } });
    // What a rank teaches besides is counted by recipe-sources.test.ts.
    expect(quest.endings[0]!.effects!.filter(({ kind }) => kind !== 'learnRecipe'), rank.id).toEqual([
      { kind: 'setGuildRank', guild: guild.id, rank: rank.id },
      ...(rank.id === 'grower' ? [{ kind: 'learnMixture', mixture: 'spirit' }, { kind: 'learnMixture', mixture: 'yeast' }] : []),
      ...(rank.id === 'steward' ? [{ kind: 'learnMixture', mixture: 'tonic' }] : []),
    ]);
    expect(rank.requiredStanding).toBeGreaterThan(guild.ranks[index]!.requiredStanding);
  });
});
