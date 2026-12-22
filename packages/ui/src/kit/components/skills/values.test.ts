import { SKILL_NODE_DEFINITIONS as nodes, type SkillNodeDefinition } from '@orchard/sim';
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
    ['magic_fire_mastery', ['none', '+2', '+4', '+6']], ['magic_wisp_refund', ['none', '0.5', '1', '1.5']],
  ])('%s follows the rule the game runs on and the words of its description', (id, values) => {
    expect(values.map((_, rank) => at(id, rank))).toEqual(values); expect(values).toHaveLength(node(id).maxRank + 1);
  });
  it('counts the skills that raise the same thing together', () => {
    expect(at('magic_wisp_tempo', 0, { magic_wisp_mastery: 1 })).toBe('20 s'); expect(at('magic_wisp_tempo', 2, { magic_wisp_mastery: 1 })).toBe('30 s');
  });
  it('invents nothing: a skill without a number in the game shows its description', () => {
    expect(nodes.filter(entry => !entry.root && skillValueOf(entry, { ranks: {}, nodes }) === null).map(entry => entry.id)).toEqual(['blade_dancer', 'steeplechase', 'cartographer', 'soil_whisperer', 'sprinkler_engineering', 'greenhouse_charter', 'master_grower',
      'prospector', 'mother_lode', 'seasoned_angler', 'timber_sense', 'animal_bond', 'stable_hand', 'beekeeping', 'ore_identification']);
    const unknown: SkillNodeDefinition = { ...node('steeplechase'), id: 'sail_storm' }; expect(skillValueOf(unknown, { ranks: {}, nodes })).toBeNull();
  });
  it('words every value differently at rank 0 and at the last rank', () => {
    for (const entry of nodes) { const value = skillValueOf(entry, { ranks: {}, nodes }); if (value) expect(value.at(0), entry.id).not.toBe(value.at(entry.maxRank)); }
  });
});
