import { fixtureAt } from './resident-autonomy.js';
import { present, site, type Site } from './resident-route.js';
import type { residentStep } from './residents.js';

type Plan = Parameters<typeof residentStep>[0];
type State = Parameters<typeof residentStep>[2];
type Actor = Parameters<typeof residentStep>[1];
type Step = ReturnType<typeof residentStep>;
const key = (p: Site) => [p.spaceId, p.x, p.y].join('/');

function fixture(plan: Plan, state: State, position: Site) {
  const trip = state.autonomy?.trip;
  if (!trip || !present(position, trip.destination) || !plan.sites || !plan.home) return;
  const activity = trip.offer.activity;
  if (activity === 'fish' || activity === 'service' || activity === 'visit') return;
  // Resolve against current content, including trips saved before queues existed.
  const point = plan.sites[activity].find((p) => present(position, p));
  if (point) return fixtureAt(point) ?? 'bed/' + plan.home.id;
}

export function townContention(
  rows: { plan: Plan; state: State; npc: Actor | null; held: boolean }[],
  tick: number,
) {
  const claims = new Map<string, bigint>();
  const doors = new Map<string, string>();
  const occupied = new Map<string, Set<bigint>>();
  function occupy(p: Site, id: bigint) {
    const ids = occupied.get(key(p)) ?? new Set();
    ids.add(id);
    occupied.set(key(p), ids);
  }
  for (const { plan, npc, held, state } of rows) {
    if (npc) occupy(npc, plan.id);
    if (plan.home) {
      const { enter, exit, position } = plan.home;
      for (const [door, from, to] of [
        [enter, 0, position.spaceId],
        [exit, position.spaceId, 0],
      ] as const) {
        doors.set(key(site(from, door.fromTileX, door.fromTileY)), 'door/' + enter.runtimeId);
        doors.set(key(site(to, door.toTileX, door.toTileY)), 'door/' + enter.runtimeId);
      }
    }
    if (
      !npc ||
      held ||
      state.autonomy?.queue ||
      (!state.person.current && !npc.moving && npc.wanderDirection !== 'waiting')
    )
      continue;
    const id = fixture(plan, state, npc);
    if (!id) continue;
    // Repair overlapping legacy activities before either can complete twice.
    if (claims.has(id)) {
      state.person.current = null;
      state.bed = '';
      state.autonomy!.queue = { resource: id, since: tick };
    } else claims.set(id, plan.id);
  }
  return (plan: Plan, state: State, npc: Actor, next: Step, held: boolean) => {
    const a = state.autonomy!;
    const resource = held ? undefined : fixture(plan, state, next);
    const crossing = next.spaceId !== npc.spaceId;
    const door = doors.get(key(next));
    const landing = occupied.get(key(next));
    const blocked = (id: string) => claims.has(id) && claims.get(id) !== plan.id;
    const wait =
      resource && blocked(resource)
        ? resource
        : door && !present(npc, next) && (blocked(door) || landing?.size)
          ? door
          : undefined;
    if (wait) {
      if (a.queue?.resource !== wait) a.queue = { resource: wait, since: tick };
      state.person.current = null;
      state.bed = '';
      // residentStep may already have consumed the last waypoint or portal.
      if (!present(npc, next) && !crossing) state.path.unshift({ x: next.x, y: next.y });
      a.thought = 'I am waiting my turn.';
      return {
        x: npc.x,
        y: npc.y,
        spaceId: npc.spaceId,
        moving: false,
        facing: npc.facing,
        wanderDirection: 'waiting',
      };
    }
    delete a.queue;
    if (resource) claims.set(resource, plan.id);
    if (door && crossing) claims.set(door, plan.id);
    occupied.get(key(npc))?.delete(plan.id);
    occupy(next, plan.id);
    return next;
  };
}
