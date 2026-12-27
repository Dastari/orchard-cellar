import { describe, expect, it } from 'vitest';
import {
  isTableFood, oneHelping, CELL_DOOR, townLock, ANYBODYS_BUYER, askedAnswer, askedPrice, authorityTickAtDayProgress, bootstrapContentRegistry, buyerGives, buyersFor, buyerTerms, clearingCosts, dearerPermille, GOOD_NAME, guardLanterns, guardRound, hearthInteriorCollision, hearthInteriorNativePlacements, honestWorth, insideTown, onWatch, paceSteps, paidPrice,
  parseTownLawDefinition, PLAYER_HITBOX_FOOT_OFFSET, playerWalkMilliTiles, positionCollides, privateAreasAt, reachesGood, TABLE_REACH_FIXED, roundLeg, roomPlanCollisionForSpace, roomPlanForSpace, runtimeHearthInteriorForSpace, settledName, streetlampState, takingTicks, TILE_SIZE_FIXED, townGood, townLawIssues, townLawOf, townPrices, TOWN_TRADES, visitEnd,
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
  it('can be had from the chair at the inn when they are food, but a hand under the coat has to be nearer', () => {
    const beef = townGood(law, 'inn_beef')!, chair = { x: 328 * 16, y: 440 * 16 };
    expect(reachesGood(chair, beef, TABLE_REACH_FIXED)).toBe(true); expect(reachesGood(chair, beef)).toBe(false);
  });
  it('belong to somebody, unless they are food on a table that is laid for everybody', () => {
    const laid = law.goods.filter(({ owner }) => owner === undefined);
    expect(laid.length).toBeGreaterThan(1); expect(oneHelping(law, laid[0]!)).toEqual(laid);
    for (const good of laid) expect(isTableFood(registry, good), good.id).toBe(true);
    const { trade, owner, ...nobodys } = townGood(law, 'inn_goblet')!; expect([trade, owner]).not.toContain(undefined);
    expect(townLawIssues([...registry.definitions.values()].map(one => one.id === law.id ? { ...law, goods: [...law.goods, { ...nobodys, id: 'lost_goblet' }] } : one) as never)).toEqual([expect.objectContaining({ message: 'only food may belong to nobody' })]);
  });
  it('are worth something to an honest seller, so that nobody takes a thing without a price', () => {
    for (const { item, id, opens } of law.goods) if (opens === undefined) expect(honestWorth(registry, item), id).toBeGreaterThan(0);
  });
  it('bring less on one day than a day of full pay allows, twice over at the most', () => {
    const all = law.goods.map(({ item }) => honestWorth(registry, item)).sort((a, b) => b - a); let sold = 0, got = 0;
    for (const worth of all) { got += buyerGives(law.buyer, worth, sold); sold += Math.floor(worth * law.buyer.payPermille / 1_000); }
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
  it('makes all shops dearer until the next day for whoever is held too often on one', () => {
    let name = GOOD_NAME; for (let time = 0; time < law.memory.manyADay; time += 1) { expect(dearerPermille(law, name, NOW)).toBe(0); name = settledName(law, name, NOW); }
    expect([dearerPermille(law, name, NOW), dearerPermille(law, name, NOW + 86_400_000_000n)]).toEqual([law.memory.dearerPermille, 0]);
  });
  it('is rounded against the player and changes nothing for a good name', () => {
    const economy = { buyPriceBronze: 15, sellPriceBronze: 15 };
    expect(townPrices(economy, 0)).toBe(economy);
    expect(townPrices(economy, 100)).toEqual({ buyPriceBronze: askedPrice(15, 100), sellPriceBronze: paidPrice(15, 100) });
    expect([askedPrice(15, 100), paidPrice(15, 100)]).toEqual([17, 13]);
    expect(townPrices({ buyPriceBronze: null, sellPriceBronze: 5 }, 100)?.buyPriceBronze).toBeNull();
  });
  it('to make a thing honest is as much as the buyer pays, so nobody earns by going round in a circle', () => {
    for (const worth of [180, 1_000, 2_400]) expect(clearingCosts(law, worth)).toBeGreaterThanOrEqual(buyerGives(law.buyer, worth, 0));
  });
});

describe('those who pay well for one kind', () => {
  const [fence] = law.fences, top = fence!.steps.at(-1)!.trust, other = TOWN_TRADES.find(trade => trade !== fence!.trade)!;
  const met = { ...law, fences: law.fences.map(one => ({ ...one, npc: law.buyer.npc })) };
  it('are one for each kind, and everything that can be taken is of a kind somebody knows about', () => {
    expect(law.fences.map(({ trade }) => trade).sort()).toEqual([...TOWN_TRADES].sort());
    for (const good of law.goods) if (good.opens === undefined && !isTableFood(registry, good)) expect(good.trade, good.id).toBeDefined();
    expect(new Set(law.goods.flatMap(({ trade }) => trade ?? []))).toEqual(new Set(TOWN_TRADES));
  });
  it('are not there for a stranger, and nobody meets one who has no place yet', () => {
    expect(buyersFor(met, 0).map(({ id }) => id)).toEqual([ANYBODYS_BUYER]); expect(buyersFor(met, 1)).toHaveLength(1 + law.fences.length);
    expect(buyersFor(law, top)).toHaveLength(1 + law.fences.filter(({ npc }) => npc !== undefined).length);
    expect(buyerTerms(law, fence!.id, fence!.trade, 0)).toBeNull();
  });
  it('pay more than anybody for their kind, less for the rest, and never as much as an honest shop', () => {
    for (const { id, trade, steps } of law.fences) for (const { trust } of steps) {
      const kind = buyerTerms(law, id, trade, trust)!.payPermille, rest = buyerTerms(law, id, TOWN_TRADES.find(one => one !== trade), trust)!.payPermille;
      expect(kind).toBeGreaterThan(law.buyer.payPermille); expect(rest).toBeLessThan(law.buyer.payPermille); expect(kind).toBeLessThan(1_000);
    }
    expect(buyerTerms(law, fence!.id, undefined, top)!.payPermille).toBe(fence!.restPermille); expect(buyerTerms(law, ANYBODYS_BUYER, other, 0)).toBe(law.buyer);
  });
  it('pay more, and for more on one day, the more they trust somebody, and little after that', () => {
    for (const { steps } of law.fences) steps.slice(1).forEach((step, at) => { expect(step.kindPermille).toBeGreaterThan(steps[at]!.kindPermille); expect(step.fullBronzeADay).toBeGreaterThan(steps[at]!.fullBronzeADay); });
    const terms = buyerTerms(law, fence!.id, fence!.trade, 1)!, much = 1_000_000;
    expect(buyerGives(terms, much, 0)).toBe(terms.fullBronzeADay + Math.floor((Math.floor(much * terms.payPermille / 1_000) - terms.fullBronzeADay) * terms.afterPermille / 1_000));
    expect(buyerGives(terms, 1_000, terms.fullBronzeADay)).toBe(Math.floor(terms.payPermille * terms.afterPermille / 1_000));
  });
  it('are refused by the parser when one pays as much as a shop or comes twice', () => {
    const broken = (change: (fences: Record<string, unknown>[]) => void) => { const source = structuredClone(law) as unknown as { fences: Record<string, unknown>[] }; change(source.fences); return () => parseTownLawDefinition(source); };
    expect(broken(() => undefined)).not.toThrow(); expect(broken(fences => { fences[1]!['id'] = fences[0]!['id']; })).toThrow(); expect(broken(fences => { fences[0]!['steps'] = [{ trust: 1, kindPermille: 1_000, fullBronzeADay: 1 }]; })).toThrow();
    expect(broken(fences => { fences[0]!['steps'] = [{ trust: 2, kindPermille: 700, fullBronzeADay: 1 }, { trust: 1, kindPermille: 800, fullBronzeADay: 1 }]; })).toThrow();
  });
});

describe('guards', () => {
  it('have their hours, also past midnight, and one of them is always awake', () => {
    expect([17, 18, 23, 0, 7, 8].map(hour => onWatch(hour, { fromHour: 18, untilHour: 8 }))).toEqual([false, true, true, true, true, false]);
    for (let hour = 0; hour < 24; hour += 1) expect(law.guards.some(guard => onWatch(hour, guard)), `nobody at ${hour}`).toBe(true);
  });
  it('have the lantern of the players lit from dusk until dawn: in the open always, in a room only on duty', () => {
    const [east, west] = ['npc:town_guard_east', 'npc:town_guard_west'].map(id => BigInt(registry.npcs.get(id as 'npc:x')!.runtimeId)) as [bigint, bigint], room = registry.spaces.get('space:willow_watch_room')!.spaceId;
    const at = (part: number) => guardLanterns(registry, authorityTickAtDayProgress(3n, part))!, noon = at(.25), night = at(.8);
    expect(night.light).toBe(registry.items.get('item:lantern')!.light);
    expect([noon.lit(east, 0), noon.lit(west, 0), noon.lit(west, room)]).toEqual([false, false, false]);
    // After midnight one of them has gone to bed. Called out into the street they take the light along.
    expect([night.lit(east, 0), night.lit(east, room), night.lit(west, room), night.lit(west, 0)]).toEqual([true, true, false, true]);
    expect(night.lit(BigInt(registry.npcs.get('npc:willow_smith')!.runtimeId), 0)).toBeUndefined();
    for (let part = 0; part < 1; part += 1 / 96) { const tick = authorityTickAtDayProgress(3n, part); expect(guardLanterns(registry, tick)!.lit(east, 0), String(part)).toBe(streetlampState('{}', tick).lit); }
  });
  it('never walk further than the edge of the town', () => {
    for (const { round } of law.guards) for (const { space, tileX, tileY } of round) if (space === undefined) expect(insideTown(law, { x: tileX * TILE_SIZE_FIXED, y: tileY * TILE_SIZE_FIXED })).toBe(true);
  });
  it('come past every private room of the castle, each of them, and make one visit each time round', () => {
    const houses = [...registry.privateAreas.values()].filter(({ id, places }) => id.startsWith('private_area:castle_') && places.some(place => 'space' in place)); expect(houses.length).toBeGreaterThan(8);
    for (const guard of law.guards) {
      const whole = guardRound(law, guard), seen = new Set<string>(); expect(whole).toHaveLength(guard.round.length * law.visits!.length + law.visits!.flat().length);
      for (const { space, tileX, tileY } of whole) if (space !== undefined) {
        const { spaceId } = registry.spaces.get(space)!, at = { x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED }; for (const { id } of privateAreasAt(registry, [], { spaceId, ...at })) seen.add(id);
        const ground = roomPlanCollisionForSpace(registry, spaceId); if (ground !== null) expect(positionCollides({ x: at.x, y: at.y + PLAYER_HITBOX_FOOT_OFFSET }, ground), `${space} ${tileX},${tileY}`).toBe(false);
      }
      for (const { id } of houses) expect(seen, `${guard.npc} past ${id}`).toContain(id);
      // The town and the walls are walked each time, and only the house changes.
      const { after, first } = guard.visits!, long = guard.round.length + law.visits![first]!.length; expect(whole.slice(0, long)).toEqual([...guard.round.slice(0, after + 1), ...law.visits![first]!, ...guard.round.slice(after + 1)]);
      expect(whole.slice(long, long + after + 1)).toEqual(guard.round.slice(0, after + 1)); expect(whole[long + after + 1]).toBe(law.visits![(first + 1) % law.visits!.length]![0]);
    }
    for (const guard of law.guards) guardRound(law, guard).forEach((stop, leg, whole) => { const end = visitEnd(law, guard, leg), visit = law.visits!.flat().includes(stop); expect(end !== null, `${leg}`).toBe(visit); if (end !== null) { expect(law.visits!.flat()).not.toContain(whole[end % whole.length]); expect(end - leg).toBeGreaterThan(0); expect(end - leg).toBeLessThanOrEqual(Math.max(...law.visits!.map(({ length }) => length))); } });
    const plain = { ...law.guards[0]! }; delete (plain as { visits?: unknown }).visits; expect(guardRound(law, plain)).toBe(plain.round);
  });
  it('run faster than a player walks and slower than one runs, whatever the pace of players is', () => {
    const pace = (value: number) => playerWalkMilliTiles({ balances: new Map([['balance:travel_walk_permille', { id: 'balance:travel_walk_permille', value } as never]]) });
    // Without the row, or with a number that cannot be meant, everybody has the usual pace, players and guards alike.
    expect([playerWalkMilliTiles({ balances: new Map() }), pace(20), pace(875), pace(1_000)]).toEqual([3_281, 3_281, 3_281, 3_750]);
    const inASecond = Array.from({ length: 200 }, (_, tick) => paceSteps(pace(875) * law.chase.runPermille / 1_000, tick)).reduce((sum, steps) => sum + steps, 0) / 160;
    expect(inASecond).toBeCloseTo(3.7, 1);
  });
  it('go the shorter way round, and straight when it is near', () => {
    const square = [[0, 0], [20, 0], [40, 0], [40, 20], [40, 40], [20, 40], [0, 40], [0, 20]].map(([tileX, tileY]) => ({ tileX: tileX!, tileY: tileY! }));
    expect(roundLeg([square], square[0]!, { tileX: 5, tileY: 5 })).toBeNull();
    expect(roundLeg([square], square[0]!, square[2]!)).toBe(1);
    expect(roundLeg([square], square[0]!, square[6]!)).toBe(7);
  });
  it('go up on a wall and down from it by its stair only, and turn to the stair at once', () => {
    // Along a street, up a stair at 20, over the wall to 60 and back the same way.
    const g = (tileX: number, tileY = 10) => ({ tileX, tileY }), u = (tileX: number) => ({ tileX, tileY: 5, deck: true }), round = [g(0), g(10), g(20), u(20), u(32), u(46), u(60), u(46), u(32), u(20), g(20), g(10), g(5, 30)];
    const way = (from: { tileX: number; tileY: number; deck?: boolean }, goal: { tileX: number; tileY: number; deck?: boolean }) => { const stops: string[] = []; for (let here = from; stops.length < 12;) { const leg = roundLeg([round], here, goal); if (leg === null) return stops; here = round[leg]!; stops.push(`${here.tileX}${here.deck ? ' up' : ''}`); } return stops; };
    // Right below the end of the wall, and still the whole way round.
    expect(way(g(58), u(58))).toEqual(['20', '20 up', '32 up', '46 up']); expect(way(u(44), g(44))).toEqual(['32 up', '20 up', '20']); expect(way(u(48), g(48))).toEqual(['46 up', '32 up', '20 up', '20']);
    expect(way(u(20), g(5, 30))).toEqual(['20', '10', '5']); expect(roundLeg([[g(0), g(10)]], g(0), u(5))).toBeNull();
  });
  it('change over to the round of another guard for a place that is far from their own', () => {
    const at = (list: readonly (readonly [number, number])[]) => list.map(([tileX, tileY]) => ({ tileX, tileY })), west = at([[0, 0], [20, 0], [20, 20], [0, 20]]), east = at([[30, 0], [60, 0], [60, 20], [30, 20]]), stops = [...west, ...east];
    const way = (from: { tileX: number; tileY: number }, goal: { tileX: number; tileY: number }): number[] => { const legs: number[] = []; for (let here = from; legs.length < 9;) { const leg = roundLeg([west, east], here, goal); if (leg === null) return legs; legs.push(leg); here = stops[leg]!; } return legs; };
    expect(way(west[0]!, { tileX: 62, tileY: 3 })).toEqual([1, 4, 5]);
    // One round alone ends at the stop nearest to the goal, and from there it goes straight on instead of back.
    expect(roundLeg([west], west[1]!, { tileX: 62, tileY: 3 })).toBeNull();
    for (const x of [21, 22, 25, 40]) expect(roundLeg([west], { tileX: x, tileY: 0 }, { tileX: 62, tileY: 3 })).toBeNull();
  });
  it('go across between two stops that are near each other instead of the whole way round', () => {
    // A long narrow round: there on one side of the street, back on the other.
    const narrow = [[0, 0], [20, 0], [40, 0], [60, 0], [60, 16], [40, 16], [20, 16], [0, 16]].map(([tileX, tileY]) => ({ tileX: tileX!, tileY: tileY! }));
    expect(roundLeg([narrow], narrow[1]!, { tileX: 20, tileY: 24 })).toBe(6); expect(roundLeg([narrow], narrow[1]!, { tileX: 20, tileY: 24 }, 14, 14)).toBe(0);
  });
  it('get from everywhere on a round to every door of a house with a thing of the town', () => {
    const rounds = law.guards.map(({ round }) => round.filter(({ space }) => space === undefined)), stops = rounds.flat();
    const doors = [...registry.spaces.values()].flatMap(({ portals }) => portals ?? []).filter(({ toSpace, fromSpace }) => fromSpace === 'space:island' && law.goods.some(({ space, owner }) => owner !== undefined && space === toSpace));
    expect(doors.length).toBeGreaterThan(4);
    // Also from the farthest stop they are there while it still helps.
    const pace = playerWalkMilliTiles(registry) * law.chase.runPermille / 1_000_000; let street = 0, wall = 0;
    for (const from of stops) for (const { fromTileX: tileX, fromTileY: tileY } of doors) {
      let here = from, legs = 0, tiles = 0;
      for (let leg = roundLeg(rounds, here, { tileX, tileY }); leg !== null; leg = roundLeg(rounds, here, { tileX, tileY })) { tiles += Math.abs(here.tileX - stops[leg]!.tileX) + Math.abs(here.tileY - stops[leg]!.tileY); here = stops[leg]!; legs += 1; expect(legs).toBeLessThan(stops.length); }
      expect(Math.abs(here.tileX - tileX) + Math.abs(here.tileY - tileY), `${from.tileX},${from.tileY} to ${tileX},${tileY}`).toBeLessThanOrEqual(20);
      const seconds = (tiles + Math.abs(here.tileX - tileX) + Math.abs(here.tileY - tileY)) / pace;
      if (from.deck) wall = Math.max(wall, seconds); else street = Math.max(street, seconds);
    }
    expect(street).toBeLessThan(45);
    // The sea wall extends beyond the old rounds, with just one stair at the far end.
    expect(wall).toBeGreaterThan(street);
    expect(wall).toBeLessThan(law.chase.giveUpSeconds);
  });
});

describe('the row of the law', () => {
  it('refuses fields nobody knows, two things of one name, and what is not there', () => {
    expect(parseTownLawDefinition(JSON.stringify(law))).toEqual(law);
    expect(() => parseTownLawDefinition({ ...law, prison: true })).toThrow('unknown field');
    expect(() => parseTownLawDefinition({ ...law, goods: [law.goods[0], law.goods[0]] })).toThrow('name of its own');
    expect(() => parseTownLawDefinition({ ...law, visits: [[{ tileX: 1, tileY: 1 }]] })).toThrow('expected a room');
    expect(() => parseTownLawDefinition({ ...law, visits: [law.visits![0]] })).toThrow('first'); expect(() => parseTownLawDefinition(Object.fromEntries(Object.entries(law).filter(([name]) => name !== 'visits')))).toThrow('the law has no visits');
    const there = [law, ...registry.privateAreas.values(), ...registry.guilds.values(), ...registry.quests.values(), ...registry.balances.values(), ...registry.items.values(), ...registry.spaces.values(), ...registry.npcs.values(), ...registry.loots.values()];
    expect(townLawIssues(there)).toEqual([]);
    expect(townLawIssues(there.filter(({ id }) => id !== 'item:jade_owl'))).toEqual([expect.objectContaining({ message: 'item:jade_owl is not there' })]);
    expect(townLawIssues([...there, { ...law, id: 'town_law:second' }]).some(({ message }) => message.startsWith('only one'))).toBe(true);
  });
  it('reads the previous release with the new prices and retains its own way out', () => {
    const out = { tileX: 160, tileY: 405 };
    const older = { ...law, crimes: undefined, noise: undefined, picking: { ...law.picking, slipTenths: 40 }, settle: { backPermille: 100, payPermille: 2_000, pursePermille: 250, sitSeconds: 120, room: law.settle.room, out },
      memory: { ...law.memory, settledMinutes: 60, soughtMinutes: 120 } };
    expect(parseTownLawDefinition(JSON.stringify(older))).toEqual({ ...law, settle: { bronzeAMinute: law.settle.bronzeAMinute, mostSeconds: law.settle.mostSeconds, room: law.settle.room, out } });
    expect(() => parseTownLawDefinition({ ...older, memory: law.memory })).toThrow('memory.settledMinutes');
    expect(() => parseTownLawDefinition({ ...law, crimes: undefined })).toThrow('crimes');
  });
  it('is read as it was before there were private areas: a new module lives with the old content until the new one is out', () => {
    // The nine words of 0.112, whose law knew nothing of areas.
    const first = ['wonder', 'notice', 'call', 'hold', 'moveOn', 'search', 'giveUp', 'thanks', 'seated'] as const;
    const older = { ...Object.fromEntries(Object.entries(law).filter(([part]) => part !== 'trespass')), words: Object.fromEntries(first.map(word => [word, law.words[word]])) }, read = parseTownLawDefinition(JSON.stringify(older));
    expect(read).toMatchObject(older); expect(read.trespass.askSeconds.length).toBeGreaterThan(0); expect(Object.values(read.words).every(lines => lines.length > 0)).toBe(true);
    // Only the whole of an older law passes: one with areas needs all their words, and none may lose a word it had.
    expect(() => parseTownLawDefinition({ ...older, trespass: law.trespass })).toThrow('words.closing');
    expect(() => parseTownLawDefinition({ ...older, words: { ...law.words, wonder: undefined } })).toThrow('words.wonder');
  });
});

it('keeps the guard entrance and beds outside the bars, with the lock in reach from inside', () => {
  const room = registry.spaces.get(law.settle.room.space!)!, ground = roomPlanCollisionForSpace(registry, room.spaceId)!;
  const at = ({ tileX, tileY }: { tileX: number; tileY: number }) => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET });
  const inside = at(law.settle.cell!), door = townLock(law, CELL_DOOR)!;
  expect(door.lock).toBe('brass'); expect(reachesGood(inside, door)).toBe(true);
  expect(positionCollides(inside, ground)).toBe(false);
  for (const spot of [law.settle.room, ...law.guards.map(guard => guard.rest)]) {
    expect(at(spot).y).toBeGreaterThan(door.y * 16);
    expect(positionCollides(at(spot), ground)).toBe(false);
  }
  for (let x = 0; x < room.sizeTiles * 16; x += 1) expect(positionCollides({ x: x * 16, y: (door.y - 2) * 16 + PLAYER_HITBOX_FOOT_OFFSET }, ground)).toBe(true);
});
