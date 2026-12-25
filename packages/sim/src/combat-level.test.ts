import { describe, expect, it } from 'vitest';
import { campMemberLevel, fighterLevel, levelBalance, levelBand, LEVEL_BALANCE_ROWS, levelDifference, levelGrowth, rewardLevel, wornItemLevels } from './combat-level.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';

const registry = bootstrapContentRegistry(), balance = levelBalance(registry);
describe('levels', () => {
  it('reads every number from the balance rows', () => {
    for (const id of Object.values(LEVEL_BALANCE_ROWS)) expect(registry.balances.get(`balance:${id}`), id).toMatchObject({ kind: 'balance', group: 'combat.levels' });
    const rows = new Map(registry.balances); rows.set('balance:level_far', { ...registry.balances.get('balance:level_far')!, value: 7 } as never);
    expect(levelBalance({ balances: rows } as never).far).toBe(7); expect(balance.far).toBe(10);
  });
  it('measures somebody by the greater of Combat and Magic, moved a little by gear', () => {
    const level = (combat: number, magic: number, ...itemLevels: number[]) => fighterLevel(balance, { combat, magic, itemLevels });
    expect(level(20, 8)).toBe(20); expect(level(3, 20)).toBe(20); expect(level(0, 0)).toBe(1);
    expect(level(20, 0, 26, 26)).toBe(23); expect(level(20, 0, 90)).toBe(25); expect(level(20, 0, 2)).toBe(15);
    // Without clothes nobody becomes a beginner for the sake of easy rewards.
    expect(rewardLevel(level(40, 0, 1), 40)).toBe(40);
  });
  it('counts only what is worn and has a level', () => {
    const cells = [['equipment', 'crown'], ['backpack', 'crown'], ['equipment', 'wood']].map(([container, itemKind], index) => ({ container: container!, index, itemKind: itemKind!, quantity: 1 }));
    expect(wornItemLevels(registry, cells)).toEqual([28]);
  });
  it('gives a camp one level for good, its members at most one apart, and the top of the zone to the great ones', () => {
    const camp = (id: string) => Array.from({ length: 6 }, (_, slot) => campMemberLevel([8, 20], 'common', id, slot));
    for (const id of ['a', 'b', 'c', 'd', 'e']) { const levels = camp(id); expect(Math.max(...levels) - Math.min(...levels)).toBeLessThanOrEqual(2); expect(Math.min(...levels)).toBeGreaterThanOrEqual(8); expect(camp(id)).toEqual(levels); }
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => camp(id)[0])).size).toBeGreaterThan(2);
    expect([campMemberLevel([8, 20], 'elite', 'a', 0), campMemberLevel([8, 20], 'boss', 'a', 0), campMemberLevel([5, 5], 'strong', 'a', 0)]).toEqual([20, 20, 5]);
  });
  it('grows with the level as a player does: twice as much at 20, between four and five times at 40', () => {
    expect(levelGrowth(balance, 0)).toEqual({ health: 1, damage: 1 }); expect(levelGrowth(balance, 1)).toEqual({ health: 1, damage: 1 });
    expect(levelGrowth(balance, 20).health).toBeCloseTo(2.1, 1); expect(levelGrowth(balance, 40).health).toBeCloseTo(4.6, 1); expect(levelGrowth(balance, 40).damage).toBeCloseTo(2.2, 1);
  });
  it('colours the name by the difference', () => {
    expect([20, 30, 40, 24, 23, 22, 17, 16, 11, 10].map(enemy => levelBand(balance, enemy, 20))).toEqual(['even', 'skull', 'skull', 'orange', 'orange', 'even', 'even', 'green', 'green', 'grey']);
    expect([25, 26, 29].map(enemy => levelBand(balance, enemy, 20))).toEqual(['orange', 'red', 'red']); expect(levelBand(balance, 0, 20)).toBe('none');
  });
  it('changes nothing between equals, and nothing for an enemy without a level', () => {
    for (const enemy of [17, 20, 22]) expect(levelDifference(balance, enemy, 20)).toEqual({ dealt: 1000, taken: 1000, notice: 1000, experience: 1000, drops: 1000 });
    expect(levelDifference(balance, 0, 40)).toEqual(levelDifference(balance, 20, 20));
  });
  it('gets steadily worse upwards and dull downwards, without a jump', () => {
    for (let above = 3; above < 40; above++) {
      const now = levelDifference(balance, 20 + above, 20), next = levelDifference(balance, 21 + above, 20);
      expect(next.dealt).toBeLessThanOrEqual(now.dealt); expect(next.taken).toBeGreaterThanOrEqual(now.taken); expect(next.notice).toBeGreaterThanOrEqual(now.notice);
      expect(now.dealt).toBeGreaterThan(0); expect(now.taken - next.taken).toBeGreaterThanOrEqual(-60);
    }
    expect(levelDifference(balance, 30, 40)).toMatchObject({ notice: 0, experience: 0, drops: 100, dealt: 1000 });
    const green = levelDifference(balance, 34, 40); expect(green.experience).toBeGreaterThan(400); expect(green.experience).toBeLessThan(700);
  });
  it('lets a level 8 fall in a few blows to a level 40, and hardly scratch it', () => {
    const row = { health: 60, damageCenti: 900 }, growth = levelGrowth(balance, 40), meeting = levelDifference(balance, 40, 8);
    const blows = 10_000 / (row.damageCenti * growth.damage * meeting.taken / 1000);
    expect(blows).toBeGreaterThan(1.5); expect(blows).toBeLessThan(4);
    expect(row.health * growth.health / (15 * meeting.dealt / 1000)).toBeGreaterThan(100);
  });
});
