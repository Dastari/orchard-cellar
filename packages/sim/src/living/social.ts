import { QUIET_GREETINGS } from './quiet-greetings.js';

export const MAX_SOCIAL_MEMORIES = 16;
export const MAX_SOCIAL_RELATIONSHIPS = 8;
export const MAX_SOCIAL_CANDIDATES = 4;
export const PLAYER_COUNTERPART_PREFIX = 'player:';

export const PRIVATE_ACTIVITIES: ReadonlySet<string> = new Set([
  'toilet',
  'wash',
  'sleep',
  'care',
  'retreat',
]);

export function isPrivateActivity(activity?: string): boolean {
  return !!activity && PRIVATE_ACTIVITIES.has(activity);
}

export function playerCounterpartId(playerId: string): string {
  const clean = playerId.trim();
  if (!clean) throw new RangeError('Expected non-empty playerId');
  return clean.startsWith(PLAYER_COUNTERPART_PREFIX) ? clean : PLAYER_COUNTERPART_PREFIX + clean;
}

export function isPlayerCounterpart(id: string): boolean {
  return id.startsWith(PLAYER_COUNTERPART_PREFIX);
}

export interface ResidentTraits {
  sociability: number;
  diligence: number;
  curiosity: number;
}

export type PersonalityTemperament =
  | 'gregarious'
  | 'steadfast'
  | 'inquisitive'
  | 'reserved'
  | 'spirited';

export interface ResidentPersonality extends ResidentTraits {
  warmth: number;
  frankness: number;
  temperament: PersonalityTemperament;
}

export type PersonalityOverride = Partial<ResidentTraits> & {
  warmth?: number;
  frankness?: number;
  temperament?: PersonalityTemperament;
};

export type SocialMemoryKind =
  | 'routine'
  | 'resident_visit'
  | 'player_dialogue'
  | 'player_favour'
  | 'friction'
  | 'intrusion';

export interface SocialMemory {
  cause: string;
  counterpart: string;
  valence: number;
  expiresTick: number;
  key: string;
  kind?: SocialMemoryKind;
  topic?: string;
  actorKind?: 'resident' | 'player';
}

export type RelationshipStance =
  | 'stranger'
  | 'acquaintance'
  | 'friend'
  | 'close_friend'
  | 'strained'
  | 'rival';

export type SocialInteractionOutcome =
  | 'warm'
  | 'friendly'
  | 'reconcile'
  | 'helpful'
  | 'neutral'
  | 'decline'
  | 'awkward'
  | 'friction'
  | 'intrusion';

export interface SocialRelationship {
  id: string;
  familiarity: number;
  trust: number;
  affection: number;
  obligation: number;
  kind?: 'resident' | 'player';
  stance?: RelationshipStance;
  interactions?: number;
  lastTick?: number;
  lastOutcome?: SocialInteractionOutcome;
}

export interface SocialPeerCandidate {
  id: string;
  kind?: 'resident' | 'player';
  personality?: ResidentPersonality;
  private?: boolean;
  busy?: boolean;
  activity?: string;
}

export interface PeerEvaluation {
  eligible: boolean;
  reason?: string;
  affinity: number;
  stance: RelationshipStance;
  chemistry: number;
  recentFriction: boolean;
}

export interface VisitEncounterResolution {
  outcome: SocialInteractionOutcome;
  valence: number;
  topic: string;
  belongingRecovery: number;
  delta: {
    familiarity: number;
    trust: number;
    affection: number;
    obligation: number;
  };
}

export interface ResidentDialogueCue {
  tone: 'warm' | 'friendly' | 'steady' | 'guarded' | 'curt' | 'hurried';
  stance: RelationshipStance;
  temperament: PersonalityTemperament;
  greeting: string;
  remark: string;
  memoryCue: string | null;
  availability: 'available' | 'on_duty' | 'busy' | 'resting';
}

export interface DialogueCueContext {
  personality: ResidentPersonality;
  mood: number;
  happiness: number;
  action: string;
  urgent: readonly string[];
  memories: readonly SocialMemory[];
  relationships: readonly SocialRelationship[];
  nowTick?: number;
  counterpartId?: string;
  interruptedActivity?: string;
  onDuty?: boolean;
  sheltering?: boolean;
  peerName?: (id: string) => string | undefined;
}

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(value)));

function traitHash(seed: number, salt: number): number {
  return (Math.imul(seed ^ salt, 2654435761) >>> 0) % 101;
}

export function socialHash(seed: number, ...parts: readonly (string | number)[]): number {
  let hash = (2166136261 ^ (seed | 0)) >>> 0;
  for (const part of parts) {
    const text = String(part);
    for (let i = 0; i < text.length; i++) {
      hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
    }
    hash = Math.imul(hash ^ 47, 16777619) >>> 0;
  }
  return hash >>> 0;
}

/** Preserves the exact legacy trait derivation from seed for save compatibility. */
export function deriveLegacyTraits(seed: number): ResidentTraits {
  return {
    sociability: traitHash(seed, 7),
    diligence: traitHash(seed, 17),
    curiosity: traitHash(seed, 37),
  };
}

export function deriveTemperament(
  traits: ResidentTraits & { warmth: number; frankness: number },
): PersonalityTemperament {
  const { sociability, diligence, curiosity, warmth, frankness } = traits;
  if (sociability >= 62 && warmth >= 45) return 'gregarious';
  if (sociability <= 38 && warmth <= 60) return 'reserved';
  if (frankness >= 68 && sociability >= 42) return 'spirited';
  if (curiosity >= diligence && curiosity >= 52) return 'inquisitive';
  if (diligence >= 52) return 'steadfast';
  if (sociability >= curiosity && sociability >= diligence) {
    return warmth >= 50 ? 'gregarious' : 'spirited';
  }
  return curiosity >= diligence ? 'inquisitive' : 'steadfast';
}

export function derivePersonality(seed: number, override?: PersonalityOverride): ResidentPersonality {
  const base = deriveLegacyTraits(seed);
  const sociability = clamp(override?.sociability ?? base.sociability, 0, 100);
  const diligence = clamp(override?.diligence ?? base.diligence, 0, 100);
  const curiosity = clamp(override?.curiosity ?? base.curiosity, 0, 100);
  const warmth = clamp(override?.warmth ?? traitHash(seed, 53), 0, 100);
  const frankness = clamp(override?.frankness ?? traitHash(seed, 79), 0, 100);
  const traits = { sociability, diligence, curiosity, warmth, frankness };
  return {
    ...traits,
    temperament: override?.temperament ?? deriveTemperament(traits),
  };
}

/** Deterministic interpersonal chemistry in -30..30. */
export function personalityCompatibility(a: ResidentPersonality, b: ResidentPersonality): number {
  let score = 0;
  // Mutual warmth builds easy rapport; two blunt, guarded people grate on each other.
  if (a.warmth >= 55 && b.warmth >= 55) score += 12;
  else if (a.warmth <= 38 && b.warmth <= 38 && a.frankness >= 58 && b.frankness >= 58) score -= 20;

  // Very outgoing residents can overwhelm reserved ones.
  const socialGap = Math.abs(a.sociability - b.sociability);
  if (socialGap >= 45) score -= 12;
  else if (socialGap <= 20) score += 6;

  // Shared curiosity or shared diligence creates common ground.
  if (a.curiosity >= 60 && b.curiosity >= 60) score += 10;
  if (a.diligence >= 60 && b.diligence >= 60) score += 8;

  // High frankness paired with low warmth creates friction.
  if ((a.frankness >= 70 && b.warmth <= 35) || (b.frankness >= 70 && a.warmth <= 35)) score -= 10;

  return clamp(score, -30, 30);
}

export function classifyRelationship(
  rel?: Pick<SocialRelationship, 'familiarity' | 'trust' | 'affection'>,
): RelationshipStance {
  if (!rel) return 'stranger';
  if (rel.affection <= -25 || rel.trust <= -25) return 'rival';
  if (rel.affection <= -8 || rel.trust <= -8) return 'strained';
  if (rel.familiarity >= 40 && rel.affection >= 30 && rel.trust >= 15) return 'close_friend';
  if (rel.familiarity >= 20 && (rel.affection >= 12 || rel.trust >= 8)) return 'friend';
  if (rel.familiarity > 0 || rel.trust !== 0 || rel.affection !== 0) return 'acquaintance';
  return 'stranger';
}

export function recordSocialMemory(
  memories: readonly SocialMemory[],
  entry: SocialMemory,
  nowTick: number,
): { memories: SocialMemory[]; recorded: boolean } {
  const active = memories.filter((m) => m.expiresTick > nowTick);
  if (active.some((m) => m.key === entry.key)) {
    return { memories: active, recorded: false };
  }
  const boundedEntry: SocialMemory = {
    key: entry.key,
    cause: entry.cause,
    counterpart: entry.counterpart,
    valence: clamp(entry.valence, -50, 50),
    expiresTick: entry.expiresTick,
    ...(entry.kind !== undefined ? { kind: entry.kind } : {}),
    ...(entry.topic !== undefined ? { topic: entry.topic } : {}),
    ...(entry.actorKind !== undefined ? { actorKind: entry.actorKind } : {}),
  };
  return {
    memories: [...active.slice(-(MAX_SOCIAL_MEMORIES - 1)), boundedEntry],
    recorded: true,
  };
}

function relationshipSalience(rel: SocialRelationship): number {
  return (
    Math.abs(rel.affection) * 2 +
    Math.abs(rel.trust) * 2 +
    rel.familiarity +
    Math.abs(rel.obligation)
  );
}

export interface RelationshipUpdate {
  id: string;
  kind?: 'resident' | 'player';
  familiarityDelta?: number;
  trustDelta?: number;
  affectionDelta?: number;
  obligationDelta?: number;
  tick: number;
  outcome?: SocialInteractionOutcome;
}

export function updateRelationship(
  relationships: readonly SocialRelationship[],
  update: RelationshipUpdate,
): SocialRelationship[] {
  const existing = relationships.find((r) => r.id === update.id);
  const kind = update.kind ?? existing?.kind ?? (isPlayerCounterpart(update.id) ? 'player' : 'resident');
  const next: SocialRelationship = {
    id: update.id,
    familiarity: clamp((existing?.familiarity ?? 0) + (update.familiarityDelta ?? 0), 0, 100),
    trust: clamp((existing?.trust ?? 0) + (update.trustDelta ?? 0), -100, 100),
    affection: clamp((existing?.affection ?? 0) + (update.affectionDelta ?? 0), -100, 100),
    obligation: clamp((existing?.obligation ?? 0) + (update.obligationDelta ?? 0), -100, 100),
    kind,
    interactions: Math.min(10_000, (existing?.interactions ?? 0) + 1),
    lastTick: update.tick,
    ...(update.outcome !== undefined
      ? { lastOutcome: update.outcome }
      : existing?.lastOutcome !== undefined
        ? { lastOutcome: existing.lastOutcome }
        : {}),
  };
  next.stance = classifyRelationship(next);

  const others = relationships.filter((r) => r.id !== update.id);
  if (others.length < MAX_SOCIAL_RELATIONSHIPS) {
    return [...others, next];
  }
  // Evict the lowest-salience other tie (oldest lastTick, then ID on tie) to stay strictly bounded.
  const sorted = [...others].sort(
    (a, b) =>
      relationshipSalience(a) - relationshipSalience(b) ||
      (a.lastTick ?? 0) - (b.lastTick ?? 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const kept = new Set(sorted.slice(1).map((r) => r.id));
  return [...others.filter((r) => kept.has(r.id)), next];
}

export function experienceScore(memories: readonly SocialMemory[], nowTick: number): number {
  const active = memories.filter((m) => m.expiresTick > nowTick);
  if (!active.length) return 50;
  let weighted = 0;
  let weightTotal = 0;
  for (let i = 0; i < active.length; i++) {
    const weight = i === active.length - 1 ? 4 : 1;
    weighted += active[i]!.valence * weight;
    weightTotal += weight;
  }
  return clamp(50 + weighted / weightTotal, 0, 100);
}

export function relationshipWellbeingScore(relationships: readonly SocialRelationship[]): number {
  if (!relationships.length) return 50;
  let sum = 0;
  for (const rel of relationships) {
    sum += rel.affection * 0.6 + rel.trust * 0.4;
  }
  return clamp(50 + sum / relationships.length / 2, 0, 100);
}

export function evaluatePeerAffinity(
  actor: ResidentPersonality,
  relationships: readonly SocialRelationship[],
  memories: readonly SocialMemory[],
  peer: SocialPeerCandidate,
  nowTick: number,
): PeerEvaluation {
  if (peer.private || isPrivateActivity(peer.activity)) {
    return { eligible: false, reason: 'private', affinity: -100, stance: 'stranger', chemistry: 0, recentFriction: false };
  }
  if (peer.busy) {
    return { eligible: false, reason: 'busy', affinity: -100, stance: 'stranger', chemistry: 0, recentFriction: false };
  }
  const rel = relationships.find((r) => r.id === peer.id);
  const stance = classifyRelationship(rel);
  const chemistry = peer.personality ? personalityCompatibility(actor, peer.personality) : 0;

  let memoryShift = 0;
  let recentFriction = false;
  for (const m of memories) {
    if (m.expiresTick <= nowTick || m.counterpart !== peer.id) continue;
    if (m.valence < 0) {
      recentFriction = true;
      memoryShift += Math.max(-25, m.valence);
    } else if (m.valence >= 12) {
      memoryShift += Math.min(12, Math.floor(m.valence / 2));
    }
  }
  memoryShift = clamp(memoryShift, -35, 20);

  const tieAffinity = rel ? Math.round(rel.affection * 0.75 + rel.trust * 0.45 + rel.obligation * 0.15) : 0;
  const strangerPull = !rel ? Math.round((actor.sociability - 50) * 0.25 + (actor.warmth - 50) * 0.15) : 0;
  const stanceBonus =
    stance === 'close_friend'
      ? 22
      : stance === 'friend'
        ? 12
        : stance === 'rival'
          ? -30
          : stance === 'strained'
            ? -14
            : 0;

  const affinity = clamp(tieAffinity + chemistry + memoryShift + strangerPull + stanceBonus, -100, 100);
  return { eligible: true, affinity, stance, chemistry, recentFriction };
}

export function resolveResidentVisitEncounter(
  actor: ResidentPersonality,
  seed: number,
  tick: number,
  dayTicks: number,
  counterpartId: string,
  existing: SocialRelationship | undefined,
  memories: readonly SocialMemory[],
  peerPersonality?: ResidentPersonality,
  mood = 70,
): VisitEncounterResolution {
  const stance = classifyRelationship(existing);
  const chemistry = peerPersonality ? personalityCompatibility(actor, peerPersonality) : 0;
  const recentNegative = memories.some(
    (m) => m.expiresTick > tick && m.counterpart === counterpartId && m.valence < 0,
  );
  const day = Math.floor(tick / Math.max(1, dayTicks));
  const roll = socialHash(seed, 'visit', day, counterpartId) % 100;

  // Rivals usually clash unless a notably warm, diplomatic resident slowly cools tensions.
  if (stance === 'rival') {
    if (actor.warmth >= 72 && actor.frankness <= 50 && mood >= 55 && roll < 35) {
      return {
        outcome: 'reconcile',
        valence: 8,
        topic: 'cautious_truce',
        belongingRecovery: 160,
        delta: { familiarity: 6, trust: 4, affection: 6, obligation: 0 },
      };
    }
    return {
      outcome: 'friction',
      valence: -16,
      topic: 'sharp_words',
      belongingRecovery: 120,
      delta: { familiarity: 5, trust: -4, affection: -8, obligation: 0 },
    };
  }

  // Strained relationships either mend or tip toward rivalry based on warmth, mood and frankness.
  if (stance === 'strained') {
    if (actor.warmth >= 58 && mood >= 45 && chemistry >= -10) {
      return {
        outcome: 'reconcile',
        valence: 12,
        topic: 'mended_fences',
        belongingRecovery: 190,
        delta: { familiarity: 8, trust: 4, affection: 8, obligation: 0 },
      };
    }
    return {
      outcome: 'friction',
      valence: -14,
      topic: 'lingering_tension',
      belongingRecovery: 130,
      delta: { familiarity: 6, trust: -5, affection: -9, obligation: 0 },
    };
  }

  // Clashing personalities (when peer personality is known) can create organic friction.
  if (peerPersonality && (chemistry <= -14 || (chemistry <= -8 && (mood < 45 || recentNegative)))) {
    if (actor.frankness >= 60 || chemistry <= -18) {
      return {
        outcome: 'friction',
        valence: -12,
        topic: 'clashing_views',
        belongingRecovery: 140,
        delta: { familiarity: 8, trust: -6, affection: -10, obligation: 0 },
      };
    }
    return {
      outcome: 'awkward',
      valence: 2,
      topic: 'cool_exchange',
      belongingRecovery: 160,
      delta: { familiarity: 6, trust: -1, affection: -3, obligation: 0 },
    };
  }

  // Established friends or strong personality synergy yield warmer, deeper visits.
  if (stance === 'close_friend' || stance === 'friend' || (peerPersonality && chemistry >= 14)) {
    const warmthBoost = actor.warmth >= 65 ? 2 : 0;
    return {
      outcome: 'warm',
      valence: 16 + warmthBoost,
      topic: stance === 'close_friend' ? 'confided_plans' : 'warm_chat',
      belongingRecovery: stance === 'close_friend' ? 250 : 230,
      delta: {
        familiarity: 10,
        trust: 3 + (stance === 'close_friend' ? 1 : 0),
        affection: 7 + warmthBoost,
        obligation: 0,
      },
    };
  }

  // Standard first or casual meeting preserves exact baseline relationship growth (+10/+2/+5).
  return {
    outcome: 'friendly',
    valence: 10,
    topic: 'neighbourly_chat',
    belongingRecovery: 200,
    delta: { familiarity: 10, trust: 2, affection: 5, obligation: 0 },
  };
}

/**
 * Bounded integer-hundredth score adjustment for chooseOpportunity when a
 * personality profile is active. Never overrides urgent relief filters or
 * mandatory job commitments.
 */
export function personalityOfferAdjustment(
  personality: ResidentPersonality,
  activity: string,
  affinity = 0,
): number {
  const boundedAffinity = clamp(affinity, -100, 100);
  switch (activity) {
    case 'visit': {
      const traitPull = clamp(
        (personality.sociability - 50) * 8 + (personality.warmth - 50) * 4,
        -400,
        400,
      );
      return clamp(traitPull + boundedAffinity * 8, -900, 700);
    }
    case 'read':
      return clamp(
        (personality.curiosity - 50) * 10 + (50 - personality.sociability) * 4,
        -700,
        700,
      );
    case 'rest':
      return clamp(
        (50 - personality.sociability) * 6 + (50 - personality.frankness) * 2,
        -400,
        400,
      );
    case 'service':
      return clamp((personality.diligence - 50) * 8, -400, 400);
    case 'fish':
      return clamp(
        (personality.curiosity - 50) * 4 + (50 - personality.sociability) * 4,
        -400,
        400,
      );
    default:
      return 0;
  }
}

function publicMemoryLabel(memory: SocialMemory, peerName?: (id: string) => string | undefined): string | null {
  // Never leak private bodily or medical causes in social dialogue cues.
  if (isPrivateActivity(memory.cause) || memory.kind === 'intrusion') return null;
  if (memory.cause === 'Destination blocked' || memory.cause === 'Route blocked') {
    return 'Had a rough time getting around earlier.';
  }
  if (memory.cause === 'My neighbour left') {
    return 'Missed catching up with a neighbour earlier.';
  }
  if (memory.cause === 'Care unavailable') return null;

  const isPlayer = memory.actorKind === 'player' || isPlayerCounterpart(memory.counterpart);
  const resolved = !isPlayer && memory.counterpart ? peerName?.(memory.counterpart) : undefined;
  const label = resolved || 'a neighbour';

  if (memory.kind === 'player_favour') {
    if (memory.valence < 0) return 'I still remember how sharp things turned between us.';
    if (memory.topic === 'delivery') return 'That delivery you brought through made my day easier.';
    if (memory.topic === 'gift') return 'That thoughtful gift was kind of you.';
    if (memory.topic === 'help' || memory.topic === 'quest') return 'I have not forgotten your help earlier.';
    return 'Appreciate the fair dealing we had.';
  }
  if (memory.kind === 'player_dialogue') {
    if (memory.valence < 0) return 'Last time we spoke felt a bit brisk.';
    return 'Always glad to trade a few words when our paths cross.';
  }
  if (memory.kind === 'friction' || (memory.cause === 'visit' && memory.valence < 0)) {
    return `Words got a bit sharp with ${label} earlier.`;
  }
  if (memory.cause === 'visit') {
    if (memory.topic === 'mended_fences' || memory.topic === 'cautious_truce') {
      return `Managed to smooth things over with ${label} today.`;
    }
    if (memory.topic === 'confided_plans' || memory.topic === 'warm_chat') {
      return `Had a warm catch-up with ${label}.`;
    }
    return `Stopped to chat with ${label} earlier.`;
  }
  return null;
}

const TEMPERAMENT_GREETINGS: Record<PersonalityTemperament, Record<RelationshipStance, string>> = {
  gregarious: {
    close_friend: 'There you are! Come pull up a chair when you have a minute.',
    friend: 'Good to see your face around town!',
    acquaintance: 'Hello there! Always glad for a bit of company.',
    stranger: 'Well met! Lovely to see a new face in town.',
    strained: 'Oh—hello. Hope the day is treating you better than our last talk.',
    rival: 'Let us keep this civil and brief, shall we?',
  },
  steadfast: {
    close_friend: 'Good to see you, friend. Reliable as ever.',
    friend: 'Glad you stopped by. Everything is in order here.',
    acquaintance: 'Good day to you. What can I help with?',
    stranger: 'Welcome. Mind the work area and take your time.',
    strained: 'I have work to attend to. State your business plainly.',
    rival: 'I will do my duty, nothing more. Say what you need.',
  },
  inquisitive: {
    close_friend: 'Just the person I hoped to compare notes with!',
    friend: 'Ah, hello! Have you noticed anything interesting out there today?',
    acquaintance: 'Hello there. Curious what brings you this way.',
    stranger: 'Oh, hello! Have you travelled far to get here?',
    strained: 'Hmm. I was not expecting you back so soon.',
    rival: 'I doubt we see eye to eye, so let us not waste each other’s time.',
  },
  reserved: {
    close_friend: 'It is... genuinely good to see you.',
    friend: 'Hello. Nice to have a quiet word with someone I trust.',
    acquaintance: 'Hello. Quiet day, mostly.',
    stranger: 'Oh. Hello.',
    strained: QUIET_GREETINGS.withdrawn,
    rival: QUIET_GREETINGS.distant,
  },
  spirited: {
    close_friend: 'Ha! Now the day is finally looking up!',
    friend: 'Hey there! Ready to stir up some good news?',
    acquaintance: 'Afternoon! What is the word around the harbour?',
    stranger: 'New around here? You picked a lively time to visit.',
    strained: 'Speak your mind then—no sense dancing around it.',
    rival: 'If you came to pick another quarrel, save your breath.',
  },
};

export function buildDialogueCue(ctx: DialogueCueContext): ResidentDialogueCue {
  const { personality, mood, action, urgent, memories, relationships, counterpartId } = ctx;
  const nowTick = ctx.nowTick ?? 0;
  const rel = counterpartId ? relationships.find((r) => r.id === counterpartId) : undefined;
  const stance = classifyRelationship(rel);

  // 1. Privacy boundary takes precedence over everything else.
  if (isPrivateActivity(ctx.interruptedActivity) || isPrivateActivity(action)) {
    const curt = stance === 'rival' || personality.temperament === 'reserved' || personality.frankness >= 68;
    return {
      tone: curt ? 'curt' : 'guarded',
      stance,
      temperament: personality.temperament,
      greeting: curt ? QUIET_GREETINGS.curt : QUIET_GREETINGS.busy,
      remark: 'We can speak properly once I am free.',
      memoryCue: null,
      availability: 'busy',
    };
  }

  // 2. Urgent physical needs shape hurried, privacy-safe responses.
  const urgentPhysical = urgent.find((n) => !['belonging', 'enjoyment', 'purpose'].includes(n));
  if (urgentPhysical) {
    const privateUrgent = ['toilet', 'hygiene', 'health', 'safety'].includes(urgentPhysical);
    const remark = privateUrgent
      ? 'I need a moment to look after myself before I can talk.'
      : urgentPhysical === 'satiety'
        ? 'I need to grab something to eat first—my stomach is protesting.'
        : urgentPhysical === 'hydration'
          ? 'My throat is parched; let me get a drink first.'
          : urgentPhysical === 'energy'
            ? 'I can barely keep my eyes open—we can talk after I rest.'
            : urgentPhysical === 'warmth'
              ? 'I need to get somewhere warm first.'
              : 'I need a short breather before I can focus.';
    return {
      tone: 'hurried',
      stance,
      temperament: personality.temperament,
      greeting: stance === 'rival' ? QUIET_GREETINGS.brief : 'I only have a moment.',
      remark,
      memoryCue: null,
      availability: 'busy',
    };
  }

  // 3. Find the most relevant public memory: prefer a memory with this counterpart, else recent social memory.
  const activeMemories = memories.filter((m) =>
    m.expiresTick > nowTick &&
    (m.counterpart === counterpartId || (m.actorKind !== 'player' && !isPlayerCounterpart(m.counterpart))),
  );
  const directMemory = counterpartId
    ? [...activeMemories].reverse().find((m) => m.counterpart === counterpartId && publicMemoryLabel(m, ctx.peerName))
    : undefined;
  const socialMemory =
    directMemory ??
    [...activeMemories]
      .reverse()
      .find((m) => m.counterpart !== '' && publicMemoryLabel(m, ctx.peerName));
  const memoryCue = socialMemory ? publicMemoryLabel(socialMemory, ctx.peerName) : null;

  const greeting = TEMPERAMENT_GREETINGS[personality.temperament][stance];

  // 4. Contextual remark reflects job, shelter, mood, and personality.
  let remark: string;
  let availability: ResidentDialogueCue['availability'] = 'available';
  if (ctx.sheltering) {
    remark = 'Keeping out of the weather until it clears.';
    availability = 'resting';
  } else if (ctx.onDuty || action === 'service') {
    availability = 'on_duty';
    remark =
      personality.temperament === 'steadfast'
        ? 'I am on shift, so let us keep things moving.'
        : personality.temperament === 'gregarious'
          ? 'I am minding my post, though there is always time for a quick word.'
          : personality.temperament === 'reserved'
            ? 'I have duties to finish here.'
            : 'Busy with the shift, but go on.';
  } else if (action === 'rest' || action === 'read') {
    availability = 'resting';
    remark =
      action === 'read'
        ? personality.temperament === 'inquisitive'
          ? 'Just lost in a good chapter—always something new to pick up.'
          : 'Taking a quiet minute with a book.'
        : 'Taking a breather while I have the chance.';
  } else if (mood < 35) {
    remark =
      personality.temperament === 'spirited'
        ? 'Been a rough stretch, honestly, though I will shake it off.'
        : personality.temperament === 'reserved'
          ? 'It has been a tiring day.'
          : 'Things have felt a bit heavy today.';
  } else if (mood >= 72) {
    remark =
      personality.temperament === 'gregarious'
        ? 'Spirits are high around here today.'
        : personality.temperament === 'inquisitive'
          ? 'Everything seems to be falling neatly into place today.'
          : 'Things are going smoothly enough today.';
  } else {
    remark = 'Just taking the day as it comes.';
  }

  const tone: ResidentDialogueCue['tone'] =
    stance === 'rival'
      ? 'curt'
      : stance === 'strained' || personality.temperament === 'reserved' && stance === 'stranger'
        ? 'guarded'
        : stance === 'close_friend' || (stance === 'friend' && personality.warmth >= 50)
          ? 'warm'
          : stance === 'friend' || (personality.temperament === 'gregarious' && mood >= 45)
            ? 'friendly'
            : 'steady';

  return {
    tone,
    stance,
    temperament: personality.temperament,
    greeting,
    remark,
    memoryCue,
    availability,
  };
}
