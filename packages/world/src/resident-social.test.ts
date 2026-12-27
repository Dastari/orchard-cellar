import { describe, expect, it } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY as day, bootstrapContentRegistry } from '@orchard/sim';
import {
  MAX_SOCIAL_CANDIDATES,
  MAX_SOCIAL_MEMORIES,
  MAX_SOCIAL_RELATIONSHIPS,
  derivePersonality,
} from '../../sim/src/living/social.js';
import { newRoutine, residentRoster } from './residents.js';
import {
  applyPlayerDialogueToRoutineJson,
  createBoundedSocialHooks,
  recordPlayerDialogueEvent,
  recordReciprocatedVisit,
  residentDialogueCue,
} from './resident-social.js';

const registry = bootstrapContentRegistry();
const roster = residentRoster(registry);
const mara = roster.find((p) => p.role === 'innkeeper')!;
const nell = roster.find((p) => p.role === 'cook')!;

describe('resident social player dialogue API and bounded hooks', () => {
  it('evolves player relationships from stranger to friend or rival with per-day dedupe and distinct cues', () => {
    const state = newRoutine(mara.id);
    state.autonomy!.personality = derivePersonality(Number(mara.id), {
      sociability: 84,
      warmth: 80,
      curiosity: 45,
      diligence: 60,
      frankness: 50,
      temperament: 'gregarious',
    });

    const beforeCue = residentDialogueCue(state, { playerId: 'player-hero' });
    expect(beforeCue.stance).toBe('stranger');

    // Day 0: open dialogue + accept & turn in a quest -> builds friendship and memory cue.
    const open = recordPlayerDialogueEvent(state, {
      kind: 'dialogue_open',
      playerId: 'player-hero',
      npcId: mara.id,
      tick: 100,
      dialogueId: 'willow_innkeeper',
    });
    expect(open.recorded).toBe(true);

    // Spamming dialogue_open on the same day is deduplicated and cannot farm trust.
    const spamOpen = recordPlayerDialogueEvent(state, {
      kind: 'dialogue_open',
      playerId: 'player-hero',
      npcId: mara.id,
      tick: 120,
      dialogueId: 'willow_innkeeper',
    });
    expect(spamOpen.recorded).toBe(false);

    // Spamming the same gift on the same day cannot grant unlimited trust.
    const gift1 = recordPlayerDialogueEvent(state, {
      kind: 'player_favour',
      playerId: 'player-hero',
      npcId: mara.id,
      tick: 200,
      favour: 'gift',
      topic: 'apple_pie',
    });
    expect(gift1.recorded).toBe(true);
    const trustAfterFirstGift = state.autonomy!.relationships[0]!.trust;
    for (let i = 0; i < 5; i++) {
      const dup = recordPlayerDialogueEvent(state, {
        kind: 'player_favour',
        playerId: 'player-hero',
        npcId: mara.id,
        tick: 210 + i,
        favour: 'gift',
        topic: 'apple_pie',
      });
      expect(dup.recorded).toBe(false);
    }
    expect(state.autonomy!.relationships[0]!.trust).toBe(trustAfterFirstGift);

    // Quest turn-in and next-day delivery advance the player to close_friend.
    const quest = recordPlayerDialogueEvent(state, {
      kind: 'dialogue_choice',
      playerId: 'player-hero',
      npcId: mara.id,
      tick: 300,
      dialogueId: 'willow_innkeeper',
      nodeId: 'supper_offer',
      choiceId: 'turn_in',
      tone: 'accept',
      questAction: 'turn_in',
    });
    expect(quest.recorded).toBe(true);

    for (let d = 1; d <= 3; d++) {
      recordPlayerDialogueEvent(state, {
        kind: 'player_favour',
        playerId: 'player-hero',
        npcId: mara.id,
        tick: d * day + 100,
        favour: 'delivery',
        topic: 'fresh_fish',
      });
    }
    const friendCue = residentDialogueCue(state, { playerId: 'player-hero' });
    expect(friendCue.stance).toBe('close_friend');
    expect(friendCue.tone).toBe('warm');
    expect(friendCue.memoryCue).toContain('delivery');

    // A second player who repeatedly slights Mara becomes a rival with a curt greeting.
    for (let d = 0; d < 3; d++) {
      recordPlayerDialogueEvent(state, {
        kind: 'player_favour',
        playerId: 'player-knave',
        npcId: mara.id,
        tick: d * day + 250,
        favour: 'slight',
        topic: 'rude_remark',
      });
    }
    const rivalCue = residentDialogueCue(state, { playerId: 'player-knave' });
    expect(rivalCue.stance).toBe('rival');
    expect(rivalCue.tone).toBe('curt');
    expect(rivalCue.greeting).not.toBe(friendCue.greeting);
    expect(state.autonomy!.memories.length).toBeLessThanOrEqual(MAX_SOCIAL_MEMORIES);
    expect(state.autonomy!.relationships.length).toBeLessThanOrEqual(MAX_SOCIAL_RELATIONSHIPS);
  });

  it('respects privacy, urgent needs and duty focus during player dialogue', () => {
    const state = newRoutine(nell.id);
    state.autonomy!.personality = derivePersonality(Number(nell.id), {
      sociability: 20,
      warmth: 35,
      curiosity: 45,
      diligence: 85,
      frankness: 75,
      temperament: 'reserved',
    });

    // Approaching during a private activity records an intrusion and never leaks the private action.
    const intrusion = recordPlayerDialogueEvent(state, {
      kind: 'dialogue_open',
      playerId: 'player-nosy',
      npcId: nell.id,
      tick: 50,
      dialogueId: 'willow_cook',
      interruptedActivity: 'toilet',
    });
    expect(intrusion.outcome).toBe('intrusion');
    expect(intrusion.cue.availability).toBe('busy');
    expect(intrusion.cue.tone).toBe('curt');
    expect(intrusion.cue.memoryCue).toBeNull();
    expect(intrusion.cue.greeting + ' ' + intrusion.cue.remark).not.toMatch(/toilet/i);

    // Urgent physical hunger yields a hurried response without farming friendship.
    const hungry = newRoutine(nell.id);
    hungry.person.urgent = ['satiety'];
    const hurried = recordPlayerDialogueEvent(hungry, {
      kind: 'dialogue_open',
      playerId: 'player-visitor',
      npcId: nell.id,
      tick: 60,
      dialogueId: 'willow_cook',
    });
    expect(hurried.recorded).toBe(false);
    expect(hurried.cue.tone).toBe('hurried');
    expect(hurried.cue.availability).toBe('busy');

    // On duty preserves on_duty availability cue.
    const duty = newRoutine(nell.id);
    duty.autonomy!.personality = derivePersonality(Number(nell.id), {
      sociability: 50,
      warmth: 50,
      curiosity: 40,
      diligence: 90,
      frankness: 50,
      temperament: 'steadfast',
    });
    const dutyOpen = recordPlayerDialogueEvent(duty, {
      kind: 'dialogue_open',
      playerId: 'player-patron',
      npcId: nell.id,
      tick: 70,
      dialogueId: 'willow_cook',
      onDuty: true,
    });
    expect(dutyOpen.cue.availability).toBe('on_duty');
  });

  it('round-trips deterministically through JSON and hydrates legacy routines without autonomy', () => {
    const legacy = newRoutine(mara.id);
    delete legacy.autonomy;
    const legacyJson = JSON.stringify(legacy);

    const event = {
      kind: 'dialogue_choice' as const,
      playerId: 'player-one',
      npcId: mara.id,
      tick: 500,
      dialogueId: 'willow_innkeeper',
      nodeId: 'root',
      choiceId: 'decline_help',
      tone: 'decline' as const,
    };
    const first = applyPlayerDialogueToRoutineJson(legacyJson, mara.id, event);
    const second = applyPlayerDialogueToRoutineJson(legacyJson, mara.id, event);
    expect(first).toEqual(second);
    expect(first.result.recorded).toBe(true);

    // Applying again on the same day is a deterministic no-op on trust/memories.
    const repeat = applyPlayerDialogueToRoutineJson(first.stateJson, mara.id, event);
    expect(repeat.result.recorded).toBe(false);
  });

  it('bounds social hook peer discovery to 4 candidates, respects privacy and reciprocates visits in O(1)', () => {
    const actorRoutine = newRoutine(mara.id);
    const peerRoutine = newRoutine(nell.id);
    const privateRoutine = newRoutine(9001n);
    privateRoutine.person.current = {
      offer: { id: 'toilet', activity: 'toilet', durationTicks: 20 },
      endTick: 20,
    };

    const candidates = [9001n, 9002n, 9003n, 9004n, 9005n, 9006n, nell.id];
    const hooks = createBoundedSocialHooks(
      {},
      {
        candidateIds: candidates,
        allowedSpaces: [mara.post.spaceId],
        actorRoutine,
        getPeer: (id) => ({
          position: nell.post,
          healthy: true,
          moving: false,
          wanderDirection: 'break',
          inDialogue: id === 9002n,
          routine: id === 9001n ? privateRoutine : id === nell.id ? peerRoutine : newRoutine(id),
          name: `Resident ${id}`,
        }),
      },
    );

    const discovered = hooks.companions!(mara.id);
    expect(discovered).toHaveLength(MAX_SOCIAL_CANDIDATES);
    expect(discovered.some((p) => p.id === 9001n)).toBe(false); // private excluded
    expect(discovered.some((p) => p.id === 9002n)).toBe(false); // inDialogue excluded

    // Active visit trip keeps companion() aligned with the chosen counterpart.
    actorRoutine.autonomy!.trip = {
      offer: { id: 'visit', activity: 'visit', durationTicks: 60 },
      destination: nell.post,
      counterpart: String(nell.id),
    };
    expect(hooks.companion!(mara.id)?.id).toBe(nell.id);

    // Reciprocated visit updates the visited peer in O(1) and dedupes same day.
    const encounter = {
      npcId: mara.id,
      counterpartId: String(nell.id),
      tick: 1200,
      outcome: 'warm' as const,
      stance: 'friend' as const,
      topic: 'warm_chat',
      valence: 16,
      recovery: 200,
      destination: nell.post,
    };
    peerRoutine.person.levels.belonging = 0;
    expect(recordReciprocatedVisit(peerRoutine, encounter)).toBe(true);
    expect(recordReciprocatedVisit(peerRoutine, encounter)).toBe(false);
    expect(peerRoutine.person.levels.belonging).toBe(200);
    expect(peerRoutine.autonomy!.relationships).toMatchObject([
      { id: String(mara.id), affection: 7, trust: 3 },
    ]);
  });
});
