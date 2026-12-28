import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { farmhandDayWage, farmhandRules, INSIDE_HUT, newFarmhand } from '@orchard/sim/farmhands';
import { barnDoor } from '@orchard/sim/livestock';
import { FARMHAND_PEOPLE, farmhandInteractions, farmhandLook, farmhandMotion, farmhandWords, hutLook, shownFarmhands, type Farmhand, type FarmhandView } from './farmhands.js';

const registry = bootstrapContentRegistry(), rules = farmhandRules(registry)!, wage = farmhandDayWage(rules);
const hand = (change: Partial<Farmhand> = {}): Farmhand => ({ hutId: 1n, npcId: 9n, variant: 0, ...newFarmhand(), ...change });
const hut = { id: 1n, kind: 'farmhand_hut', definitionId: 'object:farmhand_hut', tileX: 10, tileY: 10, spaceId: 10 }, door = barnDoor(hut, { width: 3, height: 2 });

describe('the look of a farmhand', () => {
  it('has the tool of the work in the hand, and stays the same person', () => {
    expect(['rest', 'water', 'pick', 'carry', 'feed'].map((job) => farmhandLook(hand({ job })).held?.design)).toEqual([undefined, 'can_tin', 'basket_fruit', 'basket_fruit', 'pitchfork']);
    expect(farmhandLook(hand({ job: 'feed', carryKind: 'egg' })).held?.design).toBe('basket_fruit');
    expect(farmhandLook(hand({ job: 'pick', variant: 7 }))).toMatchObject({ skin: FARMHAND_PEOPLE[1]!.skin, hair: FARMHAND_PEOPLE[1]!.hair }); expect(farmhandLook(hand({ job: 'water' }))).toBe(farmhandLook(hand({ job: 'water' })));
  });
  it('moves by its work, for every work a hand has', () => {
    const at = (activity: string, moving = false) => farmhandMotion(activity, 'left', moving, 8);
    expect(at('work_water').action).toEqual({ kind: 'water', frame: 2 }); expect(at('work_rack')).toMatchObject({ hold: 'ready', action: { kind: 'swing_hoe', frame: 2 } }); expect(at('work_tree').cast?.gesture).toBe('call');
    for (const low of ['work_pick', 'work_drop', 'work_chest', 'work_nest']) expect(at(low)).toMatchObject({ low: true });
    expect(at('work_water', true).action).toBeUndefined(); expect(at('stand')).toEqual({ facing: 'left', moving: false, frame: 8 });
  });
  it('shows its work on the board, and light while it is at home in the evening', () => {
    expect([hutLook(undefined, false, 12), hutLook(hand(), false, 12), hutLook(hand({ job: 'pick' }), true, 12), hutLook(hand({ job: 'pick' }), true, 20), hutLook(hand({ job: 'pick' }), false, 20), hutLook(hand({ job: 'pick' }), true, 2)]).toEqual(['base', 'base', 'pick', 'pick_lit', 'pick', 'pick']);
  });
});

describe('what E offers at the hut', () => {
  const look = (change: Partial<FarmhandView> = {}) => {
    const said: string[] = [], offered = farmhandInteractions({ registry, spaceId: 10, player: door, hands: [hand()], placeables: [hut], walkerOf: () => undefined, ...change },
      { work: (id, job) => said.push(`work ${id} ${job}`), pay: (id) => said.push(`pay ${id}`), say: (message) => said.push(message) });
    return { offered, prompts: offered.map(({ prompt }) => prompt), use: (part: string) => { offered.find(({ stableId }) => stableId.startsWith(part))!.activate(); return said.at(-1); } };
  };
  it('the board right of the door, the pay box left of it', () => {
    const { offered, prompts, use } = look(); expect(prompts).toEqual(['[E] New work: water the field', `[E] Pay a day's wage: ${wage} bronze`]);
    expect(offered[0]!.x).toBeGreaterThan(door.x); expect(offered[1]!.x).toBeLessThan(door.x); expect(use('hut-work')).toBe('work 1 water'); expect(use('hut-pay')).toBe('pay 1');
    const full = look({ hands: [hand({ purse: wage * rules.mostDays })] }); expect(full.use('hut-pay')).toBe(`The wage is paid for ${rules.mostDays} days.`);
  });
  it('on a longer day the box says how long the work goes on, not how many days', () => {
    const paid = (purse: number) => look({ dayMinutes: 200, hands: [hand({ purse })] });
    expect(paid(0).prompts[1]).toBe(`[E] Pay for about 21 minutes of work: ${wage} bronze`); expect(paid(wage * rules.mostDays).prompts[1]).toContain('Pay for');
    expect(paid(wage * 13).use('hut-pay')).toBe('The wage is paid for about 4.5 hours of work.');
  });
  it('nothing from afar, and the truth about a hut nobody lives in', () => {
    expect(look({ player: { x: door.x + 9 * TILE_SIZE_FIXED, y: door.y } }).prompts).toEqual([]); expect(look({ spaceId: 11 }).prompts).toEqual([]);
    expect(look({ hands: [] }).use('hut:')).toContain(`${rules.mostHands} hands`);
  });
  it('visitors see the same hand at work, and hear nothing of its wage or its goods', () => {
    const mine = hand({ job: 'feed', why: 'no_pay', purse: 40, carryKind: 'egg', carryCount: 4 }), seen = { hutId: mine.hutId, npcId: mine.npcId, variant: mine.variant, job: 'feed', load: 'goods' };
    expect(shownFarmhands([seen], [mine])).toEqual([mine]); const [other] = shownFarmhands([seen], []); expect(other).toMatchObject({ job: 'feed', purse: 0, carryCount: 0, why: '' });
    expect(farmhandLook(other!)).toBe(farmhandLook(mine)); expect(farmhandWords(registry, other!)).toBe('I feed the animals and gather eggs.');
  });
  it('a hand out on the farm says how it goes', () => {
    const at = { ...door, spaceId: 10, wanderDirection: 'stand' }, who = [hand({ job: 'pick', why: 'chest_full', carryKind: 'carrot', carryCount: 4 })];
    expect(look({ hands: who, walkerOf: () => at }).use('hand:')).toBe('The chest is full. I still have 4 carrot with me.'); expect(look({ hands: who, walkerOf: () => ({ ...at, wanderDirection: INSIDE_HUT }) }).prompts).toHaveLength(2);
    expect(farmhandWords(registry, hand({ job: 'water', why: '' }))).toBe('I water the field.');
  });
});
