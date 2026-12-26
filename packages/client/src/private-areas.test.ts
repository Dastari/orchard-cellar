import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, deckLayer, FIXED_UNITS_PER_PIXEL as FINE, PLAYER_HITBOX_FOOT_OFFSET, roomAreaEdges, parsePrivateAreaDefinition, roomPlanForSpace, type CollisionMap, type ContentRegistry, type MapRegion, type PrivateAreaDefinition } from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import { PrivateAreas, type AreaScene, type AreaView, type PrivateAreasRecord } from './private-areas.js';

const registry = bootstrapContentRegistry(), GROUND: CollisionMap = { width: 64, height: 64, blocked: new Uint8Array(64 * 64) };
const areaOf = (id: string): PrivateAreaDefinition => registry.privateAreas.get(id as PrivateAreaDefinition['id'])!;
/** A shop with a room behind it, and the line between the two by day. */
const shop = [...registry.privateAreas.values()].find(area => area.open.length > 0 && area.places.some(place => 'space' in place && place.room === undefined && [...registry.privateAreas.values()].some(({ open, places }) => open.length === 0 && places.some(other => 'space' in other && other.space === place.space && other.room !== undefined))))!;
const shopPlace = shop.places.find(place => 'space' in place)! as { readonly space: `space:${string}` }, space = registry.spaces.get(shopPlace.space)!.spaceId, { plan, sizeTiles } = roomPlanForSpace(registry, space)!;
const DAY = 12, NIGHT = 23, line = roomAreaEdges(registry, space, plan, sizeTiles, DAY, { everywhere: false, areas: new Set() })[0]!;
/** So that the middle of the feet is at this point, in pixels. */
const at = (x: number, y: number) => ({ x: Math.round(x * FINE), y: Math.round(y * FINE) + PLAYER_HITBOX_FOOT_OFFSET + 1 });
const middle = { x: (line.left + line.right) / 2, y: (line.top + line.bottom) / 2 }, along = line.top === line.bottom;
const beside = (far: number) => along ? at(middle.x, middle.y + far) : at(middle.x + far, middle.y);
const view = (more: Partial<AreaView> = {}): AreaView => ({ registry, spaceId: space, hour: DAY, tick: 100, regions: () => [], position: null, up: false, ground: GROUND, ...more });
const drawnOn = (areas: PrivateAreas, where: AreaView) => {
  const found: { readonly kind: string; readonly tie: string; readonly x: number; readonly y: number; readonly up: boolean }[] = [], scene: AreaScene = { context: {} as CanvasRenderingContext2D, cameraX: 0, cameraY: 0, scale: 2, inSight: () => true, lift: () => 0, enqueue: (kind, x, y, { tie }, up) => { found.push({ kind, tie: String(tie), x, y, up }); } };
  areas.enqueue(where, [], scene); return found;
};
const record = (more: Partial<PrivateAreasRecord> = {}): PrivateAreasRecord => ({ everywhere: false, newcomer: false, welcome: [], blocked: [], gentle: [], area: '', stage: '', sinceTick: 0n, dueTick: 0n, seenBy: 0n, thread: '', ...more });
function screen(first: PrivateAreasRecord | undefined = record()) {
  let own: PrivateAreasRecord | undefined = first; const eye = vi.fn((seen: boolean) => ({ seen }) as unknown as LoadedAsset);
  return { areas: new PrivateAreas({ own: () => own, eye, person: id => id === 7n ? 'Tavi' : undefined }), set: (next: PrivateAreasRecord | undefined) => { own = next; } };
}
/** The outside of the line is the side from which one is told about it. */
const outward = [4, -4].find(far => screen().areas.line(view({ position: beside(far * 2) })) !== null)! / 4;

describe('before one steps in', () => {
  it('says at the door of a closed shop when it opens, and nothing while it is open', () => {
    const { areas, set } = screen(); expect(areas.door(view({ spaceId: 0, hour: NIGHT }), { toSpace: space })?.words).toBe(`Closed, opens at ${shop.open[0]!.from}`); expect(areas.door(view({ spaceId: 0 }), { toSpace: space })).toBeNull();
    set(record({ welcome: [shop.id] })); expect(areas.door(view({ spaceId: 0, hour: NIGHT }), { toSpace: space })).toBeNull();
    set(record({ everywhere: true })); expect(areas.door(view({ spaceId: 0, hour: NIGHT }), { toSpace: space })).toBeNull();
    set(undefined); expect(areas.door(view({ spaceId: 0, hour: NIGHT }), { toSpace: space }), 'before the world has spoken').toBeNull();
  });
  it('names a private room at its line, and is silent far from it, behind it, and while the sign speaks', () => {
    const { areas, set } = screen(), says = (far: number) => areas.line(view({ position: beside(far * outward) }))?.words ?? null;
    expect(says(10)).toMatch(/^Private: /u); expect(says(60)).toBeNull(); expect(says(-10)).toBeNull();
    set(record({ area: shop.id, stage: 'unseen' })); expect(says(10)).toBeNull();
  });
  it('draws the line only near it, and for nobody who may go in', () => {
    const drawn = (own: PrivateAreasRecord, far: number): readonly string[] => {
      const ties: string[] = [], scene: AreaScene = { context: {} as CanvasRenderingContext2D, cameraX: 0, cameraY: 0, scale: 2, inSight: () => true, lift: () => 0, enqueue: (kind, _x, _y, { tie }) => { ties.push(`${kind}:${tie}`); } };
      screen(own).areas.enqueue(view({ position: beside(far * outward) }), [], scene); return ties;
    };
    expect(drawn(record(), 10).some(tie => tie.startsWith('floor:private-line:'))).toBe(true); expect(drawn(record(), -10)).not.toEqual([]); expect(drawn(record(), 500)).toEqual([]);
    expect(drawn(record({ everywhere: true }), 10)).toEqual([]);
  });
  it('hangs a board on the door of a closed house, seen from outside only', () => {
    const boards = (from: number, hour: number): readonly string[] => { const ties: string[] = []; screen().areas.enqueue(view({ spaceId: from, hour, position: at(0, 0) }), [{ fromSpace: from, toSpace: space, fromTileX: 5, fromTileY: 6 }],
      { context: {} as CanvasRenderingContext2D, cameraX: 0, cameraY: 0, scale: 2, inSight: () => true, lift: () => 0, enqueue: (kind, _x, _y, { tie }) => { if (kind === 'wall') ties.push(String(tie)); } }); return ties; };
    expect(boards(0, NIGHT)).toEqual(['private-board:5:6']); expect(boards(0, DAY)).toEqual([]); expect(boards(space, NIGHT)).toEqual([]);
  });
});

describe('a thread in the door frame', () => {
  const rooms = [...registry.privateAreas.values()].find(({ open, places }) => open.length === 0 && places.some(place => 'space' in place && place.space === shopPlace.space))!, back = { ...rooms, places: rooms.places.slice(0, 1) };
  const thread = [Math.round(line.left), Math.round(line.top), Math.round(line.right), Math.round(line.bottom)] as const;
  const strung: ContentRegistry = { ...registry, privateAreas: new Map([...registry.privateAreas].map(([id, area]) => [id, id === back.id ? { ...back, thread } : area])) };
  const look = (own: PrivateAreasRecord, far = 10, where: Partial<AreaView> = {}) => { const { areas } = screen(own), place = view({ registry: strung, position: beside(far * outward), ...where }); return { words: areas.line(place)?.words, thread: drawnOn(areas, place).filter(({ tie }) => tie === 'door-thread').length }; };
  it('is not there at all for whoever has not found it', () => { expect(look(record()).words).not.toContain('thread'); expect(look(record()).thread).toBe(0); });
  it('is drawn and named for whoever has, in that house only', () => {
    expect(look(record({ thread: back.id }))).toEqual({ words: 'A thread in the door frame. Step over it low', thread: 1 });
    expect(look(record({ thread: back.id }), 10, { spaceId: 0 }).thread).toBe(0); expect(look(record({ thread: back.id }), 60).words).toBeUndefined();
  });
});

describe('a yellow line and a red one', () => {
  const back = [...registry.privateAreas.values()].find(({ open, places }) => open.length === 0 && places.some(place => 'space' in place && place.space === shopPlace.space))!;
  const strict: ContentRegistry = { ...registry, privateAreas: new Map([...registry.privateAreas].map(([id, area]) => [id, id === back.id || id === shop.id ? { ...area, answer: 'strike' } : area])) };
  const near = (own: PrivateAreasRecord) => screen(own).areas.line(view({ registry: strict, position: beside(10 * outward) }));
  it('says at the door and at the line that one is attacked there, and has another mark', () => {
    expect(near(record())).toEqual({ kind: 'attacked', words: `You will be attacked here: ${back.name}` });
    expect(screen().areas.door(view({ registry: strict, spaceId: 0, hour: NIGHT }), { toSpace: space })).toEqual({ kind: 'attacked', words: 'You will be attacked here' });
    expect(screen().areas.line(view({ position: beside(10 * outward) }))?.kind).toBe('asked');
  });
  it('is yellow for somebody who would only be led out there, and gone for a member', () => {
    expect(near(record({ newcomer: true }))?.kind).toBe('asked'); expect(near(record({ gentle: [back.id] }))?.kind).toBe('asked'); expect(near(record({ welcome: [back.id] }))).toBeNull();
  });
  it('comes back the moment one is on the list of the blocked, and promises them no hour', () => {
    const { areas, set } = screen(record({ welcome: [back.id] })), here = view({ position: beside(10 * outward) }); expect(areas.line(here)).toBeNull();
    set(record({ welcome: [back.id], blocked: [back.id] })); expect(areas.line(here)?.words).toBe(`Private: ${back.name}`);
    set(record({ blocked: [shop.id] })); expect(areas.door(view({ spaceId: 0 }), { toSpace: space })?.words).toBe('Private');
  });
  it('has a sign of its own', () => {
    const { areas } = screen(record({ area: back.id, stage: 'struck', seenBy: 7n })); expect(areas.sign(view({ registry: strict }))).toMatchObject({ kind: 'attacked', place: `Attacked on sight: ${back.name}` });
    expect(screen(record({ area: back.id, stage: 'thrown', seenBy: 7n })).areas.sign(view())).toMatchObject({ kind: 'asked', says: 'Tavi is coming to take you out' });
  });
});

describe('on the land, up on a deck and below it', () => {
  const area = (id: string) => parsePrivateAreaDefinition({ id: `private_area:${id}`, kind: 'private_area', schemaVersion: 1, name: `the ${id}`, places: [{ region: id }], open: [], belongs: [], minds: 'guards', out: { tileX: 1, tileY: 1 } });
  const land: ContentRegistry = { ...registry, privateAreas: new Map([area('walk'), area('yard')].map(one => [one.id, one])) };
  const decks = deckLayer([{ id: 'walk', tileX: 10, tileY: 10, height: 2, rows: ['....', '....', '....'], ends: [{ tileX: 10, tileY: 11, side: 'w', way: 'stairs' }] }])!, ground: CollisionMap = { ...GROUND, decks };
  const regions: readonly MapRegion[] = [{ id: 'walk', name: 'Walk', kind: 'private', deck: true, rows: [[10, 12, 13], [11, 12, 13], [12, 12, 13]] }, { id: 'yard', name: 'Yard', kind: 'private', rows: [[14, 10, 13]] }];
  const on = (x: number, y: number, up: boolean, more: Partial<AreaView> = {}) => view({ registry: land, spaceId: 0, regions: () => regions, ground, position: at(x * 16, y * 16), up, ...more });
  it('has the line of the level one is on, and it changes at once when one goes up or down on the spot', () => {
    const { areas } = screen(); expect(areas.line(on(11.5, 11.5, true))?.words).toBe('Guards only: the walk'); expect(areas.line(on(11.5, 11.5, false))).toBeNull(); expect(areas.line(on(11.5, 11.5, true))?.words).toBe('Guards only: the walk');
    expect(areas.line(on(11.5, 13.5, false))?.words).toBe('Guards only: the yard'); expect(areas.line(on(10.5, 12.8, true))).toBeNull();
    expect(areas.line(on(10.5, 12.9, false))?.words).toBe('Guards only: the yard');
    // Inside up there, and only below it.
    expect(areas.line(on(12.4, 11.5, true))).toBeNull(); expect(drawnOn(areas, on(12.4, 11.5, false)).every(({ up }) => !up)).toBe(true);
  });
  it('is laid in a piece for each row, since every row of a deck covers the one before', () => {
    const pieces = drawnOn(screen().areas, on(11.5, 11.5, true)); expect(pieces.map(({ kind, y, up }) => [kind, y / 16, up])).toEqual([['floor', 11, true], ['floor', 12, true], ['floor', 13, true]]);
  });
  it('is not there from a boat, which goes below the bridge', () => { const river: CollisionMap = { ...GROUND, blocked: new Uint8Array(64 * 64).fill(1) }; expect(drawnOn(screen().areas, on(11.5, 11.5, false, { ground: river }))).toEqual([]); });
  it('has one palm on a stretch with many bends, and more only further on', () => {
    const steps: readonly MapRegion[] = [{ id: 'yard', name: 'Yard', kind: 'private', rows: [[20, 20, 21], [21, 21, 22], [22, 22, 23], [23, 23, 24]] }], palms = vi.fn(), pen = new Proxy({}, { get: (_, name) => name === 'globalAlpha' ? 1 : name === 'fillRect' ? palms : () => undefined, set: () => true }) as CanvasRenderingContext2D;
    let boxes = 0; screen().areas.enqueue(on(20.5, 22.5, false, { regions: () => steps }), [], { context: pen, cameraX: 0, cameraY: 0, scale: 2, inSight: () => true, lift: () => 0, enqueue: (_kind, _x, _y, item) => { palms.mockClear(); item.draw(); if (palms.mock.calls.length > 9) boxes += 1; } });
    expect(boxes).toBeGreaterThan(0); expect(boxes).toBeLessThan(4);
  });
});

describe('inside', () => {
  const back = [...registry.privateAreas.values()].find(({ open, places }) => open.length === 0 && places.some(place => 'space' in place && place.space === shopPlace.space))!;
  it('has no sign unless the world says so, for then nothing has happened', () => { const { areas } = screen(); expect(areas.sign(view())).toBeNull(); expect(screen(undefined).areas.sign(view())).toBeNull(); });
  it('says whether somebody has seen one, by a word and an eye and not by a colour alone', () => {
    const { areas, set } = screen(record({ area: back.id, stage: 'unseen' })); expect(areas.sign(view())).toEqual({ kind: 'asked', place: `Private: ${back.name}`, says: 'Unseen for now', seen: false, eye: { seen: false } });
    set(record({ area: back.id, stage: 'asked', seenBy: 7n, dueTick: 500n })); expect(areas.sign(view())).toEqual({ kind: 'asked', place: `Private: ${back.name}`, says: 'Tavi asked you to leave', seen: true, eye: { seen: true }, left: 1 });
    expect(areas.sign(view({ tick: 300 }))!.left).toBe(.5); expect(areas.sign(view({ tick: 900 }))!.left).toBe(0);
    set(record({ area: back.id, stage: 'asked', seenBy: 8n, dueTick: 1500n })); expect(areas.sign(view({ tick: 1300 }))).toMatchObject({ says: 'Somebody asked you to leave', left: 1 });
    set(record({ area: back.id, stage: 'unseen' })); expect(areas.sign(view())).toMatchObject({ says: 'Unseen for now', seen: false, eye: { seen: false } });
    set(record({ area: back.id, stage: 'called', seenBy: 7n })); expect(areas.sign(view())).toMatchObject({ says: 'A guard is looking for you', seen: true });
  });
  it('silences the everyday words of the people round one, from the moment somebody has seen one until it is over', () => {
    const { areas, set } = screen(undefined), at = (stage: string) => { set(record({ area: back.id, stage })); return areas.noticed(); };
    expect(areas.noticed()).toBe(false); expect(['asked', 'called', 'thrown', 'struck'].map(at)).toEqual([true, true, true, true]); expect(['unseen', 'closing', 'left', 'away', ''].map(at)).toEqual([false, false, false, false, false]);
  });
  it('tells whoever was inside at closing time to go, and that is no accusation', () => {
    const { areas, set } = screen(record({ area: shop.id, stage: 'closing', dueTick: 1300n })); expect(areas.sign(view({ hour: NIGHT }))).toEqual({ kind: 'asked', place: `Closed: ${shop.name}`, says: 'They are closing. Time to go', seen: false, left: 1 });
    set(record({ area: back.id, stage: 'closing', dueTick: 1400n })); expect(areas.sign(view())!.says).toBe('Time to go');
  });
  it('knows guards by their own word', () => { const guards = [...registry.privateAreas.values()].find(({ minds }) => minds === 'guards'); if (guards !== undefined) expect(screen(record({ area: guards.id, stage: 'unseen' })).areas.sign(view())!.place).toBe(`Guards only: ${guards.name}`); expect(areaOf(shop.id)).toBe(shop); });
});
