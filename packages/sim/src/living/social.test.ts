import { describe, expect, it } from 'vitest';
import {
  MAX_SOCIAL_MEMORIES,
  MAX_SOCIAL_RELATIONSHIPS,
  buildDialogueCue,
  classifyRelationship,
  deriveLegacyTraits,
  derivePersonality,
  evaluatePeerAffinity,
  experienceScore,
  personalityCompatibility,
  playerCounterpartId,
  recordSocialMemory,
  relationshipWellbeingScore,
  resolveResidentVisitEncounter,
  updateRelationship,
  type SocialMemory,
  type SocialRelationship,
} from './social.js';
import { wantsQuiet } from './quiet-greetings.js';

describe('resident social core', () => {
  it('derives stable personalities preserving legacy traits and covering distinct temperaments', () => {
    const temperaments = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const a = derivePersonality(seed);
      const b = derivePersonality(seed);
      expect(a).toEqual(b);
      expect({
        sociability: a.sociability,
        diligence: a.diligence,
        curiosity: a.curiosity,
      }).toEqual(deriveLegacyTraits(seed));
      temperaments.add(a.temperament);
    }
    expect(temperaments).toEqual(
      new Set(['gregarious', 'steadfast', 'inquisitive', 'reserved', 'spirited']),
    );
  });

  it('bounds memories to 16 entries, deduplicates per key and expires stale entries', () => {
    let memories: SocialMemory[] = [];
    for (let i = 0; i < 24; i++) {
      const res = recordSocialMemory(
        memories,
        {
          key: `visit/peer-${i}/0`,
          cause: 'visit',
          counterpart: `peer-${i}`,
          valence: 12,
          expiresTick: 1000 + i * 10,
          kind: 'resident_visit',
        },
        100,
      );
      expect(res.recorded).toBe(true);
      memories = res.memories;
    }
    expect(memories).toHaveLength(MAX_SOCIAL_MEMORIES);
    expect(memories[0]?.counterpart).toBe('peer-8');
    expect(memories.at(-1)?.counterpart).toBe('peer-23');

    // Deduplicate same key so repeating a gesture cannot flood or farm trust.
    const dup = recordSocialMemory(
      memories,
      {
        key: 'visit/peer-23/0',
        cause: 'visit',
        counterpart: 'peer-23',
        valence: 12,
        expiresTick: 5000,
      },
      100,
    );
    expect(dup.recorded).toBe(false);
    expect(dup.memories).toHaveLength(MAX_SOCIAL_MEMORIES);

    // Prune expired memories cleanly.
    const pruned = recordSocialMemory(
      memories,
      {
        key: 'visit/fresh/1',
        cause: 'visit',
        counterpart: 'fresh',
        valence: 15,
        expiresTick: 9000,
      },
      5000,
    );
    expect(pruned.memories).toHaveLength(1);
    expect(pruned.memories[0]?.counterpart).toBe('fresh');
    expect(experienceScore(pruned.memories, 5000)).toBe(65);
  });

  it('bounds relationships to 8 ties and retains strong friends and rivals over casual acquaintances', () => {
    let ties: SocialRelationship[] = [];
    ties = updateRelationship(ties, {
      id: 'best-friend',
      familiarityDelta: 60,
      trustDelta: 45,
      affectionDelta: 55,
      tick: 10,
      outcome: 'warm',
    });
    ties = updateRelationship(ties, {
      id: 'bitter-rival',
      familiarityDelta: 40,
      trustDelta: -45,
      affectionDelta: -55,
      tick: 20,
      outcome: 'friction',
    });
    expect(classifyRelationship(ties.find((r) => r.id === 'best-friend'))).toBe('close_friend');
    expect(classifyRelationship(ties.find((r) => r.id === 'bitter-rival'))).toBe('rival');

    for (let i = 0; i < 12; i++) {
      ties = updateRelationship(ties, {
        id: `casual-${i}`,
        familiarityDelta: 4,
        trustDelta: 1,
        affectionDelta: 2,
        tick: 100 + i,
        outcome: 'neutral',
      });
    }
    expect(ties).toHaveLength(MAX_SOCIAL_RELATIONSHIPS);
    expect(ties.some((r) => r.id === 'best-friend')).toBe(true);
    expect(ties.some((r) => r.id === 'bitter-rival')).toBe(true);
    expect(relationshipWellbeingScore(ties)).toBeGreaterThanOrEqual(0);
    expect(relationshipWellbeingScore(ties)).toBeLessThanOrEqual(100);
  });

  it('produces distinct encounter outcomes for clashing personalities, friends and rivals', () => {
    const warm = derivePersonality(1, { sociability: 80, warmth: 85, frankness: 35 });
    const bluntA = derivePersonality(2, { sociability: 60, warmth: 20, frankness: 85 });
    const bluntB = derivePersonality(3, { sociability: 55, warmth: 25, frankness: 80 });

    expect(personalityCompatibility(bluntA, bluntB)).toBeLessThanOrEqual(-18);
    const clash = resolveResidentVisitEncounter(bluntA, 2, 1000, 18_000, '3', undefined, [], bluntB, 60);
    expect(clash.outcome).toBe('friction');
    expect(clash.valence).toBeLessThan(0);
    expect(clash.delta.affection).toBeLessThan(0);

    const friendTie: SocialRelationship = {
      id: '9',
      familiarity: 50,
      trust: 30,
      affection: 45,
      obligation: 0,
      stance: 'close_friend',
    };
    const warmVisit = resolveResidentVisitEncounter(warm, 1, 1000, 18_000, '9', friendTie, [], undefined, 75);
    expect(warmVisit.outcome).toBe('warm');
    expect(warmVisit.belongingRecovery).toBeGreaterThan(clash.belongingRecovery);

    const strainedTie: SocialRelationship = {
      id: '7',
      familiarity: 25,
      trust: -12,
      affection: -14,
      obligation: 0,
      stance: 'strained',
    };
    const mend = resolveResidentVisitEncounter(warm, 1, 1000, 18_000, '7', strainedTie, [], undefined, 70);
    const worsen = resolveResidentVisitEncounter(bluntA, 2, 1000, 18_000, '7', strainedTie, [], undefined, 40);
    expect(mend.outcome).toBe('reconcile');
    expect(worsen.outcome).toBe('friction');
  });

  it('respects privacy in peer evaluation and dialogue cues across personalities and stances', () => {
    const gregarious = derivePersonality(10, { sociability: 88, warmth: 82, frankness: 45, temperament: 'gregarious' });
    const reserved = derivePersonality(11, { sociability: 18, warmth: 35, frankness: 40, temperament: 'reserved' });
    const playerId = playerCounterpartId('alice');

    expect(
      evaluatePeerAffinity(gregarious, [], [], { id: '2', activity: 'toilet' }, 100).eligible,
    ).toBe(false);
    expect(
      evaluatePeerAffinity(gregarious, [], [], { id: '2', busy: true }, 100).eligible,
    ).toBe(false);

    const privateCue = buildDialogueCue({
      personality: gregarious,
      mood: 75,
      happiness: 75,
      action: 'toilet',
      urgent: ['toilet'],
      memories: [{ key: 'toilet/0', cause: 'toilet', counterpart: '', valence: 10, expiresTick: 9000 }],
      relationships: [],
      nowTick: 100,
      counterpartId: playerId,
    });
    expect(privateCue.availability).toBe('busy');
    expect(privateCue.memoryCue).toBeNull();
    // The window of the talk knows by the words alone that no welcome may follow; a hurried friend still has one.
    expect(wantsQuiet(privateCue.greeting)).toBe(true);
    const hurried = buildDialogueCue({ personality: gregarious, mood: 75, happiness: 75, action: 'rest', urgent: ['satiety'], memories: [], relationships: [], nowTick: 100, counterpartId: playerId });
    expect(hurried).toMatchObject({ availability: 'busy', greeting: expect.stringMatching(/\.$/u) });
    expect(wantsQuiet(hurried.greeting)).toBe(false);
    expect(privateCue.greeting + ' ' + privateCue.remark).not.toMatch(/toilet|hygiene|health/i);

    const friendRel: SocialRelationship = {
      id: playerId,
      familiarity: 55,
      trust: 35,
      affection: 50,
      obligation: 10,
      kind: 'player',
      stance: 'close_friend',
    };
    const rivalRel: SocialRelationship = {
      id: playerId,
      familiarity: 35,
      trust: -40,
      affection: -50,
      obligation: 0,
      kind: 'player',
      stance: 'rival',
    };

    const gregariousFriend = buildDialogueCue({
      personality: gregarious,
      mood: 80,
      happiness: 80,
      action: 'rest',
      urgent: [],
      memories: [],
      relationships: [friendRel],
      counterpartId: playerId,
    });
    const reservedStranger = buildDialogueCue({
      personality: reserved,
      mood: 80,
      happiness: 80,
      action: 'rest',
      urgent: [],
      memories: [],
      relationships: [],
      counterpartId: playerId,
    });
    const gregariousRival = buildDialogueCue({
      personality: gregarious,
      mood: 80,
      happiness: 80,
      action: 'rest',
      urgent: [],
      memories: [],
      relationships: [rivalRel],
      counterpartId: playerId,
    });

    expect(gregariousFriend.tone).toBe('warm');
    expect(reservedStranger.tone).toBe('guarded');
    expect(gregariousRival.tone).toBe('curt');
    expect(gregariousFriend.greeting).not.toBe(reservedStranger.greeting);
    expect(gregariousFriend.greeting).not.toBe(gregariousRival.greeting);
  });
});
