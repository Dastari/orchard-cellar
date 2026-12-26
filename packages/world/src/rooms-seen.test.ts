vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL, PLAYER_HITBOX_FOOT_OFFSET, type ContentRegistry } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';
import { ownRoomsSeenRows, rememberRoom } from './rooms-seen.js';

const TOWER = 65_518, known = bootstrapContentRegistry(), room = (id: string, left: number) => ({ id, shapes: [[left, 32, left + 64, 96]], height: 48, wall: 'panelled', floor: 'boards' });
const registry = (dark: boolean, ...rooms: ReturnType<typeof room>[]) => ({ ...known, spaces: new Map([...known.spaces].map(([id, space]) => [id, space.spaceId === TOWER ? { ...space, roomPlan: { ...(dark ? { dark } : {}), arrival: [3, 4], exit: [3, 4], rooms, doors: [] } } : space])) }) as unknown as ContentRegistry;
type Row = { id: string; identity: { toHexString(): string }; spaceId: number; rooms: string[] };
function world() {
  const rows = new Map<string, Row>(), find = vi.fn((id: string) => rows.get(id) ?? null), put = (row: Row) => { rows.set(row.id, row); };
  const db = { player_rooms_seen: { insert: put, id: { find, update: put }, by_identity: { filter: (who: unknown) => [...rows.values()].filter(({ identity }) => identity === who) } } };
  const person = (name: string) => ({ toHexString: () => name }), me = person('me'), other = person('other'), at = (x: number, y: number, spaceId = TOWER) => ({ spaceId, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL + PLAYER_HITBOX_FOOT_OFFSET + 1 });
  return { find, me, other, seen: (who: unknown = me) => ownRoomsSeenRows({ db, sender: who } as unknown as WorldReducerContext),
    step: (content: ContentRegistry, from: readonly [number, number], to: readonly [number, number], who: unknown = me, spaceId = TOWER, toSpaceId = spaceId) => { rememberRoom({ db } as unknown as WorldReducerContext, content, who as never, at(...from, spaceId), at(...to, toSpaceId)); } };
}
describe('the rooms a character has been in', () => {
  const house = registry(true, room('hall', 32), room('store', 96));
  it('are remembered for each character, once', () => {
    const w = world();
    w.step(house, [40, 60], [56, 60]); w.step(house, [56, 60], [72, 60]); w.step(house, [90, 60], [100, 60]); w.step(house, [100, 60], [80, 60]);
    w.step(house, [100, 60], [120, 60], w.other);
    expect(w.seen()).toEqual([{ spaceId: TOWER, rooms: ['hall', 'store'] }]); expect(w.seen(w.other)).toEqual([{ spaceId: TOWER, rooms: ['store'] }]);
  });
  it('are remembered on arrival in a dark place even without stepping to a second tile', () => {
    const w = world();
    w.step(house, [40, 60], [40, 60], w.me, 0, TOWER);
    expect(w.seen()).toEqual([{ spaceId: TOWER, rooms: ['hall'] }]);
  });
  it('are remembered as well where one sees only what the eye reaches', () => {
    const plain = registry(false, room('hall', 32)), sighted = (sight: string) => ({ ...plain, spaces: new Map([...plain.spaces].map(([id, space]) => [id, space.spaceId === TOWER ? { ...space, sight } : space])) }) as unknown as ContentRegistry;
    const w = world(); w.step(sighted('soft'), [40, 60], [56, 60]); expect(w.seen()).toEqual([]);
    w.step(sighted('full'), [40, 60], [56, 60]); expect(w.seen()).toEqual([{ spaceId: TOWER, rooms: ['hall'] }]);
  });
  it('are looked up only on a step to another tile, in a place whose rooms stay dark', () => {
    const w = world();
    w.step(house, [40, 60], [44, 60]); w.step(registry(false, room('hall', 32)), [40, 60], [56, 60]); w.step(house, [40, 60], [56, 60], w.me, 0);
    expect(w.find).not.toHaveBeenCalled(); expect(w.seen()).toEqual([]);
  });
  it('lose a room that the place no longer has', () => {
    const w = world(); w.step(house, [40, 60], [56, 60]); w.step(registry(true, room('store', 96)), [90, 60], [100, 60]);
    expect(w.seen()).toEqual([{ spaceId: TOWER, rooms: ['store'] }]);
  });
  it('are asked for where the world moves or teleports a player', () => {
    const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/rememberRoom\(ctx, contentRegistry\(ctx\), row\.identity, row, nextPosition\);\n\s+discoverPlayerRegion/u);
    expect(src).toMatch(/ctx\.db\.player_position\.identity\.update\(nextPosition\);\n\s+rememberRoom\(ctx, contentRegistry\(ctx\), position\.identity, position, nextPosition\);/u);
  });
});
