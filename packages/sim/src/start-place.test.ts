import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseContentDefinition } from './content/definitions.js';
import { validateContentDefinitions } from './content/validate.js';
import { newPlayerStart, startTileIn } from './start-place.js';
import { TILE_SIZE_FIXED } from './state.js';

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

  it('is left open by content that names no place, and refuses one that is not there', () => {
    const all = bootstrapContentDefinitions(), loadout = all.find(({ kind }) => kind === 'loadout')!, changed = (place?: string) => { const { start: _, ...rest } = loadout as unknown as Record<string, unknown>; return parseContentDefinition('loadout', { ...rest, ...(place === undefined ? {} : { start: place }) }); };
    const old = changed(); expect(newPlayerStart({ ...registry, loadouts: new Map([[old.id, old]]) as never })).toBeNull();
    const lost = validateContentDefinitions(all.map((entry) => entry.id === loadout.id ? changed('place:nowhere') : entry), { authoredIds: 'all' });
    expect(lost.errors.map(({ path }) => path)).toContain('start');
    expect(() => changed('marlow')).toThrow('invalid place');
  });
});
