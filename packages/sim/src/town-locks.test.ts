import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, easingTicks, heldKey, heldLongEnough, insideTown, hearthInteriorCollision, hearthInteriorNativePlacements, lockedGoods, lockPin, lockTool, lockWear, parseTownLawDefinition, PICK_WORN_OUT, pickFor, pickNoise, PIN_TOP, pinHeight, pinSets, positionCollides, reachesGood, roomPlanCollisionForSpace, roomPlanForSpace,
  runtimeHearthInteriorForSpace, runtimeItemHolds, slipWear, TILE_SIZE_FIXED, TOWN_LOCK_KINDS, townLawOf, wildChest } from './index.js';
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
describe('a pick', () => {
  const having = (...kinds: string[]) => (kind: string) => kinds.includes(kind), named = (kind: string) => law.picking.picks!.find(({ item }) => item === `item:${kind}`)!;
  it('still opens with a hook pick while the previous content is live', () => {
    const { kinds, slipTenths, easyPermille } = law.picking;
    const picking = { kinds, slipTenths, easyPermille, slipsAPick: 3 };
    const old = parseTownLawDefinition({ ...law, picking });
    expect(old.picking).toEqual(picking);
    expect(pickFor(old, 'iron', 'empty', having('hook_pick'))).toMatchObject({ item: 'item:hook_pick', slips: 3 });
    expect(() => parseTownLawDefinition({ ...law, picking: { ...law.picking, slipsAPick: 3 } })).toThrow('either');
  });
  it('is the plainest one that suits the lock, unless somebody holds another', () => {
    const all = having('hook_pick', 'fork_pick', 'lock_rake', 'whisper_pick'), taken = (kind: 'iron' | 'brass' | 'steel', hand = 'empty', has = all) => pickFor(law, kind, hand, has)?.item;
    expect([taken('iron'), taken('brass'), taken('steel')]).toEqual(['item:hook_pick', 'item:fork_pick', 'item:fork_pick']);
    expect(taken('steel', 'whisper_pick')).toBe('item:whisper_pick'); expect(taken('brass', 'oil_flask')).toBe('item:fork_pick');
    expect(taken('steel', 'empty', having('hook_pick'))).toBe('item:hook_pick'); expect(taken('iron', 'empty', having('whisper_pick'))).toBe('item:whisper_pick'); expect(taken('iron', 'empty', having())).toBeUndefined();
  });
  it('lasts as long as its kind does', () => {
    const slips = (kind: string) => PICK_WORN_OUT / slipWear(named(kind)), locks = (kind: string) => PICK_WORN_OUT / lockWear(named(kind));
    expect([slips('hook_pick'), slips('fork_pick'), slips('lock_rake')]).toEqual([3, 6, 3]); expect(slipWear(named('whisper_pick'))).toBe(0);
    expect([locks('lock_rake'), locks('whisper_pick')]).toEqual([3, 10]); expect([lockWear(named('hook_pick')), lockWear(named('fork_pick'))]).toEqual([0, 0]);
  });
  it('is heard as far as its kind is, and oil hushes the lock', () => {
    const tiles = (kind: string, way: 'slip' | 'slow', oiled = false) => pickNoise(law, named(kind), way, oiled) / TILE_SIZE_FIXED;
    expect([tiles('hook_pick', 'slip'), tiles('fork_pick', 'slip'), tiles('lock_rake', 'slip'), tiles('whisper_pick', 'slip')]).toEqual([4, 4, 8, 1]);
    expect([tiles('hook_pick', 'slow'), tiles('lock_rake', 'slow'), tiles('whisper_pick', 'slow')]).toEqual([0, 6, 0]); expect([tiles('hook_pick', 'slip', true), tiles('lock_rake', 'slow', true)]).toEqual([1, 1.5]);
  });
  it('that is a rake takes half the time of the slow way', () => { for (const kind of TOWN_LOCK_KINDS) expect(easingTicks(law, kind, named('lock_rake'))).toBeCloseTo(easingTicks(law, kind) / 2, -1); });
  it('has a place in the roll, and each key one on the ring', () => {
    const takes = (pouch: string, kind: string) => registry.items.get(`item:${kind}`)!.tags.some(tag => runtimeItemHolds(registry, pouch)!.takes!.includes(tag));
    for (const { item } of law.picking.picks!) { expect(takes('pick_roll', lockTool(item))).toBe(true); expect(takes('key_ring', lockTool(item))).toBe(false); }
    const keys = law.locked.flatMap(({ key }) => key === undefined ? [] : [key]); expect(new Set(keys).size).toBe(law.locked.filter(wildChest).length);
    for (const key of keys) { expect(takes('key_ring', lockTool(key))).toBe(true); expect([...registry.loots.values()].some(loot => JSON.stringify(loot).includes(`"${key}"`))).toBe(true); }
    expect(takes('key_ring', 'found_keys')).toBe(false);
  });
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
