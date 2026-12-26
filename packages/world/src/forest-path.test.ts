import { expect, it, vi } from 'vitest';
vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { PLAYER_HITBOX_FOOT_OFFSET, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { forestBit, marked } from '@orchard/sim/forest-path';
import { ownForest, rememberForest } from './forest-path.js';
import type { WorldReducerContext } from './index.js';
import type { LiveIslandStaticView } from './content/chunk-authority-runtime.js';

it('remembers each foot tile once, in private 32 byte squares, and clears party status on exit', () => {
  type Row = { id: string; square: number; identity: unknown; bits: number[] };
  const rows = new Map<string, Row>(), inside = new Set<unknown>();
  let writes = 0;
  const put = (row: Row) => { rows.set(row.id, row); writes++; };
  const db = {
    player_forest_known: { id: { find: (id: string) => rows.get(id) ?? null, update: put }, insert: put,
      by_identity: { filter: (who: unknown) => [...rows.values()].filter(row => row.identity === who) } },
    player_in_forest: { identity: { find: (who: unknown) => inside.has(who), delete: (who: unknown) => inside.delete(who) },
      insert: (row: { identity: unknown }) => inside.add(row.identity) },
  };
  const me = { toHexString: () => 'one' }, ctx = { sender: me, db } as unknown as WorldReducerContext;
  const map = { covered: (x: number, y: number) => y === 15 && x >= 14 } as LiveIslandStaticView;
  const at = (x: number) => ({ spaceId: TOPSIDE_SPACE_ID, x: x * TILE_SIZE_FIXED, y: 16 * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET });
  for (const x of [14, 15, 16, 17, 16, 15, 14]) rememberForest(ctx, map, ctx.sender, at(x - 1), at(x));
  expect(writes).toBe(4);
  expect(inside.has(me)).toBe(true);
  const [{ steps, squares }] = ownForest(ctx) as [ReturnType<typeof ownForest>[number]];
  expect(steps).toBe(3);
  expect(squares.map(s => s.bits.length)).toEqual([32, 32]);
  expect(marked(squares[0]!.bits, forestBit(15, 15))).toBe(true);
  expect(ownForest({ db, sender: {} } as unknown as WorldReducerContext)[0]!.squares).toEqual([]);
  rememberForest(ctx, map, ctx.sender, at(14), at(13));
  expect(inside.size).toBe(0);
});
