import { expect, it } from 'vitest';
import {
  bootstrapContentRegistry,
  hearthInteriorCollision,
  runtimeSpacePortalPlans,
  type CollisionMap,
} from '@orchard/sim';
import { staffedTownCandidate, townKey } from '@orchard/sim/living/towns';
import type { WorldReducerContext } from './index.js';
import { residentRoster, newRoutine, type ResidentHooks } from './residents.js';
import {
  compileTownRoster,
  tickTownResidents,
  townServiceAttending,
  type Payroll,
} from './town-authority.js';
import { townContention } from './town-contention.js';
import { site, type Site } from './resident-route.js';

const registry = bootstrapContentRegistry();
const base = residentRoster(registry);
const cook = base.find((p) => p.role === 'cook')!;
const guide = base.find((p) => p.role === 'harbour_guide')!;
const reader = base.find((p) => p.role === 'resident_reader')!;
const actor = (id: bigint, point: Site) => ({
  ...point,
  id,
  health: 100,
  moving: false,
  facing: 'down',
  wanderDirection: 'idle',
});
function fixture() {
  const actors = new Map<bigint, ReturnType<typeof actor>>();
  const talking = new Set<bigint>();
  const saved = new Map<string, { state: string }>();
  const payroll = new Map<string, Payroll>();
  const save = (r: { key: string; state: string }) => saved.set(r.key, r);
  const pay = (r: { town: string; state: string }) => payroll.set(r.town, JSON.parse(r.state));
  const legacy = new Map<string, unknown>();
  const portals = runtimeSpacePortalPlans(registry);
  const ctx = {
    db: {
      space_portal: {
        id: {
          find: (id: number) => {
            const p = portals.find((row) => row.runtimeId === id);
            return p ? { ...p, fromSpace: p.fromSpaceId, toSpace: p.toSpaceId } : null;
          },
        },
      },
      world_npc: { id: { find: (id: bigint) => actors.get(id) ?? null } },
      active_dialogue: { by_npc: { filter: (id: bigint) => (talking.has(id) ? [{}] : []) } },
      resident_routine: { role: { find: (role: string) => legacy.get(role) } },
      town_routine: {
        key: { find: (k: string) => saved.get(k), update: save },
        insert: (r: Parameters<typeof save>[0]) => {
          save(r);
          return r;
        },
      },
      town_payroll: {
        town: {
          find: (town: string) => (payroll.has(town) ? { state: JSON.stringify(payroll.get(town)) } : null),
          update: pay,
        },
        insert: pay,
      },
    },
  } as unknown as WorldReducerContext;
  const changes: Parameters<NonNullable<ResidentHooks['staffing']>>[0][] = [];
  const maps = new Map<number, CollisionMap | null>([
    [
      0,
      { width: 512, height: 512, blocked: new Uint8Array(512 * 512), elevations: new Int16Array(512 * 512) },
    ],
  ]);
  function tick(t: number, compiled?: ReturnType<typeof compileTownRoster>) {
    const writes = new Set<bigint>();
    tickTownResidents(
      ctx,
      registry,
      BigInt(t),
      BigInt(t),
      (space) => {
        if (!maps.has(space)) maps.set(space, hearthInteriorCollision(registry, space));
        return maps.get(space) ?? null;
      },
      (row) => {
        expect(writes.has(row.id)).toBe(false);
        writes.add(row.id);
        actors.set(row.id, row);
      },
      true,
      compiled,
      { staffing: (event) => changes.push(event) },
    );
  }
  return { actors, talking, saved, legacy, payroll, ctx, tick, changes };
}

it('walks inn relief to the kitchen during a break and revokes service during dialogue', () => {
  const w = fixture();
  const t = cook.pause;
  const inn = base.find((p) => p.role === 'innkeeper')!;
  w.actors.set(inn.id, actor(inn.id, inn.post));
  w.actors.set(cook.id, actor(cook.id, cook.post));
  w.actors.set(guide.id, actor(guide.id, guide.post));
  const open = (time: number) => townServiceAttending(w.ctx, registry, 'cook', BigInt(time));
  for (let i = t - 601; i < t; i++) w.tick(i);
  expect(open(t - 1)).toBe(true);
  w.changes.length = 0;
  w.tick(t);
  expect(open(t)).toBe(false);
  let now = t;
  while (!open(now) && now < t + 374) w.tick(++now);
  expect(open(now)).toBe(true);
  expect(w.changes.filter((e) => e.attending)).toEqual([
    expect.objectContaining({ npcId: guide.id, role: 'cook', post: cook.post }),
  ]);
  expect(townServiceAttending(w.ctx, registry, 'smith', BigInt(now))).toBe(false);
  w.talking.add(guide.id);
  expect(open(now)).toBe(false);
  w.tick(now + 1);
  expect(w.changes.at(-1)).toMatchObject({ npcId: guide.id, attending: false });
  expect(w.payroll.size).toBe(0);
});

it('keeps critical legacy needs and assigns distinct workers to simultaneous interruptions', () => {
  const w = fixture();
  const t = cook.start + 500;
  const inn = base.find((p) => p.role === 'innkeeper')!;
  const state = newRoutine(cook.id);
  state.person.levels.energy = 10;
  state.person.urgent = ['energy'];
  state.person.tick = 712;
  delete state.autonomy;
  const row = {
    npcId: cook.id,
    state: JSON.stringify(state),
    lastTick: BigInt(t - 1),
    calendarTick: BigInt(t - 1),
  };
  w.legacy.set(cook.role, row);
  w.actors.set(cook.id, actor(cook.id, cook.post));
  w.actors.set(inn.id, actor(inn.id, inn.post));
  w.talking.add(inn.id);
  w.actors.set(guide.id, actor(guide.id, cook.post));
  w.actors.set(reader.id, actor(reader.id, inn.post));
  w.tick(t);
  w.tick(t);
  expect(w.changes.map((e) => [e.npcId, e.role])).toEqual(
    expect.arrayContaining([
      [guide.id, 'cook'],
      [reader.id, 'innkeeper'],
    ]),
  );
  expect(w.changes).toHaveLength(2);
  const saved = JSON.parse(w.saved.get(townKey('willowharbour', 'resident', String(cook.id)))!.state);
  expect(saved.person.tick).toBe(713);
  expect(saved.person.urgent).toContain('energy');
  expect(JSON.parse(row.state).person.tick).toBe(712);
});

it('pays compiled relief once and keeps the second town independent through restart', () => {
  const w = fixture();
  const pkg = staffedTownCandidate(registry);
  const compiled = compileTownRoster(registry, pkg);
  const first = compiled[0]!;
  const job = first.jobs[0]!;
  const relief = BigInt(job.job.relief[0]!);
  w.talking.add(BigInt(job.job.resident));
  for (const c of compiled)
    for (const row of c.roster(job.job.start, (id) => !w.talking.has(id)))
      w.actors.set(row.plan.id, actor(row.plan.id, row.plan.post));
  const step = Math.ceil((job.job.end - job.job.start) / job.job.payBronze);
  for (let t = job.job.start; t < job.job.start + step; t++) w.tick(t, compiled);
  const end = job.job.start + step - 1;
  const before = [...w.payroll.values()];
  expect(w.payroll.size).toBe(2);
  expect(w.payroll.get(first.town.id)?.jobs[0]).toMatchObject({
    ticks: step,
    paid: 1,
    worker: townKey(first.town.id, 'resident', String(relief)),
  });
  w.tick(end, compileTownRoster(registry, pkg));
  expect([...w.payroll.values()]).toEqual(before);
  w.talking.add(relief);
  expect(townServiceAttending(w.ctx, registry, job.job.role, BigInt(end), compiled, first.town.id)).toBe(
    false,
  );
  expect(
    townServiceAttending(w.ctx, registry, job.job.role, BigInt(end), compiled, compiled[1]!.town.id),
  ).toBe(true);
});

function claimant(plan: typeof cook, activity: 'meal' | 'sleep', index = 0) {
  const state = newRoutine(plan.id);
  const destination = plan.sites![activity][index]!;
  const offer = { id: activity, activity, durationTicks: 60 };
  state.autonomy!.trip = { offer, destination, counterpart: '' };
  state.person.current = { offer, endTick: 60 };
  return { plan, state, npc: actor(plan.id, destination), held: false };
}

it.each(['meal', 'sleep'] as const)(
  'queues conflicting %s use across save reload and releases on interruption',
  (activity) => {
    const a = claimant(cook, activity);
    // Model a legacy duplicate bed or two approaches to one table.
    const b = claimant(
      activity === 'sleep' ? { ...cook, id: guide.id } : guide,
      activity,
      activity === 'meal' ? 1 : 0,
    );
    const queue = townContention([a, b], 10);
    expect(b.state.person.current).toBeNull();
    expect(queue(b.plan, b.state, b.npc, b.npc, false).wanderDirection).toBe('waiting');
    b.state = JSON.parse(JSON.stringify(b.state));
    const later = townContention([a, b], 11);
    expect(later(b.plan, b.state, b.npc, b.npc, false).wanderDirection).toBe('waiting');
    expect(b.state.autonomy?.queue?.since).toBe(10);
    a.held = true;
    const resumed = townContention([a, b], 12);
    expect(resumed(b.plan, b.state, b.npc, b.npc, false)).toEqual(b.npc);
    expect(b.state.autonomy?.queue).toBeUndefined();
  },
);

it('admits one crossing per door and holds a saved queue while the landing is occupied', () => {
  const { enter, position } = guide.home!;
  const from = site(0, enter.fromTileX, enter.fromTileY);
  const landing = site(position.spaceId, enter.toTileX, enter.toTileY);
  const rows = [guide, reader].map((plan) => ({
    plan,
    state: newRoutine(plan.id),
    npc: actor(plan.id, from),
    held: false,
  }));
  const [a, b] = [rows[0]!, rows[1]!];
  const step = townContention(rows, 100);
  const cross = { ...a.npc, ...landing, wanderDirection: 'walking' };
  expect(step(a.plan, a.state, a.npc, cross, false)).toEqual(cross);
  expect(step(b.plan, b.state, b.npc, cross, false)).toMatchObject({ ...from, wanderDirection: 'waiting' });
  a.npc = cross;
  b.state = JSON.parse(JSON.stringify(b.state));
  expect(townContention(rows, 101)(b.plan, b.state, b.npc, cross, false).spaceId).toBe(0);
  expect(b.state.autonomy?.queue?.since).toBe(100);
  a.npc = actor(a.plan.id, position);
  expect(townContention(rows, 102)(b.plan, b.state, b.npc, cross, false)).toEqual(cross);
});
