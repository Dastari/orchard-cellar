import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { bootstrapContentRegistry, TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';
import type { RoomPlan } from '@orchard/sim/room-plan';
import { BLOCKS_SIGHT, type SightBox } from '@orchard/sim/sight-field';
import { SightProjection } from './exploration.js';
import { LineOfSight, ShutDoors, type LineOfSightFrame } from './line-of-sight.js';
import { KeyedStore } from './net/keyed-store.js';
import type { OverworldView } from './net/overworld-connection.js';
import { RoomSight } from './room-sight.js';

const HOUSE = 65_518, known = bootstrapContentRegistry();
const room = (id: string, left: number) => ({ id, shapes: [[left, 64, left + 96, 224]], height: 48, wall: 'panelled', floor: 'boards' }) as const;
/** Three rooms in a row, joined by two doorways. */
const plan = { arrival: [4, 6], exit: [4, 6], rooms: [room('hall', 32), room('store', 160), room('attic', 288)],
  doors: [{ bounds: [128, 96, 160, 128], floor: 'boards' }, { bounds: [256, 96, 288, 128], floor: 'boards' }] } as unknown as RoomPlan;
const registry = (sight?: 'off' | 'soft' | 'full', dark = false) => ({ ...known, spaces: new Map([...known.spaces].map(([id, space]) =>
  [id, space.spaceId === HOUSE ? { ...space, ...(sight ? { sight } : {}), roomPlan: { ...plan, ...(dark ? { dark } : {}) } } : space])) }) as unknown as ContentRegistry;
const full = registry('full'), soft = registry('soft');
const frame = (part: Partial<LineOfSightFrame> = {}): LineOfSightFrame => ({ identity: 'me', registry: full, spaceId: HOUSE, x: 80, y: 112, doors: [], dark: undefined, remembered: [], now: 1000, calm: false, ...part });
const door: SightBox = [140, 96, 148, 128], context = () => createCanvas(64, 64).getContext('2d') as unknown as CanvasRenderingContext2D;
const at = (tie: string, x: number, y: number, alpha: number[] = []): WorldDepthItem => ({ tie, footY: y, place: { x, projection: 0 }, draw: () => { alpha.push(0); } });

beforeEach(() => { vi.stubGlobal('document', { createElement: () => createCanvas(8, 8) }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('what somebody sees from where they stand', () => {
  it('is everything, as before, where nobody has chosen a setting', () => {
    for (const plain of [registry(), registry('off')]) {
      const sight = new LineOfSight(), items = [at('npc:1', 300, 70)];
      expect(sight.update(frame({ registry: plain }))).toBeUndefined();
      expect(sight.part(items, context())).toEqual({ under: [], over: items });
    }
    expect(new LineOfSight().update(frame({ spaceId: 0 }))).toBeUndefined();
  });
  it('is the room and what lies behind an open doorway, but nobody round the corner', () => {
    const { rooms } = new LineOfSight().update(frame())!;
    expect(rooms.hides(40, 70)).toBe(false); expect(rooms.hides(200, 112)).toBe(false);
    expect(rooms.hides(170, 70)).toBe(true); expect(rooms.hides(200, 200)).toBe(true);
  });
  it('still finds somebody who stands against the wall below them', () => {
    // People are kept seven pixels below their shoes.
    expect(new LineOfSight().update(frame())!.rooms.hides(80, 230)).toBe(false);
  });
  it('stays the same picture while nobody moves', () => {
    const sight = new LineOfSight(), first = sight.update(frame());
    expect(sight.update(frame({ now: 5000 }))).toBe(first);
    expect(sight.update(frame({ x: 90 }))).not.toBe(first);
  });
  it('remembers the place but not its people', () => {
    const sight = new LineOfSight(); sight.update(frame()); sight.update(frame({ x: 200 }));
    const back = sight.update(frame({ x: 40, y: 150 }))!;
    expect(back.still.hides(170, 70)).toBe(false); expect(back.rooms.hides(170, 70)).toBe(true);
    expect(back.still.hides(300, 200)).toBe(true);
    expect(back.mapped(11, 11)).toBe(true); expect(back.mapped(19, 12)).toBe(false);
  });
  it('brings the rooms of an earlier day back, without their people', () => {
    const shown = new LineOfSight().update(frame({ remembered: [{ spaceId: 7, rooms: ['store'] }, { spaceId: HOUSE, rooms: ['attic', 'gone'] }] }))!;
    expect(shown.still.hides(370, 70)).toBe(false); expect(shown.rooms.hides(370, 70)).toBe(true); expect(shown.still.hides(200, 200)).toBe(true);
  });
  it('dims a soft place but keeps all of it, and nobody out of sight', () => {
    const shown = new LineOfSight().update(frame({ registry: soft }))!;
    expect(shown.still.hides(370, 70)).toBe(false); expect(shown.mapped(23, 5)).toBe(true); expect(shown.rooms.hides(370, 70)).toBe(true);
  });
  it('leaves a dark room dark in a soft place', () => {
    const house = registry('soft', true), dark = new RoomSight().update({ ...frame({ registry: house }) })!, shown = new LineOfSight().update(frame({ registry: house, dark }))!;
    expect(shown.still.hides(200, 112)).toBe(true); expect(shown.rooms.hides(200, 112)).toBe(true); expect(shown.rooms.hides(60, 100)).toBe(false);
    expect(new RoomSight().update({ ...frame({ registry: registry('full', true) }) })).toBeUndefined();
  });
});

describe('a door', () => {
  const sees = (sight: LineOfSight, part: Partial<LineOfSightFrame>) => !sight.update(frame(part))!.rooms.hides(200, 112);
  it('closes like a curtain and opens again', () => {
    const sight = new LineOfSight(); expect(sees(sight, {})).toBe(true);
    expect(sees(sight, { doors: [door], now: 2000 })).toBe(true); expect(sees(sight, { doors: [door], now: 2300 })).toBe(false);
    expect(sees(sight, { now: 3000 })).toBe(false); expect(sees(sight, { now: 3300 })).toBe(true);
  });
  it('turns back half way without a jump', () => {
    const sight = new LineOfSight(); sees(sight, {}); sees(sight, { doors: [door], now: 2000 }); sees(sight, { doors: [door], now: 2130 });
    expect(sees(sight, { now: 2131 })).toBe(true); expect(sees(sight, { now: 2500 })).toBe(true);
  });
  it('is shut at once for people who want calm, and when one arrives', () => {
    const sight = new LineOfSight(); expect(sees(sight, { doors: [door] })).toBe(false);
    expect(sees(sight, { calm: true, now: 2000 })).toBe(true); expect(sees(sight, { calm: true, doors: [door], now: 2001 })).toBe(false);
  });
  it('counts while the thing that somebody placed is shut', () => {
    const gate = known.objects.get('object:garden_gate')!, tagged = { ...full, objects: new Map(known.objects).set('object:garden_gate', { ...gate, components: { ...gate.components,
      identity: { ...gate.components.identity!, tags: [...gate.components.identity!.tags, BLOCKS_SIGHT] } } }) } as unknown as ContentRegistry;
    const row = { id: 1n, kind: 'garden_gate', spaceId: HOUSE, tileX: 9, tileY: 6, open: false, stateJson: '{"open":false}', style: 0, carriedBy: undefined };
    const placeables = new KeyedStore<bigint, typeof row>(); placeables.set(1n, row);
    const doors = new ShutDoors(), look = (content: ContentRegistry) => doors.of({ placeables, content: { registry: content } } as unknown as OverworldView, HOUSE);
    expect(look(tagged).length).toBeGreaterThan(0); expect(look(tagged)).toBe(look(tagged)); expect(look(full)).toEqual([]);
    placeables.set(1n, { ...row, open: true, stateJson: '{"open":true}' });
    // The two leaves stand aside, and the way between them is clear.
    expect(look(tagged).some(([left, , right]) => left <= 152 && right > 152)).toBe(false);
  });
});

describe('the painter', () => {
  const alphas = (sight: LineOfSight, item: WorldDepthItem, surface = context()): number | undefined => {
    let alpha: number | undefined; const drawn = sight.part([{ ...item, draw: () => { alpha = surface.globalAlpha; } }], surface).over[0]; drawn?.draw(); expect(surface.globalAlpha).toBe(1); return alpha;
  };
  it('lets somebody fade as they walk out of sight and come back', () => {
    const sight = new LineOfSight(); sight.update(frame());
    const walk = Array.from({ length: 50 }, (_, index) => alphas(sight, at('npc:1', 200, 112 - index)) ?? 0);
    expect(walk[0]).toBe(1); expect(walk.at(-1)).toBe(0); expect(walk.some(alpha => alpha > .1 && alpha < .9)).toBe(true);
    walk.slice(1).forEach((alpha, index) => expect(alpha).toBeLessThanOrEqual(walk[index]! + 1e-6));
  });
  it('lays the dark over a thing out of sight and over all that lies flat, and leaves out whoever is there', () => {
    const sight = new LineOfSight(); sight.update(frame()); sight.update(frame({ x: 200 })); sight.update(frame({ x: 40, y: 150 }));
    const shelf = at('room-thing:1', 170, 70), rug = { ...at('surface:2', 60, 100), depthPhase: 'surface' } as WorldDepthItem, cat = at('npc:3', 170, 70), table = at('room-thing:4', 60, 100);
    expect(sight.part([shelf, rug, cat, table], context())).toEqual({ under: [shelf, rug], over: [table] });
  });
  it('always draws the player', () => {
    const sight = new LineOfSight(); sight.update(frame()); expect(alphas(sight, at('player:me', 80, 119))).toBe(1);
  });
});

describe('two players', () => {
  const person = (name: string, x: number, y: number) => ({ identity: { toHexString: () => name }, spaceId: HOUSE, x: Math.round(x / 16 * TILE_SIZE_FIXED), y: Math.round((y + 7) / 16 * TILE_SIZE_FIXED) });
  it('see each other or not, both the same', () => {
    const spots = [[80, 112], [200, 112], [170, 70], [330, 112], [250, 150], [40, 70]] as const;
    const sees = ([x, y]: readonly [number, number], other: readonly [number, number]) => {
      const { rooms } = new LineOfSight().update(frame({ x, y }))!, players = new KeyedStore<string, ReturnType<typeof person>>(), none = new KeyedStore();
      players.set('me', person('me', x, y)); players.set('other', person('other', ...other));
      const view = { identityHex: 'me', players, npcs: none, placeables: none, chests: none, resources: none, surfaces: none, ownShown: [], combatTargets: none, projectiles: none, worldItems: none, worldSpeech: none } as unknown as OverworldView;
      const shown = new SightProjection().project(view, { x: 0, y: 0, rooms }).players;
      expect(shown.get('me')).toBeDefined();
      return shown.get('other') !== undefined;
    };
    const pairs = spots.flatMap((a, index) => spots.slice(index + 1).map(b => [sees(a, b), sees(b, a)] as const));
    for (const [there, back] of pairs) expect(there).toBe(back);
    expect(new Set(pairs.map(([there]) => there)).size).toBe(2);
  });
});
