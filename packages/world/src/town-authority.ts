import { AUTHORITY_TICKS_PER_DAY as day, dayProgressAtClockTime, type ContentRegistry } from '@orchard/sim';
import { townKey, validateTownPackage, type TownPackage } from '@orchard/sim/living/towns';
import type { WorldReducerContext } from './index.js';
import { site, present } from './resident-route.js';
import {
  residentRoster,
  newRoutine,
  residentStep,
  residentHooksForPlan,
  type ResidentHooks,
  type tickResidents,
} from './residents.js';

import { activitySites } from './resident-autonomy.js';
import { runtimeHearthInteriorForSpace } from '@orchard/sim/hearth-interiors';
const night = Math.round(dayProgressAtClockTime(22) * day);
type Context = WorldReducerContext;
type MovementPlan = Parameters<typeof residentStep>[0];
type Member = { town: string; id: bigint; legacyRole?: string };
type Routine = NonNullable<ReturnType<Context['db']['town_routine']['key']['find']>>;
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
      return { actor, member, household, home, sites: activitySites(interior.furniture, home.position) };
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
      const selected = jobs
        .filter((j) => (!funded || funded.includes(j.key)) && time < j.job.end && time >= j.job.start - 600)
        .map((j) => {
          const pause = Math.floor((j.job.start + j.job.end) / 2);
          const onBreak = time >= pause && time < pause + 375;
          const worker = j.workers.find((id) => !(onBreak && id === j.job.resident) && available(BigInt(id)));
          return { ...j, worker };
        });
      return people.map(({ actor, member, household, home, sites }) => {
        const assignment = selected.find((j) => j.worker === actor.runtimeId);
        const job = assignment?.job;
        const plan: MovementPlan = {
          id: member.id,
          definition: actor.id,
          facing: actor.facing,
          home,
          role: job?.role ?? '',
          stationRole: job?.role ?? '',
          sites,
          post: assignment?.post ?? home.position,
          start: job?.start ?? -1,
          end: job?.end ?? -1,
          pause: job?.resident === actor.runtimeId ? Math.floor((job.start + job.end) / 2) : -375,
        };
        return { member, household, plan, job: assignment?.key ?? null };
      });
    }
    return { town, jobs, roster, revision: JSON.stringify(town) };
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

function closePayroll(
  ctx: Context,
  compiled: Compiled,
  calendar: bigint,
  roster: Assignment[],
  { state, exists }: ReturnType<typeof openPayroll>,
) {
  const { town, jobs } = compiled;
  const table = ctx.db.town_payroll;
  if (calendar <= BigInt(state.last)) return state;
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
    const npc = ctx.db.world_npc.id.find(id);
    if (
      !npc?.health ||
      npc.moving ||
      npc.rider !== undefined ||
      npc.wanderDirection !== 'working' ||
      !present(npc, post) ||
      [...ctx.db.active_dialogue.by_npc.filter(id)].length
    )
      continue;
    const business = state.businesses.find((b) => b.key === townKey(town.id, 'business', job.business))!;
    if (business.bronze < job.payBronze - pay.paid) continue;
    const wallet = state.wallets.find((w) => w.key === townKey(town.id, 'resident', String(id)))!;
    const earned = Number((BigInt(job.payBronze) * BigInt(++pay.ticks)) / BigInt(job.end - job.start));
    const delta = earned - pay.paid;
    if (!Number.isSafeInteger(wallet.bronze + delta)) throw new Error('Wallet overflow');
    business.bronze -= delta;
    wallet.bronze += delta;
    pay.worker = wallet.key;
    pay.paid = earned;
  }
  const next = { town: town.id, state: JSON.stringify(state) };
  if (exists) table.town.update(next);
  else table.insert(next);
  return state;
}

// Only this dispatcher owns the selected residents during the world tick.
// The default roster preserves existing hours and homes until a reviewed
// package replaces it. Candidate runs pass a compiled package explicitly.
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
) {
  const time = Number(calendar % BigInt(day));
  const owned = new Set<bigint>();
  const paused = (id: bigint) => {
    const npc = ctx.db.world_npc.id.find(id);
    return (
      !npc?.health ||
      npc.rider !== undefined ||
      (!islandAvailable && npc.spaceId === 0) ||
      [...ctx.db.active_dialogue.by_npc.filter(id)].length > 0
    );
  };
  const groups = compiled
    ? compiled.map((c) => {
        const payroll = openPayroll(ctx, c, calendar);
        return {
          compiled: c,
          payroll,
          rows: c.roster(time, (id) => !paused(id), payroll.state.funded),
        };
      })
    : [
        {
          compiled: null,
          rows: residentRoster(registry, hooks.cover).map((plan) => ({
            member: {
              town: 'willowharbour',
              id: plan.id,
              legacyRole: plan.role,
            },
            plan,
            job: null,
            household: '',
          })),
        },
      ];
  let planned = false;
  for (const group of groups) {
    const members = group.rows.map(({ member }) => member);
    for (const { member, plan } of group.rows) {
      if (owned.has(member.id)) throw new Error('Duplicate resident writer');
      owned.add(member.id);
      const npc = ctx.db.world_npc.id.find(member.id);
      if (!npc) continue;
      const store = routineStore(ctx, member);
      const old = store.read();
      const elapsed = old ? Number(authority - old.lastTick) : 1;
      if (elapsed <= 0) continue;
      const held = paused(member.id);
      const stable =
        npc.wanderDirection === 'working'
          ? present(npc, plan.post) &&
            time >= plan.start &&
            time < plan.end &&
            !(time >= plan.pause && time < plan.pause + 375)
          : !!(
              plan.home &&
              ['sleep', 'home'].includes(npc.wanderDirection) &&
              present(npc, plan.home.position)
            );
      if (
        old &&
        plan.home &&
        !held &&
        !npc.moving &&
        stable &&
        elapsed < 20 &&
        old.calendarTick + BigInt(elapsed) === calendar &&
        ![0, plan.start - 600, plan.start, plan.pause, plan.pause + 375, plan.end, night].includes(time) &&
        (authority + member.id) % 20n !== 0n
      )
        continue;
      const state: ReturnType<typeof newRoutine> = old ? JSON.parse(old.state) : newRoutine(member.id);
      // A restart or interruption cannot accrue an unattended activity.
      if (elapsed > 20 || (elapsed > 1 && !stable)) state.person.current = null;
      const next = residentStep(
        plan,
        npc,
        state,
        time,
        Number(authority),
        held,
        (id) => ctx.db.space_portal.id.find(id),
        (space) => collision(space, plan.definition),
        () => {
          if (planned) return false;
          planned = true;
          return true;
        },
        Math.min(20, elapsed),
        residentHooksForPlan(ctx, hooks, plan, members),
      );
      store.save(
        {
          lastTick: authority,
          calendarTick: calendar,
          state: JSON.stringify(state),
        },
        !!old,
      );
      if (
        !present(npc, next) ||
        next.moving !== npc.moving ||
        next.wanderDirection !== npc.wanderDirection ||
        next.facing !== npc.facing
      )
        write({ ...npc, ...next, authorityTick: authority });
    }
    if (group.compiled) closePayroll(ctx, group.compiled, calendar, group.rows, group.payroll);
  }
  return owned;
}
