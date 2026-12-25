vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { streamDrawn, streamMark, streamSailed } from '@orchard/sim/sea-chart';
import { seaOf } from '@orchard/sim/sea-streams';
import type { WorldReducerContext } from './index.js';
import { ownSeaKnownRows, rememberSea } from './sea-known.js';

const content = bootstrapContentRegistry(), north = seaOf(content, 0)!.streams.find(({ id }) => id === 'north_road')!;
type Row = { id: string; identity: unknown; spaceId: number; mark: string; bits: bigint };
function world(bag: Record<string, number> = {}) {
  const rows = new Map<string, Row>(), put = vi.fn((row: Row) => { rows.set(row.id, row); }), person = (name: string) => ({ toHexString: () => name }), me = person('me');
  const db = { player_sea_known: { insert: put, id: { find: (id: string) => rows.get(id) ?? null, update: put }, by_identity: { filter: (who: unknown) => [...rows.values()].filter(({ identity }) => identity === who) } } };
  const services = { carried: () => new Map(Object.entries(bag)), spend: (_ctx: unknown, kind: string, count: number) => { bag[kind] = (bag[kind] ?? 0) - count; } };
  let at: readonly [number, number] | null = null;
  const go = (x: number, y: number, who: unknown = me, spaceId = 0): void => {
    const [fromX, fromY] = at ?? [x - 1, y]; at = [x, y];
    rememberSea({ db } as unknown as WorldReducerContext, services as never, content, who as never, { spaceId, x: fromX * TILE_SIZE_FIXED, y: fromY * TILE_SIZE_FIXED }, { x: x * TILE_SIZE_FIXED, y: y * TILE_SIZE_FIXED });
  };
  /** Sails along the line of a stream, a tile at a time, up to a share of it. */
  const sail = (share = 1): void => north.line.slice(1).forEach(([x, y], leg) => {
    const [fromX, fromY] = north.line[leg]!, steps = Math.ceil(Math.hypot(x - fromX, y - fromY));
    for (let step = 0; step <= steps * (leg === north.line.length - 2 ? share : 1); step += 1) go(fromX + (x - fromX) * step / steps, fromY + (y - fromY) * step / steps);
  });
  const seen = (who: unknown = me) => ownSeaKnownRows({ db, sender: who } as unknown as WorldReducerContext);
  return { bag, go, sail, put, seen, other: person('other'), road: () => seen().find(({ mark }) => mark === streamMark('north_road'))?.bits ?? 0n };
}

describe('the sea a character has sailed', () => {
  it('is remembered for each character, from the first tile, and is written only for new water', () => {
    const w = world(); w.go(150, 600);
    const first = w.put.mock.calls.length;
    expect(first).toBeGreaterThan(0); w.go(150.2, 600); w.go(150.4, 600.3); expect(w.put.mock.calls.length).toBe(first);
    expect(w.seen(w.other)).toEqual([]); w.go(300, 600, w.other); expect(w.seen(w.other).length).toBeGreaterThan(0);
  });
  it('has no room in a house or a cave', () => { const w = world(); w.go(20, 20, undefined, 65_520); expect(w.seen()).toEqual([]); });
  it('draws a stream once all of it is sailed, for one ink and one parchment', () => {
    const w = world({ ink: 2, parchment: 3 }); w.sail(.5);
    expect([streamSailed(w.road()), streamDrawn(w.road()), w.bag]).toEqual([false, false, { ink: 2, parchment: 3 }]);
    w.sail(); expect([streamDrawn(w.road()), w.bag]).toEqual([true, { ink: 1, parchment: 2 }]);
    w.sail(); expect(w.bag).toEqual({ ink: 1, parchment: 2 });
  });
  it('remembers a stream sailed without paper, and draws it on the next visit with some', () => {
    const w = world({ parchment: 1 }); w.sail(); expect([streamSailed(w.road()), streamDrawn(w.road()), w.bag]).toEqual([true, false, { parchment: 1 }]);
    w.bag['ink'] = 1; w.go(330, 264); expect([streamDrawn(w.road()), w.bag]).toEqual([true, { ink: 0, parchment: 0 }]);
  });
  it('asks nothing for the stream that is printed on every chart', () => {
    const w = world({ ink: 1, parchment: 1 }); for (let y = 512; y > 318; y -= 1) w.go(241, y);
    expect(w.seen().some(({ mark }) => mark.startsWith('stream:'))).toBe(false); expect(w.bag).toEqual({ ink: 1, parchment: 1 });
  });
  it('is written where the world moves a boat', () => {
    expect(readFileSync(new URL('./index.ts', import.meta.url), 'utf8')).toMatch(/if \(medium === 'water'\) rememberSea\(ctx, seaServices, wildlifeRegistry, row\.identity, row, nextPosition\);/u);
  });
});
