import { activeHearthLobbyDefinition, bootstrapContentRegistry, HEARTH_LOBBY_SPACE_ID } from '@orchard/sim';
import { terrainForSpace } from '@orchard/engine/terrain';
import { describe, expect, it } from 'vitest';
import { delveLobbyRoom } from './delve-lobby.js';

const registry = bootstrapContentRegistry(), lobby = activeHearthLobbyDefinition(registry)!;
const space = [...registry.spaces.values()].find(row => row.spaceId === HEARTH_LOBBY_SPACE_ID)!;
const terrain = terrainForSpace(space, 1, 1, registry);

describe('the hall above the Delve', () => {
  it('stands on the ground of the Delve and is dressed the same for everybody', () => {
    expect(terrain.delveGround?.theme).toBe('cave');
    const room = delveLobbyRoom(terrain, lobby)!, { decor, elevations, width } = room.layout;
    expect(delveLobbyRoom(terrain, lobby)).toBe(room);
    for (const kind of ['torch', 'glow', 'drip', 'dust', 'bats']) expect(decor.some(one => one.kind === kind), kind).toBe(true);
    // Torches and what grows there hang on the rock; everything else lies on the floor, and nothing lies on what one uses.
    for (const one of decor) expect(elevations[one.tileY * width + one.tileX], JSON.stringify(one)).toBe(one.kind === 'torch' || one.kind === 'hanging' ? 1 : 0);
    const used = Object.values(lobby.points);
    for (const one of decor) expect(used.some(point => point.tileX === one.tileX && point.tileY === one.tileY), JSON.stringify(one)).toBe(false);
  });
  it('is no room of a run: it has no fixtures', () => { expect(delveLobbyRoom(terrain, lobby)!.layout.fixtures).toEqual([]); });
});
