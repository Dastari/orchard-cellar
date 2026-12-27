import {
  AUTHORITY_HZ, AUTHORITY_TICKS_PER_DAY as day,
  FIRST_HOMESTEAD_SPACE_ID,
  TILE_SIZE_FIXED as tile,
  dayProgressAtClockTime,
  type ContentRegistry,
} from '@orchard/sim';
import { townKey, validateTownPackage, type TownPackage } from '@orchard/sim/living/towns';
import { tradeRoute, openTrade, freightPost, localTable, workTrade } from './town-trade.js';
import type { InnState } from './inn-orders.js';
import type { Wellbeing } from '../../sim/src/living/needs.js';
import type { WorldReducerContext } from './index.js';
import { placeKey, type Place } from './inn-company.js';
import { site, present } from './resident-route.js';
import { calendarStepsBetween, type CalendarLead } from '@orchard/sim/calendar-pace';
import {
  bodySteps,
  calledUp,
  atHand,
  lateEvening,
  residentRoster,
  residentCue,
  newRoutine,
  residentStep,
  residentStride,
  type ResidentHooks,
  type tickResidents,
} from './residents.js';

import { rentalFerry, residentFurniture } from './resident-housing.js';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { publicResidentCue } from './resident-projection.js';
import { createBoundedSocialHooks, recordReciprocatedVisit } from './resident-social.js';
import { MAX_SOCIAL_CANDIDATES } from '../../sim/src/living/social.js';
import { townContention } from './town-contention.js';
import { activitySites, needsRelief } from './resident-autonomy.js';
import { runtimeHearthInteriorForSpace } from '@orchard/sim/hearth-interiors';
const evening = Math.round(dayProgressAtClockTime(18) * day);
const night = Math.round(dayProgressAtClockTime(22) * day);
const BREAK_TICKS = Math.round(day / 48);
type Context = WorldReducerContext;
type MovementPlan = Parameters<typeof residentStep>[0];
type Member = { town: string; id: bigint; legacyRole?: string };
type Routine = NonNullable<ReturnType<Context['db']['town_routine']['key']['find']>>;
/** Server-only read of a resident's current Wellbeing from persisted town/legacy routine state.
 * Never project raw Wellbeing scores to clients. */
export function readResidentWellbeing(
  ctx: Context,
  role: string,
  npcId: bigint,
  town = 'willowharbour',
): Wellbeing | null {
  const row = ctx.db.town_routine.key.find(townKey(town, 'resident', String(npcId)));
  let raw = row?.state;
  if (!raw && town === 'willowharbour' && role) {
    const legacy = ctx.db.resident_routine.role.find(role);
    if (legacy && legacy.npcId === npcId) raw = legacy.state;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<State>;
    const person = parsed?.person;
    if (!person || !person.levels || !person.remainder || !Array.isArray(person.urgent)) return null;
    return {
      levels: person.levels,
      remainder: person.remainder,
      urgent: person.urgent,
      mood: person.mood,
      happiness: person.happiness,
    };
  } catch {
    return null;
  }
}

export function routineStore(ctx: Context, member: Member) {
  const { town, id, legacyRole } = member;
  const key = townKey(town, 'resident', String(id));
  const table = ctx.db.town_routine;
  return {
    read() {
      const current = table.key.find(key);
      if (current) return current;
      if (town !== 'willowharbour' || !legacyRole) return null;
      const old = ctx.db.resident_routine.role.find(legacyRole);
      if (!old || old.npcId !== id) return null;
      const { lastTick, calendarTick, state } = old;
      return table.insert({
        key,
        town,
        npcId: id,
        lastTick,
        calendarTick,
        state,
      });
    },
    save(data: Pick<Routine, 'state' | 'lastTick' | 'calendarTick'>, exists: boolean) {
      const row = { ...data, key, town, npcId: id };
      if (exists) table.key.update(row);
      else table.insert(row);
    },
  };
}

type Assignment = {
  plan: MovementPlan;
  member: Member;
  household: string;
  job: string | null;
};
type Availability = (id: bigint) => boolean;

// Compile once per immutable content revision. No lookup by occupation.
export function compileTownRoster(registry: ContentRegistry, pkg: TownPackage) {
  validateTownPackage(registry, pkg);
  const housing = villageHousing(registry);
  const legacy = new Map(residentRoster(registry).map((p) => [String(p.id), p]));
  const actors = new Map([...registry.npcs.values()].map((a) => [a.runtimeId, a]));
  return pkg.towns.map((town) => {
    const people = town.residents.map((person) => {
      const actor = actors.get(person.runtimeId)!;
      const room = town.rooms.find((r) => r.id === person.room)!;
      const spaceId = town.sites.find((s) => s.id === room.site)!.spaceId;
      const interior = runtimeHearthInteriorForSpace(registry, spaceId)!;
      const bed = interior.furniture.find((f) => f.id === room.bed)!;
      const route = town.routes.find((r) => r.to === room.site)!;
      const portals = [...registry.spaces.values()].find((s) => s.spaceId === spaceId)!.portals!;
      const home = {
        position: site(spaceId, bed.tileX, bed.tileY + 1),
        id: spaceId + '/' + bed.id,
        enter: portals.find((p) => p.runtimeId === route.enterPortal)!,
        exit: portals.find((p) => p.runtimeId === route.exitPortal)!,
      };
      const old = legacy.get(actor.runtimeId);
      const member = {
        town: town.id,
        id: BigInt(actor.runtimeId),
        ...(old ? { legacyRole: old.role } : {}),
      };
      const household = townKey(town.id, 'household', person.household);
      return {
        actor,
        member,
        household,
        home,
        sites: activitySites(residentFurniture(housing, actor.runtimeId, interior), home.position),
      };
    });
    const jobs = town.shifts
      .map((job) => {
        const service = town.services.find((s) => s.id === job.service)!;
        const station = town.sites.find((s) => s.id === service.site)!;
        const post = site(station.spaceId, station.tileX, station.tileY);
        const workers = [job.resident, ...job.relief].filter(Boolean);
        for (const id of workers) {
          const worker = people.find((p) => p.actor.runtimeId === id)!;
          if (post.spaceId && post.spaceId !== worker.home.position.spaceId)
            throw new Error('Unsupported commute between interiors');
        }
        return { job, post, workers, key: townKey(town.id, 'job', job.id) };
      })
      .sort((a, b) => a.job.start - b.job.start);
    function roster(time: number, available: Availability, funded?: readonly string[]): Assignment[] {
      const assigned = new Set<string>();
      const selected = jobs
        .filter((j) => (!funded || funded.includes(j.key)) && time < j.job.end && time >= j.job.start - 600)
        .map((j) => {
          const pause = Math.floor((j.job.start + j.job.end) / 2);
          const onBreak = time >= pause && time < pause + BREAK_TICKS;
          const worker = j.workers.find(
            (id) => !assigned.has(id) && !(onBreak && id === j.job.resident) && available(BigInt(id)),
          );
          if (worker) assigned.add(worker);
          return { ...j, worker };
        });
      return people.map(({ actor, member, household, home, sites }) => {
        const assignment = selected.find((j) => j.worker === actor.runtimeId);
        const job = assignment?.job;
        const plan: MovementPlan = {
          id: member.id,
          definition: actor.id,
          facing: people.find((p) => p.actor.runtimeId === job?.resident)?.actor.facing ?? actor.facing,
          home,
          role: job?.role ?? '',
          stationRole: job?.role ?? '',
          sites,
          post: assignment?.post ?? home.position,
          start: job?.start ?? -1,
          end: job?.end ?? -1,
          pause: job?.resident === actor.runtimeId ? Math.floor((job.start + job.end) / 2) : -BREAK_TICKS,
        };
        return { member, household, plan, job: assignment?.key ?? null };
      });
    }
    return {
      town,
      jobs,
      roster,
      freight: tradeRoute(registry, town),
      revision: JSON.stringify(town),
      streets: people.map(({ member, home }) => ({ id: member.id, home })),
    };
  });
}

type Compiled = ReturnType<typeof compileTownRoster>[number];
type Account = { key: string; bronze: number };
type Pay = { key: string; worker: string | null; ticks: number; paid: number };
export type Payroll = {
  revision: string;
  last: string;
  funded: string[];
  businesses: Account[];
  wallets: Account[];
  jobs: Pay[];
};

// The business allocation reserves one service day's shifts. Pay only observed
// attendance, pro rata, rounding cumulative earnings down once per job.
// No daily minting, no credit for skipped ticks, no replay on calendar rewind.
function openPayroll(ctx: Context, compiled: Compiled, calendar: bigint) {
  const { town, jobs, revision } = compiled;
  const row = ctx.db.town_payroll.town.find(town.id);
  const state: Payroll = row
    ? JSON.parse(row.state)
    : {
        revision,
        last: '-1',
        funded: [],
        businesses: town.businesses.map((b) => ({
          key: townKey(town.id, 'business', b.id),
          bronze: b.budgetBronze,
        })),
        wallets: town.residents.map((r) => ({
          key: townKey(town.id, 'resident', r.runtimeId),
          bronze: r.walletBronze,
        })),
        jobs: [],
      };
  if (state.revision !== revision) throw new Error('Payroll migration required');
  if (!row || calendar / BigInt(day) > BigInt(state.last) / BigInt(day)) {
    state.jobs = [];
    state.funded = [];
    const remaining = new Map(state.businesses.map((b) => [b.key, b.bronze]));
    for (const { job, key } of jobs) {
      const payer = townKey(town.id, 'business', job.business);
      const balance = remaining.get(payer)!;
      if (balance < job.payBronze) continue;
      remaining.set(payer, balance - job.payBronze);
      state.funded.push(key);
    }
  }
  return { state, exists: !!row };
}

export function settleTownTick(ctx: Context, compiled: Compiled, calendar: bigint, roster: Assignment[]) {
  return closePayroll(ctx, compiled, calendar, roster, openPayroll(ctx, compiled, calendar));
}

export function payAttendance(job: { payBronze: number; start: number; end: number }, pay: { ticks: number; paid: number }, business: Account, wallet: Account) {
  const earned = Number((BigInt(job.payBronze) * BigInt(++pay.ticks)) / BigInt(job.end - job.start));
  const delta = earned - pay.paid;
  if (!Number.isSafeInteger(wallet.bronze + delta) || delta < 0 || delta > business.bronze) throw Error('Invalid wage transfer');
  business.bronze -= delta;
  wallet.bronze += delta;
  pay.paid = earned;
}

function closePayroll(
  ctx: Context,
  compiled: Compiled,
  calendar: bigint,
  roster: Assignment[],
  { state, exists }: ReturnType<typeof openPayroll>,
) {
  const { town, jobs } = compiled;
  const table = ctx.db.town_payroll;
  if (calendar <= BigInt(state.last)) {
    // Purchases and freight settle on the authority clock, even between calendar ticks.
    if (compiled.freight && exists) {
      const raw = JSON.stringify(state);
      if (table.town.find(town.id)?.state !== raw) table.town.update({ town: town.id, state: raw });
    }
    return state;
  }
  const time = Number(calendar % BigInt(day));
  state.last = String(calendar);
  for (const { job, post, key, workers } of jobs) {
    if (!state.funded.includes(key) || time < job.start || time >= job.end) {
      const previous = state.jobs.find((j) => j.key === key);
      if (previous) previous.worker = null;
      continue;
    }
    let pay = state.jobs.find((j) => j.key === key);
    if (!pay) {
      pay = { key, worker: null, ticks: 0, paid: 0 };
      state.jobs.push(pay);
    }
    pay.worker = null;
    const assignment = roster.find((a) => a.member.town === town.id && a.job === key);
    if (!assignment || !workers.includes(String(assignment.member.id))) continue;
    const id = assignment.member.id;
    if (
      !physical(ctx, id, post) ||
      assignment.plan.stationRole !== job.role ||
      !present(assignment.plan.post, post)
    )
      continue;
    const business = state.businesses.find((b) => b.key === townKey(town.id, 'business', job.business))!;
    if (business.bronze < job.payBronze - pay.paid) continue;
    const wallet = state.wallets.find((w) => w.key === townKey(town.id, 'resident', String(id)))!;
    payAttendance(job, pay, business, wallet);
    pay.worker = wallet.key;

  }
  const next = { town: town.id, state: JSON.stringify(state) };
  if (exists) table.town.update(next);
  else table.insert(next);
  return state;
}

type State = ReturnType<typeof newRoutine>;
// One generation per immutable registry. Transfer ownership on a hit: a failed
// reducer must never leave a mutated object indexed by its previous JSON.
// Always read the database, including after rollback, migration or a restore.
type SavedRoutine = { json: string; state: State };
const lastRoutines = new WeakMap<ContentRegistry, Map<bigint, SavedRoutine>>();

const onBreak = (plan: MovementPlan, time: number) => time >= plan.pause && time < plan.pause + BREAK_TICKS;

// The two inn posts take priority over discretionary outdoor routines.
// Keep identity, private furniture and the legacy save key with the worker.
function defaultRoster(
  registry: ContentRegistry,
  time: number,
  available: Availability,
  cover: ResidentHooks['cover'],
  delivering?: bigint,
  awaited?: ResidentHooks['awaited'],
  called?: ResidentHooks['called'],
) {
  const base = residentRoster(registry, cover);
  const plans = new Map<bigint, MovementPlan>(base.map((p) => [p.id, p]));
  const used = new Set<bigint>();
  const stations = base.filter((p) => p.home && p.post.spaceId && time >= p.start - 600 && time < p.end);
  for (const owner of stations) {
    if (!onBreak(owner, time) && available(owner.id)) used.add(owner.id);
  }
  // Cover current vacancies first. Use the normal commute window to bring
  // relief home before a scheduled break without sharing the owner's post.
  const vacancies = stations.filter((p) => !used.has(p.id));
  const upcoming = stations.filter(
    (p) => used.has(p.id) && p.pause < p.end && time >= p.pause - 600 && time < p.pause,
  );
  for (const owner of [...vacancies, ...upcoming]) {
    const staging = upcoming.includes(owner);
    if (!staging && !onBreak(owner, time))
      plans.set(owner.id, { ...owner, start: day + 600, end: day + 600, pause: day });
    const worker = base.find(
      (p) =>
        p.id !== owner.id &&
        !used.has(p.id) &&
        p.home?.position.spaceId === owner.post.spaceId &&
        !onBreak(p, time) &&
        available(p.id) &&
        p.start < day &&
        p.id !== delivering,
    );
    if (!worker) continue;
    used.add(worker.id);
    if (staging) {
      plans.set(worker.id, { ...worker, start: day + 600, end: day + 600, pause: day });
      continue;
    }
    const { post, facing, start, end, stationRole } = owner;
    plans.set(worker.id, {
      ...worker,
      post,
      facing,
      start,
      end,
      stationRole,
      pause: day,
    });
  }
  return base.map((p) => ({
    member: { town: 'willowharbour', id: p.id, legacyRole: p.role },
    // Whoever has other work now, or none, does that.
    plan: plans.get(p.id) === p ? calledUp(atHand(lateEvening(p, time, awaited), time, awaited), time, called) : plans.get(p.id)!,
    job: null,
    household: '',
  }));
}

function physical(ctx: Context, id: bigint, post: MovementPlan['post']) {
  const npc = ctx.db.world_npc.id.find(id);
  return !!(
    npc?.health &&
    !npc.moving &&
    npc.rider === undefined &&
    npc.wanderDirection === 'working' &&
    present(npc, post) &&
    ![...ctx.db.active_dialogue.by_npc.filter(id)].length
  );
}

/** Read only. A substitute must actually be working at this role's station. */
export function townServiceWorker(
  ctx: Context,
  registry: ContentRegistry,
  role: string,
  calendar: bigint,
  compiled?: ReturnType<typeof compileTownRoster>,
  town = 'willowharbour',
) {
  const time = Number(calendar % BigInt(day));
  const group = compiled?.find((c) => c.town.id === town);
  function attending(id: bigint, post: MovementPlan['post'], worker?: string) {
    if (!physical(ctx, id, post)) return false;
    const row = ctx.db.town_routine.key.find(townKey(town, 'resident', worker ?? String(id)));
    if (!row || row.npcId !== id || row.calendarTick > calendar || calendar - row.calendarTick >= 20n)
      return false;
    const a = (JSON.parse(row.state) as State).autonomy;
    return !!(a?.attending && a.station?.role === role && present(a.station.post, post));
  }
  if (group) {
    for (const { job, post, workers } of group.jobs) {
      if (job.role !== role || time < job.start || time >= job.end) continue;
      for (const worker of workers) {
        const id = BigInt(worker);
        if (attending(id, post, worker)) return id;
      }
    }
  } else if (town === 'willowharbour') {
    // Payroll queries this for each post. Keep roster priority without
    // expanding a stringified copy of every worker for every station.
    const base = residentRoster(registry);
    for (const p of base) {
      if (!p.home || p.stationRole !== role || time < p.start || time >= p.end) continue;
      for (const worker of base) if (attending(worker.id, p.post)) return worker.id;
    }
  }
  return undefined;
}

export function townServiceAttending(...args: Parameters<typeof townServiceWorker>) {
  return townServiceWorker(...args) !== undefined;
}

// Opening a conversation stops movement and releases attendance. A resident
// still at their own post may answer their interlocutor during service hours.
// This does not open the desk to other players or earn a wage while talking.
export function takingOrderInDialogue(ctx: Context, registry: ContentRegistry, calendar: bigint) {
  const dialogue = ctx.db.active_dialogue.identity.find(ctx.sender);
  if (!dialogue) return false;
  const plan = residentRoster(registry).find((p) => p.id === dialogue.npcId && p.role === 'cook');
  const time = Number(calendar % BigInt(day));
  if (!plan?.home || time < plan.start || time >= plan.end || onBreak(plan, time)) return false;
  const npc = ctx.db.world_npc.id.find(plan.id);
  return !!(
    npc?.health &&
    !npc.moving &&
    npc.rider === undefined &&
    npc.wanderDirection === 'idle' &&
    present(npc, plan.post)
  );
}

// Check the union before loading routines (legacy reads can migrate rows).
export function checkAdditionalTowns(registry: ContentRegistry, compiled: Compiled[]) {
  const base = residentRoster(registry);
  const towns = new Set(['willowharbour']);
  const actors = new Set(base.map((p) => p.id));
  const beds = new Set(base.map((p) => p.home?.id));
  for (const { town, jobs } of compiled) {
    if (towns.has(town.id) || !town.residents.length) throw Error('Expected independent populated town');
    towns.add(town.id);
    for (const person of town.residents) {
      const id = BigInt(person.runtimeId);
      if (actors.has(id)) throw Error('Duplicate resident writer');
      actors.add(id);
    }
    for (const room of town.rooms) {
      const key = town.sites.find((s) => s.id === room.site)!.spaceId + '/' + room.bed;
      if (beds.has(key)) throw Error('Duplicate resident bed');
      beds.add(key);
    }
    for (const { post } of jobs)
      if (base.some((p) => present(p.post, post))) throw Error('Shared default service station');
  }
}

// Compiled-only mode supports offline rehearsals. An activated addition shares
// the default dispatch, including its single path search and rotating priority.
export function tickTownResidents(
  ctx: Context,
  registry: ContentRegistry,
  authority: bigint,
  calendar: bigint,
  collision: Parameters<typeof tickResidents>[4],
  write: Parameters<typeof tickResidents>[5],
  islandAvailable: boolean,
  compiled?: ReturnType<typeof compileTownRoster>,
  hooks: ResidentHooks = {},
  mode: 'additional' | 'rehearsal' = 'rehearsal',
  lead: CalendarLead = calendar - authority,
  current?: () => InnState,
) {
  const defaults = !compiled || mode === 'additional';
  if (compiled && defaults) checkAdditionalTowns(registry, compiled);
  const weather: ResidentHooks = {
    raining: !!hooks.raining,
    hot: !!hooks.hot,
    ...(hooks.climate && { climate: hooks.climate }),
    ...(hooks.ferryBusy && { ferryBusy: hooks.ferryBusy }),
  };
  const time = Number(calendar % BigInt(day));
  const owned = new Set<bigint>();
  const previous = lastRoutines.get(registry);
  lastRoutines.delete(registry);
  const saved = new Map<bigint, SavedRoutine>();
  function load(member: Member) {
    const { id } = member;
    const npc = ctx.db.world_npc.id.find(id);
    const store = routineStore(ctx, member);
    const old = store.read();
    const elapsed = old ? Number(authority - old.lastTick) : 1;
    const cached = previous?.get(id);
    const state: State = !old
      ? newRoutine(id)
      : cached?.json === old.state
        ? cached.state
        : JSON.parse(old.state);
    const held =
      !npc?.health ||
      npc.rider !== undefined ||
      hooks.taken?.(id) === true ||
      (!islandAvailable && npc.spaceId === 0) ||
      [...ctx.db.active_dialogue.by_npc.filter(id)].length > 0;
    if (elapsed > 20 || held) {
      state.person.current = null;
      if (held && state.autonomy) delete state.autonomy.queue;
      state.bed = '';
    }
    return { npc, store, old, elapsed, state, held };
  }
  const snapshots = new Map<bigint, ReturnType<typeof load>>();
  function add(member: Member) {
    if (owned.has(member.id)) throw new Error('Duplicate resident writer');
    owned.add(member.id);
    snapshots.set(member.id, load(member));
  }
  const base = residentRoster(registry);
  if (defaults) for (const { id, role } of base) add({ town: 'willowharbour', id, legacyRole: role });
  if (compiled?.length) {
    const legacy = new Map(base.map((p) => [p.id, p.role]));
    for (const { town } of compiled) {
      for (const resident of town.residents) {
        const id = BigInt(resident.runtimeId);
        const role = legacy.get(id);
        add({ town: town.id, id, ...(role && { legacyRole: role }) });
      }
    }
  }
  const availability = (hooks: ResidentHooks) => (id: bigint) => {
    const { held, state } = snapshots.get(id)!;
    return (
      !held &&
      !needsRelief(state.person, hooks, id, state.autonomy) &&
      (state.autonomy?.retry.service ?? 0) <= state.person.tick
    );
  };
  const groups = [
    ...(defaults
      ? [
          {
            compiled: null,
            hooks,
            rows: defaultRoster(registry, time, availability(hooks), hooks.cover, hooks.delivering, hooks.awaited, hooks.called),
          },
        ]
      : []),
    ...(compiled ?? []).map((c) => {
      const payroll = openPayroll(ctx, c, calendar);
      let local = defaults ? weather : hooks;
      const route = c.freight, inn = current?.();
      if (route && current && inn?.economy && (!inn.trade || inn.trade.town === route.town)) {
        if (!inn.trade) { inn.trade = openTrade(route); inn.revision++; }
        local = { ...local, ...localTable(route, payroll.state, current) };
      }
      const rows = c.roster(time, availability(local), payroll.state.funded);
      if (route && inn?.trade?.town === route.town) {
        const trade = inn.trade;
        const carrier = rows.find(a => a.member.id === route.porter)!;
        carrier.plan.trail = route.trail;
        const target = freightPost(trade);
        if (target && carrier.job) {
          carrier.plan.post = target;
          // Stick to this leg until a scheduled break. A distant meal can
          // otherwise turn a worker around halfway through each crossing.
          if (time >= carrier.plan.start) carrier.plan.called = true;
        }
        if (authority % BigInt(AUTHORITY_HZ) === 0n && islandAvailable) {
          const till = payroll.state.businesses.find(b => b.key === route.till)!;
          const wallet = payroll.state.wallets.find(w => w.key === townKey(route.town, 'resident', String(route.porter)))!;
          const working = (role: string) => rows.some(({ plan, member }) => plan.role === role &&
            time >= plan.start && time < plan.end && physical(ctx, member.id, plan.post));
          workTrade(registry, inn, trade, Number(authority), Number(calendar), till, wallet, working,
            p => present(p, carrier.plan.post), !!trade.kitchen && !!townServiceWorker(ctx, registry, 'cook', calendar));
        }
      }
      return { compiled: c, payroll, hooks: local, rows };
    }),
  ];
  const portals = new Map<number, ReturnType<typeof ctx.db.space_portal.id.find>>();
  function lookup(id: number) {
    if (!portals.has(id)) portals.set(id, ctx.db.space_portal.id.find(id));
    return portals.get(id) ?? null;
  }
  const enterpriseFerry = hooks.ferry !== undefined ? hooks.ferry : rentalFerry(registry);
  let planned = false;
  const first = Number(authority % BigInt(groups.length || 1));
  for (const group of [...groups.slice(first), ...groups.slice(0, first)]) {
    const { hooks } = group;
    const available = availability(hooks);

    const rows = group.rows.map((row) => ({
      ...row,
      ...snapshots.get(row.member.id)!,
    }));
    // Keep peer selection local. Index each available resident once per
    // group, then sample a bounded window starting at a different peer per actor.
    const members = new Set(rows.map(row => row.member.id));
    const neighbours = new Map<number, bigint[]>();
    const changed = new Set<bigint>();
    /** Visited peers with nothing new to save: old memories may have gone from the object, so it is read again. */
    const unsaved = new Set<bigint>();
    function offerPeer(id: bigint, space: number, direction: string) {
      if (direction !== 'home' && direction !== 'break' && !(space === 0 && direction === 'working')) return;
      const list = neighbours.get(space);
      if (list) list.push(id);
      else neighbours.set(space, [id]);
    }
    // Rebuild reservations alongside the existing neighbour index. A
    // walker holds their goal until arrival, then their actual position.
    const claims = new Map<string, bigint>();
    const guests = new Map<bigint, Place>();
    function claim(id: bigint, place: Place) {
      claims.set(placeKey(place), id);
      guests.set(id, place);
      return place;
    }
    for (const { member, npc, held, plan, state } of rows) {
      if (npc && !held && !npc.moving) offerPeer(member.id, npc.spaceId, npc.wanderDirection);
      if (!npc || !plan.inn || npc.spaceId !== plan.inn.spaceId || time < evening || time >= night) continue;
      const key = state.goal || placeKey(npc);
      const place = plan.inn.byGoal.get(key);
      if (place && !claims.has(key)) claim(member.id, place);
    }

    function socialHooks(plan: MovementPlan, state: State, actor: Parameters<typeof residentStep>[1]): ResidentHooks {
      if (hooks.companion || hooks.companions) return hooks;
      // A visitor goes to the public room first. Never chase a moving
      // partner all the way from a house, or through somebody else's door.
      const meetingSpace = plan.inn && time >= evening && time >= plan.end && time < night && state.person.levels.belonging < 550
        ? plan.inn.spaceId
        : plan.inn && onBreak(plan, time) && state.person.urgent.includes('belonging') ? 0 : undefined;
      let meetingPlace: Place | undefined;
      if (plan.inn && meetingSpace === plan.inn.spaceId && actor.spaceId === meetingSpace) {
        const previous = guests.get(plan.id);
        const free = (p: Place) => !claims.has(placeKey(p));
        const seat = !previous?.seated && state.autonomy?.trip?.offer.activity !== 'visit'
          ? plan.inn.places.find(free) : undefined;
        meetingPlace = seat ?? previous ?? plan.inn.standing.find(free);
        if (meetingPlace && meetingPlace !== previous) {
          if (previous) claims.delete(placeKey(previous));
          claim(plan.id, meetingPlace);
        }
      }
      const spaces = [meetingSpace ?? plan.post.spaceId];
      if (meetingSpace === undefined && plan.home && plan.home.position.spaceId !== plan.post.spaceId)
        spaces.push(plan.home.position.spaceId);
      const ids: bigint[] = [];
      for (const space of spaces) {
        if (meetingSpace !== undefined && meetingSpace !== 0) {
          if (meetingPlace && present(actor, meetingPlace)) {
            for (const key of meetingPlace.near) {
              const peer = claims.get(key);
              if (peer !== undefined) ids.push(peer);
              if (ids.length === MAX_SOCIAL_CANDIDATES) break;
            }
          }
          continue;
        }
        const local = neighbours.get(space);
        if (!local) continue;
        // A short break may start with only distant stalls in the sample.
        const turn = meetingSpace === 0 ? calendar / 120n : calendar / BigInt(day);
        const first = Number((plan.id + turn) % BigInt(local.length));
        for (let i = 0; i < Math.min(local.length, MAX_SOCIAL_CANDIDATES + 1); i++) {
          const id = local[(first + i) % local.length]!;
          if (id !== plan.id) ids.push(id);
        }
      }
      return createBoundedSocialHooks({
        ...hooks,
        ...(meetingSpace !== undefined && { meetingSpace }),
        ...(meetingPlace && { meetingPlace }),
        onSocialEncounter(event) {
          hooks.onSocialEncounter?.(event);
          const id = BigInt(event.counterpartId);
          const peer = snapshots.get(id);
          if (members.has(id) && peer && !peer.held) (recordReciprocatedVisit(peer.state, event) ? changed : unsaved).add(id);
        },
      }, {
        candidateIds: ids, allowedSpaces: spaces, actorRoutine: state,
        getPeer(id) {
          if (id === plan.id || !members.has(id)) return null;
          const peer = snapshots.get(id);
          if (!peer || peer.held) return null;
          // Earlier actors may already have departed this tick.
          const npc = ctx.db.world_npc.id.find(id);
          if (!npc) return null;
          if (meetingPlace && !meetingPlace.near.includes(placeKey(npc))) return null;
          if (npc.wanderDirection === 'working' && meetingSpace !== 0) return null;
          if (meetingSpace === 0 && plan.home) {
            // Keep a short break local. Do not set out a second time
            // as the next shift approaches.
            if (time >= plan.pause + BREAK_TICKS / 2 && state.autonomy?.trip?.offer.activity !== 'visit') return null;
            const from = actor.spaceId === 0 ? actor : site(0, plan.home.exit.toTileX, plan.home.exit.toTileY);
            if (npc.wanderDirection !== 'working' || Math.abs(from.x - npc.x) + Math.abs(from.y - npc.y) > 90 * tile) return null;
          }
          const { spaceId, x, y, moving, wanderDirection } = npc;
          return { position: { spaceId, x, y }, healthy: !!npc.health, moving, wanderDirection,
            inDialogue: peer.held, routine: peer.state };
        },
      });
    }
    const coordinate = townContention(rows, Number(authority));
    // Persist FIFO priority across restarts. Rotate ties for the shared route budget.
    const offset = Number((authority / BigInt(groups.length)) % BigInt(rows.length || 1));
    const ordered = [...rows.slice(offset), ...rows.slice(0, offset)].sort(
      (a, b) => (a.state.autonomy?.queue?.since ?? Infinity) - (b.state.autonomy?.queue?.since ?? Infinity),
    );
    for (const { member, plan, npc, old, store, state, elapsed, held } of ordered) {
      if (elapsed <= 0) continue;
      if (!npc) {
        const a = state.autonomy;
        if (a?.station) {
          hooks.staffing?.({
            npcId: member.id,
            tick: Number(authority),
            attending: false,
            ...a.station,
          });
          delete a.station;
          a.attending = false;
          state.person.current = null;
          store.save(
            {
              lastTick: authority,
              calendarTick: calendar,
              state: JSON.stringify(state),
            },
            true,
          );
        }
        continue;
      }
      const enterprise = hooks.enterpriseTarget?.(member.id);
      const inHomestead =
        npc.spaceId !== 0 &&
        npc.spaceId !== plan.home?.position.spaceId &&
        npc.spaceId !== plan.post.spaceId &&
        npc.spaceId >= FIRST_HOMESTEAD_SPACE_ID &&
        lookup(npc.spaceId * 2 + 1)?.fromSpace === npc.spaceId;
      // An outdoor relief worker must first return through their own door.
      const returning =
        npc.spaceId === 0 && plan.post.spaceId !== 0 && plan.home?.position.spaceId === plan.post.spaceId &&
        !(plan.inn && (onBreak(plan, time) || (time >= plan.end && time >= evening && time < night)));
      const movement = returning
        ? {
            ...plan,
            post: site(0, plan.home!.enter.fromTileX, plan.home!.enter.fromTileY),
            start: day + 600,
            end: day + 600,
            pause: day,
          }
        : plan;
      // A changed assignment is not a blocked route. Cancel the former
      // service trip before residentStep applies its obstruction cooldown.
      const a = state.autonomy;
      const reassigned =
        a?.trip?.offer.activity === 'service' &&
        (!present(a.trip.destination, movement.post) ||
          (a.station && a.station.role !== movement.stationRole));
      if (reassigned) {
        delete a.trip;
        delete a.decision;
        state.person.current = null;
      }
      const stable =
        npc.wanderDirection === 'working'
          ? available(member.id) &&
            state.autonomy?.station?.role === plan.stationRole &&
            present(npc, plan.post) &&
            time >= plan.start &&
            time < plan.end &&
            !(time >= plan.pause && time < plan.pause + BREAK_TICKS)
          : !!(
              plan.home &&
              ['sleep', 'home'].includes(npc.wanderDirection) &&
              present(npc, plan.home.position)
            );
      if (
        old &&
        plan.home &&
        !held &&
        !enterprise &&
        !inHomestead &&
        !state.autonomy?.queue &&
        !returning &&
        !(npc.wanderDirection !== 'working' && time >= plan.start - 600 && time < plan.end) &&
        !npc.moving &&
        stable &&
        elapsed < 20 &&
        old.calendarTick + calendarStepsBetween(lead, old.lastTick, authority) === calendar &&
        ![0, plan.start - 600, plan.start, plan.pause, plan.pause + BREAK_TICKS, plan.end, night].includes(time) &&
        (authority + member.id) % 20n !== 0n
      ) {
        // Most residents sleep or work at any moment. What was read for them is still what is saved.
        if (!reassigned) saved.set(member.id, { json: old.state, state });
        continue;
      }

      // A restart or interruption cannot accrue an unattended activity.
      if (elapsed > 1 && !stable) state.person.current = null;
      const stepHooks: ResidentHooks = {
        stride: residentStride(registry),
        ...socialHooks(plan, state, npc),
        ...(enterprise ? { enterprise } : {}),
        ...(enterpriseFerry !== undefined ? { ferry: enterpriseFerry } : {}),
      };
      const step = residentStep(
        movement,
        npc,
        state,
        time,
        Number(authority),
        held,
        lookup,
        (space) => collision(space, plan.definition),
        () => {
          if (planned) return false;
          planned = true;
          return true;
        },
        bodySteps(lead, authority, elapsed),
        stepHooks,
      );
      const next = coordinate(plan, state, npc, step, held);
      const cue = publicResidentCue(residentCue(state));
      // The public pose is sitting. Keep the actual conversation in
      // the private routine, with the same attendance and duration.
      const place = stepHooks.meetingPlace;
      if (place?.seated && !next.moving && present(next, place) &&
          (next.wanderDirection === 'home' || next.wanderDirection === 'break')) cue.residentAction = 'rest';
      const json = JSON.stringify(state);
      store.save({ lastTick: authority, calendarTick: calendar, state: json }, !!old);
      saved.set(member.id, { json, state });
      changed.delete(member.id);
      if (
        !present(npc, next) ||
        next.moving !== npc.moving ||
        next.wanderDirection !== npc.wanderDirection ||
        next.facing !== npc.facing ||
        cue.residentAction !== npc.residentAction ||
        cue.residentMood !== npc.residentMood
      ) {
        write({ ...npc, ...next, ...cue, authorityTick: authority });
        if (!held && !next.moving && (npc.moving || !['home', 'break'].includes(npc.wanderDirection)))
          offerPeer(member.id, next.spaceId, next.wanderDirection);
      }
    }
    for (const id of unsaved) saved.delete(id);
    // A visited peer may have already stepped, or skipped a stable tick.
    // Persist the memory without advancing that peer's routine clock.
    for (const id of changed) {
      const { state, store } = snapshots.get(id)!;
      const current = store.read();
      if (!current) continue;
      const json = JSON.stringify(state);
      store.save({ lastTick: current.lastTick, calendarTick: current.calendarTick, state: json }, true);
      saved.set(id, { json, state });
    }
    if (group.compiled) closePayroll(ctx, group.compiled, calendar, group.rows, group.payroll);
  }
  lastRoutines.set(registry, saved);
  return owned;
}
