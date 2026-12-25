import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL as FINE, PLAYER_HITBOX_FOOT_OFFSET, roomAreaEdges, roomPlanForSpace, type PrivateAreaDefinition } from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import { PrivateAreas, type AreaScene, type AreaView, type PrivateAreasRecord } from './private-areas.js';

const registry = bootstrapContentRegistry();
const areaOf = (id: string): PrivateAreaDefinition => registry.privateAreas.get(id as PrivateAreaDefinition['id'])!;
/** A shop with a room behind it, and the line between the two by day. */
const shop = [...registry.privateAreas.values()].find(area => area.open.length > 0 && area.places.some(place => 'space' in place && place.room === undefined && [...registry.privateAreas.values()].some(({ open, places }) => open.length === 0 && places.some(other => 'space' in other && other.space === place.space && other.room !== undefined))))!;
const shopPlace = shop.places.find(place => 'space' in place)! as { readonly space: `space:${string}` }, space = registry.spaces.get(shopPlace.space)!.spaceId, { plan, sizeTiles } = roomPlanForSpace(registry, space)!;
const DAY = 12, NIGHT = 23, line = roomAreaEdges(registry, space, plan, sizeTiles, DAY, { everywhere: false, areas: new Set() })[0]!;
/** So that the middle of the feet is at this point, in pixels. */
const at = (x: number, y: number) => ({ x: Math.round(x * FINE), y: Math.round(y * FINE) + PLAYER_HITBOX_FOOT_OFFSET + 1 });
const middle = { x: (line.left + line.right) / 2, y: (line.top + line.bottom) / 2 }, along = line.top === line.bottom;
const beside = (far: number) => along ? at(middle.x, middle.y + far) : at(middle.x + far, middle.y);
const view = (more: Partial<AreaView> = {}): AreaView => ({ registry, spaceId: space, hour: DAY, tick: 100, regions: () => [], position: null, up: false, stands: () => true, ...more });
const record = (more: Partial<PrivateAreasRecord> = {}): PrivateAreasRecord => ({ everywhere: false, welcome: [], area: '', stage: '', sinceTick: 0n, dueTick: 0n, seenBy: 0n, ...more });
function screen(first: PrivateAreasRecord | undefined = record()) {
  let own: PrivateAreasRecord | undefined = first; const eye = vi.fn((seen: boolean) => ({ seen }) as unknown as LoadedAsset);
  return { areas: new PrivateAreas({ own: () => own, eye, person: id => id === 7n ? 'Tavi' : undefined }), set: (next: PrivateAreasRecord | undefined) => { own = next; } };
}
/** The outside of the line is the side from which one is told about it. */
const outward = [4, -4].find(far => screen().areas.line(view({ position: beside(far * 2) })) !== null)! / 4;

describe('before one steps in', () => {
  it('says at the door of a closed shop when it opens, and nothing while it is open', () => {
    const { areas, set } = screen(); expect(areas.door(view({ spaceId: 0, hour: NIGHT }), { toSpace: space })).toBe(`Closed, opens at ${shop.open[0]!.from}`); expect(areas.door(view({ spaceId: 0 }), { toSpace: space })).toBeNull();
    set(record({ welcome: [shop.id] })); expect(areas.door(view({ spaceId: 0, hour: NIGHT }), { toSpace: space })).toBeNull();
    set(record({ everywhere: true })); expect(areas.door(view({ spaceId: 0, hour: NIGHT }), { toSpace: space })).toBeNull();
    set(undefined); expect(areas.door(view({ spaceId: 0, hour: NIGHT }), { toSpace: space }), 'before the world has spoken').toBeNull();
  });
  it('names a private room at its line, and is silent far from it, behind it, and while the sign speaks', () => {
    const { areas, set } = screen(), says = (far: number) => areas.line(view({ position: beside(far * outward) }));
    expect(says(10)).toMatch(/^Private: /u); expect(says(60)).toBeNull(); expect(says(-10)).toBeNull();
    set(record({ area: shop.id, stage: 'unseen' })); expect(says(10)).toBeNull();
  });
  it('draws the line only near it, and for nobody who may go in', () => {
    const drawn = (own: PrivateAreasRecord, far: number): readonly string[] => {
      const ties: string[] = [], scene: AreaScene = { context: {} as CanvasRenderingContext2D, cameraX: 0, cameraY: 0, scale: 2, inSight: () => true, projectY: (_x, y) => y, enqueue: (kind, _x, _y, { tie }) => { ties.push(`${kind}:${tie}`); } };
      screen(own).areas.enqueue(view({ position: beside(far * outward) }), [], scene); return ties;
    };
    expect(drawn(record(), 10).some(tie => tie.startsWith('floor:private-line:'))).toBe(true); expect(drawn(record(), -10)).not.toEqual([]); expect(drawn(record(), 500)).toEqual([]);
    expect(drawn(record({ everywhere: true }), 10)).toEqual([]);
  });
  it('hangs a board on the door of a closed house, seen from outside only', () => {
    const boards = (from: number, hour: number): readonly string[] => { const ties: string[] = []; screen().areas.enqueue(view({ spaceId: from, hour, position: at(0, 0) }), [{ fromSpace: from, toSpace: space, fromTileX: 5, fromTileY: 6 }],
      { context: {} as CanvasRenderingContext2D, cameraX: 0, cameraY: 0, scale: 2, inSight: () => true, projectY: (_x, y) => y, enqueue: (kind, _x, _y, { tie }) => { if (kind === 'wall') ties.push(String(tie)); } }); return ties; };
    expect(boards(0, NIGHT)).toEqual(['private-board:5:6']); expect(boards(0, DAY)).toEqual([]); expect(boards(space, NIGHT)).toEqual([]);
  });
});

describe('inside', () => {
  const back = [...registry.privateAreas.values()].find(({ open, places }) => open.length === 0 && places.some(place => 'space' in place && place.space === shopPlace.space))!;
  it('has no sign unless the world says so, for then nothing has happened', () => { const { areas } = screen(); expect(areas.sign(view())).toBeNull(); expect(screen(undefined).areas.sign(view())).toBeNull(); });
  it('says whether somebody has seen one, by a word and an eye and not by a colour alone', () => {
    const { areas, set } = screen(record({ area: back.id, stage: 'unseen' })); expect(areas.sign(view())).toEqual({ place: `Private: ${back.name}`, says: 'Nobody has seen you', seen: false, eye: { seen: false } });
    set(record({ area: back.id, stage: 'asked', seenBy: 7n, dueTick: 500n })); expect(areas.sign(view())).toEqual({ place: `Private: ${back.name}`, says: 'Tavi sees you. Please leave', seen: true, eye: { seen: true }, left: 1 });
    expect(areas.sign(view({ tick: 300 }))!.left).toBe(.5); expect(areas.sign(view({ tick: 900 }))!.left).toBe(0);
    set(record({ area: back.id, stage: 'asked', seenBy: 8n, dueTick: 1500n })); expect(areas.sign(view({ tick: 1300 }))).toMatchObject({ says: 'Somebody sees you. Please leave', left: 1 });
    set(record({ area: back.id, stage: 'called', seenBy: 7n })); expect(areas.sign(view())).toMatchObject({ says: 'A guard is looking for you', seen: true });
  });
  it('tells whoever was inside at closing time to go, and that is no accusation', () => {
    const { areas, set } = screen(record({ area: shop.id, stage: 'closing', dueTick: 1300n })); expect(areas.sign(view({ hour: NIGHT }))).toEqual({ place: `Closed: ${shop.name}`, says: 'They are closing. Time to go', seen: false, left: 1 });
    set(record({ area: back.id, stage: 'closing', dueTick: 1400n })); expect(areas.sign(view())!.says).toBe('Time to go');
  });
  it('knows guards by their own word', () => { const guards = [...registry.privateAreas.values()].find(({ minds }) => minds === 'guards'); if (guards !== undefined) expect(screen(record({ area: guards.id, stage: 'unseen' })).areas.sign(view())!.place).toBe(`Guards only: ${guards.name}`); expect(areaOf(shop.id)).toBe(shop); });
});
