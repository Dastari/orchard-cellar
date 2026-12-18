import { expect, it } from 'vitest';
import {
  activeHearthLobbyDefinition,
  bootstrapContentRegistry,
  HEARTH_DELVE_APPROACH,
  hearthLobbyCollision,
  hearthLobbyPortalApproachClear,
  positionCollides,
  runtimeSpacePortalPlans,
  TILE_SIZE_FIXED,
} from '@orchard/sim';
import { route, site } from '../packages/world/src/resident-route.js';

it('connects the cliff to the safe lobby and back without passing through a private run', () => {
  const registry = bootstrapContentRegistry();
  const lobby = activeHearthLobbyDefinition(registry)!;
  const portals = runtimeSpacePortalPlans(registry);
  expect(new Set(portals.map((p) => p.runtimeId)).size).toBe(portals.length);
  const links = portals.filter((p) => p.fromSpaceId === lobby.spaceId || p.toSpaceId === lobby.spaceId);
  expect(links).toHaveLength(2);
  const { arrival, exit } = lobby.points;
  const { threshold, return: outside } = HEARTH_DELVE_APPROACH;
  const enter = links.find((p) => p.fromSpaceId === 0)!;
  const leave = links.find((p) => p.toSpaceId === 0)!;
  expect(enter).toMatchObject({
    fromTileX: threshold.tileX, fromTileY: threshold.tileY,
    toSpaceId: lobby.spaceId, toTileX: arrival.tileX, toTileY: arrival.tileY,
  });
  expect(leave).toMatchObject({
    fromSpaceId: lobby.spaceId, fromTileX: exit.tileX, fromTileY: exit.tileY,
    toTileX: outside.tileX, toTileY: outside.tileY,
  });
  const map = hearthLobbyCollision(registry, lobby.spaceId)!;
  const landing = { x: (arrival.tileX + .5) * TILE_SIZE_FIXED, y: (arrival.tileY + .5) * TILE_SIZE_FIXED };
  expect(positionCollides(landing, map)).toBe(false);
  expect(hearthLobbyPortalApproachClear(landing, leave, map)).toBe(true);
  const post = registry.npcs.get('npc:delve_quartermaster')!.home;
  const counter = site(post.spaceId, post.tileX, post.tileY);
  expect(post.spaceId).toBe(lobby.spaceId);
  expect(route(map, site(lobby.spaceId, arrival.tileX, arrival.tileY), counter).length).toBeGreaterThan(0);
  expect(route(map, counter, site(lobby.spaceId, exit.tileX, exit.tileY)).length).toBeGreaterThan(0);
});
