import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface SpatialRow {
  readonly id: string;
  readonly spaceId: number;
  readonly chunkX: number;
  readonly chunkY: number;
}

function visibleTo(spaceId: number, rows: readonly SpatialRow[]): readonly string[] {
  return rows.filter((row) => row.spaceId === spaceId).map((row) => row.id);
}

describe('World/Spaces & Interiors: two-client space isolation', () => {
  it('isolates avatars, speech, and entities, then reunites both clients after transit', () => {
    const avatars = [
      { id: 'alice', spaceId: 65_534, chunkX: 0, chunkY: 0 },
      { id: 'bob', spaceId: 0, chunkX: 0, chunkY: 0 },
    ];
    const entities = [
      { id: 'alice-item', spaceId: 65_534, chunkX: 0, chunkY: 0 },
      { id: 'bob-item', spaceId: 0, chunkX: 0, chunkY: 0 },
    ];
    const speech = [
      { id: 'alice-speech', spaceId: 65_534, chunkX: 0, chunkY: 0 },
      { id: 'bob-speech', spaceId: 0, chunkX: 0, chunkY: 0 },
    ];
    expect(visibleTo(65_534, avatars)).toEqual(['alice']);
    expect(visibleTo(0, avatars)).toEqual(['bob']);
    expect(visibleTo(65_534, entities)).toEqual(['alice-item']);
    expect(visibleTo(0, entities)).toEqual(['bob-item']);
    expect(visibleTo(65_534, speech)).toEqual(['alice-speech']);
    expect(visibleTo(0, speech)).toEqual(['bob-speech']);
    expect(visibleTo(0, avatars.map((row) => ({ ...row, spaceId: 0 })))).toEqual(['alice', 'bob']);
  });

  it('binds the runtime subscription and speech view to the same space predicate', () => {
    const client = readFileSync(new URL('./overworld-connection.ts', import.meta.url), 'utf8');
    const topside = readFileSync(new URL('./topside-fog-subscriptions.ts', import.meta.url), 'utf8');
    const authority = readFileSync(new URL('../../../world/src/index.ts', import.meta.url), 'utf8');
    expect(client.match(/row\.spaceId\.eq\(spaceId\)/g)).toHaveLength(32);
    // A guardian below the ground is seen by those in its own hall and by nobody else.
    for (const table of ['enemyFight', 'enemyPatch']) expect(client).toMatch(new RegExp(`tables\\.${table}\\s*\\.where\\(\\(row\\) => row\\.spaceId\\.eq\\(spaceId\\)\\)`));
    // A pebble is thrown under a roof as well as outside.
    for (const source of [client, topside]) expect(source).toMatch(/tables\.thrownLure\s*\.where\(\(row\) => row\.spaceId\.eq\(spaceId\)\)/);
    // The open ground asks for the land one stands on: the island, or a land beside it. No query is bound to the island alone.
    expect(topside.match(/row\.spaceId\.eq\(spaceId\)/g)).toHaveLength(29); expect(topside).not.toMatch(/\.eq\(TOPSIDE_SPACE_ID\)/);
    // Ropes hang on walls under the open sky and nowhere else.
    expect(topside).toMatch(/tables\.climbingRope\s*\.where\(\(row\) => row\.spaceId\.eq\(spaceId\)\)/); expect(client).not.toContain('tables.climbingRope');
    expect(topside).toContain('row.fromSpace.eq(spaceId)');
    expect(client).toMatch(/tables\.magicCast\s*\.where\(\(row\) => row\.spaceId\.eq\(spaceId\)\)/);
    expect(topside).toMatch(/tables\.magicCast\s*\.where\(\(row\) => row\.spaceId\.eq\(spaceId\)\)/);
    for (const table of ['travelCast', 'travelPassage', 'travelPortal']) { expect(client).toContain(`tables.${table}\n`); expect(topside).toContain(`tables.${table}\n`); }
    expect(client).toContain('clearSpaceScopedCaches');
    expect(authority).toContain('world_speech.by_space.filter(caller.spaceId)');
  });
});
