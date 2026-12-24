import { describe, expect, it } from 'vitest';
import { createDayRows } from './map-change-day-rows.js';

type Answer = { tables: Record<string, object[]>; refused: string[] };
const TREES = Array.from({ length: 30 }, (_, id) => ({ id, kind: 'tree_oak', tileX: id, tileY: 5 })), GOOD: Answer = { tables: { world_resource: TREES, world_chest: [{ id: 1 }], world_item: [{ id: 2 }] }, refused: ['player_spawn'] };
/** Every table refused: this is what a key that has run out looks like. */
const SHUT: Answer = { tables: {}, refused: ['world_resource', 'world_chest', 'world_item', 'player_spawn'] };
/** The world's own answer has every table, but no wild tree. */
const THINGS = { world_resource: [], world_chest: [], world_item: [], player_spawn: [{ tileX: 1, tileY: 2 }] };
function world(...answers: Answer[]) {
  const said: string[] = []; let reads = 0, pauses = 0;
  const rows = createDayRows({ read: async () => answers[Math.min(reads++, answers.length - 1)]!, things: async () => THINGS, say: text => said.push(text), pause: async () => { pauses += 1; }, tries: 3 });
  return { rows, said, reads: () => reads, pauses: () => pauses };
}

describe('the rows of the day', () => {
  it('takes from the world what nobody but the owner can read, and says so once', async () => {
    const { rows, said } = world(GOOD);
    const { tables, refused } = await rows(); expect(tables.world_resource).toHaveLength(30); expect(tables.player_spawn).toEqual([{ tileX: 1, tileY: 2 }]); expect(refused).toEqual([]);
    await rows(); expect(said).toEqual(['the world names the places in these tables itself: player_spawn']);
  });

  it('stops when a table that it could read before is refused, and never takes the short answer for it', async () => {
    const { rows, reads } = world(GOOD, SHUT); await rows();
    await expect(rows()).rejects.toThrow(/nothing was published: world_resource is refused, world_chest is refused, world_item is refused\. Has the key run out\?/u);
    expect(reads()).toBe(4);
  });

  it('goes on when the key is fresh again', async () => {
    const { rows, pauses } = world(GOOD, SHUT, SHUT, GOOD); await rows();
    expect((await rows()).tables.world_resource).toHaveLength(30); expect(pauses()).toBe(2);
  });

  it('never makes a map without the wild trees, not even with the first reading', async () => {
    await expect(world(SHUT).rows()).rejects.toThrow('world_resource is refused');
  });

  it('stops when a full table comes back empty, but lets somebody pick up the last thing', async () => {
    const none = world(GOOD, { ...GOOD, tables: { ...GOOD.tables, world_resource: [] } }); await none.rows();
    await expect(none.rows()).rejects.toThrow('world_resource is empty and had 30 rows');
    const last = world(GOOD, { ...GOOD, tables: { ...GOOD.tables, world_item: [] } }); await last.rows();
    expect((await last.rows()).tables.world_item).toEqual([]); expect(last.reads()).toBe(3);
  });
});
