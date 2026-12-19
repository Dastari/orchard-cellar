import * as residents from './residents.js';
import { tickTownResidents } from './town-authority.js';
import { townKey } from '@orchard/sim/living/towns';
import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, playerHitboxBounds, type CollisionObstacle } from '@orchard/sim';
import * as routes from './resident-route.js';
import { newRoutine, residentRoster, residentStep } from './residents.js';
import { townContention } from './town-contention.js';

const roster = residentRoster(bootstrapContentRegistry());
const guide = roster.find((p) => p.role === 'harbour_guide')!;
const { enter, position } = guide.home!;
const landing = routes.site(position.spaceId, enter.toTileX, enter.toTileY);
const threshold = routes.site(0, enter.fromTileX, enter.fromTileY);
function row(id: bigint, point = landing) {
  return {
    plan: { ...guide, id },
    state: newRoutine(id),
    npc: { ...point, id, health: 100, facing: 'down', moving: false, wanderDirection: 'walking' },
    held: false,
  };
}

it('keeps duplicate landing occupants counted, including a held NPC, until the last leaves', () => {
  const a = row(1n),
    b = row(2n),
    c = row(3n, threshold);
  b.held = true;
  const rows = [a, b, c];
  const step = townContention(rows, 1);
  a.npc = { ...a.npc, ...step(a.plan, a.state, a.npc, { ...a.npc, ...position }, false) };
  const crossing = { ...c.npc, ...landing };
  expect(step(c.plan, c.state, c.npc, crossing, false)).toMatchObject(threshold);
  b.npc = { ...b.npc, ...position };
  expect(townContention(rows, 2)(c.plan, c.state, c.npc, crossing, false)).toMatchObject(landing);
});

it('clears a landing without a second search and rechecks the swept footprint after reload', () => {
  const a = row(1n);
  const obstacles: CollisionObstacle[] = Array(40).fill(playerHitboxBounds(position));
  const map = { width: 64, height: 64, blocked: new Uint8Array(64 ** 2), obstacles };
  const search = vi.spyOn(routes, 'route');
  const step = (held = false) =>
    residentStep(
      a.plan,
      a.npc,
      a.state,
      guide.end,
      1,
      held,
      () => null,
      () => map,
      () => false,
    );
  try {
    expect(step(true)).toMatchObject({ ...landing, moving: false });
    const before = JSON.stringify(a.state);
    const first = step();
    expect(first.moving).toBe(true);
    a.state = JSON.parse(before);
    expect(step()).toEqual(first);
    a.npc = { ...a.npc, ...first };
    a.state = JSON.parse(JSON.stringify(a.state));
    const bounds = playerHitboxBounds(first);
    obstacles.push({ ...bounds, top: bounds.top - 1, bottom: bounds.top - 1 });
    expect(step()).toMatchObject({ moving: false, wanderDirection: 'blocked' });
    expect(search).not.toHaveBeenCalled();
  } finally {
    search.mockRestore();
  }
});

it('admits the oldest table waiter first across reload, then serves the next on release', () => {
  const table = guide.sites!.meal[0]!;
  const rows = [row(1n, table), row(2n, table), row(3n, table)];
  const registry = bootstrapContentRegistry();
  const rosterSpy = vi.spyOn(residents, 'residentRoster').mockReturnValue(rows.map((r) => r.plan));
  const saved = new Map<string, { state: string; lastTick: bigint; calendarTick: bigint }>();
  const key = (id: bigint) => townKey('willowharbour', 'resident', String(id));
  const save = (r: { key: string; state: string; lastTick: bigint; calendarTick: bigint }) =>
    saved.set(r.key, r);
  const held = new Set<bigint>();
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => rows.find((r) => r.plan.id === id)!.npc } },
      active_dialogue: { by_npc: { filter: (id: bigint) => (held.has(id) ? [{}] : []) } },
      town_routine: { key: { find: (k: string) => saved.get(k), update: save }, insert: save },
    },
  } as unknown as Parameters<typeof tickTownResidents>[0];
  const map = { width: 64, height: 64, blocked: new Uint8Array(64 ** 2) };
  const read = (id: bigint) => JSON.parse(saved.get(key(id))!.state);
  const tick = (t: number) =>
    tickTownResidents(
      ctx,
      registry,
      BigInt(t),
      BigInt(guide.end + t),
      () => map,
      (actor) => {
        const r = rows.find((r) => r.plan.id === actor.id)!;
        r.npc = { ...r.npc, ...actor };
      },
      true,
    );
  try {
    for (const { plan, state } of rows) {
      const offer = { activity: 'meal' as const, id: 'meal', durationTicks: 60 };
      state.autonomy!.trip = { offer, destination: table, counterpart: '' };
      state.autonomy!.decision = ['home', plan.stationRole, false, false, false, false].join('/');
      state.autonomy!.reconsider = 100;
      if (plan.id === 1n) state.person.current = { offer, endTick: 60 };
      save({
        key: key(plan.id),
        state: JSON.stringify(state),
        lastTick: 0n,
        calendarTick: BigInt(guide.end),
      });
    }
    held.add(3n);
    tick(1);
    held.delete(3n);
    // Restore the later arrival's intent after dialogue.
    const later = read(3n);
    later.autonomy.decision = rows[2]!.state.autonomy!.decision;
    saved.get(key(3n))!.state = JSON.stringify(later);
    tick(2);
    expect(read(2n).autonomy.queue.since).toBe(1);
    expect(read(3n).autonomy.queue.since).toBe(2);
    held.add(1n);
    tick(3);
    expect(read(2n).person.current.offer.activity).toBe('meal');
    expect(read(3n).person.current).toBeNull();
    held.add(2n);
    tick(4);
    expect(read(3n).person.current.offer.activity).toBe('meal');
    expect(read(3n).autonomy.queue).toBeUndefined();
  } finally {
    rosterSpy.mockRestore();
  }
});

it('preserves the first denied search tick through restart and drops it on progress or hold', () => {
  const a = row(1n, routes.site(position.spaceId, 10, 10));
  const map = { width: 64, height: 64, blocked: new Uint8Array(64 ** 2) };
  function tick(t: number, budget: boolean, held = false) {
    const coordinate = townContention([a], t);
    const next = residentStep(
      a.plan,
      a.npc,
      a.state,
      guide.end,
      t,
      held,
      () => null,
      () => map,
      () => budget,
    );
    return coordinate(a.plan, a.state, a.npc, next, held);
  }
  expect(tick(1, false).wanderDirection).toBe('waiting');
  const saved = JSON.stringify(a.state);
  a.state = JSON.parse(saved);
  tick(2, false);
  expect(a.state.autonomy?.queue).toEqual({ resource: 'route', since: 1 });
  expect(tick(3, true).moving).toBe(true);
  expect(a.state.autonomy?.queue).toBeUndefined();
  a.state = JSON.parse(saved);
  expect(tick(2, true, true).moving).toBe(false);
  expect(a.state.autonomy?.queue).toBeUndefined();
});

it('treats an enclosed site as a failed route with cooldown, not a queue waiter', () => {
  const a = row(1n, routes.site(position.spaceId, 10, 10));
  const blocked = new Uint8Array(64 ** 2).fill(1);
  blocked[10 * 64 + 10] = 0;
  const map = { width: 64, height: 64, blocked };
  const budget = vi.fn(() => true);
  for (const tick of [1, 2]) {
    const coordinate = townContention([a], tick);
    const next = residentStep(
      a.plan,
      a.npc,
      a.state,
      guide.end,
      tick,
      false,
      () => null,
      () => map,
      budget,
    );
    expect(coordinate(a.plan, a.state, a.npc, next, false).wanderDirection).toBe('blocked');
    expect(a.state.autonomy?.queue).toBeUndefined();
  }
  expect(budget).toHaveBeenCalledTimes(1);
});
