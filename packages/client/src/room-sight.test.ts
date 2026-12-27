import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';
import type { RoomPlan } from '@orchard/sim/room-plan';
import { drawRoomCover } from '@orchard/engine/room-dark';
import { SightProjection } from './exploration.js';
import { KeyedStore } from './net/keyed-store.js';
import type { OverworldView } from './net/overworld-connection.js';
import { RoomSight, type RoomSightFrame } from './room-sight.js';

vi.mock('@orchard/engine/room-dark', async load => ({ ...await load<object>(), drawRoomCover: vi.fn() }));
const HOUSE = 65_518, known = bootstrapContentRegistry();
const room = (id: string, left: number) => ({ id, shapes: [[left, 64, left + 64, 128]], height: 48, wall: 'panelled', floor: 'boards' }) as const;
const plan = { arrival: [3, 6], exit: [3, 6], rooms: [room('hall', 32), room('store', 128), room('attic', 224)], doors: [{ bounds: [96, 80, 128, 112], floor: 'boards' }, { bounds: [192, 80, 224, 112], floor: 'boards' }] } as unknown as RoomPlan;
const registry = (dark: boolean) => ({ ...known, spaces: new Map([...known.spaces].map(([id, space]) => [id, space.spaceId === HOUSE ? { ...space, roomPlan: { ...plan, ...(dark ? { dark } : {}) } } : space])) }) as unknown as ContentRegistry;
const house = registry(true), frame = (part: Partial<RoomSightFrame> = {}): RoomSightFrame => ({ identity: 'me', registry: house, spaceId: HOUSE, x: 60, y: 100, remembered: [], now: 1000, calm: false, ...part });
const rooms = (shown: ReturnType<RoomSight['update']>) => shown?.plan.rooms.map(({ id }) => id);

describe('what somebody sees of a dark house', () => {
  it('is the room they stand in, all they walked through, and what the world remembers', () => {
    const sight = new RoomSight();
    expect(rooms(sight.update(frame()))).toEqual(['hall']); expect(rooms(sight.update(frame({ x: 110 })))).toEqual(['hall']);
    expect(rooms(sight.update(frame({ x: 140 })))).toEqual(['hall', 'store']); expect(rooms(sight.update(frame()))).toEqual(['hall', 'store']);
    expect(rooms(sight.update(frame({ remembered: [{ spaceId: 7, rooms: ['store'] }, { spaceId: HOUSE, rooms: ['attic', 'gone'] }] })))).toEqual(['hall', 'store', 'attic']);
    expect(rooms(sight.update(frame({ identity: 'other' })))).toEqual(['hall']);
  });
  it('is everything elsewhere', () => {
    expect(new RoomSight().update(frame({ registry: registry(false) }))).toBeUndefined(); expect(new RoomSight().update(frame({ spaceId: 0 }))).toBeUndefined();
  });
  it('stays the same picture while no new room opens', () => {
    const sight = new RoomSight(), first = sight.update(frame());
    expect(sight.update(frame({ x: 70, now: 5000 }))).toBe(first);
  });
  it('comes out of the dark within half a second, and at once for people who want calm', () => {
    const draw = (sight: RoomSight, now: number) => { vi.mocked(drawRoomCover).mockClear(); sight.draw({} as CanvasRenderingContext2D, 0, 0, 1, now); return vi.mocked(drawRoomCover).mock.calls.map(call => call[5] ?? 1); };
    const sight = new RoomSight(); sight.update(frame()); expect(draw(sight, 1000)).toEqual([1]);
    const open = sight.update(frame({ x: 140, now: 2000 }))!; expect(draw(sight, 2000)).toEqual([1, 1]); expect(open.appeared(150, 100)).toBe(0); expect(open.appeared(60, 100)).toBe(1);
    sight.update(frame({ x: 140, now: 2225 })); expect(draw(sight, 2225)).toEqual([1, .5]); expect(open.appeared(150, 100)).toBe(.5);
    sight.update(frame({ x: 140, now: 2450 })); expect(draw(sight, 2450)).toEqual([1]); expect(open.appeared(150, 100)).toBe(1);
    const calm = sight.update(frame({ x: 240, now: 3000, calm: true }))!; expect(draw(sight, 3000)).toEqual([1]); expect(calm.appeared(240, 100)).toBe(1);
  });
  it('opens each room of the country house once, including when arrival and memory arrive together', () => {
    const space = known.spaces.get('space:country_house')!;
    expect(space.roomPlan!.rooms).toHaveLength(6);
    for (const { id, shapes } of space.roomPlan!.rooms) {
      const sight = new RoomSight(), [left, top, right, bottom] = shapes[0] as readonly [number, number, number, number];
      const x = (left + right) / 2, y = (top + bottom) / 2, tx = Math.floor(x / 16), ty = Math.floor(y / 16), remembered = [{ spaceId: space.spaceId, rooms: [id] }];
      const inside = frame({ registry: known, spaceId: space.spaceId, x, y, remembered });
      sight.update(frame({ registry: known, spaceId: 0 }));
      const opened = sight.update(inside)!;
      expect(opened.appeared(x, y)).toBe(0);
      sight.draw({} as CanvasRenderingContext2D, 0, 0, 1, inside.now + 225);
      expect(opened.appeared(x, y)).toBe(.5);
      expect(opened.mapped(tx, ty)).toBe(true);
      sight.update(frame({ registry: known, spaceId: 0, remembered }));
      expect(sight.update(inside)!.appeared(x, y)).toBe(1);
      sight.update(frame({ registry: known, spaceId: 0 }));
      expect(sight.update({ ...inside, calm: true })!.appeared(x, y)).toBe(1);
    }
  });
  it('puts only known rooms on the small map', () => {
    const { mapped } = new RoomSight().update(frame())!;
    expect(mapped(3, 5)).toBe(true); expect(mapped(6, 5)).toBe(true); expect(mapped(10, 5)).toBe(false); expect(mapped(3, 12)).toBe(false);
  });
  it('leaves out people, speech, candles, chests, resources and quest things in the dark, but never the player', () => {
    const shown = new RoomSight().update(frame())!, person = (name: string, x: number) => ({ identity: { toHexString: () => name }, spaceId: HOUSE, x: x / 16 * TILE_SIZE_FIXED, y: 100 / 16 * TILE_SIZE_FIXED });
    const store = <K, V>(key: (row: V) => K, ...rows: V[]) => { const all = new KeyedStore<K, V>(); for (const row of rows) all.set(key(row), row); return all; }, row = (id: bigint, x: number, more: object = {}) => ({ ...person('x', x), id, tileX: Math.floor(x / 16), tileY: 6, ...more });
    const byId = (...rows: ReturnType<typeof row>[]) => store(({ id }) => id, ...rows);
    const view = { identityHex: 'me', players: store(({ identity }) => identity.toHexString(), person('me', 150), person('near', 50), person('far', 150)), npcs: byId(row(1n, 50), row(2n, 150)), combatTargets: byId(), projectiles: byId(), worldItems: byId(row(1n, 50), row(2n, 250)),
      worldSpeech: byId(row(1n, 50, { speakerNpcId: 1n }), row(2n, 150, { speakerNpcId: 2n })),
      placeables: byId(row(1n, 50), row(2n, 150), row(3n, 150, { spaceId: 0 })),
      chests: byId(row(1n, 50), row(2n, 150)),
      resources: byId(row(1n, 50), row(2n, 150)),
      surfaces: byId(row(1n, 50), row(2n, 150)),
      ownShown: [row(1n, 50), row(2n, 150), { ...row(3n, 150), kind: 'follower' }] } as unknown as OverworldView;
    const seen = new SightProjection().project(view, { x: 0, y: 0, rooms: shown }), ids = (rows: Iterable<{ id: bigint }>) => [...rows].map(({ id }) => id);
    expect([...seen.players].map(({ identity }) => identity.toHexString())).toEqual(['me', 'near']); expect(ids(seen.npcs)).toEqual([1n]); expect(ids(seen.worldItems)).toEqual([1n]); expect(ids(seen.worldSpeech)).toEqual([1n]); expect(ids(seen.placeables)).toEqual([1n, 3n]);
    expect(ids(seen.chests)).toEqual([1n]); expect(ids(seen.resources)).toEqual([1n]); expect(ids(seen.surfaces)).toEqual([1n]); expect(ids(seen.ownShown as unknown as Iterable<{ id: bigint }>), 'whoever walks along is never out of sight').toEqual([1n, 3n]);
  });
});
