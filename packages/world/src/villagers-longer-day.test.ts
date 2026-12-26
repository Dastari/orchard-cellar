import { AUTHORITY_TICKS_PER_DAY, PLAYER_HITBOX_FOOT_OFFSET, REAL_QUARTER_TICKS, bootstrapContentRegistry, hearthInteriorCollision, runtimeSpacePortalPlans, type CollisionMap } from '@orchard/sim';
import { calendarAt, changedPace, tickAtCalendar, type CalendarLead } from '@orchard/sim/calendar-pace';
import { describe, expect, it, vi } from 'vitest';
import { advanceEconomy, openInn, type InnState } from './inn-orders.js';
import { tickResidentEconomy } from './resident-economy.js';
import { bodySteps, residentRoster } from './residents.js';
vi.mock('spacetimedb/server', () => import('spacetimedb'));

const registry = bootstrapContentRegistry(), plans = residentRoster(registry), portals = runtimeSpacePortalPlans(registry);
const gardener = plans.find(({ role }) => role === 'resident_gardener')!, farmer = plans.find(({ role }) => role === 'resident_farmer')!;
const ground: CollisionMap = { width: 512, height: 512, blocked: new Uint8Array(512 * 512), elevations: new Int16Array(512 * 512) };
interface Row { readonly key: string; readonly state: string; readonly npcId: bigint; readonly lastTick: bigint; readonly calendarTick: bigint }

/** Two of the village at their posts in the morning, with whatever length the day has. */
function village() {
  const actors = new Map([gardener, farmer].map((plan) => [plan.id, { ...plan.post, y: plan.post.y - PLAYER_HITBOX_FOOT_OFFSET, id: plan.id, health: 100, moving: false, facing: 'down', wanderDirection: 'idle' }]));
  const maps = new Map<number, CollisionMap>([[0, ground]]), saves = new Map<string, Row>();
  const save = (row: Row) => saves.set(row.key, row); let snapshot: string | undefined;
  const store = (row: { snapshot: string }) => { snapshot = row.snapshot; };
  const ctx = { db: {
    area_pursuit: { npcId: { find: () => null } }, town_heard: { npcId: { find: () => null } },
    world_npc: { id: { find: (id: bigint) => actors.get(id) ?? null } },
    town_routine: { key: { find: (key: string) => saves.get(key) ?? null, update: save }, insert: save }, resident_routine: { role: { find: () => null } },
    active_dialogue: { by_npc: { filter: () => [] } },
    space_portal: { id: { find: (id: number) => { const plan = portals.find(({ runtimeId }) => runtimeId === id); return plan ? { ...plan, fromSpace: plan.fromSpaceId, toSpace: plan.toSpaceId } : null; } } },
    inn_supply: { town: { find: () => snapshot === undefined ? null : { snapshot }, update: store }, insert: store },
  } } as unknown as Parameters<typeof tickResidentEconomy>[0];
  const collision = (space: number) => { if (!maps.has(space)) maps.set(space, hearthInteriorCollision(registry, space)!); return maps.get(space)!; };
  return {
    step: (tick: bigint, lead?: CalendarLead) => tickResidentEconomy(ctx, registry, tick, calendarAt(lead ?? 0n, tick), collision, (npc) => actors.set(npc.id, npc), true, false,
      undefined, undefined, undefined, undefined, ...(lead === undefined ? [] : [lead])),
    all: () => ({ actors: [...actors], saves: [...saves], snapshot }),
    person: (id: bigint) => JSON.parse([...saves.values()].find(({ npcId }) => npcId === id)!.state).person as { tick: number; levels: Record<string, number> },
    purse: () => (JSON.parse(snapshot!) as InnState).economy!,
  };
}
const START = BigInt(gardener.start), HOUR = BigInt(AUTHORITY_TICKS_PER_DAY) / 24n;

describe('the villagers on a longer day', () => {
  it('live tick for tick as before while a day lasts 46 minutes, also once the length was written down', () => {
    const before = village(), number = village(), rows = village();
    const lead: CalendarLead = [{ atTick: 0n, calendarTick: 0n, dayMinutes: 46 }];
    for (let tick = START; tick < START + HOUR; tick += 1n) { before.step(tick); number.step(tick, 0n); rows.step(tick, lead); }
    expect(number.all()).toEqual(before.all()); expect(rows.all()).toEqual(before.all());
  });
  it('are as hungry and have worked as long after an hour and a half of the day, however long that took', () => {
    const lead = changedPace(0n, START, 190), old = village(), long = village(), later = START + HOUR * 3n / 2n;
    for (let tick = START; tick <= later; tick += 1n) old.step(tick);
    for (let tick = START; tick <= tickAtCalendar(lead, later); tick += 1n) long.step(tick, lead);
    for (const { id } of [gardener, farmer]) {
      const one = old.person(id), other = long.person(id);
      expect(Math.abs(one.tick - other.tick)).toBeLessThanOrEqual(20);
      for (const need of Object.keys(one.levels)) expect(Math.abs(one.levels[need]! - other.levels[need]!), need).toBeLessThanOrEqual(20);
    }
    const shift = (one: typeof old) => one.purse().payroll!.employers.find(({ role }) => role === gardener.role)!.credits.map(({ samples }) => samples);
    expect(shift(old)).toHaveLength(1); expect(shift(old)[0]).toBeGreaterThan(100);
    expect(Math.abs(shift(long)[0]! - shift(old)[0]!)).toBeLessThanOrEqual(5);
  });
  it('do three jobs on the farm in a day of theirs, and a longer day does not make it more', () => {
    let state = openInn(registry); const farm = { household: farmer.definition, learned: false };
    const visit = (tick: number, day?: number) => { state = advanceEconomy(registry, state, { town: 'willowharbour', tick, revision: state.revision, farm, ...(day === undefined ? {} : { day }) }); };
    for (let quarter = 1; quarter <= 12; quarter += 1) visit(quarter * REAL_QUARTER_TICKS, 0);
    expect(state.economy!.shifts).toMatchObject({ farm: 0, farmJobs: 3 });
    visit(13 * REAL_QUARTER_TICKS, 1); expect(state.economy!.shifts).toMatchObject({ farm: 1, farmJobs: 1 });
  });
  it('go on by one second at most after a pause, and by nothing when somebody turns the clock', () => {
    const slow = changedPace(5n, 1_000n, 460), turned = [...slow, { atTick: 2_000n, calendarTick: 900_000n, dayMinutes: 460 }];
    expect([bodySteps(5n, 900n, 1), bodySteps(5n, 900n, 400), bodySteps(slow, 900n, 20)]).toEqual([1, 20, 20]);
    expect(bodySteps(slow, 1_500n, 20)).toBe(2); expect(bodySteps(turned, 2_010n, 20)).toBe(2);
    let sum = 0; for (let tick = 1_001n; tick <= 2_000n; tick += 1n) sum += bodySteps(slow, tick, 1); expect(sum).toBe(100);
  });
});
