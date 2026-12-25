import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, easingTicks, heldKey, heldLongEnough, insideTown, hearthInteriorCollision, hearthInteriorNativePlacements, lockedGoods, lockPin, parseTownLawDefinition, PIN_TOP, pinHeight, pinSets, positionCollides, reachesGood, roomPlanCollisionForSpace, roomPlanForSpace,
  runtimeHearthInteriorForSpace, TILE_SIZE_FIXED, TOWN_LOCK_KINDS, townLawOf, wildChest } from './index.js';
import { hearthFurniturePresentationAnchor } from './hearth-furniture-placement.js';

const registry = bootstrapContentRegistry(), law = townLawOf(registry)!;

describe('a pin', () => {
  it('has a band inside its way, which depends on the lock, the pin and the slips', () => {
    for (const kind of TOWN_LOCK_KINDS) for (let seed = 0; seed < 300; seed += 1) { const pin = lockPin(law, kind, seed * 7_919, seed % 5, seed % 3); expect(pin.from).toBeGreaterThanOrEqual(380); expect(pin.to).toBeLessThan(PIN_TOP); expect(pin.to - pin.from).toBe(law.picking.kinds[kind].bandPermille); }
    expect(new Set(Array.from({ length: 6 }, (_, slips) => lockPin(law, 'iron', 5, 0, slips).from)).size).toBeGreaterThan(3);
    expect(lockPin(law, 'steel', 9, 2, 1)).toEqual(lockPin(law, 'steel', 9, 2, 1));
  });
  it('stays only when one lets go of it in the band; held too long it is too high', () => {
    const pin = { riseMs: 1_000, from: 600, to: 750 };
    expect([599, 600, 750, 751, 5_000].map(ms => pinSets(pin, ms))).toEqual([false, true, true, false, false]); expect(pinHeight(pin, 5_000)).toBe(PIN_TOP); expect(pinHeight(pin, -5)).toBe(0);
  });
  it('leaves a human hand at least a tenth of a second, and is harder in better locks', () => {
    const window = (kind: 'iron' | 'brass' | 'steel') => Math.min(...Array.from({ length: 200 }, (_, seed) => { const { riseMs, from, to } = lockPin(law, kind, seed, 0, 0); return riseMs * (to - from) / PIN_TOP; }));
    expect(window('steel')).toBeGreaterThan(85); expect(window('brass')).toBeGreaterThan(window('steel')); expect(window('iron')).toBeGreaterThan(window('brass'));
  });
  it('cannot have been held for longer than the time that passed', () => { expect([heldLongEnough(1_000, 0n, 20n), heldLongEnough(1_500, 0n, 20n), heldLongEnough(1_501, 0n, 20n), heldLongEnough(-1, 0n, 20n), heldLongEnough(.5, 0n, 20n)]).toEqual([true, true, false, false, false]); });
  it('takes longer without the game than with a good hand', () => { for (const kind of TOWN_LOCK_KINDS) { const { pins, riseTenths } = law.picking.kinds[kind]; expect(easingTicks(law, kind) / 20).toBeGreaterThan(pins * riseTenths / 10 * 1.5); } });
});
describe('the locks of the town', () => {
  it.each(law.locked.filter(lock => !wildChest(lock)).map(lock => [lock.id, lock] as const))('%s is a piece of furniture one can stand before, with something in it', (_id, lock) => {
    const spaceId = registry.spaces.get(lock.space)!.spaceId, plan = roomPlanForSpace(registry, spaceId), room = plan === null ? runtimeHearthInteriorForSpace(registry, spaceId)! : null, ground = plan === null ? hearthInteriorCollision(registry, spaceId)! : roomPlanCollisionForSpace(registry, spaceId)!;
    const feet = plan !== null ? (plan.plan.things ?? []).map(({ at }) => at.join()) : hearthInteriorNativePlacements(registry, room!).map((piece, _index, all) => { const at = hearthFurniturePresentationAnchor(piece, all); return at === null ? '' : [Math.round(at.x), Math.round(at.y)].join(); });
    expect(feet).toContain([lock.x, lock.y].join()); expect(lockedGoods(law, lock.id).length).toBeGreaterThan(0); expect(lockedGoods(law, lock.id).length).toBeLessThanOrEqual(law.taking.mostCarried);
    expect(Array.from({ length: 169 }, (_, at) => ({ x: (lock.x / 16 - 1.5 + (at % 13) / 4) * TILE_SIZE_FIXED, y: (lock.y / 16 - 1.5 + Math.floor(at / 13) / 4) * TILE_SIZE_FIXED })).some(at => reachesGood(at, lock) && !positionCollides(at, ground))).toBe(true);
  });
  it('have a key somewhere, which opens only its own', () => { const key = law.goods.find(({ opens }) => opens !== undefined)!; expect(heldKey(law, key.opens!, [key.id])).toBe(key); expect(heldKey(law, 'archive_desk', [key.id])).toBeNull(); expect(heldKey(law, key.opens!, [])).toBeNull(); });
  it('in the wild belong to nobody and hold something honest; what belongs to somebody never does', () => {
    const chests = law.locked.filter(wildChest); expect(chests.length).toBeGreaterThan(0); expect(new Set(chests.map(({ lock }) => lock)).size).toBe(3);
    for (const chest of chests) { expect(chest.owner).toBeUndefined(); expect(chest.space).toBe('space:island'); expect(registry.loots.has(chest.loot!)).toBe(true); expect(lockedGoods(law, chest.id)).toEqual([]); expect(insideTown(law, { x: chest.x * 16, y: chest.y * 16 })).toBe(false); }
    const [first] = law.locked, rest = law.locked.slice(1);
    expect(() => parseTownLawDefinition({ ...law, locked: [{ ...first, loot: 'loot:wild_chest_iron' }, ...rest] })).toThrow('not loot');
    expect(() => parseTownLawDefinition({ ...law, locked: [{ ...first, owner: undefined }, ...rest] })).toThrow('loot');
  });
  it('are refused when a thing lies behind a lock that is not there', () => { expect(() => parseTownLawDefinition({ ...law, locked: [] })).toThrow('there is no lock'); });
});
