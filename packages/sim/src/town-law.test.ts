import { describe, expect, it } from 'vitest';
import {
  askedAnswer, askedPrice, bootstrapContentRegistry, buyerGives, clearingCosts, dearerPermille, GOOD_NAME, hearthInteriorCollision, hearthInteriorNativePlacements, honestWorth, insideTown, onWatch, paceSteps, paidPrice,
  parseTownLawDefinition, playerWalkMilliTiles, positionCollides, reachesGood, roundLeg, roomPlanCollisionForSpace, roomPlanForSpace, runtimeHearthInteriorForSpace, settleBill, settledName, takingTicks, TILE_SIZE_FIXED, townLawIssues, townLawOf, townPrices,
} from './index.js';
import { hearthFurniturePresentationAnchor } from './hearth-furniture-placement.js';

const registry = bootstrapContentRegistry(), law = townLawOf(registry)!, MINUTE = 60_000_000n, NOW = 20_000n * 86_400_000_000n + 5n * MINUTE;

describe('the things of the town', () => {
  const rooms = [...new Set(law.goods.map(({ space }) => space))].map(space => ({ space, spaceId: registry.spaces.get(space)!.spaceId }));
  it.each(rooms)('stand on the furniture of $space and can be reached', ({ space, spaceId }) => {
    const plan = roomPlanForSpace(registry, spaceId), room = plan === null ? runtimeHearthInteriorForSpace(registry, spaceId) : null, ground = plan === null ? hearthInteriorCollision(registry, spaceId)! : roomPlanCollisionForSpace(registry, spaceId)!;
    const placed = room === null ? [] : hearthInteriorNativePlacements(registry, room), tables = placed.filter(({ shape }) => shape.tabletopSurface !== undefined);
    for (const good of law.goods.filter(one => one.space === space && one.inside === undefined)) {
      if (plan !== null) expect((plan.plan.things ?? []).some(({ at: [x, y] }) => y === good.y && Math.abs(x - good.x) < 32), `${good.id} stands on nothing`).toBe(true);
      else {
        // A thing of the town stands exactly where furniture of a player would stand on this table, on a free place.
        const spots = tables.flatMap(table => { const top = table.shape.tabletopSurface!, left = table.tileX - Math.floor((table.shape.width - 1) / 2) + top.insetLeft, first = table.tileY - table.shape.height + 1 + top.insetTop, foot = hearthFurniturePresentationAnchor(table, placed)!;
          return Array.from({ length: top.width * top.height }, (_, at) => ({ tileX: left + at % top.width, tileY: first + Math.floor(at / top.width) })).filter(({ tileX, tileY }) => !placed.some(other => other.supportId === table.id && other.tileX === tileX && other.tileY === tileY)).map(tile => {
            const at = hearthFurniturePresentationAnchor({ id: 'good', ...tile, shape: { id: 'good', layer: 'tabletop', width: 1, height: 1 }, supportId: table.id } as never, placed)!; return [Math.round(at.x), Math.round(foot.y), Math.round(foot.y - at.y)].join(); }); });
        expect(spots, `${good.id} stands on nothing`).toContain([good.x, good.y, good.up].join());
      }
      const near = Array.from({ length: 49 }, (_, at) => ({ x: (good.x / 16 - 3 + at % 7) * TILE_SIZE_FIXED, y: (good.y / 16 - 3 + Math.floor(at / 7)) * TILE_SIZE_FIXED }));
      expect(near.some(at => reachesGood(at, good) && !positionCollides(at, ground)), `${good.id} cannot be reached`).toBe(true);
    }
  });
  it('are worth something to an honest seller, so that nobody takes a thing without a price', () => {
    for (const { item, id, opens } of law.goods) if (opens === undefined) expect(honestWorth(registry, item), id).toBeGreaterThan(0);
  });
  it('bring less on one day than a day of full pay allows, twice over at the most', () => {
    const all = law.goods.map(({ item }) => honestWorth(registry, item)).sort((a, b) => b - a); let sold = 0, got = 0;
    for (const worth of all) { got += buyerGives(law, worth, sold); sold += Math.floor(worth * law.buyer.payPermille / 1_000); }
    expect(got).toBeLessThan(all.reduce((sum, worth) => sum + worth, 0) / 2);
    expect(got).toBeLessThan(law.buyer.fullBronzeADay * 2.5);
  });
});

describe('the second press', () => {
  it('counts only after time to read, and not for ever', () => {
    expect([0n, 7n, 8n, 240n, 241n].map(after => askedAnswer(100n, 100n + after))).toEqual(['early', 'early', 'counts', 'counts', 'forgotten']);
  });
  it('takes longer for what is big or dear', () => {
    expect(takingTicks(law, { size: 'small' }, 10)).toBeLessThan(takingTicks(law, { size: 'heavy' }, 10));
    expect(takingTicks(law, { size: 'small' }, law.taking.dearFromBronze + 1)).toBeGreaterThan(takingTicks(law, { size: 'small' }, law.taking.dearFromBronze));
  });
});

describe('what it costs', () => {
  it('is never more than a quarter of the purse, and nothing for whoever sits', () => {
    expect([settleBill(law, 'give_back', 1_000, 9_999), settleBill(law, 'pay', 1_000, 99_999), settleBill(law, 'pay', 1_000, 400), settleBill(law, 'sit', 1_000, 400), settleBill(law, 'pay', 1_000, 0)]).toEqual([100, 2_000, 100, 0, 0]);
  });
  it('makes the shop of the owner dearer after giving back only, for an hour', () => {
    const back = settledName(law, GOOD_NAME, 'give_back', 'npc:willow_smith', NOW), paid = settledName(law, GOOD_NAME, 'pay', 'npc:willow_smith', NOW), later = NOW + BigInt(law.memory.settledMinutes) * MINUTE;
    expect([dearerPermille(law, back, 'npc:willow_smith', NOW), dearerPermille(law, back, 'npc:willow_cook', NOW), dearerPermille(law, back, 'npc:willow_smith', later), dearerPermille(law, paid, 'npc:willow_smith', NOW)]).toEqual([law.memory.dearerPermille, 0, 0, 0]);
    let name = GOOD_NAME; for (let time = 0; time < law.memory.manyADay; time += 1) name = settledName(law, name, 'pay', '', NOW);
    expect([dearerPermille(law, name, 'npc:willow_cook', NOW), dearerPermille(law, name, 'npc:willow_cook', NOW + 86_400_000_000n)]).toEqual([law.memory.dearerPermille, 0]);
  });
  it('is rounded against the player and changes nothing for a good name', () => {
    const economy = { buyPriceBronze: 15, sellPriceBronze: 15 };
    expect(townPrices(economy, 0)).toBe(economy);
    expect(townPrices(economy, 100)).toEqual({ buyPriceBronze: askedPrice(15, 100), sellPriceBronze: paidPrice(15, 100) });
    expect([askedPrice(15, 100), paidPrice(15, 100)]).toEqual([17, 13]);
    expect(townPrices({ buyPriceBronze: null, sellPriceBronze: 5 }, 100)?.buyPriceBronze).toBeNull();
  });
  it('to make a thing honest is as much as the buyer pays, so nobody earns by going round in a circle', () => {
    for (const worth of [180, 1_000, 2_400]) expect(clearingCosts(law, worth)).toBeGreaterThanOrEqual(buyerGives(law, worth, 0));
  });
});

describe('guards', () => {
  it('have their hours, also past midnight, and one of them is always awake', () => {
    expect([17, 18, 23, 0, 7, 8].map(hour => onWatch(hour, { fromHour: 18, untilHour: 8 }))).toEqual([false, true, true, true, true, false]);
    for (let hour = 0; hour < 24; hour += 1) expect(law.guards.some(guard => onWatch(hour, guard)), `nobody at ${hour}`).toBe(true);
  });
  it('never walk further than the edge of the town', () => {
    for (const { round } of law.guards) for (const { space, tileX, tileY } of round) if (space === undefined) expect(insideTown(law, { x: tileX * TILE_SIZE_FIXED, y: tileY * TILE_SIZE_FIXED })).toBe(true);
  });
  it('run faster than a player walks and slower than one runs, whatever the pace of players is', () => {
    const pace = (value: number) => playerWalkMilliTiles({ balances: new Map([['balance:travel_walk_permille', { id: 'balance:travel_walk_permille', value } as never]]) });
    expect([playerWalkMilliTiles({ balances: new Map() }), pace(875)]).toEqual([3_750, 3_281]);
    const inASecond = Array.from({ length: 200 }, (_, tick) => paceSteps(pace(875) * law.chase.runPermille / 1_000, tick)).reduce((sum, steps) => sum + steps, 0) / 160;
    expect(inASecond).toBeCloseTo(3.7, 1);
  });
  it('go the shorter way round, and straight when it is near', () => {
    const square = [[0, 0], [20, 0], [40, 0], [40, 20], [40, 40], [20, 40], [0, 40], [0, 20]].map(([tileX, tileY]) => ({ tileX: tileX!, tileY: tileY! }));
    expect(roundLeg(square, square[0]!, { tileX: 5, tileY: 5 })).toBeNull();
    expect(roundLeg(square, square[0]!, square[2]!)).toBe(1);
    expect(roundLeg(square, square[0]!, square[6]!)).toBe(7);
  });
});

describe('the row of the law', () => {
  it('refuses fields nobody knows, two things of one name, and what is not there', () => {
    expect(parseTownLawDefinition(JSON.stringify(law))).toEqual(law);
    expect(() => parseTownLawDefinition({ ...law, prison: true })).toThrow('unknown field');
    expect(() => parseTownLawDefinition({ ...law, goods: [law.goods[0], law.goods[0]] })).toThrow('name of its own');
    const there = [law, ...registry.items.values(), ...registry.spaces.values(), ...registry.npcs.values()];
    expect(townLawIssues(there)).toEqual([]);
    expect(townLawIssues(there.filter(({ id }) => id !== 'item:jade_owl'))).toEqual([expect.objectContaining({ message: 'item:jade_owl is not there' })]);
    expect(townLawIssues([...there, { ...law, id: 'town_law:second' }]).some(({ message }) => message.startsWith('only one'))).toBe(true);
  });
});
