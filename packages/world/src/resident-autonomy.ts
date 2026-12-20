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
import { site, type Site } from './resident-route.js';

import type { ResidentClimate } from './resident-climate.js';

type Activity = Opportunity['activity'];
export type ResidentPurchase = {
  npcId: bigint;
  tick: number;
  activity: 'meal' | 'drink';
  destination: Site;
};
export interface ResidentHooks {
  /** Roster-approved substitute for a post in the same space. Supply while assigned. */
  cover?: { worker: bigint; forNpc: bigint };
  raining?: boolean;
  hot?: boolean;
  cold?: boolean;
  sheltered?: boolean;
  climate?: (actor: Site) => ResidentClimate;
  /** Commit purchase or inventory debit in this reducer. A refusal never restores a need. */
  canBuy?: (npcId: bigint, activity: 'meal' | 'drink') => boolean;
  consume?: (
    request: ResidentPurchase,
  ) => { consumed: true; receipt: string } | { consumed: false; reason: string };
  canCare?: (npcId: bigint) => boolean;
  /** Confirm care was actually provided at the bedside. */
  care?: (npcId: bigint, tick: number, destination: Site) => boolean;
  /** Changes in actual coverage, including interruptions and resumption. */
  staffing?: (event: { npcId: bigint; role: string; tick: number; attending: boolean; post: Site }) => void;
  /** A stationary, available conversation partner. Rechecked throughout the visit. */
  companion?: (npcId: bigint) => (Site & { id: bigint }) | undefined;
}

type Memory = {
  cause: string;
  counterpart: string;
  valence: number;
  expiresTick: number;
  key: string;
};
type Relationship = {
  id: string;
  familiarity: number;
  trust: number;
  affection: number;
  obligation: number;
};
type Goal = Desire & {
  source: string;
  status: 'active' | 'fulfilled' | 'expired';
  renew: number;
  progress: number;
  required: number;
};
type Trip = { offer: Opportunity; destination: Site; counterpart: string };
export interface Autonomy {
  traits: { sociability: number; diligence: number; curiosity: number };
  desires: Goal[];
  memories: Memory[];
  relationships: Relationship[];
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
  const trait = (salt: number) => (Math.imul(seed ^ salt, 2654435761) >>> 0) % 101;
  return {
    traits: {
      sociability: trait(7),
      diligence: trait(17),
      curiosity: trait(37),
    },
    desires: [],
    memories: [],
    relationships: [],
    retry: {},
    thought: '',
    reason: '',
    attending: false,
  };
}

function refreshGoals(a: Autonomy, p: Resident) {
  const goals = [
    ['wish', p.levels.hygiene < 700 ? 'wash' : 'rest', 'feel comfortable', day / 2, 1],
    ['project', 'visit', 'make friends', 4 * day, 3],
    ['aspiration', 'service', 'master my trade', 90 * day, 100],
  ] as const;
  for (const [horizon, target, source, lifetime, required] of goals) {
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
      urgency: horizon === 'wish' ? 50 : 25,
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
  if (a.memories.some((m) => m.key === key)) return;
  a.memories = [...a.memories.slice(-15), { key, cause, counterpart, valence, expiresTick: tick + 3 * day }];
  if (!counterpart || cause !== 'visit') return;
  const tie = a.relationships.find((r) => r.id === counterpart) ?? {
    id: counterpart,
    familiarity: 0,
    trust: 0,
    affection: 0,
    obligation: 0,
  };
  tie.familiarity = Math.min(100, tie.familiarity + 10);
  tie.trust = Math.min(100, tie.trust + 2);
  tie.affection = Math.min(100, tie.affection + 5);
  a.relationships = [...a.relationships.filter((r) => r !== tie).slice(-7), tie];
}

export function failed(a: Autonomy, p: Resident, activity: Activity, reason: string) {
  // A neighbour can finish a short break while a visitor is in transit.
  // Allow two game hours for a new window before leaving work again.
  const wait = activity === 'drink' || activity === 'meal' || activity === 'visit' ? 1500 : 300;
  a.retry[activity] = p.tick + wait;
  for (const g of a.desires) if (g.target === activity && g.status === 'active') g.blocked = reason;
  remember(a, p.tick, reason, '', -20);
  a.reason = reason;
  a.thought = 'I need another plan. ' + reason;
  delete a.trip;
  p.current = null;
}

export function settleAttendance(
  p: Resident,
  a: Autonomy,
  npcId: bigint,
  tick: number,
  hooks: ResidentHooks,
  outside: boolean,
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
        destination,
      });
      if (!result?.consumed || !result.receipt)
        failed(a, p, action, result && !result.consumed ? result.reason : 'No supplies confirmed');
    }
    if (p.current) {
      const [need, amount] = routines[action];
      recovery[need] = amount;
      remember(a, now, action, counterpart, 10);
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
  const latest = a.memories.at(-1);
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
      experiences: 50 + (latest?.valence ?? 0),
      relationships: 50 + (a.relationships.at(-1)?.affection ?? 0) / 2,
      goals: 50 + a.desires.filter((g) => g.status === 'fulfilled').length * 15,
    },
    action === 'sleep',
    action === 'service',
    recovery,
  );
  Object.assign(p, wellbeing, { tick: now });
}

function healthChange(p: Resident, sleeping: boolean) {
  if ((p.tick + 1) % 25 !== 0) return 0;
  const { satiety, hydration, warmth, hygiene, health } = p.levels;
  const distress = [satiety, hydration, warmth, hygiene].filter((level) => level < 150).length;
  if (distress) return -distress;
  return sleeping && health < 800 ? 1 : 0;
}

type Furniture = { kind: string; tileX: number; tileY: number };
// All approaches to a fixture compete for one place, including across activities.
const fixtures = new WeakMap<Site, string>();
export function fixtureAt(point: Site) {
  return fixtures.get(point);
}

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
  const table = near(/_(dining_table|writing_table|cupboard)$/);
  const seat = near(/_(chair|armchair|bench|stool|loveseat)$/);
  const wash = near(/_(washstand|bath)$/);
  return {
    meal: table,
    drink: table,
    // Use the private bedside basin when a room has no separate washstand.
    wash: wash.length ? wash : [bed],
    toilet: wash.length ? wash : [bed],
    rest: seat,
    read: near(/_(bookshelf|writing_table)$/),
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
    // An available urgent visit or reading break still wins in chooseTrip.
    if (n === 'purpose' || n === 'belonging' || n === 'enjoyment') return false;
    if (n !== 'satiety' && n !== 'hydration') return true;
    return !!hooks.consume && (hooks.canBuy?.(id, n === 'satiety' ? 'meal' : 'drink') ?? true);
  });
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
  const peer =
    mode === 'night' || (mode === 'duty' && !p.urgent.includes('belonging'))
      ? undefined
      : hooks.companion?.(npc.id);
  const partner =
    peer && peer.id !== npc.id && (peer.spaceId === post.spaceId || peer.spaceId === sites.sleep[0]?.spaceId)
      ? peer
      : undefined;
  const visit = partner
    ? [
        [0, 1],
        [1, 0],
        [-1, 0],
        [0, -1],
      ].map(([dx, dy]) => ({
        spaceId: partner.spaceId,
        x: partner.x + dx! * tile,
        y: partner.y + dy! * tile,
      }))
    : [];
  const destinations: Partial<Record<Activity, Site[]>> = {
    ...sites,
    service: [post],
    visit,
  };
  const available = (id: Activity) =>
    (a.retry[id] ?? 0) <= p.tick &&
    destinations[id]?.length &&
    (id !== 'care' || careAvailable(p, hooks, npc.id, a)) &&
    ((id !== 'meal' && id !== 'drink') || (hooks.canBuy?.(npc.id, id) ?? true));
  const exposed = hooks.raining || hooks.cold;
  const mustSleep = mode === 'night' || p.urgent.includes('energy');
  const choices: Activity[] = mustSleep
    ? ['sleep']
    : ['meal', 'drink', 'toilet', 'wash', 'visit', 'rest', 'read', 'shelter', 'retreat', 'care'];
  if (!mustSleep && mode === 'duty' && !needsRelief(p, hooks, npc.id, a)) choices.unshift('service');
  const needed = (id: Activity) => p.urgent.includes(routines[id][0]);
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
  const essentials = choices.filter(
    (id) =>
      (commute(id) ||
        (needed(id) && !['visit', 'read'].includes(id)) ||
        (mode !== 'duty' &&
          ['meal', 'drink', 'wash', 'toilet'].includes(id) &&
          p.levels[routines[id][0]] < 550)) &&
      available(id),
  );
  const offers: Opportunity[] = [];
  for (const id of essentials.length ? essentials : urgent.length ? urgent : choices) {
    if (!available(id)) continue;
    const level = p.levels[routines[id][0]];
    if (!mustSleep && !needed(id) && !commute(id) && id !== 'service') {
      if (mode === 'duty' && !(exposed && post.spaceId === 0 && id === 'shelter' && level < 500)) continue;
      if (level >= (id === 'rest' && mode === 'pause' ? 1001 : id === 'visit' ? 900 : 700)) continue;
    }
    const friend = a.relationships.find((r) => r.id === String(partner?.id));
    offers.push({
      id,
      activity: id,
      durationTicks: id === 'sleep' ? day : id === 'service' ? 120 : 60,
      commitment: id === 'service' ? 100 : id === 'shelter' && exposed ? 100 : 0,
      fit:
        id === 'service'
          ? a.traits.diligence
          : id === 'visit'
            ? a.traits.sociability
            : id === 'read'
              ? a.traits.curiosity
              : 0,
      social: id === 'visit' ? Math.min(100, p.happiness / 2 + (friend?.affection ?? 0)) : 0,
      cost:
        id === 'service' && exposed && post.spaceId === 0 && p.levels.warmth < 500
          ? 20
          : id === 'visit' && exposed && partner?.spaceId === 0
            ? 20
            : 0,
      novelty: id === 'rest' ? 100 - p.mood : 0,
    });
  }
  offers.sort((x, y) => p.levels[routines[x.activity][0]] - p.levels[routines[y.activity][0]]);
  const { winner, reason } = select(
    p,
    a,
    offers.slice(0, 8),
    offers.some((o) => needed(o.activity)),
  );
  if (!winner) {
    if (p.urgent.length)
      a.thought =
        'I still need ' +
        p.urgent[0] +
        '. ' +
        (a.memories.at(-1)?.valence === -20 ? a.memories.at(-1)?.cause : 'I am waiting for help.');
    else if (mode === 'home') a.thought = 'I am heading home.';
    return;
  }
  const offer = winner.offer;
  const points = destinations[offer.activity]!;
  const map = collision(points[0]!.spaceId);
  const start = (a.approach?.[offer.activity] ?? 0) % points.length;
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
      : reason;
  a.thought = 'I want to ' + phrases[offer.activity] + '. ' + a.reason;
  return {
    offer,
    destination,
    counterpart: offer.activity === 'visit' ? String(partner!.id) : '',
  };
}

function select(p: Resident, a: Autonomy, offers: Opportunity[], urgent: boolean) {
  // Unavailable goods stay urgent and depress mood. Don't starve every other action while awaiting restock.
  const { winner } = chooseOpportunity(
    urgent ? p : { ...p, urgent: [] },
    {
      offers,
      day: Math.floor(p.tick / day),
      desires: a.desires.filter((g) => g.status === 'active'),
    },
    a.trip?.offer,
  );
  const reason = urgent
    ? 'I urgently need ' + winner?.need + '.'
    : winner?.goal
      ? 'This helps me ' + a.desires.find((g) => g.target === winner.offer.id)?.source + '.'
      : winner?.offer.activity === 'service'
        ? 'My shift is on.'
        : 'I have time for a break.';
  return { winner, reason };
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
