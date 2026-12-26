import { expect, it } from 'vitest';
import {
  AUTHORITY_TICKS_PER_DAY as day, bootstrapContentRegistry, dayProgressAtClockTime, hearthInteriorCollision, hearthLobbyCollision,
  roomPlanCollisionForSpace, runtimeSpacePortalPlans, type CollisionMap,
} from '@orchard/sim';
import { calendarAt, changedPace, tickAtCalendar } from '@orchard/sim/calendar-pace';
import { townKey } from '@orchard/sim/living/towns';
import type { WorldReducerContext } from './index.js';
import { newRoutine, residentRoster } from './residents.js';
import { tickTownResidents } from './town-authority.js';
import { present } from './resident-route.js';

const registry = bootstrapContentRegistry();
const roster = residentRoster(registry);
const inn = roster.find(p => p.role === 'cook')!.post.spaceId;
const at = (hour: number) => BigInt(Math.round(dayProgressAtClockTime(hour) * day));
const portals = runtimeSpacePortalPlans(registry);
const maps = new Map<number, CollisionMap | null>([
  [roster.find(p => p.role === 'delve_quartermaster')!.post.spaceId, hearthLobbyCollision()],
  [0, { width: 640, height: 640, blocked: new Uint8Array(640 * 640), elevations: new Int16Array(640 * 640) }],
]);
function collision(space: number) {
  if (!maps.has(space)) maps.set(space, hearthInteriorCollision(registry, space) ?? roomPlanCollisionForSpace(registry, space));
  return maps.get(space) ?? null;
}

type Row = { key: string; state: string; lastTick: bigint; calendarTick: bigint };

it.each([[46, 46], [200, 200], [200, 46]])('finds company and sleeps at home (%i to %i minutes)', (minutes, next) => {
  let lead = changedPace(0n, 0n, minutes);
  const clock = (hour: number) => tickAtCalendar(lead, at(hour));
  const saved = new Map<string, Row>();
  const key = (id: bigint) => townKey('willowharbour', 'resident', String(id));
  const save = (row: Row) => saved.set(row.key, row);
  const start = (p: typeof roster[number], hour: number) => {
    const state = newRoutine(p.id);
    state.person.levels.belonging = 0;
    state.person.urgent = ['belonging'];
    save({ key: key(p.id), state: JSON.stringify(state), lastTick: clock(hour) - 1n, calendarTick: at(hour) - 1n });
    const home = p.end < Number(at(hour));
    return { ...(home ? p.home!.position : p.post), id: p.id, residentAction: '', health: 100, facing: 'down', moving: false, wanderDirection: home ? 'home' : 'working' };
  };
  const keeper = roster.find(p => p.role === 'storekeeper')!;
  const actors = new Map(roster.map(p => [p.id, start(p, 14)]));
  const ctx = { db: {
    resident_routine: { role: { find: () => null } },
    town_routine: { key: { find: (k: string) => saved.get(k), update: save }, insert: save },
    world_npc: { id: { find: (id: bigint) => actors.get(id) } },
    active_dialogue: { by_npc: { filter: () => [] } },
    space_portal: { id: { find: (id: number) => {
      const p = portals.find(row => row.runtimeId === id);
      return p && { ...p, fromSpace: p.fromSpaceId, toSpace: p.toSpaceId };
    } } },
  } } as unknown as WorldReducerContext;
  const routine = (id: bigint): ReturnType<typeof newRoutine> => JSON.parse(saved.get(key(id))!.state);
  const visitors = new Set<bigint>();
  const tick = (t: bigint) => tickTownResidents(ctx, registry, t, calendarAt(lead, t), collision,
    row => actors.set(row.id, row), true, undefined, {
      onSocialEncounter: event => { if (event.destination.spaceId === inn) visitors.add(event.npcId); },
    }, 'additional', lead);

  // The general store stays open until one. Its keeper can talk at a stall on the scheduled break.
  const breakEnd = clock(14.5);
  for (let t = clock(14); t < breakEnd; t++) {
    tick(t);
    if (t % 100n === 0n && routine(keeper.id).person.levels.belonging > 0) break;
  }
  expect(routine(keeper.id).person.levels.belonging).toBeGreaterThan(0);

  // Start at the evening shift change with the earlier workers already home.
  for (const p of roster) {
    if (p !== keeper) actors.set(p.id, start(p, 21));
    else Object.assign(actors.get(p.id)!, p.post, { moving: false, wanderDirection: 'working' });
  }
  let mostSeated = 0;
  let close = clock(22);
  let changed = false;
  for (let t = clock(21); t < close; t++) {
    tick(t);
    if (t % 20n === 0n) {
      const seated = [...actors.values()].filter(n => n.spaceId === inn && !n.moving && n.residentAction === 'rest');
      mostSeated = Math.max(mostSeated, seated.length);
      expect(new Set(seated.map(n => [n.x, n.y].join('/'))).size).toBe(seated.length);
    }
    if (minutes !== next && !changed && visitors.size) {
      // Shorten a running day while other guests are still travelling.
      lead = changedPace(lead, t, next);
      close = clock(22);
      changed = true;
    }
    if (t % 100n === 0n && roster.every(p => routine(p.id).person.levels.belonging > 0)) break;
  }
  expect(mostSeated).toBe(11);
  expect(changed).toBe(minutes !== next);
  expect(present(actors.get(keeper.id)!, keeper.post)).toBe(true);
  expect([...visitors].some(id => roster.find(p => p.id === id)!.home!.position.spaceId !== inn)).toBe(true);
  expect(roster.filter(p => !routine(p.id).person.levels.belonging).map(p => p.role)).toEqual([]);
  // Walk home at closing, including through the inn door. Only the
  // storekeeper has a fixed late shift when no newcomer is waiting.
  for (const hour of [22, 1]) {
    const bedtime = clock(hour);
    const due = roster.filter(p => p !== keeper || hour === 1);
    const awake = () => due.filter(p => routine(p.id).bed !== p.home!.id);
    for (let t = bedtime; t < bedtime + 2400n; t++) {
      tick(t);
      if (t % 100n === 0n && !awake().length) break;
    }
    expect(awake().map(p => p.role)).toEqual([]);
    if (hour === 22) expect(present(actors.get(keeper.id)!, keeper.post)).toBe(true);
  }
}, 60_000);
