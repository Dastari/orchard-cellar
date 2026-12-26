import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, roomPlanCollisionForSpace, TILE_SIZE_FIXED as tile } from '@orchard/sim';
import { placeKey, taproom } from './inn-company.js';
import { present, route, site } from './resident-route.js';
import * as routes from './resident-route.js';

it('builds the room once across duty changes without spending a resident route', ({ onTestFinished }) => {
  const registry = bootstrapContentRegistry();
  const { spaceId } = registry.spaces.get('space:willow_inn')!;
  const planner = vi.spyOn(routes, 'route');
  onTestFinished(() => { planner.mockRestore(); });
  const room = taproom(registry, spaceId);
  expect(room?.places).toHaveLength(11);
  expect(planner).not.toHaveBeenCalled();
  expect(taproom({ ...registry, npcs: new Map(registry.npcs) }, spaceId)).toBe(room);
});

it('keeps the eleven public seats reachable and the aisles open when the inn fills', () => {
  const registry = bootstrapContentRegistry();
  const { spaceId, roomPlan } = registry.spaces.get('space:willow_inn')!;
  const { places, standing, byGoal } = taproom(registry, spaceId)!;
  expect(places).toHaveLength(11);
  expect(places.filter(p => p.facing === 'up')).toHaveLength(3);
  expect(places.some(p => p.facing === 'right')).toBe(true);
  expect(byGoal.size).toBe(places.length + standing.length);
  const entry = site(spaceId, ...roomPlan!.arrival);
  const map = roomPlanCollisionForSpace(registry, spaceId)!;
  for (const p of byGoal.values()) {
    expect(route(map, entry, p.via ?? p).length, placeKey(p)).toBeGreaterThan(0);
    expect(route(map, p, entry).length, placeKey(p)).toBeGreaterThan(0);
    expect(p.near.length).toBeGreaterThan(0);
    expect(p.x).not.toBe(entry.x);
  }
  // Even with every standing place treated as solid, players can reach
  // the counter, the kitchen and the four bedroom thresholds.
  const busy = { ...map, blocked: map.blocked.slice() };
  for (const p of standing) busy.blocked[Math.floor(p.y / tile) * map.width + Math.floor(p.x / tile)] = 1;
  for (const [x, y] of [roomPlan!.house!.approach, [16, 17], [10, 17], [22, 13], [7, 23], [26, 23]] as const) {
    const goal = site(spaceId, x, y);
    expect(route(busy, entry, goal).length, placeKey(goal)).toBeGreaterThan(0);
    expect(standing.some(p => present(p, goal))).toBe(false);
  }
});
