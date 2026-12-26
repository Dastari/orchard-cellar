import {
  AUTHORITY_TICKS_PER_DAY as day,
  TILE_SIZE_FIXED as tile,
  positionCollides,
  type CollisionMap,
} from '@orchard/sim';
import {
  chooseOpportunity,
  routines,
  type Desire,
  type Opportunity,
  type Resident,
} from '../../sim/src/living/intentions.js';
import { settleNeeds, type Need } from '../../sim/src/living/needs.js';
import { HOME_SEAT } from '../../sim/src/living/room-homes.js';
import {
  MAX_SOCIAL_CANDIDATES,
  classifyRelationship,
  deriveLegacyTraits,
  derivePersonality,
  evaluatePeerAffinity,
  experienceScore,
  isPrivateActivity,
  recordSocialMemory,
  relationshipWellbeingScore,
  resolveResidentVisitEncounter,
  socialHash,
  updateRelationship,
  type PeerEvaluation,
  type RelationshipStance,
  type ResidentPersonality,
  type ResidentTraits,
  type SocialInteractionOutcome,
  type SocialMemory,
  type SocialRelationship,
} from '../../sim/src/living/social.js';
import { present, site, type Site } from './resident-route.js';

import type { ResidentClimate } from './resident-climate.js';

type Activity = Opportunity['activity'];
export type ResidentPurchase = {
  npcId: bigint;
  tick: number;
  activity: 'meal' | 'drink';
  urgent: boolean;
  destination: Site;
};
export type SocialPeer = Site & {
  id: bigint;
  personality?: ResidentPersonality;
  private?: boolean;
  busy?: boolean;
  activity?: string;
  name?: string;
};
export interface SocialEncounterEvent {
  npcId: bigint;
  counterpartId: string;
  tick: number;
  outcome: SocialInteractionOutcome;
  stance: RelationshipStance;
  topic: string;
  valence: number;
  recovery: number;
  destination: Site;
}
export interface EnterpriseResidentTarget {
  readonly spaceId: number;
  readonly workpoint: Site;
  readonly facing: string;
  readonly departTick: number;
  readonly startTick: number;
  readonly endTick: number;
}
export interface ResidentFerryCrossing {
  readonly outbound: { readonly from: Site; readonly to: Site };
  readonly inbound: { readonly from: Site; readonly to: Site };
}
export interface ResidentHooks {
  /** How far one walks in a tick, in fixed units; three pixels when nobody says. */
  stride?: number;
  /** Roster-approved substitute for a post in the same space. Supply while assigned. */
  cover?: { worker: bigint; forNpc: bigint };
  /** Somebody else moves them now: they lead a trespasser out of their house. Their own day waits. */
  taken?: (npcId: bigint) => boolean;
  raining?: boolean;
  hot?: boolean;
  cold?: boolean;
  sheltered?: boolean;
  climate?: (actor: Site) => ResidentClimate;
  /** Is somebody in the world who has played for less than this and has never spoken to them? */
  awaited?: (npcId: bigint, playedTicks: bigint) => boolean;
  /** Has a customer knocked or rung for them at night? */
  called?: (npcId: bigint) => boolean;
  /** Active off-duty player workshop shift target for this resident. */
  enterprise?: EnterpriseResidentTarget;
  /** Per-resident lookup for active player workshop shift targets. */
  enterpriseTarget?: (npcId: bigint) => EnterpriseResidentTarget | undefined;
  /** Cross-island ferry network used for off-duty enterprise commutes and return paths. */
  ferry?: ResidentFerryCrossing | null;
  ferryBusy?: (from: Site, to: Site) => boolean;
  /** Commit purchase or inventory debit in this reducer. A refusal never restores a need. */
  canBuy?: (npcId: bigint, activity: 'meal' | 'drink', urgent: boolean) => boolean;
  consume?: (
    request: ResidentPurchase,
  ) => { consumed: true; receipt: string } | { consumed: false; reason: string };
  canCare?: (npcId: bigint) => boolean;
  /** Confirm care was actually provided at the bedside. */
  care?: (npcId: bigint, tick: number, destination: Site) => boolean;
  /** Changes in actual coverage, including interruptions and resumption. */
  staffing?: (event: { npcId: bigint; role: string; tick: number; attending: boolean; post: Site }) => void;
  /** Public place open to this off-duty visitor. */
  meetingSpace?: number;
  /** A reserved approach to a seat or a standing place in the public room. */
  meetingPlace?: import('./inn-company.js').Place;
  /** A stationary, available conversation partner. Rechecked throughout the visit. */
  companion?: (npcId: bigint) => SocialPeer | undefined;
  /** Optional bounded local candidate set (at most 4 evaluated, no global scans). */
  companions?: (npcId: bigint) => readonly SocialPeer[];
  /** Optional O(1) lookup for a peer's stable personality during encounter resolution. */
  peerPersonality?: (npcId: bigint) => ResidentPersonality | undefined;
  /** Optional notification when a resident-to-resident encounter finishes. */
  onSocialEncounter?: (event: SocialEncounterEvent) => void;
  /** Optional resident currently dispatched on a freight/farm delivery so inn relief does not preempt them. */
  delivering?: bigint;
}

type Goal = Desire & {
  source: string;
  status: 'active' | 'fulfilled' | 'expired';
  renew: number;
  progress: number;
  required: number;
};
type Trip = { offer: Opportunity; destination: Site; counterpart: string };
export interface Autonomy {
  traits: ResidentTraits;
  personality?: ResidentPersonality;
  desires: Goal[];
  memories: SocialMemory[];
  relationships: SocialRelationship[];
  retry: Partial<Record<Activity, number>>;
  approach?: Partial<Record<Activity, number>>;
  trip?: Trip;
  decision?: string;
  reconsider?: number;
  thought: string;
  reason: string;
  attending: boolean;
  queue?: { resource: string; since: number };
  station?: { role: string; post: Site };
}

export function createAutonomy(seed: number): Autonomy {
  return {
    traits: deriveLegacyTraits(seed),
    desires: [],
    memories: [],
    relationships: [],
    retry: {},
    thought: '',
    reason: '',
    attending: false,
  };
}

/** Stable personality profile derived lazily for both new and legacy routine saves. */
export function residentPersonality(
  seed: number,
  autonomy?: Pick<Autonomy, 'traits' | 'personality'>,
): ResidentPersonality {
  if (autonomy?.personality) return derivePersonality(seed, autonomy.personality);
  return derivePersonality(seed, autonomy?.traits);
}

function projectGoalForPersonality(profile: ResidentPersonality, hasFriend: boolean) {
  switch (profile.temperament) {
    case 'gregarious':
      return {
        target: 'visit' as const,
        source: hasFriend ? 'catch up with a friend' : 'make friends',
        urgency: 40,
        required: 3,
      };
    case 'inquisitive':
      return {
        target: 'read' as const,
        source: 'study something new',
        urgency: 38,
        required: 2,
      };
    case 'reserved':
      return {
        target: 'rest' as const,
        source: 'keep a quiet spell',
        urgency: 32,
        required: 2,
      };
    case 'steadfast':
      return {
        target: 'service' as const,
        source: 'keep things running smoothly',
        urgency: 35,
        required: 3,
      };
    case 'spirited':
      return hasFriend
        ? {
            target: 'visit' as const,
            source: 'trade stories with a friend',
            urgency: 36,
            required: 2,
          }
        : {
            target: 'read' as const,
            source: 'find a lively tale',
            urgency: 34,
            required: 2,
          };
  }
}

function refreshGoals(a: Autonomy, p: Resident) {
  const profile = residentPersonality(p.seed, a);
  const hasFriend = a.relationships.some((r) => {
    const stance = classifyRelationship(r);
    return stance === 'friend' || stance === 'close_friend';
  });
  const project = projectGoalForPersonality(profile, hasFriend);
  const goals = [
    ['wish', p.levels.hygiene < 700 ? 'wash' : 'rest', 'feel comfortable', day / 2, 1, 50],
    ['project', project.target, project.source, 4 * day, project.required, project.urgency],
    ['aspiration', 'service', 'master my trade', 90 * day, 100, profile.diligence >= 60 ? 35 : 25],
  ] as const;
  for (const [horizon, target, source, lifetime, required, urgency] of goals) {
    const old = a.desires.find((g) => g.horizon === horizon);
    if (old && old.status === 'active' && old.expiresTick <= p.tick) {
      old.status = 'expired';
      old.renew = p.tick + day / 4;
    }
    if (old && (old.status === 'active' || old.renew > p.tick)) continue;
    a.desires = a.desires.filter((g) => g !== old);
    a.desires.push({
      horizon,
      target,
      source,
      urgency,
      expiresTick: p.tick + lifetime,
      status: 'active',
      renew: 0,
      progress: 0,
      required,
    });
  }
}

function remember(a: Autonomy, tick: number, cause: string, counterpart: string, valence: number) {
  const key = [cause, counterpart, Math.floor(tick / day)].join('/');
  const recorded = recordSocialMemory(
    a.memories,
    {
      key,
      cause,
      counterpart,
      valence,
      expiresTick: tick + 3 * day,
      kind: 'routine',
    },
    tick,
  );
  a.memories = recorded.memories;
}

export function failed(a: Autonomy, p: Resident, activity: Activity, reason: string) {
  // A neighbour can finish a short break while a visitor is in transit.
  // Try another local partner soon, but give blocked routes time to clear.
  const wait = activity === 'visit' && reason === 'My neighbour left' ? 60
    : activity === 'drink' || activity === 'meal' || activity === 'visit' ? 1500 : 300;
  a.retry[activity] = p.tick + wait;
  for (const g of a.desires) if (g.target === activity && g.status === 'active') g.blocked = reason;
  remember(a, p.tick, reason, '', -20);
  a.reason = reason;
  a.thought = 'I need another plan. ' + reason;
  delete a.trip;
  p.current = null;
}

function encounterPostThought(outcome: SocialInteractionOutcome): { thought: string; reason: string } {
  switch (outcome) {
    case 'warm':
      return {
        thought: 'That was a genuinely warm catch-up.',
        reason: 'Good company lifts the whole day.',
      };
    case 'reconcile':
      return {
        thought: 'I am glad we managed to smooth things over.',
        reason: 'Clearing the air felt overdue.',
      };
    case 'friction':
      return {
        thought: 'That conversation turned sharp quickly.',
        reason: 'We clearly do not see eye to eye right now.',
      };
    case 'awkward':
      return {
        thought: 'That felt a little stiff between us.',
        reason: 'Maybe another day will go more smoothly.',
      };
    default:
      return {
        thought: 'Nice to trade a few neighbourly words.',
        reason: 'A quick visit keeps spirits steady.',
      };
  }
}

export function settleAttendance(
  p: Resident,
  a: Autonomy,
  npcId: bigint,
  tick: number,
  hooks: ResidentHooks,
  outside: boolean,
  behindCounter = false,
) {
  const now = p.tick + 1;
  a.memories = a.memories.filter((m) => m.expiresTick > now);
  const action = p.current?.offer.activity;
  const recovery: Partial<Record<Need, number>> = {};
  if (action && p.current?.endTick === now && a.trip) {
    const { counterpart, destination } = a.trip;
    if (action === 'care' && !hooks.care?.(npcId, tick, destination))
      failed(a, p, action, 'Care unavailable');
    if (action === 'meal' || action === 'drink') {
      const result = hooks.consume?.({
        npcId,
        tick,
        activity: action,
        urgent: p.urgent.includes(routines[action][0]),
        destination,
      });
      if (!result?.consumed || !result.receipt)
        failed(a, p, action, result && !result.consumed ? result.reason : 'No supplies confirmed');
    }
    if (p.current) {
      const [need, amount] = routines[action];
      if (action === 'visit' && counterpart) {
        const profile = residentPersonality(p.seed, a);
        const existing = a.relationships.find((r) => r.id === counterpart);
        let peerProfile: ResidentPersonality | undefined;
        if (hooks.peerPersonality && /^\d+$/.test(counterpart)) {
          peerProfile = hooks.peerPersonality(BigInt(counterpart));
        }
        const resolution = resolveResidentVisitEncounter(
          profile,
          p.seed,
          now,
          day,
          counterpart,
          existing,
          a.memories,
          peerProfile,
          p.mood,
        );
        recovery[need] = resolution.belongingRecovery;
        const key = ['visit', counterpart, Math.floor(now / day)].join('/');
        const memoryResult = recordSocialMemory(
          a.memories,
          {
            key,
            cause: 'visit',
            counterpart,
            valence: resolution.valence,
            expiresTick: now + 3 * day,
            kind: resolution.outcome === 'friction' ? 'friction' : 'resident_visit',
            topic: resolution.topic,
            actorKind: 'resident',
          },
          now,
        );
        a.memories = memoryResult.memories;
        if (memoryResult.recorded) {
          a.relationships = updateRelationship(a.relationships, {
            id: counterpart,
            kind: 'resident',
            familiarityDelta: resolution.delta.familiarity,
            trustDelta: resolution.delta.trust,
            affectionDelta: resolution.delta.affection,
            obligationDelta: resolution.delta.obligation,
            tick: now,
            outcome: resolution.outcome,
          });
        }
        const updatedTie = a.relationships.find((r) => r.id === counterpart);
        const stance = classifyRelationship(updatedTie);
        const reflection = encounterPostThought(resolution.outcome);
        a.thought = reflection.thought;
        a.reason = reflection.reason;
        hooks.onSocialEncounter?.({
          npcId,
          counterpartId: counterpart,
          tick: now,
          outcome: resolution.outcome,
          stance,
          topic: resolution.topic,
          valence: resolution.valence,
          recovery: resolution.belongingRecovery,
          destination,
        });
      } else {
        recovery[need] = amount;
        remember(a, now, action, counterpart, 10);
      }
      for (const g of a.desires) {
        if (
          g.status === 'active' &&
          g.expiresTick > now &&
          g.target === action &&
          ++g.progress >= g.required
        ) {
          g.status = 'fulfilled';
          g.renew = now + day / 2;
        }
      }
      if (action !== 'service') a.retry[action] = now + 300;
      delete a.trip;
      p.current = null;
    }
  }
  // Sustained deprivation costs 30 health per game hour per unmet need.
  // Only uninterrupted, attended sleep can provide slow natural recovery.
  const health = healthChange(p, action === 'sleep');
  const wellbeing = settleNeeds(
    p,
    {
      events: { health },
      raining: outside && !!hooks.raining,
      hot: outside && !!hooks.hot,
      cold: outside && !!hooks.cold,
      ...(hooks.sheltered === undefined ? {} : { sheltered: hooks.sheltered }),
      ...(behindCounter ? { behindCounter: true } : {}),
      experiences: experienceScore(a.memories, now),
      relationships: relationshipWellbeingScore(a.relationships),
      goals: 50 + a.desires.filter((g) => g.status === 'fulfilled').length * 15,
    },
    action === 'sleep',
    action === 'service',
    recovery,
  );
  Object.assign(p, wellbeing, { tick: now });
}

const SLEEP_DEPRIVATION_STEP = Math.round(day / (24 * 30));

function healthChange(p: Resident, sleeping: boolean) {
  const { satiety, hydration, warmth, hygiene, health } = p.levels;
  const distress = [satiety, hydration, warmth, hygiene].filter((level) => level < 150).length;
  if (distress) {
    // Sustained deprivation costs 30 health per real hour while awake, and 30 health per calendar hour
    // while locked in an 8-calendar-hour night of sleep (so a single unmet need overnight never drains 800->0).
    const step = sleeping ? SLEEP_DEPRIVATION_STEP : 25;
    return (p.tick + 1) % step === 0 ? -distress : 0;
  }
  if ((p.tick + 1) % 25 !== 0) return 0;
  return sleeping && health < 800 ? 1 : 0;
}

type Furniture = { kind: string; tileX: number; tileY: number };
// All approaches to a fixture compete for one place, including across activities.
const fixtures = new WeakMap<Site, string>();
export function fixtureAt(point: Site) {
  return fixtures.get(point);
}

// Furniture says what one can do at it by the end of its name: HOME_SEAT, and these.
const WASH = /_(washstand|wash_stand|bath|bathtub)$/;
const READ = /_(bookshelf|bookcase|bookcase_narrow|writing_table|writing_desk|letter_table)$/;

export function activitySites(furniture: readonly Furniture[], bed: Site) {
  const near = (pattern: RegExp) =>
    furniture
      .filter((f) => pattern.test(f.kind))
      .flatMap((f) =>
        [
          [0, 1],
          [1, 0],
          [-1, 0],
          [0, -1],
        ].map(([x, y]) => {
          const point = site(bed.spaceId, f.tileX + x!, f.tileY + y!);
          fixtures.set(point, [bed.spaceId, f.tileX, f.tileY].join('/'));
          return point;
        }),
      );
  // Who has a table eats at it; the cupboard is for a room without one.
  const tables = near(/_(dining_table|writing_table)$/);
  const table = tables.length ? tables : near(/_cupboard$/);
  const seat = near(HOME_SEAT);
  const wash = near(WASH);
  return {
    meal: table,
    drink: table,
    // Use the private bedside basin when a room has no separate washstand.
    wash: wash.length ? wash : [bed],
    toilet: wash.length ? wash : [bed],
    rest: seat,
    read: near(READ),
    care: [bed],
    shelter: [bed],
    retreat: [bed],
    sleep: [bed],
  };
}

type Mode = 'night' | 'duty' | 'pause' | 'home';
function careAvailable(p: Resident, hooks: ResidentHooks, id: bigint, a?: Autonomy) {
  return !!hooks.care && (a?.retry.care ?? 0) <= p.tick && (hooks.canCare?.(id) ?? true);
}

export function needsRelief(p: Resident, hooks: ResidentHooks, id: bigint, a?: Autonomy) {
  // Keep unsatisfied needs urgent, but don't vacate the only paid post for
  // a purchase which cannot be made. Re-evaluate on each planning pass.
  return p.urgent.some((n) => {
    if (n === 'health') return careAvailable(p, hooks, id, a);
    // A missing companion or book must not close a station indefinitely.
    // Visits wait until a break or the end of the shift.
    if (n === 'purpose' || n === 'belonging' || n === 'enjoyment') return false;
    if (n !== 'satiety' && n !== 'hydration') return true;
    return !!hooks.consume && (hooks.canBuy?.(id, n === 'satiety' ? 'meal' : 'drink', true) ?? true);
  });
}

function adjacentSpots(peer: Site): Site[] {
  return [
    [0, 1],
    [1, 0],
    [-1, 0],
    [0, -1],
  ].map(([dx, dy]) => ({
    spaceId: peer.spaceId,
    x: peer.x + dx! * tile,
    y: peer.y + dy! * tile,
  }));
}

function collectPeers(
  npc: Site & { id: bigint },
  post: Site,
  homeSpaceId: number | undefined,
  hooks: ResidentHooks,
): SocialPeer[] {
  const list: SocialPeer[] = [];
  const seen = new Set<bigint>();
  const add = (peer: SocialPeer | undefined) => {
    if (!peer || peer.id === npc.id || seen.has(peer.id)) return;
    if (hooks.meetingSpace !== undefined ? peer.spaceId !== hooks.meetingSpace
      : peer.spaceId !== post.spaceId && peer.spaceId !== homeSpaceId) return;
    seen.add(peer.id);
    list.push(peer);
  };
  if (hooks.companions) {
    const candidates = hooks.companions(npc.id);
    for (let i = 0; i < candidates.length && list.length < MAX_SOCIAL_CANDIDATES; i++) {
      add(candidates[i]);
    }
  }
  if (list.length < MAX_SOCIAL_CANDIDATES && hooks.companion) {
    add(hooks.companion(npc.id));
  }
  return list;
}

function selectSocialPartner(
  p: Resident,
  a: Autonomy,
  profile: ResidentPersonality,
  peers: readonly SocialPeer[],
  hooks: ResidentHooks,
  collision: (space: number) => CollisionMap | null,
): { partner: SocialPeer; evaluation: PeerEvaluation; points: Site[] } | undefined {
  if (!peers.length) return undefined;
  const currentDay = Math.floor(p.tick / day);
  const scored: { peer: SocialPeer; evaluation: PeerEvaluation; rank: number }[] = [];
  for (const peer of peers) {
    const peerPersonality = peer.personality ?? hooks.peerPersonality?.(peer.id);
    const evaluation = evaluatePeerAffinity(
      profile,
      a.relationships,
      a.memories,
      {
        id: String(peer.id),
        kind: 'resident',
        ...(peerPersonality ? { personality: peerPersonality } : {}),
        ...(peer.private !== undefined ? { private: peer.private } : {}),
        ...(peer.busy !== undefined ? { busy: peer.busy } : {}),
        ...(peer.activity !== undefined ? { activity: peer.activity } : {}),
      },
      p.tick,
    );
    if (!evaluation.eligible) continue;
    scored.push({
      peer,
      evaluation,
      rank: socialHash(p.seed, 'partner', currentDay, peer.id.toString()),
    });
  }
  if (!scored.length) return undefined;
  scored.sort(
    (x, y) =>
      y.evaluation.affinity - x.evaluation.affinity ||
      x.rank - y.rank ||
      (x.peer.id < y.peer.id ? -1 : x.peer.id > y.peer.id ? 1 : 0),
  );
  // Prefer the highest-affinity peer who has a reachable adjacent tile; fall back to top peer
  // so legacy obstruction reporting still triggers when all peers are unreachable.
  for (const candidate of scored) {
    const spots = adjacentSpots(candidate.peer);
    const map = collision(candidate.peer.spaceId);
    if (map && spots.some((point) => !positionCollides(point, map))) {
      return { partner: candidate.peer, evaluation: candidate.evaluation, points: spots };
    }
  }
  const fallback = scored[0]!;
  return {
    partner: fallback.peer,
    evaluation: fallback.evaluation,
    points: adjacentSpots(fallback.peer),
  };
}

export function chooseTrip(
  p: Resident,
  a: Autonomy,
  mode: Mode,
  post: Site,
  sites: ReturnType<typeof activitySites>,
  npc: Site & { id: bigint },
  hooks: ResidentHooks,
  collision: (space: number) => CollisionMap | null,
) {
  refreshGoals(a, p);
  for (const g of a.desires) if ((a.retry[g.target as Activity] ?? 0) <= p.tick) delete g.blocked;
  const profile = residentPersonality(p.seed, a);
  const peers =
    mode === 'night' || mode === 'duty'
      ? []
      : collectPeers(npc, post, sites.sleep[0]?.spaceId, hooks);
  const chosenPeer = selectSocialPartner(p, a, profile, peers, hooks, collision);
  const partner = chosenPeer?.partner;
  const partnerEval = chosenPeer?.evaluation;
  const place = hooks.meetingPlace;
  const visit = chosenPeer && place
    ? [{ x: place.x, y: place.y, spaceId: place.spaceId }]
    : chosenPeer?.points ?? [];
  const destinations: Partial<Record<Activity, Site[]>> = {
    ...sites,
    service: [post],
    visit,
  };
  const needed = (id: Activity) => p.urgent.includes(routines[id][0]);
  const available = (id: Activity) =>
    (a.retry[id] ?? 0) <= p.tick &&
    destinations[id]?.length &&
    (id !== 'care' || careAvailable(p, hooks, npc.id, a)) &&
    ((id !== 'meal' && id !== 'drink') || (hooks.canBuy?.(npc.id, id, needed(id)) ?? true));
  const exposed = hooks.raining || hooks.cold;
  const mustSleep = mode === 'night' || p.urgent.includes('energy');
  const choices: Activity[] = mustSleep
    ? ['sleep']
    : ['meal', 'drink', 'toilet', 'wash', 'visit', 'rest', 'read', 'shelter', 'retreat', 'care'];
  if (!mustSleep && mode === 'duty' && !needsRelief(p, hooks, npc.id, a)) choices.unshift('service');
  // A remote post can be several game hours from a dining place. Allow
  // the walk back before the urgent threshold, with the same purchase gate.
  const commute = (id: Activity) =>
    mode === 'duty' &&
    !!hooks.canBuy &&
    sites.sleep[0]?.spaceId !== post.spaceId &&
    (id === 'meal' || id === 'drink') &&
    p.levels[routines[id][0]] < 320;
  const urgent = choices.filter((id) => needed(id) && available(id));
  // Attend to physical needs before optional visits and reading, including
  // when an unmet social need has no reachable destination for several days.
  const seekingCompany = hooks.meetingSpace !== undefined && p.urgent.includes('belonging');
  const essentials = choices.filter(
    (id) =>
      (commute(id) ||
        (needed(id) && !['visit', 'read'].includes(id)) ||
        (mode !== 'duty' && !seekingCompany &&
          ['meal', 'drink', 'wash', 'toilet'].includes(id) &&
          p.levels[routines[id][0]] < 550)) &&
      available(id),
  );
  // Wait at the meeting place for company. Only a completed visit
  // restores belonging, and urgent physical needs still come first.
  if (seekingCompany && !essentials.length && !mustSleep && !available('visit')) return;
  const offers: Opportunity[] = [];
  for (const id of essentials.length ? essentials : urgent.length ? urgent : choices) {
    if (!available(id)) continue;
    const level = p.levels[routines[id][0]];
    if (!mustSleep && !needed(id) && !commute(id) && id !== 'service') {
      if (mode === 'duty' && !(exposed && post.spaceId === 0 && id === 'shelter' && level < 500)) continue;
      if (level >= (id === 'rest' && mode === 'pause' ? 1001 : id === 'visit' ? 900 : 700)) continue;
    }
    const affinity = id === 'visit' && partnerEval ? partnerEval.affinity : undefined;
    offers.push({
      id,
      activity: id,
      durationTicks: id === 'sleep' ? day : id === 'service' ? 120 : 60,
      commitment: id === 'service' ? 100 : id === 'shelter' && exposed ? 100 : 0,
      fit:
        id === 'service'
          ? profile.diligence
          : id === 'visit'
            ? profile.sociability
            : id === 'read'
              ? profile.curiosity
              : 0,
      social:
        id === 'visit'
          ? Math.max(0, Math.min(100, Math.round(p.happiness / 2 + Math.max(0, affinity ?? 0))))
          : 0,
      ...(id === 'visit' && partner ? { counterpart: String(partner.id) } : {}),
      ...(affinity !== undefined ? { affinity } : {}),
      ...(isPrivateActivity(id) ? { privacy: 'private' as const } : {}),
      cost:
        id === 'service' && exposed && post.spaceId === 0 && p.levels.warmth < 500
          ? 20
          : id === 'visit' && exposed && partner?.spaceId === 0
            ? 20
            : 0,
      novelty: id === 'rest' ? 100 - p.mood : id === 'read' ? Math.round(profile.curiosity / 2) : 0,
    });
  }
  offers.sort((x, y) => p.levels[routines[x.activity][0]] - p.levels[routines[y.activity][0]]);
  const { winner, reason, avoidedRival } = select(
    p,
    a,
    profile,
    offers.slice(0, 8),
    offers.some((o) => needed(o.activity)),
    partnerEval,
  );
  if (!winner) {
    if (p.urgent.length)
      a.thought =
        'I still need ' +
        p.urgent[0] +
        '. ' +
        (a.memories.at(-1)?.valence === -20 ? a.memories.at(-1)?.cause : 'I am waiting for help.');
    else if (avoidedRival) {
      a.reason = 'I would rather avoid an awkward run-in right now.';
      a.thought = 'I would rather keep to myself for a while.';
    } else if (mode === 'home') a.thought = 'I am heading home.';
    return;
  }
  const offer = winner.offer;
  const points = destinations[offer.activity]!;
  const map = collision(points[0]!.spaceId);
  const here = offer.activity === 'visit' ? points.findIndex(point => present(point, npc)) : -1;
  // Spread arrivals around a listener instead of all taking the same side.
  const side = offer.activity === 'visit' && hooks.meetingSpace !== undefined ? Number(npc.id % 4n) : 0;
  const start = here >= 0 ? here : (side + (a.approach?.[offer.activity] ?? 0)) % points.length;
  const destination =
    map && [...points.slice(start), ...points.slice(0, start)].find((point) => !positionCollides(point, map));
  if (!destination) {
    failed(a, p, offer.activity, 'Cannot reach ' + offer.activity);
    return;
  }
  a.reason =
    offer.activity === 'shelter' && exposed
      ? hooks.raining
        ? 'I need to get out of the rain.'
        : 'I need somewhere warm.'
      : avoidedRival && (offer.activity === 'read' || offer.activity === 'rest')
        ? 'I would rather keep my distance from trouble right now.'
        : reason;
  const phrase =
    offer.activity === 'visit' && partnerEval
      ? visitPhrase(partnerEval.stance, partner?.name)
      : phrases[offer.activity];
  a.thought = 'I want to ' + phrase + '. ' + a.reason;
  return {
    offer,
    destination,
    counterpart: offer.activity === 'visit' ? String(partner!.id) : '',
  };
}

function visitPhrase(stance: RelationshipStance, peerName?: string) {
  const who = peerName ? peerName : stance === 'close_friend' ? 'a close friend' : stance === 'friend' ? 'a friend' : 'a neighbour';
  if (stance === 'close_friend' || stance === 'friend') return 'catch up with ' + who;
  if (stance === 'strained') return 'clear the air with ' + who;
  if (stance === 'rival') return 'speak briefly with ' + who;
  return 'catch up with ' + who;
}

function select(
  p: Resident,
  a: Autonomy,
  profile: ResidentPersonality,
  offers: Opportunity[],
  urgent: boolean,
  partnerEval?: PeerEvaluation,
) {
  // Unavailable goods stay urgent and depress mood. Don't starve every other action while awaiting restock.
  const { winner, rejected } = chooseOpportunity(
    urgent ? p : { ...p, urgent: [] },
    {
      offers,
      day: Math.floor(p.tick / day),
      desires: a.desires.filter((g) => g.status === 'active'),
      personality: profile,
    },
    a.trip?.offer,
  );
  const avoidedRival = rejected.some((r) => r.id === 'visit' && r.reason === 'avoiding rival');
  let reason: string;
  if (urgent) {
    reason = 'I urgently need ' + winner?.need + '.';
  } else if (winner?.offer.activity === 'visit' && partnerEval) {
    if (partnerEval.stance === 'close_friend' || partnerEval.stance === 'friend') {
      reason = 'Good company makes the break worthwhile.';
    } else if (partnerEval.stance === 'strained') {
      reason = 'Maybe we can mend fences today.';
    } else if (winner.goal) {
      reason = 'This helps me ' + a.desires.find((g) => g.target === winner.offer.id)?.source + '.';
    } else {
      reason = 'I have time for a neighbourly chat.';
    }
  } else if (winner?.goal) {
    reason = 'This helps me ' + a.desires.find((g) => g.target === winner.offer.id)?.source + '.';
  } else if (winner?.offer.activity === 'service') {
    reason = 'My shift is on.';
  } else {
    reason = 'I have time for a break.';
  }
  return { winner, reason, avoidedRival };
}

const phrases: Record<Activity, string> = {
  meal: 'eat',
  drink: 'get a drink',
  wash: 'wash up',
  toilet: 'have some privacy',
  visit: 'catch up with a neighbour',
  rest: 'sit down',
  read: 'read',
  sleep: 'sleep',
  service: 'work',
  shelter: 'get warm',
  retreat: 'get somewhere safe',
  care: 'take a restorative at my bed',
  fish: 'fish',
};
