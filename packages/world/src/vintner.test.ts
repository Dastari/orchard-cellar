import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';
import { memoryTable } from './memory-table.fixture.js';
import { characterOf } from './account-characters.js';
import { chooseWine, fairWeek, judge, taste, wineHost, winePage, WINE_MENU } from './vintner.js';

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
    let node = 'hello';
    const say = (choice: string) => {
      node = chooseWine(ctx, registry, node, 'hello', choice, {
        wines: () => wines, take: glass => { wines.splice(wines.findIndex(wine => wine.slot === glass.slot), 1); },
        give, award, year: 1, maker: 'Maker',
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

  it('judges once on Saturday, shares an entry across characters and pays only once, even after a missed week', () => {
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
    now.microsSinceUnixEpoch += 8n * 86_400_000_000n;
    two.say(WINE_MENU); two.say('wine:fair'); two.say(WINE_MENU); two.say('wine:fair');
    expect(two.award).toHaveBeenCalledExactlyOnceWith(100_000n);
    expect(one.award).not.toHaveBeenCalled();
    const mark = { stars: 4, fruit: 3, blend: false };
    expect(judge(mark, mark)).toBe(0);
    expect(judge({ ...mark, blend: true }, mark)).toBeGreaterThan(0);
  });
});
