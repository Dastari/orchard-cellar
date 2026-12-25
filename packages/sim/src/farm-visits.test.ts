import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { answered, FARM_WAYS, farmDoorState, farmVisitRules, farmWay, knocked, knockRefusal, mayComeIn, nextFarmWay, visitNow } from './farm-visits.js';

const rules = farmVisitRules(bootstrapContentRegistry())!;
describe('who may come onto a farm', () => {
  it('keeps the meaning of the gates of before: open for everybody, closed for all but guests', () => {
    expect(farmWay({ gateOpen: true, friendsWelcome: true })).toBe('everybody'); expect(farmWay({ gateOpen: false, friendsWelcome: true })).toBe('friends');
    for (const way of FARM_WAYS) expect(farmWay(farmDoorState(way))).toBe(way);
    expect(FARM_WAYS.map(nextFarmWay)).toEqual(['friends', 'everybody', 'mine']);
  });
  it('lets in those who work there always, guests while friends are welcome, strangers only when everybody is', () => {
    const who = [['owner', true], ['worker', true], ['guest', true], [null, false]] as const;
    const may = (way: (typeof FARM_WAYS)[number]) => who.map(([role, belongs]) => mayComeIn(way, role, belongs, null, 0n));
    expect(may('mine')).toEqual([true, true, false, false]); expect(may('friends')).toEqual([true, true, true, false]); expect(may('everybody')).toEqual([true, true, true, true]);
  });
  it('lets a stranger in for as long as the visit lasts, and not because they asked', () => {
    const asked = knocked(rules, 100n), visit = answered(rules, 'visit', 100n), end = 100n + BigInt(rules.visitTicks);
    expect(mayComeIn('mine', null, false, asked, 101n)).toBe(false);
    expect(mayComeIn('mine', null, false, visit, end - 1n)).toBe(true); expect(mayComeIn('mine', null, false, visit, end)).toBe(false);
    expect(mayComeIn('mine', null, false, answered(rules, 'no', 100n), 101n)).toBe(false);
  });
  it('is closed at first, and that is a matter of the content', () => {
    expect(rules).toMatchObject({ firstWay: 'friends', knocking: true });
  });
});
describe('a knock', () => {
  it('is heard once, by somebody at home, and not again on a day that is not the day', () => {
    expect(knockRefusal(rules, null, true, 0n)).toBeNull(); expect(knockRefusal(rules, null, false, 0n)).toBe('farm_nobody_home');
    expect(knockRefusal(rules, knocked(rules, 0n), true, 1n)).toBe('farm_already_knocked');
    const no = answered(rules, 'no', 0n); expect(knockRefusal(rules, no, true, 1n)).toBe('farm_not_today'); expect(knockRefusal(rules, no, true, no.untilTick)).toBeNull();
    expect(visitNow(knocked(rules, 0n), BigInt(rules.heardTicks))).toBeNull();
  });
  it('is of no use where the content allows none', () => {
    expect(knockRefusal({ ...rules, knocking: false }, null, true, 0n)).toBe('homestead_private'); expect(knockRefusal(null, null, true, 0n)).toBe('homestead_private');
  });
});
