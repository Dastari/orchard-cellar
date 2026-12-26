import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';
import { memoryTable } from './memory-table.fixture.js';
import { characterOf } from './account-characters.js';
import { chooseWine, fairWeek, judge, judgingTime, pourIntoBag, taste, wineHost, winePage, WINE_MENU } from './vintner.js';

vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));
const registry = bootstrapContentRegistry();
const cutoff = BigInt(Date.parse('2026-12-26T09:00:00Z')) * 1000n;
const owner = new Identity((0xc200n << 240n) + 1n);
const guest = new Identity((0xc200n << 240n) + 2n);
const bottle = (slot: string, itemKind: string, label = '4') => ({ slot, itemKind, label });
function inn() {
  const db = { vintner: memoryTable('identity'), fair_entry: memoryTable('account'), fair_shelf: memoryTable('week') };
  const now = { microsSinceUnixEpoch: cutoff - 1n };
  function visitor(sender: Identity) {
    const ctx = { db, sender, timestamp: now } as unknown as WorldReducerContext;
    const wines = [bottle('a', 'white_grape_wine'), bottle('b', 'apple_wine'), bottle('c', 'pear_wine'), bottle('d', 'select_grape_wine')];
    const give = vi.fn(), award = vi.fn();
    const take = (glass: { slot: string }) => { wines.splice(wines.findIndex(wine => wine.slot === glass.slot), 1); };
    let node = 'hello';
    const say = (choice: string) => {
      node = chooseWine(ctx, registry, node, 'hello', choice, {
        wines: () => wines, take,
        pour: (glasses, blend) => { glasses.forEach(take); give(blend); return true; },
        award, year: 1, maker: 'Maker',
      });
      return winePage(ctx, '')!;
    };
    say(WINE_MENU);
    return { say, give, award, wines, ctx };
  }
  return { visitor, now, db };
}

describe('wine at the inn', () => {
  it('keeps the table at the inn and with the councillor, never on a travelling guest', () => {
    const inn = registry.spaces.get('space:willow_inn')!.spaceId;
    const keeper = registry.npcs.get('npc:willow_innkeeper')!;
    expect(wineHost(registry, BigInt(keeper.runtimeId), inn)).toBeUndefined();
    const visitor = registry.npcs.get('npc:willow_midwife')!;
    expect(wineHost(registry, BigInt(visitor.runtimeId), inn)).toBe(visitor.displayName);
    expect(wineHost(registry, BigInt(visitor.runtimeId), 0)).toBeUndefined();
    expect(wineHost(registry, BigInt(keeper.runtimeId), 0)).toBeUndefined();
    const councillor = registry.npcs.get('npc:willow_councillor')!;
    expect(wineHost(registry, BigInt(councillor.runtimeId), councillor.home!.spaceId)).toBe(councillor.displayName);
  });

  it('only reveals the finer details after practising, and charges for the bottle', () => {
    const { say, wines } = inn().visitor(owner);
    const glass = wines[0]!;
    expect(taste(registry, glass, [])).not.toMatch(/slope|autumn|Tread/);
    expect(taste(registry, glass, ['a', 'b', 'c'])).toMatch(/autumn.*slope.*Tread/);
    expect(() => say('wine:open')).toThrow();
    say('wine:taste'); say('wine:pick/taste/a');
    expect(say('wine:open').body).toContain('cask');
    expect(wines).toHaveLength(3);
    expect(() => say('wine:open')).toThrow();
  });

  it('requires a taste of each lead, checks the same bottles and only pours on confirmation', () => {
    const { say, give, wines } = inn().visitor(owner);
    expect(say('wine:mix').answers).toHaveLength(1);
    expect(() => say('wine:pick/mix/a')).toThrow();
    for (const slot of ['a', 'b', 'c']) {
      say(WINE_MENU); say('wine:taste'); say(`wine:pick/taste/${slot}`);
      const replacement = wines.find(wine => wine.slot === slot)!;
      say('wine:open'); wines.push(replacement);
    }
    const choose = () => { say(WINE_MENU); say('wine:mix'); say('wine:pick/mix/a'); say('wine:pick/mix/b'); };
    choose();
    wines.find(wine => wine.slot === 'b')!.label = '5';
    expect(say('wine:pour').body).toContain('moved');
    expect(give).not.toHaveBeenCalled();
    choose(); say('wine:pick/mix/c'); say('wine:pour');
    expect(give).toHaveBeenCalledWith({ itemKind: 'select_white_grape_wine', label: '4|1|Maker|apple_wine|pear_wine' });
    expect(wines.map(wine => wine.slot)).toEqual(['d']);
    expect(() => say('wine:pour')).toThrow();
  });

  it('tells time in words on both sides of the Saturday cutoff', () => {
    const hour = 3_600_000_000n;
    expect(judgingTime(cutoff - 48n * hour)).toBe('in about two days');
    expect(judgingTime(cutoff - 5n * hour)).toBe('in about five hours');
    expect(judgingTime(cutoff - 1n)).toBe('in a few minutes');
    expect(judgingTime(cutoff)).toBe('in about seven days');
    const { say } = inn().visitor(owner);
    expect(say('wine:fair').body).toContain('The judges sit in a few minutes.');
  });

  it('refuses a blend without taking a drop until the bag can hold the result', () => {
    const glasses = [bottle('hotbar:0', 'white_grape_wine'), bottle('backpack:0', 'apple_wine')];
    const slot = (id: string, index: number) => ({ id, capacity: 1, slots: [{ itemKind: glasses[index]!.itemKind, label: '4', quantity: 2 }] });
    const bag = { hotbar: slot('hotbar', 0), backpack: slot('backpack', 1) };
    const blend = { itemKind: 'select_white_grape_wine', label: '3|1|Maker|apple_wine' };
    const before = structuredClone(bag);
    expect(pourIntoBag(registry, bag, glasses, blend)).toBeNull();
    expect(bag).toEqual(before);
    bag.backpack.slots[0]!.quantity = 1;
    const after = pourIntoBag(registry, bag, glasses, blend)!;
    expect(after.hotbar.slots[0]?.quantity).toBe(1);
    expect(after.backpack.slots[0]).toMatchObject({ ...blend, quantity: 1 });
  });

  it.each(['sold', 'moved'])('does not open a bottle %s after choosing it', change => {
    const { say, wines } = inn().visitor(owner);
    say('wine:taste'); say('wine:pick/taste/a');
    if (change === 'sold') wines.shift();
    else wines[0]!.slot = 'other';
    const before = structuredClone(wines);
    expect(say('wine:open').body).toContain('moved');
    expect(wines).toEqual(before);
  });

  it('allows only one entry when two characters reach confirmation together', () => {
    const { visitor, db } = inn();
    const first = visitor(owner), second = visitor(characterOf(owner, 1));
    for (const { say } of [first, second]) {
      say('wine:fair'); say('wine:enter'); say('wine:pick/enter/d');
    }
    const submit = `wine:submit:${fairWeek(cutoff - 1n)}`;
    first.say(submit);
    expect(second.say(submit).body).toContain('already left');
    expect(db.fair_entry.all()).toHaveLength(1);
    expect(first.wines).toHaveLength(3);
    expect(second.wines).toHaveLength(4);
  });

  it('keeps the bottle if judging falls between choosing and confirming', () => {
    const { visitor, now, db } = inn();
    const { say, wines } = visitor(owner);
    say('wine:fair'); say('wine:enter'); say('wine:pick/enter/d');
    now.microsSinceUnixEpoch = cutoff;
    expect(say(`wine:submit:${fairWeek(cutoff - 1n)}`).body).toContain('closed');
    expect(wines).toHaveLength(4);
    expect(db.fair_entry.all()).toHaveLength(0);
    expect(db.fair_shelf.all()).toHaveLength(0);
  });

  it('never writes a new entry over a prize that nobody collected', () => {
    const { visitor, now } = inn();
    const first = visitor(owner), second = visitor(characterOf(owner, 1));
    for (const { say } of [first, second]) { say('wine:fair'); say('wine:enter'); }
    first.say('wine:pick/enter/d'); first.say(`wine:submit:${fairWeek(cutoff - 1n)}`);
    now.microsSinceUnixEpoch = cutoff;
    const submit = `wine:submit:${fairWeek(cutoff)}`;
    second.say('wine:pick/enter/d');
    expect(second.say(submit).body).toContain('ribbon is yours');
    expect(second.wines).toHaveLength(4);
    second.say(WINE_MENU); second.say('wine:fair');
    expect(second.award).toHaveBeenCalledExactlyOnceWith(100_000n);
    second.say('wine:enter'); second.say('wine:pick/enter/d');
    expect(second.say(submit).body).toContain('covered until Saturday');
    expect(second.wines).toHaveLength(3);
  });

  it('names the fruits in the verdict and leaves the full label on the shelf', () => {
    const { visitor, now } = inn();
    const { say, wines } = visitor(owner);
    wines[3] = bottle('d', 'select_white_grape_wine', '4|1|Maker|golden_grape_wine|grape_wine');
    say('wine:fair'); say('wine:enter'); say('wine:pick/enter/d'); say(`wine:submit:${fairWeek(cutoff - 1n)}`);
    now.microsSinceUnixEpoch = cutoff;
    say(WINE_MENU);
    const verdict = say('wine:fair').body;
    expect(verdict).toContain('Your blend of White Grape, Golden Grape and Grape took the ribbon!');
    expect(verdict).not.toMatch(/Maker|stars|Year|\+/);
    say(WINE_MENU);
    expect(say('wine:shelf').body).toContain('Select White Grape Wine + Golden Grape Wine + Grape Wine, 4 stars, Maker, Year 1');
  });

  it('judges once on Saturday, shares an entry across characters and pays only once, even three weeks later', () => {
    const { visitor, now } = inn();
    const enter = (id: Identity, label: string) => {
      const { say, wines, award } = visitor(id);
      wines[3]!.label = label;
      say('wine:fair'); say('wine:enter'); say('wine:pick/enter/d'); say(`wine:submit:${fairWeek(cutoff - 1n)}`);
      say(WINE_MENU);
      expect(say('wine:fair').body).toContain('Come back');
      expect(award).not.toHaveBeenCalled();
      return { say, award };
    };
    const one = enter(owner, '3'), two = enter(guest, '4');
    expect(visitor(characterOf(owner, 1)).say('wine:fair').body).toContain('Come back');
    now.microsSinceUnixEpoch = cutoff;
    expect(fairWeek(cutoff)).toBe(fairWeek(cutoff - 1n) + 1);
    one.say(WINE_MENU); expect(one.say('wine:fair').body).toContain('better fruit');
    one.say(WINE_MENU); expect(one.say('wine:shelf').body).toContain('ribbon');
    now.microsSinceUnixEpoch += 21n * 86_400_000_000n;
    two.say(WINE_MENU); two.say('wine:fair'); two.say(WINE_MENU); two.say('wine:fair');
    expect(two.award).toHaveBeenCalledExactlyOnceWith(100_000n);
    expect(one.award).not.toHaveBeenCalled();
    const mark = { stars: 4, fruit: 3, blend: false };
    expect(judge(mark, mark)).toBe(0);
    expect(judge({ ...mark, blend: true }, mark)).toBeGreaterThan(0);
  });
});
