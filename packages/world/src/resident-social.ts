import { AUTHORITY_TICKS_PER_DAY as day, REAL_QUARTER_TICKS } from '@orchard/sim';
import { createResident, type Opportunity, type Resident } from '../../sim/src/living/intentions.js';
import {
  MAX_SOCIAL_CANDIDATES,
  buildDialogueCue,
  classifyRelationship,
  isPrivateActivity,
  playerCounterpartId,
  recordSocialMemory,
  updateRelationship,
  type RelationshipStance,
  type ResidentDialogueCue,
  type SocialInteractionOutcome,
  type SocialMemoryKind,
} from '../../sim/src/living/social.js';
import {
  createAutonomy,
  residentPersonality,
  type Autonomy,
  type ResidentHooks,
  type SocialEncounterEvent,
  type SocialPeer,
} from './resident-autonomy.js';
import type { Site } from './resident-route.js';

type Activity = Opportunity['activity'];

export interface RoutineStateLike {
  person: Resident;
  autonomy?: Autonomy;
}

export type PlayerDialogueEvent =
  | {
      kind: 'dialogue_open';
      playerId: string;
      npcId: bigint;
      tick: number;
      dialogueId: string;
      /** Activity interrupted when the player approached, if any. */
      interruptedActivity?: Activity;
      onDuty?: boolean;
    }
  | {
      kind: 'dialogue_choice';
      playerId: string;
      npcId: bigint;
      tick: number;
      dialogueId: string;
      nodeId: string;
      choiceId: string;
      tone?: 'normal' | 'accept' | 'decline';
      questAction?: 'accept' | 'turn_in';
    }
  | {
      kind: 'dialogue_close';
      playerId: string;
      npcId: bigint;
      tick: number;
      dialogueId: string;
      completed: boolean;
    }
  | {
      kind: 'player_favour';
      playerId: string;
      npcId: bigint;
      tick: number;
      favour: 'gift' | 'trade' | 'delivery' | 'help' | 'slight';
      topic?: string;
    };

export interface PlayerSocialResult {
  recorded: boolean;
  counterpartId: string;
  outcome: SocialInteractionOutcome;
  stance: RelationshipStance;
  cue: ResidentDialogueCue;
}

export interface DialogueCueOptions {
  playerId?: string;
  interruptedActivity?: string;
  onDuty?: boolean;
  sheltering?: boolean;
  peerName?: (id: string) => string | undefined;
}

/**
 * Pure, read-only contextual dialogue cue derived from a resident's stable
 * personality, bounded memories, relationships and current situation.
 * Safe to call on legacy routine JSON without mutating state.
 */
export function residentDialogueCue(
  state: RoutineStateLike,
  options: DialogueCueOptions = {},
): ResidentDialogueCue {
  const a = state.autonomy;
  const profile = residentPersonality(state.person.seed, a);
  const action = state.person.current?.offer.activity ?? (a?.trip ? a.trip.offer.activity : 'waiting');
  const counterpartId = options.playerId ? playerCounterpartId(options.playerId) : undefined;
  return buildDialogueCue({
    personality: profile,
    mood: state.person.mood,
    happiness: state.person.happiness,
    action,
    urgent: state.person.urgent,
    memories: a?.memories ?? [],
    relationships: a?.relationships ?? [],
    nowTick: state.person.tick,
    ...(counterpartId !== undefined ? { counterpartId } : {}),
    ...(options.interruptedActivity !== undefined
      ? { interruptedActivity: options.interruptedActivity }
      : {}),
    ...(options.onDuty !== undefined ? { onDuty: options.onDuty } : {}),
    ...(options.sheltering !== undefined ? { sheltering: options.sheltering } : {}),
    ...(options.peerName !== undefined ? { peerName: options.peerName } : {}),
  });
}

/** What a player says or gives counts again after a real quarter of an hour, however long the day is. */
function eventMark(tick: number): number {
  return Math.floor(Math.max(0, tick) / REAL_QUARTER_TICKS);
}

/**
 * Apply a shared player dialogue or social favour event to a resident's routine
 * state in O(1) time. Preserves privacy boundaries, urgent needs, job focus,
 * deduplication and bounded memory/relationship tables.
 */
export function recordPlayerDialogueEvent(
  state: RoutineStateLike,
  event: PlayerDialogueEvent,
  options: Pick<DialogueCueOptions, 'peerName'> = {},
): PlayerSocialResult {
  const a = (state.autonomy ??= createAutonomy(state.person.seed));
  const profile = residentPersonality(state.person.seed, a);
  const counterpartId = playerCounterpartId(event.playerId);
  // Keep memory expiry on the resident's own monotonic tick clock (used by settleAttendance),
  // while deduplicating repeated player interactions by the real quarter of an hour (event.tick).
  const residentTick = state.person.tick;
  const currentMark = eventMark(event.tick);
  const existing = a.relationships.find((r) => r.id === counterpartId);
  const priorStance = classifyRelationship(existing);
  const currentActivity = state.person.current?.offer.activity ?? a.trip?.offer.activity;

  const commit = (params: {
    key: string;
    cause: string;
    kind: SocialMemoryKind;
    topic: string;
    valence: number;
    outcome: SocialInteractionOutcome;
    familiarityDelta: number;
    trustDelta: number;
    affectionDelta: number;
    obligationDelta?: number;
    interruptedActivity?: string;
    onDuty?: boolean;
  }): PlayerSocialResult => {
    const memoryResult = recordSocialMemory(
      a.memories,
      {
        key: params.key,
        cause: params.cause,
        counterpart: counterpartId,
        valence: params.valence,
        expiresTick: residentTick + 3 * day,
        kind: params.kind,
        topic: params.topic,
        actorKind: 'player',
      },
      residentTick,
    );
    a.memories = memoryResult.memories;
    if (memoryResult.recorded) {
      a.relationships = updateRelationship(a.relationships, {
        id: counterpartId,
        kind: 'player',
        familiarityDelta: params.familiarityDelta,
        trustDelta: params.trustDelta,
        affectionDelta: params.affectionDelta,
        obligationDelta: params.obligationDelta ?? 0,
        tick: event.tick,
        outcome: params.outcome,
      });
    }
    const updated = a.relationships.find((r) => r.id === counterpartId);
    const stance = classifyRelationship(updated);
    const cue = residentDialogueCue(state, {
      playerId: event.playerId,
      ...(params.interruptedActivity !== undefined
        ? { interruptedActivity: params.interruptedActivity }
        : {}),
      ...(params.onDuty !== undefined ? { onDuty: params.onDuty } : {}),
      ...(options.peerName !== undefined ? { peerName: options.peerName } : {}),
    });
    if (memoryResult.recorded && params.kind !== 'intrusion') {
      a.thought = cue.memoryCue ?? cue.greeting;
      a.reason = cue.remark;
    }
    return {
      recorded: memoryResult.recorded,
      counterpartId,
      outcome: params.outcome,
      stance,
      cue,
    };
  };

  if (event.kind === 'dialogue_open') {
    const interrupted = event.interruptedActivity ?? currentActivity;
    if (isPrivateActivity(interrupted)) {
      const sharp = profile.temperament === 'reserved' || profile.frankness >= 65;
      return commit({
        key: ['player', 'intrusion', counterpartId, currentMark].join('/'),
        cause: 'privacy_interrupted',
        kind: 'intrusion',
        topic: 'privacy',
        valence: sharp ? -12 : -6,
        outcome: 'intrusion',
        familiarityDelta: 2,
        trustDelta: sharp ? -4 : -2,
        affectionDelta: sharp ? -6 : -3,
        ...(interrupted !== undefined ? { interruptedActivity: interrupted } : {}),
      });
    }
    const urgentPhysical = state.person.urgent.some(
      (n) => !['belonging', 'enjoyment', 'purpose'].includes(n),
    );
    if (urgentPhysical) {
      const cue = residentDialogueCue(state, {
        playerId: event.playerId,
        ...(event.onDuty !== undefined ? { onDuty: event.onDuty } : {}),
        ...(options.peerName !== undefined ? { peerName: options.peerName } : {}),
      });
      return {
        recorded: false,
        counterpartId,
        outcome: 'neutral',
        stance: priorStance,
        cue,
      };
    }
    const warmStart = profile.temperament === 'gregarious' || profile.warmth >= 65;
    const guardedStranger = profile.temperament === 'reserved' && priorStance === 'stranger';
    const rivalOpen = priorStance === 'rival';
    return commit({
      key: ['player', 'open', counterpartId, event.dialogueId, currentMark].join('/'),
      cause: 'player_talk',
      kind: 'player_dialogue',
      topic: event.dialogueId,
      valence: rivalOpen ? -2 : warmStart ? 10 : 6,
      outcome: rivalOpen ? 'awkward' : warmStart ? 'friendly' : 'neutral',
      familiarityDelta: 4,
      trustDelta: rivalOpen ? 0 : guardedStranger ? 0 : 1,
      affectionDelta: rivalOpen ? 0 : warmStart ? 3 : guardedStranger ? 1 : 2,
      ...(event.onDuty !== undefined
        ? { onDuty: event.onDuty }
        : currentActivity === 'service'
          ? { onDuty: true }
          : {}),
    });
  }

  if (event.kind === 'dialogue_choice') {
    const key = [
      'player',
      'choice',
      counterpartId,
      event.dialogueId,
      event.nodeId,
      event.choiceId,
      currentMark,
    ].join('/');
    if (event.questAction === 'turn_in') {
      return commit({
        key,
        cause: 'player_quest',
        kind: 'player_favour',
        topic: 'quest',
        valence: 22,
        outcome: 'helpful',
        familiarityDelta: 10,
        trustDelta: 10,
        affectionDelta: profile.warmth >= 55 ? 10 : 8,
        obligationDelta: 6,
      });
    }
    if (event.questAction === 'accept' || event.tone === 'accept') {
      return commit({
        key,
        cause: 'player_accept',
        kind: 'player_favour',
        topic: 'help',
        valence: 14,
        outcome: 'helpful',
        familiarityDelta: 6,
        trustDelta: 4,
        affectionDelta: profile.warmth >= 55 ? 6 : 4,
        obligationDelta: 3,
      });
    }
    if (event.tone === 'decline') {
      const prickly = profile.frankness >= 65 || profile.warmth <= 40 || priorStance === 'strained' || priorStance === 'rival';
      return commit({
        key,
        cause: 'player_decline',
        kind: prickly ? 'friction' : 'player_dialogue',
        topic: 'decline',
        valence: prickly ? -10 : -2,
        outcome: 'decline',
        familiarityDelta: 3,
        trustDelta: prickly ? -3 : 0,
        affectionDelta: prickly ? -6 : -1,
      });
    }
    return commit({
      key,
      cause: 'player_choice',
      kind: 'player_dialogue',
      topic: event.choiceId,
      valence: 6,
      outcome: 'neutral',
      familiarityDelta: 3,
      trustDelta: 1,
      affectionDelta: 2,
    });
  }

  if (event.kind === 'player_favour') {
    const topic = event.topic ?? event.favour;
    const key = ['player', 'favour', event.favour, counterpartId, topic, currentMark].join('/');
    if (event.favour === 'slight') {
      const sharp = profile.frankness >= 60 || profile.temperament === 'spirited';
      return commit({
        key,
        cause: 'player_slight',
        kind: 'friction',
        topic,
        valence: sharp ? -26 : -20,
        outcome: 'friction',
        familiarityDelta: 4,
        trustDelta: sharp ? -15 : -12,
        affectionDelta: sharp ? -20 : -16,
      });
    }
    if (event.favour === 'delivery' || event.favour === 'help') {
      return commit({
        key,
        cause: 'player_' + event.favour,
        kind: 'player_favour',
        topic: event.favour,
        valence: 18,
        outcome: 'helpful',
        familiarityDelta: 8,
        trustDelta: 8,
        affectionDelta: 7,
        obligationDelta: 5,
      });
    }
    if (event.favour === 'gift') {
      const enthusiastic = profile.temperament === 'gregarious' || profile.temperament === 'inquisitive';
      const cautious = profile.temperament === 'reserved' && priorStance === 'stranger';
      return commit({
        key,
        cause: 'player_gift',
        kind: 'player_favour',
        topic: 'gift',
        valence: enthusiastic ? 16 : 12,
        outcome: enthusiastic ? 'warm' : 'friendly',
        familiarityDelta: 6,
        trustDelta: cautious ? 2 : 4,
        affectionDelta: enthusiastic ? 9 : cautious ? 4 : 6,
        obligationDelta: 3,
      });
    }
    // trade
    return commit({
      key,
      cause: 'player_trade',
      kind: 'player_favour',
      topic: 'trade',
      valence: 10,
      outcome: 'friendly',
      familiarityDelta: 5,
      trustDelta: 4,
      affectionDelta: 3,
    });
  }

  // dialogue_close
  if (!event.completed && (profile.frankness >= 65 || profile.temperament === 'spirited')) {
    return commit({
      key: ['player', 'close_abrupt', counterpartId, event.dialogueId, currentMark].join('/'),
      cause: 'dialogue_cut_short',
      kind: 'player_dialogue',
      topic: 'cut_short',
      valence: -4,
      outcome: 'awkward',
      familiarityDelta: 1,
      trustDelta: -1,
      affectionDelta: -2,
    });
  }
  const cue = residentDialogueCue(state, {
    playerId: event.playerId,
    ...(options.peerName !== undefined ? { peerName: options.peerName } : {}),
  });
  return {
    recorded: false,
    counterpartId,
    outcome: 'neutral',
    stance: priorStance,
    cue,
  };
}

/**
 * Exact JSON-in/JSON-out integration entrypoint for SpacetimeDB reducers in
 * packages/world/src/index.ts (interactNpc, chooseDialogueOption, closeNpcDialogue).
 * Operates on a single primary-key routine row with zero table scans.
 */
export function applyPlayerDialogueToRoutineJson(
  stateJson: string | null | undefined,
  npcId: bigint,
  event: PlayerDialogueEvent,
  options: Pick<DialogueCueOptions, 'peerName'> = {},
): { stateJson: string; result: PlayerSocialResult } {
  const parsed: Record<string, unknown> = stateJson
    ? (JSON.parse(stateJson) as Record<string, unknown>)
    : {
        person: createResident(Number(npcId)),
        goal: '',
        path: [],
        retry: 0,
        bed: '',
        autonomy: createAutonomy(Number(npcId)),
      };
  if (!parsed.person || typeof parsed.person !== 'object') {
    parsed.person = createResident(Number(npcId));
  }
  const state = parsed as unknown as RoutineStateLike;
  const result = recordPlayerDialogueEvent(state, event, options);
  return { stateJson: JSON.stringify(parsed), result };
}

/**
 * O(1) reciprocation helper for hooks.onSocialEncounter so the visited peer
 * records a matching bounded memory and relationship delta without global scans.
 */
export function recordReciprocatedVisit(
  peerState: RoutineStateLike,
  event: SocialEncounterEvent,
): boolean {
  const a = (peerState.autonomy ??= createAutonomy(peerState.person.seed));
  const actorId = String(event.npcId);
  const residentTick = peerState.person.tick;
  const key = ['visit', actorId, Math.floor(Math.max(0, event.tick) / day)].join('/');
  const memoryResult = recordSocialMemory(
    a.memories,
    {
      key,
      cause: 'visit',
      counterpart: actorId,
      valence: event.valence,
      expiresTick: residentTick + 3 * day,
      kind: event.outcome === 'friction' ? 'friction' : 'resident_visit',
      topic: event.topic,
      actorKind: 'resident',
    },
    residentTick,
  );
  a.memories = memoryResult.memories;
  if (!memoryResult.recorded) return false;
  // The stationary listener shared the same visit, even at a stall. A
  // repeated notification cannot award company twice.
  const levels = peerState.person.levels;
  levels.belonging = Math.min(1000, levels.belonging + event.recovery);
  const friction = event.outcome === 'friction';
  const warm = event.outcome === 'warm';
  const reconcile = event.outcome === 'reconcile';
  a.relationships = updateRelationship(a.relationships, {
    id: actorId,
    kind: 'resident',
    familiarityDelta: friction ? 5 : 10,
    trustDelta: friction ? -4 : warm || reconcile ? 3 : 2,
    affectionDelta: friction ? -8 : warm || reconcile ? 7 : 5,
    tick: event.tick,
    outcome: event.outcome,
  });
  return true;
}

export interface BoundedPeerLookup {
  /** Candidate resident IDs already scoped to the local town/space (never global). */
  candidateIds: readonly bigint[];
  /** O(1) lookup for a resident's live position, state, privacy and active dialogue. */
  getPeer: (id: bigint) => {
    position: Site;
    healthy: boolean;
    moving: boolean;
    wanderDirection: string;
    inDialogue: boolean;
    routine?: RoutineStateLike;
    name?: string;
  } | null;
  /** Allowed spaces for this resident's visit (duty space or home space). */
  allowedSpaces: readonly number[];
  /** Current routine state of the actor so companion() agrees with an active visit target. */
  actorRoutine?: RoutineStateLike;
}

/**
 * Exact bounded social hook factory for residents.ts / town-authority.ts integration.
 * Evaluates at most MAX_SOCIAL_CANDIDATES (4) local candidates, enforces privacy
 * and active-dialogue checks, and keeps companion() aligned with an in-progress visit.
 */
export function createBoundedSocialHooks(
  base: ResidentHooks,
  lookup: BoundedPeerLookup,
): ResidentHooks {
  const toPeer = (id: bigint): SocialPeer | undefined => {
    const info = lookup.getPeer(id);
    if (!info || !info.healthy || info.moving) return undefined;
    if (!lookup.allowedSpaces.includes(info.position.spaceId)) return undefined;
    const stall = info.position.spaceId === 0 && info.wanderDirection === 'working' &&
      lookup.actorRoutine?.person.urgent.includes('belonging');
    if (!stall && !['break', 'home'].includes(info.wanderDirection)) return undefined;
    const activity = info.routine?.person.current?.offer.activity;
    const isPrivate = isPrivateActivity(activity);
    if (info.inDialogue || isPrivate) return undefined;
    const personality = info.routine
      ? residentPersonality(info.routine.person.seed, info.routine.autonomy)
      : undefined;
    return {
      ...info.position,
      id,
      ...(personality ? { personality } : {}),
      ...(activity !== undefined ? { activity } : {}),
      ...(info.name !== undefined ? { name: info.name } : {}),
      busy: info.inDialogue,
      private: isPrivate,
    };
  };

  return {
    ...base,
    companions:
      base.companions ??
      ((npcId) => {
        const result: SocialPeer[] = [];
        for (const otherId of lookup.candidateIds) {
          if (otherId === npcId) continue;
          const peer = toPeer(otherId);
          if (!peer) continue;
          result.push(peer);
          if (result.length >= MAX_SOCIAL_CANDIDATES) break;
        }
        return result;
      }),
    companion:
      base.companion ??
      ((npcId) => {
        const activeCounterpart =
          lookup.actorRoutine?.autonomy?.trip?.offer.activity === 'visit'
            ? lookup.actorRoutine.autonomy.trip.counterpart
            : undefined;
        if (activeCounterpart && /^\d+$/.test(activeCounterpart)) {
          return toPeer(BigInt(activeCounterpart));
        }
        for (const otherId of lookup.candidateIds) {
          if (otherId === npcId) continue;
          const peer = toPeer(otherId);
          if (peer) return peer;
        }
        return undefined;
      }),
    peerPersonality:
      base.peerPersonality ??
      ((peerId) => {
        const routine = lookup.getPeer(peerId)?.routine;
        return routine ? residentPersonality(routine.person.seed, routine.autonomy) : undefined;
      }),
  };
}
