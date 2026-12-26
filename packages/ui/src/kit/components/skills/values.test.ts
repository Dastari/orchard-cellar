import { nothingYet } from './bench.js';
import { SKILL_NODE_DEFINITIONS as nodes, type SkillNodeDefinition } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { describe, expect, it } from 'vitest';
import { skillValueOf } from './values.js';

const node = (id: string) => nodes.find(entry => entry.id === id)!;
const at = (id: string, rank: number, ranks = {}) => skillValueOf(node(id), { ranks, nodes })?.at(rank);

describe('what a skill gives now and next', () => {
  it.each([
    ['archery_basics', ['100%', '103%', '106%', '109%', '112%', '115%']], ['battle_conditioning', ['100%', '95%', '90%', '85%', '80%']], ['critical_eye', ['10%', '12%', '14%', '16%']],
    ['power_swing', ['100%', '175%']], ['shield_discipline', ['100%', '75%']], ['multishot', ['1', '3']], ['perfect_volley', ['none', '20%']], ['piercing_shot', ['none', '3 tiles']], ['battle_hardened', ['100%', '105%', '110%', '115%']],
    ['trailblazer', ['100%', '102%', '104%', '106%', '108%', '110%']], ['keen_senses', ['none', '20 tiles', '40 tiles', '60 tiles']], ['horizon_chaser', ['100%', '80%']], ['deep_pockets', ['none', '+2', '+4', '+6', '+8']], ['night_eyes', ['100%', '88%', '76%', '64%']],
    ['green_thumb', ['100%', '103%', '106%', '109%', '112%', '115%']], ['tender_hand', ['100%', '125%', '150%', '175%']], ['bountiful_harvest', ['0%', '10%', '20%', '30%']], ['barreling', ['100%', '120%']], ['harvest_festival', ['100%', '200%']], ['orchard_seed_saver', ['5%', '15%', '25%', '35%']],
    ['efficient_strikes', ['4', '3', '2']], ['ore_dressing', ['70%', '60%', '50%', '40%']], ['rockhound', ['1%', '2%', '3%']], ['master_angler', ['4 s', '3.5 s', '3 s', '2.5 s']], ['master_forester', ['0%', '15%', '30%', '45%']], ['hive_keeper', ['4', '6', '8', '10']],
    ['deep_ore_sense', ['15 tiles', '60 tiles']], ['ore_sense', ['none', '15 tiles']], ['fishing_mapping', ['none', '60 tiles']],
    ['blade_dancer', ['none', '+30%']], ['mother_lode', ['none', '+1']], ['beekeeping', ['none', '4']], ['stable_hand', ['no', 'yes']], ['cartographer', ['hidden', 'shown']],
    ['ind_belt', ['100%', '105%', '110%', '115%']], ['ind_crank', ['100%', '104%', '108%', '112%', '116%', '120%']], ['ind_wind', ['100%', '105%', '110%', '115%']], ['ind_stoker', ['100%', '104%', '108%', '112%', '116%', '120%']], ['ind_bellows', ['100%', '104%', '108%', '112%']],
    ['ind_cooper', ['100%', '110%', '120%', '130%']], ['ind_pour', ['0%', '3%', '6%', '9%']], ['ind_gears', ['100%', '96%', '92%', '88%']], ['ind_steam', ['none', '2 min']], ['ind_timetable', ['1', '2']], ['ind_engineer', ['none', '10 min']],
    ['sail_legs', ['100%', '105%', '110%', '115%']], ['sail_trim', ['100%', '104%', '108%', '112%']], ['sail_pilot', ['none', '40 tiles']], ['sail_stowage', ['none', '+2', '+4', '+6']], ['sail_lantern', ['none', '+2 tiles', '+4 tiles', '+6 tiles']],
    ['magic_fire_kindle', ['none', 'a Plank', 'a Wood']], ['magic_storm_spark', ['none', '1', '2']], ['magic_storm_focused_mind', ['100%', '95%', '90%', '85%']], ['magic_rain_quicken', ['none', '1', '3', '5']], ['magic_rain_frost_shard', ['none', '12', '14', '16']],
    ['magic_storm_charge', ['none', '60 s', '90 s']], ['magic_rain_harvest_moon', ['none', '5 tiles']], ['magic_rain_green_hands', ['100%', '90%', '80%']], ['magic_wisp_mend', ['none', '18', '21', '24']], ['magic_wisp_deep_well', ['100%', '105%', '110%', '115%']], ['magic_ways_hearth', ['on foot', 'in 8 s']], ['magic_ways_blink', ['none', '3 tiles', '4 tiles']],
    ['magic_fire_mastery', ['none', '+2', '+4', '+6']], ['magic_wisp_refund', ['none', '0.5', '1', '1.5']],
  ])('%s follows the rule the game runs on and the words of its description', (id, values) => {
    expect(values.map((_, rank) => at(id, rank))).toEqual(values); expect(values).toHaveLength(node(id).maxRank + 1);
  });
  it('counts the skills that raise the same thing together', () => {
    expect(at('magic_wisp_tempo', 0, { magic_wisp_mastery: 1 })).toBe('20 s'); expect(at('magic_wisp_tempo', 2, { magic_wisp_mastery: 1 })).toBe('30 s');
  });
  it('invents nothing: a skill without a number in the game shows its description', () => {
    // Every tool of today is common, so the two that open finer tools change nothing yet; nothing reads Animal Bond.
    expect(nodes.filter(entry => entry.implemented && !entry.root && skillValueOf(entry, { ranks: {}, nodes }) === null).map(entry => entry.id)).toEqual(['seasoned_angler', 'timber_sense', 'animal_bond']);
    for (const entry of nodes) if (!entry.implemented) expect(skillValueOf(entry, { ranks: {}, nodes }), entry.id).toBeNull();
    const unknown: SkillNodeDefinition = { ...node('steeplechase'), id: 'new_skill' }; expect(skillValueOf(unknown, { ranks: {}, nodes })).toBeNull();
  });
  it('switches on what the content asks these skills for', () => {
    const { npcs, items, recipes, loots } = bootstrapContentRegistry(), has = (all: Iterable<unknown>, words: string) => [...all].some(entry => JSON.stringify(entry).includes(words));
    expect(has(npcs.values(), '"requiredSkill":"stable_hand"')).toBe(true); expect(has(npcs.values(), '"jumpSkill":"steeplechase"')).toBe(true);
    expect(JSON.stringify(items.get('item:sprinkler'))).toContain('"purchaseRequirement":{"skillNode":"sprinkler_engineering"'); expect(JSON.stringify(recipes.get('recipe:greenhouse'))).toContain('"skillNode":"greenhouse_charter"');
    const rich = [...loots.values()].flatMap(loot => loot.groups.filter(group => group.id === 'mother_lode')); expect(rich.length).toBeGreaterThan(0);
    for (const group of rich) expect(JSON.stringify(group)).toContain('"min":1,"max":1');
  });
  it('words every value differently at rank 0 and at the last rank', () => {
    for (const entry of nodes) { const value = skillValueOf(entry, { ranks: {}, nodes }); if (value) expect(value.at(0), entry.id).not.toBe(value.at(entry.maxRank)); }
  });
});

it('says before the first rank how much there is in the measure of what comes', () => {
  expect(['1', '3 tiles', '1 tile', '20%', '+2', '60 s', '0.5'].map(nothingYet)).toEqual(['0', '0 tiles', '0 tiles', '0%', '0', '0 s', '0']);
  expect(nothingYet('a Plank')).toBe('not learnt yet');
});
