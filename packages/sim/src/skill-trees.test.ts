import { describe, expect, it } from 'vitest';
import {
  SKILL_NODE_DEFINITIONS,
  SKILL_TRACKS,
  availableSkillPoints,
  playableSkillNodes,
  skillExperienceForLevel,
  skillLevelForExperience,
  skillNodeIsImplemented,
  skillNodeDefinition,
  skillNodesForTrack,
  skillPurchaseRejection,
  skillPurchaseRejectionForNodes,
  skillRespecCostBronze,
  specializationRankTotal,
} from './skill-trees.js';

/** The shipped trees with some Explorer skills still planned: the state of any future skill before its effect exists. */
const PLANNED = new Set(['trailblazer', 'keen_senses', 'pathfinder', 'second_wind', 'night_eyes', 'cave_whisperer',
  'field_notes', 'horizon_chaser', 'deep_pockets']);
const WITH_PLANNED_NODES = SKILL_NODE_DEFINITIONS.map((node) => {
  if (!PLANNED.has(node.id)) return node;
  const planned: { -readonly [Key in keyof typeof node]: (typeof node)[Key] } = { ...node };
  delete planned.implemented;
  return planned;
});

describe('Systems/Progression & Skills: skill track progression', () => {
  it('pins the XP curve and level derivation', () => {
    expect(skillExperienceForLevel(0)).toBe(0n);
    expect(skillExperienceForLevel(1)).toBe(100n);
    expect(skillExperienceForLevel(2)).toBe(324n);
    expect(skillExperienceForLevel(10)).toBe(5_011n);
    expect(skillExperienceForLevel(50)).toBe(77_312n);
    expect(skillLevelForExperience(99n)).toBe(0);
    expect(skillLevelForExperience(100n)).toBe(1);
    expect(skillLevelForExperience(5_010n)).toBe(9);
    expect(skillLevelForExperience(999_999n)).toBe(50);
  });

  it('derives unspent points from level, developer grants, and spending', () => {
    expect(availableSkillPoints(324n, 1, 2)).toBe(3);
    expect(availableSkillPoints(0n, 20, 0)).toBe(0);
  });

  it('uses a bounded escalating respec ladder with a free first reset', () => {
    expect([0, 1, 2, 3, 4, 99].map(count => skillRespecCostBronze(count))).toEqual([
      0n, 100n, 500n, 2_500n, 10_000n, 10_000n,
    ]);
  });
});

describe('Systems/Progression & Skills: skill graph registry', () => {
  it('has one connected root per track, unique ids, and bidirectional edges', () => {
    expect(new Set(SKILL_NODE_DEFINITIONS.map((node) => node.id)).size).toBe(SKILL_NODE_DEFINITIONS.length);
    for (const track of SKILL_TRACKS) {
      const trackNodes = skillNodesForTrack(track);
      expect(trackNodes.filter((node) => node.root === true)).toHaveLength(1);
      expect(trackNodes.length).toBeGreaterThanOrEqual(12);
      for (const node of trackNodes) {
        expect(node.maxRank).toBeGreaterThanOrEqual(0);
        if (node.root === true) expect(node.pointCost).toBe(0);
        else expect(node.pointCost).toBeGreaterThan(0);
        for (const connectedId of node.connects) {
          const connected = skillNodeDefinition(connectedId);
          expect(connected?.track).toBe(track);
          expect(connected?.connects).toContain(node.id);
        }
      }
    }
  });

  it('validates ranks, level gates, adjacency, and track-local points', () => {
    const noProgress = { experience: 0n, spentPoints: 0, bonusPoints: 0, ranks: {} };
    expect(skillPurchaseRejection('explorer_root', noProgress)).toBe('skill_root_owned');
    expect(skillPurchaseRejection('missing', noProgress)).toBe('skill_not_found');
    expect(skillPurchaseRejection('measured_stride', noProgress)).toBe('skill_points_required');
    expect(skillPurchaseRejection('measured_stride', { ...noProgress, bonusPoints: 1 })).toBeNull();
    expect(skillPurchaseRejection('cliff_climber', { ...noProgress, bonusPoints: 10 })).toBe('skill_level_required');
    expect(skillPurchaseRejection('cliff_climber', {
      experience: skillExperienceForLevel(7), spentPoints: 0, bonusPoints: 10, ranks: {},
    })).toBe('skill_not_connected');
    expect(skillPurchaseRejection('cliff_climber', {
      experience: skillExperienceForLevel(7), spentPoints: 0, bonusPoints: 10, ranks: { surefooted: 1 },
    })).toBeNull();
    expect(skillPurchaseRejection('surefooted', {
      experience: skillExperienceForLevel(10), spentPoints: 0, bonusPoints: 10, ranks: { trailblazer: 5, surefooted: 3 },
    })).toBe('skill_rank_maxed');
  });

  it('never takes a point for a planned skill, even with everything else met', () => {
    const everything = Object.fromEntries(SKILL_NODE_DEFINITIONS.map(({ id }) => [id, 1]));
    // Skills whose subject the game does not have yet. Take one out of this list when its machine or weather arrives.
    const later = {
      ind_oil: 'machine oil', ind_night: 'machine oil', ind_joints: 'pumps and pipes', ind_pattern: 'the assembler',
      ind_foundry: 'alloys', ind_still: 'the still', sail_caulker: 'hull damage', sail_headwind: 'wind that slows boats',
      sail_storm: 'storms that push boats', sail_paddle: 'the steamboat', sail_deep: 'deep water that slows the sloop',
      sail_captain: 'the expedition ship',
    };
    expect(SKILL_NODE_DEFINITIONS.filter((node) => node.root !== true && !skillNodeIsImplemented(node)).map(({ id }) => id).sort())
      .toEqual(Object.keys(later).sort());
    for (const id of Object.keys(later)) {
      expect(skillPurchaseRejection(id, {
        experience: skillExperienceForLevel(50), spentPoints: 0, bonusPoints: 99, ranks: everything,
      }), id).toBe('skill_not_available');
    }
    for (const id of PLANNED) {
      expect(skillPurchaseRejectionForNodes(WITH_PLANNED_NODES, id, {
        experience: skillExperienceForLevel(50), spentPoints: 0, bonusPoints: 99, ranks: everything,
      }), id).toBe('skill_not_available');
    }
  });

  it('lets every built skill be learned using built skills alone', () => {
    const ranks: Record<string, number> = {};
    const built = SKILL_NODE_DEFINITIONS.filter(skillNodeIsImplemented).filter((node) => node.root !== true);
    for (let learned = true; learned;) {
      learned = false;
      for (const { id } of built) {
        if (ranks[id] === undefined && skillPurchaseRejection(id, {
          experience: skillExperienceForLevel(50), spentPoints: 0, bonusPoints: 99, ranks,
        }) === null) { ranks[id] = 1; learned = true; }
      }
    }
    expect(built.filter(({ id }) => ranks[id] === undefined).map(({ id }) => id)).toEqual([]);
  });

  it('links a built skill past planned ones and keeps planned skills a player already holds', () => {
    const links = (nodes: readonly { id: string; connects: readonly string[] }[], id: string) => nodes.find((node) => node.id === id)?.connects;
    const fresh = playableSkillNodes(WITH_PLANNED_NODES, {});
    expect(links(fresh, 'trailblazer')).toBeUndefined();
    expect(links(fresh, 'surefooted')).toEqual(['steeplechase', 'cliff_climber', 'explorer_root']);
    expect(links(fresh, 'cartographer')).toEqual(['explorer_root']);
    expect(links(fresh, 'steeplechase')).toEqual(['surefooted', 'cliff_climber', 'horsemanship']);
    for (const node of fresh) for (const id of node.connects) expect(links(fresh, id), `${node.id} - ${id}`).toContain(node.id);
    expect(playableSkillNodes(fresh, {})).toBe(fresh);

    const spent = playableSkillNodes(WITH_PLANNED_NODES, { trailblazer: 1 });
    expect(links(spent, 'trailblazer')).toEqual(['explorer_root', 'surefooted']);
    expect(links(spent, 'surefooted')).toEqual(['trailblazer', 'steeplechase', 'cliff_climber']);
    // Owning a planned skill must not move another skill's link.
    expect(links(spent, 'cartographer')).toEqual(['explorer_root']);
    // A planned skill the player owns keeps opening what it opened before.
    expect(skillPurchaseRejectionForNodes(WITH_PLANNED_NODES, 'surefooted', {
      experience: skillExperienceForLevel(4), spentPoints: 1, bonusPoints: 1, ranks: { trailblazer: 1 },
    })).toBeNull();
  });

  it('groups the Farming tree into profession branches for quality gates', () => {
    expect(skillNodeDefinition('prospector')?.track).toBe('farming');
    expect(skillNodeDefinition('animal_bond')?.specialization).toBe('animal_husbandry');
    expect(specializationRankTotal({ mining_endurance: 2, prospector: 1, green_thumb: 5 }, 'mining'))
      .toBe(3);
  });

  it('marks live effects independently from placeholder descriptions', () => {
    for (const id of ['archery_basics', 'measured_stride', 'cartographer', 'farmcraft',
      'mining_endurance', 'fishing_endurance', 'woodcutting_endurance', 'stable_hand',
      'green_thumb', 'seed_saver', 'bountiful_harvest', 'tender_hand', 'soil_whisperer',
      'barreling', 'master_grower', 'harvest_festival', 'sprinkler_engineering', 'greenhouse_charter']) {
      expect(skillNodeIsImplemented(skillNodeDefinition(id)!)).toBe(true);
    }
    expect(skillNodeIsImplemented(WITH_PLANNED_NODES.find(({ id }) => id === 'trailblazer')!)).toBe(false);
    expect(SKILL_NODE_DEFINITIONS.some((node) => node.description.startsWith('Planned:'))).toBe(false);
  });
});
