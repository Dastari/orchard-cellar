import { expect, it } from 'vitest';
import {
  AUTHORITY_TICKS_PER_DAY as day,
  bootstrapContentRegistry,
  hearthInteriorCollision,
} from '@orchard/sim';
import { staffedTownCandidate, townKey, validateTownPackage } from '@orchard/sim/living/towns';
import {
  compileTownRoster,
  routineStore,
  settleTownTick,
  tickTownResidents,
  type Payroll,
} from '../packages/world/src/town-authority.js';
import { residentRoster } from '../packages/world/src/residents.js';
import { route } from '../packages/world/src/resident-route.js';
import type { WorldReducerContext } from '../packages/world/src/index.js';

const registry = bootstrapContentRegistry();
function table<K extends string>(key: K) {
  const rows = new Map<string, Record<K, string>>();
  const update = (row: Record<K, string>) => {
    rows.set(row[key], row);
    return row;
  };
  return {
    rows,
    [key]: { find: (id: string) => rows.get(id) ?? null, update },
    insert(row: Record<K, string>) {
      if (rows.has(row[key])) throw Error('Duplicate insert');
      return update(row);
    },
  };
}
function world() {
  const legacy = table('role'),
    routines = table('key'),
    payroll = table('town');
  const actors = new Map<bigint, unknown>();
  const ctx = {
    db: {
      town_routine: routines,
      resident_routine: legacy,
      town_payroll: payroll,
      world_npc: { id: { find: (id: bigint) => actors.get(id) ?? null } },
      active_dialogue: { by_npc: { filter: () => [] } },
    },
  } as unknown as WorldReducerContext;
  return { ctx, legacy, routines, payroll, actors };
}

it('copies every matching legacy routine exactly once and leaves the original intact', () => {
  const { ctx, legacy, routines } = world();
  for (const { role, id } of residentRoster(registry)) {
    const row = {
      role,
      npcId: id,
      lastTick: 777n,
      calendarTick: 888n,
      state: '{"opaque":42}',
    };
    legacy.insert(row);
    const member = { town: 'willowharbour', id, legacyRole: role };
    expect(routineStore(ctx, { ...member, town: 'other' }).read()).toBeNull();
    expect(routineStore(ctx, { ...member, id: 99n }).read()).toBeNull();
    const store = routineStore(ctx, member);
    expect(store.read()).toMatchObject({
      state: row.state,
      lastTick: 777n,
      calendarTick: 888n,
      npcId: id,
    });
    store.save({ ...row, state: 'updated' }, true);
    expect(store.read()?.state).toBe('updated');
    expect(legacy.rows.get(role)).toEqual(row);
  }
  expect(routines.rows.size).toBe(16);
});

it('walks from real beds to both towns and pays only observed work under separate job keys', () => {
  const pkg = staffedTownCandidate(registry);
  const compiled = compileTownRoster(registry, pkg);
  const { ctx, actors, routines, payroll } = world();
  const start = compiled[0]!.jobs[0]!.job.start;
  const keys = new Set<string>();
  const attendance = new Set<string>();
  const maps = new Map<number, NonNullable<ReturnType<typeof hearthInteriorCollision>>>();
  for (const c of compiled) {
    for (const { plan, job } of c.roster(start, () => true)) {
      const home = plan.home!.position;
      const map = hearthInteriorCollision(registry, home.spaceId)!;
      maps.set(home.spaceId, map);
      if (job) {
        keys.add(job);
        expect(route(map, home, plan.post).length).toBeGreaterThan(0);
        expect(route(map, plan.post, home).length).toBeGreaterThan(0);
      }
      actors.set(plan.id, {
        ...home,
        id: plan.id,
        health: 100,
        moving: false,
        facing: 'down',
        wanderDirection: 'idle',
      });
    }
  }
  expect(keys.size).toBe(3);
  for (let t = start - 600; t < start + 900; t++) {
    const writes = new Set<bigint>();
    const owned = tickTownResidents(
      ctx,
      registry,
      BigInt(t),
      BigInt(t),
      (space) => maps.get(space)!,
      (row) => {
        expect(writes.has(row.id)).toBe(false);
        writes.add(row.id);
        actors.set(row.id, row);
      },
      true,
      compiled,
      {
        staffing(event) {
          if (event.attending) attendance.add(event.npcId + '/' + event.role);
        },
      },
    );
    expect(owned.size).toBe(4);
  }
  for (const town of compiled) {
    for (const { plan, job } of town.roster(start, () => true)) {
      if (job) expect(attendance.has(plan.id + '/' + plan.role)).toBe(true);
    }
  }
  expect(routines.rows.size).toBe(4);
  expect(payroll.rows.size).toBe(2);
  for (const c of compiled) {
    const state: Payroll = JSON.parse(ctx.db.town_payroll.town.find(c.town.id)!.state);
    expect(state.jobs.map((j) => j.key)).toEqual(c.jobs.map((j) => j.key));
    expect(state.jobs.every((j) => j.paid > 0)).toBe(true);
    expect(state.wallets.reduce((sum, w) => sum + w.bronze, state.businesses[0]!.bronze)).toBe(100);
    expect(settleTownTick(ctx, c, BigInt(start + 899), [])).toEqual(state);
  }
}, 30000);

it('uses relief for an open post, rejects ghost attendance, duplicate membership and unfunded work', () => {
  const pkg = staffedTownCandidate(registry);
  const willow = pkg.towns[0]!,
    job = willow.shifts[0]!;
  job.resident = '';
  const c = compileTownRoster(registry, pkg)[0]!;
  const rows = c.roster(job.start, () => true);
  expect(rows.find((r) => r.job)?.member.id).toBe(BigInt(job.relief[0]!));
  expect(c.roster(job.start, () => false).every((r) => !r.job)).toBe(true);
  const { ctx } = world();
  expect(settleTownTick(ctx, c, BigInt(job.start), rows).jobs[0]!.worker).toBeNull();
  job.relief = [pkg.towns[1]!.residents[0]!.runtimeId];
  expect(() => validateTownPackage(registry, pkg)).toThrow(/outside town/);
  job.relief = [];
  job.payBronze = 101;
  expect(() => validateTownPackage(registry, pkg)).toThrow(/Unfunded/);
  job.payBronze = 1;
  willow.residents[0]!.runtimeId = pkg.towns[1]!.residents[0]!.runtimeId;
  expect(() => validateTownPackage(registry, pkg)).toThrow(/Duplicate/);
  expect(townKey('a/b', 'job', 'c')).not.toBe(townKey('a', 'job', 'b/c'));
});

it('reserves wages before offering work and never replenishes a spent allocation on restart or a new day', () => {
  const pkg = staffedTownCandidate(registry);
  const town = pkg.towns[0]!,
    job = town.shifts[0]!;
  town.businesses[0]!.budgetBronze = 30;
  job.end = job.start + 2;
  const c = compileTownRoster(registry, pkg)[0]!;
  const { ctx, actors } = world();
  const rows = c.roster(job.start, () => true);
  const worker = rows.find((r) => r.job)!;
  actors.set(worker.plan.id, {
    ...worker.plan.post,
    health: 100,
    moving: false,
    wanderDirection: 'working',
  });
  const paid = settleTownTick(ctx, c, BigInt(job.start), rows);
  expect(paid.businesses[0]!.bronze).toBe(15);
  const restarted = compileTownRoster(registry, pkg)[0]!;
  expect(settleTownTick(ctx, restarted, BigInt(job.start), rows)).toEqual(paid);
  const next = settleTownTick(ctx, restarted, BigInt(day + job.start), rows);
  expect(next.funded).toEqual([]);
  expect(next.wallets).toEqual(paid.wallets);
  expect(next.businesses).toEqual(paid.businesses);
  expect(restarted.roster(job.start, () => true, next.funded).every((r) => r.job === null)).toBe(true);
});

it('keeps default Willowharbour ownership and saves all sixteen by NPC identity without an authored package', () => {
  const { ctx, actors, routines } = world();
  const plans = residentRoster(registry);
  for (const p of plans)
    actors.set(p.id, {
      ...p.home!.position,
      id: p.id,
      health: 100,
      moving: false,
      facing: 'down',
      wanderDirection: 'sleep',
    });
  const owned = tickTownResidents(
    ctx,
    registry,
    1n,
    BigInt(day - 1),
    () => null,
    (row) => actors.set(row.id, row),
    true,
  );
  expect(owned).toEqual(new Set(plans.map((p) => p.id)));
  expect(routines.rows.size).toBe(16);
  for (const p of plans)
    expect(routines.rows.has(townKey('willowharbour', 'resident', String(p.id)))).toBe(true);
});
