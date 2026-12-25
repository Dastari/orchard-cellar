import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseContentDefinition } from './content/definitions.js';
import { validateContentDefinitions } from './content/validate.js';
import { positionCollides } from './movement.js';
import { newPlayerStart, standingRoom, startTileIn } from './start-place.js';
import { TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle } from './state.js';
import { leadsAway } from './survival-world.js';

const registry = bootstrapContentRegistry(), start = newPlayerStart(registry)!;
const everywhere = () => true, tile = (value: number) => Math.floor(value / TILE_SIZE_FIXED);

describe('where a new character begins', () => {
  it('is within sight of somebody who has a quest for everybody', () => {
    const { home } = registry.npcs.get('npc:marlow')!, first = registry.quests.get('quest:marlow_important_book')!;
    expect(first.giver).toBe('npc:marlow'); expect(first.prerequisites ?? []).toEqual([]);
    expect(start.spaceId).toBe(home.spaceId);
    for (let turn = 0; turn < 60; turn += 1) {
      const at = startTileIn(start, everywhere, turn)!;
      expect(Math.max(Math.abs(at.tileX - home.tileX), Math.abs(at.tileY - home.tileY))).toBeLessThanOrEqual(8);
    }
  });

  it('gives characters different ground, and never runs out of it', () => {
    const tiles = Array.from({ length: 500 }, (_, turn) => startTileIn(start, everywhere, turn)!), some = new Set(tiles.map(({ tileX, tileY }) => `${tileX},${tileY}`));
    expect(some.size).toBeGreaterThan(20); expect(tiles[some.size]).toEqual(tiles[0]);
  });

  it('keeps away from what is built there, and gives up when all of it is', () => {
    const wall = (tileX: number) => tileX > tile(start.x);
    for (let turn = 0; turn < 40; turn += 1) expect(startTileIn(start, wall, turn)!.tileX).toBeGreaterThan(tile(start.x));
    const first = startTileIn(start, everywhere, 0)!;
    expect(startTileIn(start, everywhere, 0, new Set([`${first.tileX},${first.tileY}`]))).not.toEqual(first);
    expect(startTileIn(start, () => false, 3)).toBeNull();
  });

  it('looks at the things of a large land a few times for one character, not again for every tile (BUG-251)', () => {
    let seed = 7, asked = 0; const chance = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below; };
    const size = 128, things: CollisionObstacle[] = Array.from({ length: 4000 }, () => {
      const left = chance(size * TILE_SIZE_FIXED), top = chance(size * TILE_SIZE_FIXED), wide = chance(20) === 0 ? 24 : 1;
      return { get left() { asked += 1; return left; }, top, right: left + wide * (40 + chance(200)), bottom: top + 40 + chance(200) };
    });
    const ground: CollisionMap = { width: size, height: size, blocked: Uint8Array.from({ length: size * size }, () => Number(chance(9) === 0)), obstacles: things };
    const room = standingRoom(ground), slow = (tileX: number, tileY: number) => !positionCollides({ x: (tileX + 0.5) * TILE_SIZE_FIXED, y: (tileY + 0.5) * TILE_SIZE_FIXED }, ground);
    const place = { spaceId: 0, x: 64 * TILE_SIZE_FIXED, y: 64 * TILE_SIZE_FIXED, radiusFixed: 4 * TILE_SIZE_FIXED } as typeof start;
    const begin = (open: typeof room) => { asked = 0; const tile = startTileIn(place, (tileX, tileY) => leadsAway(open, tileX, tileY), 5); return { tile, asked }; };
    const before = begin(slow), after = begin(room);
    expect(after.tile).not.toBeNull(); expect(after.tile).toEqual(before.tile);
    // Before, every step of every walk went through the whole land.
    expect(before.asked).toBeGreaterThan(things.length * 100); expect(after.asked).toBeLessThan(things.length * 20);
    // The answers are the same everywhere, also beyond the land, and a second question asks nothing.
    for (let tileY = -3; tileY < size + 3; tileY += 1) for (let tileX = -3; tileX < size + 3; tileX += 1) if (room(tileX, tileY) !== slow(tileX, tileY)) throw new Error(`${tileX},${tileY}`);
    asked = 0; room(64, 64); expect(asked).toBe(0);
  });

  it('is left open by content that names no place, and refuses one that is not there', () => {
    const all = bootstrapContentDefinitions(), loadout = all.find(({ kind }) => kind === 'loadout')!, changed = (place?: string) => { const rest: Record<string, unknown> = { ...loadout }; delete rest['start']; return parseContentDefinition('loadout', { ...rest, ...(place === undefined ? {} : { start: place }) }); };
    const old = changed(); expect(newPlayerStart({ ...registry, loadouts: new Map([[old.id, old]]) as never })).toBeNull();
    const lost = validateContentDefinitions(all.map((entry) => entry.id === loadout.id ? changed('place:nowhere') : entry), { authoredIds: 'all' });
    expect(lost.errors.map(({ path }) => path)).toContain('start');
    expect(() => changed('marlow')).toThrow('invalid place');
  });
});
