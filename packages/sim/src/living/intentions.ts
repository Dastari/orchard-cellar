import {
  initialWellbeing,
  settleNeeds,
  type Circumstances,
  type Need,
  type Needs,
  type Wellbeing,
} from './needs.js';
import {
  isPrivateActivity,
  personalityOfferAdjustment,
  type ResidentPersonality,
} from './social.js';

export const routines = {
  meal: ['satiety', 350],
  drink: ['hydration', 400],
  sleep: ['energy', 0],
  fish: ['enjoyment', 150],
  read: ['enjoyment', 150],
  service: ['purpose', 100],
  visit: ['belonging', 200],
  wash: ['hygiene', 400],
  toilet: ['toilet', 800],
  shelter: ['warmth', 300],
  care: ['health', 200],
  retreat: ['safety', 400],
  rest: ['comfort', 200],
} as const;

export interface Opportunity {
  /** Stable, unique for this target and shift. Supply only during its calendar window. */
  id: string;
  activity: keyof typeof routines;
  durationTicks: number;
  blocked?: string;
  /** Normalized 0..100. Costs are in final score points. */
  commitment?: number;
  social?: number;
  wages?: number;
  fit?: number;
  novelty?: number;
  cost?: number;
  /** Optional counterpart identity for social offers. */
  counterpart?: string;
  /** Signed interpersonal pull (-100..100): positive for friends, negative for rivals. */
  affinity?: number;
  /** Explicit privacy boundary; private activities never yield to casual social visits. */
  privacy?: 'public' | 'private';
}

export interface Desire {
  horizon: 'wish' | 'project' | 'aspiration';
  target: string;
  urgency: number;
  expiresTick: number;
  blocked?: string;
}

export interface DecisionContext extends Circumstances {
  offers: readonly Opportunity[];
  desires?: readonly Desire[];
  day: number;
  /** Optional stable personality profile weighting discretionary choices. */
  personality?: ResidentPersonality;
}

export interface Resident extends Wellbeing {
  seed: number;
  tick: number;
  current: { offer: Opportunity; endTick: number } | null;
}

export function createResident(seed: number, levels?: Partial<Needs>): Resident {
  return { ...initialWellbeing(levels), seed, tick: 0, current: null };
}

function tieRank(seed: number, day: number, id: string) {
  let hash = 2166136261;
  for (const char of [seed, day, id].join('/')) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  return hash >>> 0;
}

/** Advance one authority tick. Offers describe availability at the new boundary.
 * A finished interval earns its effect once, before the next decision.
 * Each boundary is a safe interruption point in this offline model. */
export function stepResident(state: Resident, input: DecisionContext) {
  const tick = state.tick + 1;
  const active = state.current;
  const completed = active?.endTick === tick ? active.offer : null;
  const running = completed ? null : active;
  const recovery: Partial<Needs> = {};
  if (completed) {
    const [need, amount] = routines[completed.activity];
    recovery[need] = amount;
  }
  const activity = active?.offer.activity;
  const wellbeing = settleNeeds(state, input, activity === 'sleep', activity === 'service', recovery);
  const { winner, incumbent, hold, candidates, rejected } = chooseOpportunity(
    { ...wellbeing, seed: state.seed, tick },
    input,
    running?.offer,
  );
  const { urgent } = wellbeing;
  const current = !winner
    ? null
    : winner === incumbent
      ? running
      : { offer: winner.offer, endTick: tick + winner.offer.durationTicks };
  const resident: Resident = { ...wellbeing, tick, seed: state.seed, current };
  const reason = !winner ? 'wait' : hold ? 'continue' : urgent.length ? 'urgent' : 'highest score';
  return {
    resident,
    reason,
    completed: completed?.id ?? null,
    interrupted: running && current !== running ? running.offer.id : null,
    candidates,
    rejected,
  };
}

function compareId(a: { id: string }, b: { id: string }) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Score destinations without starting their attendance clocks. */
export function chooseOpportunity(
  state: Omit<Resident, 'current'>,
  input: DecisionContext,
  continuing?: Opportunity,
) {
  const { levels, urgent, tick } = state;
  const rejected: { id: string; reason: string }[] = [];
  const candidates = [];
  const ids = new Set<string>();
  if (input.offers.length > 8) throw new RangeError('Supply at most eight opportunities');
  const activeDuty =
    !urgent.length &&
    input.offers.some(
      (offer) => offer.activity === 'service' && !offer.blocked && (offer.commitment ?? 0) >= 80,
    );
  for (const offer of input.offers) {
    const { id, durationTicks } = offer;
    if (ids.has(id) || !Number.isSafeInteger(durationTicks) || durationTicks <= 0) {
      throw new RangeError('Expected unique IDs and positive integer durations');
    }
    if (offer.affinity !== undefined && !Number.isFinite(offer.affinity)) {
      throw new RangeError('Expected finite social affinity');
    }
    ids.add(id);
    const need: Need = routines[offer.activity][0];
    const continuingPrivate =
      !!continuing && (continuing.privacy === 'private' || isPrivateActivity(continuing.activity));
    const blocker =
      offer.blocked ||
      (input.raining && offer.activity === 'fish' && 'rain') ||
      (urgent.length && !urgent.includes(need) && 'urgent relief required') ||
      (activeDuty && offer.activity === 'visit' && 'on duty') ||
      (continuingPrivate && offer.activity === 'visit' && !urgent.includes('belonging') && 'privacy') ||
      (offer.activity === 'visit' &&
        !urgent.includes('belonging') &&
        (offer.affinity ?? 0) <= -45 &&
        'avoiding rival');
    if (blocker) {
      rejected.push({ id, reason: blocker });
      continue;
    }
    let goal = 0;
    for (const desire of input.desires ?? []) {
      if (desire.target === id && !desire.blocked && desire.expiresTick > tick) {
        goal = Math.max(goal, desire.urgency);
      }
    }
    const socialAdjustment = input.personality
      ? personalityOfferAdjustment(input.personality, offer.activity, offer.affinity ?? 0)
      : offer.affinity !== undefined
        ? Math.max(-100, Math.min(100, Math.round(offer.affinity))) * 15
        : 0;
    // Integer hundredths keep the switch margin exact.
    const points =
      3 * (1000 - levels[need]) +
      20 * (offer.commitment ?? 0) +
      15 * goal +
      10 * ((offer.social ?? 0) + (offer.wages ?? 0) + (offer.fit ?? 0)) +
      5 * (offer.novelty ?? 0) +
      socialAdjustment -
      100 * (offer.cost ?? 0);
    candidates.push({
      offer,
      need,
      goal,
      points,
      rank: tieRank(state.seed, input.day, id),
    });
  }
  candidates.sort((a, b) => b.points - a.points || a.rank - b.rank || compareId(a.offer, b.offer));
  rejected.sort(compareId);
  const incumbent = candidates.find(
    (c) => c.offer.id === continuing?.id && c.offer.activity === continuing.activity,
  );
  const best = candidates[0];
  const hold = incumbent && best && best.points < incumbent.points + 1200;
  const winner = hold ? incumbent : best;
  return { winner, incumbent, hold, candidates, rejected };
}
