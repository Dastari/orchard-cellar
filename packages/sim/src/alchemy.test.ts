import { describe, expect, it } from 'vitest';
import {
  alchemyPortion, alchemyRepeat, alchemyStepsOf, alchemyYield, beginAlchemy, cookedBy, drawOff, EMPTY_ALCHEMY_NOTES, endGrinding, endMixing, fireAt, fireSpent, HAND_TICKS, isHeart, knownLore, learnTraits, lightStill, mixtureOf,
  notesAfter, openTap, pourIn, pumpFire, putInPot, SETTLE_TICKS, shutTap, slipsOf, strokeMortar, takeOffFire, type AlchemyResult, type AlchemyWork,
} from './alchemy.js';
import { alchemyLoreIssues, parseAlchemyLore } from './alchemy-lore.js';
import { TEST_LORE, TEST_PRICES } from './alchemy.fixture.js';

const lore = parseAlchemyLore(TEST_LORE), go = (result: AlchemyResult): AlchemyWork => { if (!result.ok) throw new Error(result.code); return result.work; };
/** Hands that do one thing after the other, and keep the time. */
class Hands {
  now = 100n;
  constructor(public work: AlchemyWork) {}
  wait(ticks: number): this { this.now += BigInt(ticks); return this; }
  times(count: number, act: (work: AlchemyWork, now: bigint) => AlchemyResult): this { for (let i = 0; i < count; i++) { this.work = go(act(this.work, this.now)); this.now += HAND_TICKS; } return this; }
  grind(strokes: number): this { this.times(strokes, strokeMortar); this.work = go(endGrinding(this.work, lore, this.now)); return this; }
  pump(count = 1): this { return this.times(count, (work, now) => pumpFire(work, lore, now)); }
  put(at: 0 | 1): this { this.work = go(putInPot(this.work, lore, at, this.now)); return this; }
  /** Keeps the fire at one height for some ticks. */
  hold(level: number, ticks: number): this { const end = this.now + BigInt(ticks); while (this.now < end) { if (fireAt(this.work, this.now) < level) this.pump(); else this.now += 1n; } return this; }
  off(): this { this.work = go(takeOffFire(this.work, lore, this.now)); return this; }
  distil(open: number, shut: number): this { this.work = go(lightStill(this.work, this.now)); this.wait(open); this.work = go(openTap(this.work, this.now)); this.wait(shut - open); this.work = go(shutTap(this.work, lore, this.now)); return this; }
  settle(ticks: bigint = SETTLE_TICKS[this.work.size]!): this { this.now += ticks; this.work = go(drawOff(this.work, this.now)); return this; }
  mix(splashes = 6): this { this.times(splashes, pourIn); this.work = go(endMixing(this.work)); return this; }
}
const start = () => new Hands(beginAlchemy(1, { itemKind: 'test_root', way: 'distilled' }, { itemKind: 'test_leaf', way: 'heated' }, 'water', 0, 100n));

describe('the work at the alchemy bench', () => {
  it('goes through only the steps its goods need', () => {
    expect(alchemyStepsOf(start().work)).toEqual(['grind', 'heat', 'distil', 'settle', 'mix']);
    expect(alchemyStepsOf(beginAlchemy(1, { itemKind: 'a', way: 'heated' }, { itemKind: 'b', way: 'heated' }, 'water', 0, 0n))).toEqual(['heat', 'settle', 'mix']);
    expect(alchemyStepsOf(beginAlchemy(1, { itemKind: 'a', way: 'ground' }, { itemKind: 'b', way: 'ground' }, 'water', 0, 0n))).toEqual(['grind', 'settle', 'mix']);
  });
  it('is clean from the first stroke to the last when every step is right', () => {
    const done = start().grind(6).put(1).pump(4).hold(560, 130).off().distil(66, 132).settle().mix();
    expect(done.work.steps).toEqual(['grind', 'heat', 'distil', 'settle', 'mix'].map((step) => ({ step, clean: true })));
    expect(slipsOf(done.work)).toBe(0);
  });
  it('counts one slip for each step that went wrong, and still comes to an end', () => {
    const done = start().grind(2).put(1).pump(2).wait(10).off().distil(5, 190).settle(20n).mix(1);
    expect(slipsOf(done.work)).toBe(5);
  });
  it('takes the second goods into the mortar when both are ground', () => {
    const hands = new Hands(beginAlchemy(1, { itemKind: 'test_leaf', way: 'ground' }, { itemKind: 'test_root', way: 'ground' }, 'water', 0, 100n)).grind(4);
    expect(hands.work).toMatchObject({ step: 'grind', at: 1 });
    expect(hands.grind(6).work).toMatchObject({ step: 'settle', steps: [{ step: 'grind', clean: true }] });
  });
  it('lets no stroke or pump follow too quickly, and refuses what belongs to another step', () => {
    const { work } = start(), once = go(strokeMortar(work, 100n));
    expect(strokeMortar(once, 101n)).toEqual({ ok: false, code: 'hands_are_busy' });
    expect(pumpFire(work, lore, 100n)).toEqual({ ok: false, code: 'wrong_step' });
  });
});

describe('the fire', () => {
  it('sinks by itself, and only the time at the right heat counts', () => {
    expect(fireSpent(600, 200, { from: 500, to: 750 })).toEqual({ above: 0, inside: 51 });
    expect(fireSpent(900, 200, { from: 500, to: 750 })).toEqual({ above: 75, inside: 125 });
    expect(fireSpent(400, 200, { from: 500, to: 750 })).toEqual({ above: 0, inside: 0 });
  });
  it('gives the same however often one looks', () => {
    for (const fire of [980, 760, 640, 505, 499]) for (const cut of [1, 17, 60, 130]) {
      const mark = { from: 500, to: 750 }, whole = fireSpent(fire, 160, mark), first = fireSpent(fire, cut, mark), rest = fireSpent(fire - 2 * cut, 160 - cut, mark);
      expect({ above: first.above + rest.above, inside: first.inside + rest.inside }).toEqual(whole);
    }
  });
  it('burns nothing down when somebody walks away', () => {
    const hands = start().grind(6).put(1).pump(4).hold(560, 130), left = cookedBy(hands.work, lore, hands.now + 100_000n);
    expect(left[1].scaldTicks).toBe(0); expect(left[1].cookedTicks).toBeGreaterThanOrEqual(120);
  });
  it('scalds a leaf that lies in a root’s heat, so the root goes in first', () => {
    const both = () => new Hands(beginAlchemy(1, { itemKind: 'test_root', way: 'heated' }, { itemKind: 'test_leaf', way: 'heated' }, 'water', 0, 100n));
    expect(slipsOf(both().put(0).put(1).pump(5).hold(790, 210).off().work)).toBe(1);
    expect(slipsOf(both().put(0).pump(5).hold(790, 210).wait(70).put(1).hold(560, 130).off().work)).toBe(0);
  });
});

describe('the still', () => {
  it('wants the heart, with a little room on both sides', () => {
    const heart = { from: 333, to: 667 };
    expect(isHeart(333, 667, heart)).toBe(true); expect(isHeart(280, 720, heart)).toBe(true);
    expect(isHeart(200, 667, heart)).toBe(false); expect(isHeart(333, 800, heart)).toBe(false); expect(isHeart(500, 620, heart)).toBe(false);
  });
});

describe('what comes of it', () => {
  const draught = lore.mixtures[0]!, single = lore.mixtures[1]!, flask = lore.mixtures[2]!;
  it('rewards clean work and never gives nothing', () => {
    expect([0, 1, 2, 5].map((slips) => alchemyYield(single, 0, slips).quantity)).toEqual([5, 4, 3, 3]);
    expect([0, 1, 2].map((slips) => alchemyYield(flask, 0, slips).quantity)).toEqual([3, 2, 1]);
    expect(alchemyYield(draught, 2, 0)).toEqual({ itemKind: 'test_large', quantity: 4 });
    expect(alchemyYield(draught, 2, 1)).toEqual({ itemKind: 'test_middle', quantity: 6 });
    expect(alchemyYield(draught, 1, 1)).toEqual({ itemKind: 'test_middle', quantity: 4 });
    expect(alchemyYield(draught, 0, 3)).toEqual({ itemKind: 'test_small', quantity: 3 });
  });
  it('makes a long draught with Clear Spirit in place of water', () => {
    expect(alchemyYield(draught, 1, 0, 'clear_spirit')).toEqual({ itemKind: 'long_test_middle', quantity: 4 }); expect(alchemyRepeat(draught, 2, 'clear_spirit').itemKind).toBe('long_test_middle');
    const both = { mixtures: [{ ...TEST_LORE.mixtures[0], bases: ['water', 'clear_spirit'] }] }, prices: Readonly<Record<string, number>> = { ...TEST_PRICES, long_test_small: 24, long_test_middle: 48, long_test_large: 71 };
    expect(alchemyLoreIssues(parseAlchemyLore({ ...TEST_LORE, ...both }), (itemKind) => prices[itemKind], alchemyPortion)).toEqual(['test_draught: long_test_large sells for more than test_large']);
  });
  it('never repeats the greatest size or the extra vial by itself', () => {
    expect(alchemyRepeat(draught, 2)).toEqual({ itemKind: 'test_middle', quantity: 4 });
    expect(alchemyRepeat(single, 0).quantity).toBe(4);
  });
  it('finds a mixture in either order, in the right base only, and with the right goods in oil', () => {
    const leaf = { itemKind: 'test_leaf', way: 'ground' }, warm = { itemKind: 'test_leaf', way: 'heated' }, root = { itemKind: 'test_root', way: 'ground' }, slime = { itemKind: 'test_slime', way: 'heated' };
    expect(mixtureOf(lore, [leaf, warm] as never, 'water')?.id).toBe('test_draught'); expect(mixtureOf(lore, [warm, leaf] as never, 'water')?.id).toBe('test_draught');
    expect(mixtureOf(lore, [root, slime] as never, 'sunflower_oil')?.id).toBe('test_flask'); expect(mixtureOf(lore, [root, slime] as never, 'water')).toBeNull();
    expect(mixtureOf({ ...lore, oilGoods: [] }, [root, slime] as never, 'sunflower_oil')).toBeNull();
  });
});

describe('the notebook', () => {
  it('learns what both goods do, and the mixture or that there is none', () => {
    const work = start().work, after = notesAfter(EMPTY_ALCHEMY_NOTES, lore, work, 0);
    expect(after).toEqual({ traits: ['test_root:distilled', 'test_leaf:heated'], mixtures: ['test_drops'], clean: ['test_drops'], barren: [], stirs: [], healed: 0 });
    const failed = notesAfter(after, lore, { ...work, goods: [{ ...work.goods[0], way: 'heated' }, work.goods[1]] }, 1);
    expect(failed.barren).toEqual(['biting+lively@water']); expect(failed.stirs).toEqual(['biting']);
    expect(notesAfter(failed, lore, { ...work, goods: [{ ...work.goods[0], way: 'heated' }, work.goods[1]] }, 1)).toEqual(failed);
  });
  it('remembers the wrong base without naming the right one or the mixture', () => {
    const after = notesAfter(EMPTY_ALCHEMY_NOTES, lore, { ...start().work, base: 'clear_spirit' }, 0);
    const shown = knownLore(after, lore);
    expect(shown.wrongBase).toEqual(['biting+numbing@clear_spirit']);
    expect(shown.mixtures.map(({ id }) => id)).toEqual(['test_draught']);
  });
  it('hands out nothing but what one has found', () => {
    const known = knownLore(learnTraits(EMPTY_ALCHEMY_NOTES, 'test_leaf:heated', 'no_such:ground'), lore), sent = JSON.stringify(known);
    expect(Object.keys(known.traits)).toEqual(['test_leaf:heated']); expect(known.mixtures.map(({ id }) => id)).toEqual(['test_draught']);
    for (const secret of ['test_root', 'test_slime', 'test_drops', 'test_flask', 'numbing', 'bright']) expect(sent).not.toContain(secret);
    // What keeps in oil is told once one can make something in oil, and then only of goods one knows.
    expect(known.oilGoods).toEqual([]);
    const oil = knownLore({ ...learnTraits(EMPTY_ALCHEMY_NOTES, 'test_leaf:heated', 'test_root:ground'), mixtures: ['test_flask'] }, lore); expect(oil.oilGoods).toEqual(['test_root']);
  });
});

describe('a lore', () => {
  const issues = (change: object) => alchemyLoreIssues(parseAlchemyLore({ ...TEST_LORE, ...change }), (itemKind) => TEST_PRICES[itemKind], alchemyPortion);
  it('asks for goods by what a shop pays for them', () => {
    expect([3, 5, 48, 200].map((price) => alchemyPortion(price, 'water'))).toEqual([16, 10, 1, 1]);
    expect(alchemyPortion(3, 'sunflower_oil')).toBe(32); expect(alchemyPortion(3, 'water', 2)).toBe(48); expect(alchemyPortion(0, 'water')).toBeNull();
  });
  it('is sound when nothing in it earns money or hides', () => { expect(issues({})).toEqual([]); });
  it('says when a mixture pays more than its goods, is hidden by another or cannot be made', () => {
    const [draught, drops] = TEST_LORE.mixtures;
    expect(alchemyLoreIssues(lore, (itemKind) => itemKind === 'test_drops' ? 40 : TEST_PRICES[itemKind], alchemyPortion)[0]).toContain('test_drops: 5 test_drops sell for 200');
    expect(issues({ mixtures: [draught, { ...drops, id: 'other', pair: ['cool', 'biting'] }] })[0]).toContain('the same pair');
    expect(issues({ mixtures: [{ ...drops, pair: ['feeding', 'biting'] }] })[0]).toContain('cannot be made');
  });
  it('refuses what it does not understand', () => {
    expect(() => parseAlchemyLore({ ...TEST_LORE, extra: 1 })).toThrow('unknown field');
    expect(() => parseAlchemyLore({ ...TEST_LORE, traits: { 'test_leaf:ground': { property: 'cool' } } })).toThrow('grain');
    expect(() => parseAlchemyLore({ ...TEST_LORE, traits: { 'test_leaf:boiled': { property: 'cool' } } })).toThrow('expected one of');
  });
});
