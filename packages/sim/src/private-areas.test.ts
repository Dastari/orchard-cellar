import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, bootstrapContentRows } from './content/bootstrap-registry.js';
import { parsePrivateAreaDefinition, privateAreaIssues, type PrivateAreaDefinition } from './content/private-area-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { workHours } from './living/harbour.js';
import { areaEdges, areaIsOpen, areaNotice, closedAreasAt, closedDoor, hasPrivateAreas, privateAreasAt, roomAreaEdges, stepTrespass, tilesWithoutWayOut, welcomeTo, type Trespass, type TrespassNow, type TrespassRule, type Welcome } from './private-areas.js';
import { roomPlanForSpace } from './room-plan-space.js';
import { TILE_SIZE_FIXED } from './state.js';
import { townLawOf } from './town-law.js';

const registry = bootstrapContentRegistry(), STORE = registry.spaces.get('space:willow_general_store')!.spaceId, INN = registry.spaces.get('space:willow_inn')!.spaceId;
const STRANGER: Welcome = { everywhere: false, areas: new Set() }, at = (spaceId: number, tileX: number, tileY: number, deck = false) => ({ spaceId, x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED, deck });
const names = (areas: readonly PrivateAreaDefinition[]) => areas.map(({ id }) => id.slice('private_area:'.length)), all = [...registry.privateAreas.values()];
const written = (more: object = {}) => ({ id: 'private_area:wall', kind: 'private_area', schemaVersion: 1, name: 'the wall', places: [{ region: 'castle-wall' }], open: [], belongs: [], minds: 'guards', leave: [], out: { tileX: 1, tileY: 2 }, ...more });
const withAreas = (...areas: readonly object[]): ContentRegistry => ({ ...registry, privateAreas: new Map(areas.map(area => { const parsed = parsePrivateAreaDefinition(area); return [parsed.id, parsed]; })) });

describe('where one may be', () => {
  it('is everywhere in a shop by day but behind the counter doors, and nowhere at night', () => {
    expect(names(closedAreasAt(registry, [], at(STORE, 16, 22), 12, STRANGER))).toEqual([]);
    expect(names(closedAreasAt(registry, [], at(STORE, 20, 13), 12, STRANGER))).toEqual(['harbour_provisions_rooms']);
    expect(names(closedAreasAt(registry, [], at(STORE, 16, 22), 22, STRANGER))).toEqual(['harbour_provisions']);
  });
  it('is always the taproom of the inn, and never the room of its keeper', () => {
    for (let hour = 0; hour < 24; hour += 1) { expect(closedAreasAt(registry, [], at(INN, 16, 22), hour, STRANGER)).toEqual([]); expect(names(closedAreasAt(registry, [], at(INN, 7, 13), hour, STRANGER))).toEqual(['willow_lantern_mara']); }
  });
  it('is the shop, the schoolroom and the living room of the families by day, and never where they sleep', () => {
    const closed = (space: string, tileX: number, tileY: number, hour: number, welcome = STRANGER) => names(closedAreasAt(registry, [], at(registry.spaces.get(`space:${space}`)!.spaceId, tileX, tileY), hour, welcome));
    for (const [space, x, y, open, shut] of [['willow_bakery', 18, 23, 12, 21], ['willow_school', 18, 14, 12, 16], ['willow_river_cottage', 16, 24, 12, 21], ['willow_river_hut', 16, 24, 12, 21]] as const) {
      expect(closed(space, x, y, open), space).toEqual([]); expect(closed(space, x, y, shut), space).toHaveLength(1);
    }
    for (const [space, x, y, id] of [['willow_bakery', 6, 14, 'willow_bakery_rooms'], ['willow_bakery', 30, 14, 'willow_bakery_rooms'], ['willow_bakery', 6, 22, 'willow_bakery_rooms'], ['willow_bakery', 30, 22, 'willow_bakery_rooms'], ['willow_school', 5, 16, 'willow_school_rooms'], ['willow_school', 32, 15, 'willow_school_rooms'],
      ['willow_river_cottage', 6, 13, 'reedbank_cottage_rooms'], ['willow_river_cottage', 22, 13, 'reedbank_cottage_rooms'], ['willow_river_hut', 12, 13, 'fishermans_hut_rooms'], ['willow_river_hut', 21, 13, 'fishermans_hut_rooms'], ['willow_river_hut', 5, 23, 'fishermans_hut_rooms']] as const) expect(closed(space, x, y, 12), `${space} ${x},${y}`).toEqual([id]);
  });
  it('is the bakehouse by day, for whoever has baked ten loaves', () => {
    const bakes = (loaves: bigint, hour: number) => { const facts = () => ({ statistic: (kind: string, subject: string) => kind === 'items_crafted' && subject === 'bread' ? loaves : 0n, itemCount: () => 0, minuteOfDay: hour * 60 }) as never;
      return names(closedAreasAt(registry, [], at(registry.spaces.get('space:willow_bakery')!.spaceId, 18, 14), hour, welcomeTo(registry, { everywhere: false, business: new Set(), facts }))); };
    expect(bakes(9n, 12)).toEqual(['willow_bakery_bakehouse']); expect(bakes(10n, 12)).toEqual([]); expect(bakes(10n, 19)).toEqual(['willow_bakery_bakehouse']); expect(bakes(10n, 23)).toEqual(['willow_bakery', 'willow_bakery_bakehouse']);
    // What has to be counted is what the oven counts.
    expect(registry.recipes.get('recipe:bread')).toMatchObject({ output: { item: 'item:bread' } });
  });
  it('needs a real step over the line', () => {
    const line = 180 / 16, near = (pixels: number) => ({ spaceId: STORE, x: 20 * TILE_SIZE_FIXED, y: Math.round((line + pixels / 16) * TILE_SIZE_FIXED) });
    expect(privateAreasAt(registry, [], near(2)).length).toBe(1); expect(privateAreasAt(registry, [], near(6)).length).toBe(2);
  });
  it('knows a painted area of the land, and what is up from what is down', () => {
    const wall = withAreas(written()), up = [{ id: 'castle-wall', kind: 'private', name: 'the wall', rows: [[5, 3, 6]], deck: true }] as never;
    expect(hasPrivateAreas(wall, 0)).toBe(true); expect(hasPrivateAreas(registry, 0)).toBe(false);
    expect(privateAreasAt(wall, up, at(0, 4, 5, true)).length).toBe(1); expect(privateAreasAt(wall, up, at(0, 4, 5))).toEqual([]); expect(privateAreasAt(wall, up, at(0, 8, 5, true))).toEqual([]);
  });
  it('is open whenever its people work, so that nobody stands at a closed counter', () => {
    for (const area of all) if (area.open.length > 0) for (const npc of area.belongs) { const { from, to } = workHours(registry, registry.npcs.get(npc)!); for (let hour = Math.ceil(from); hour < to; hour += 1) expect(areaIsOpen(area, hour), `${area.id} at ${hour}`).toBe(true); }
  });
  it('is said in the same words everywhere', () => {
    expect(areaNotice({ open: [{ from: 7, to: 21 }], minds: 'own' }, 23)).toBe('Closed, opens at 7'); expect(areaNotice({ open: [], minds: 'own' }, 12)).toBe('Private'); expect(areaNotice({ open: [], minds: 'guards' }, 12)).toBe('Guards only');
  });
  it('shows a closed door from outside only to whom it is closed', () => {
    expect(closedDoor(registry, STORE, 23, STRANGER)?.id).toBe('private_area:harbour_provisions'); expect(closedDoor(registry, STORE, 12, STRANGER)).toBeNull(); expect(closedDoor(registry, INN, 23, STRANGER)).toBeNull();
    expect(closedDoor(registry, STORE, 23, { everywhere: true, areas: new Set() })).toBeNull(); expect(closedDoor(registry, STORE, 23, { everywhere: false, areas: new Set(['private_area:harbour_provisions']) })).toBeNull();
  });
  it('is opened by somebody who waits there, or by what the area itself asks for', () => {
    const tavi = BigInt(registry.npcs.get('npc:willow_storekeeper')!.runtimeId), facts = () => ({ statistic: () => 0n, itemCount: () => 0, questState: () => 'active' }) as never;
    expect([...welcomeTo(registry, { everywhere: false, business: new Set([tavi]), facts }).areas]).toEqual(['private_area:harbour_provisions', 'private_area:harbour_provisions_rooms']);
    const asks = withAreas(written({ leave: [{ questState: { quest: 'quest:any_errand', state: 'active' } }] }));
    expect(welcomeTo(asks, { everywhere: false, business: new Set(), facts }).areas.size).toBe(1);
  });
});

describe('nobody is ever caught', () => {
  it('names a way out for every area of the game', () => { expect(privateAreaIssues(bootstrapContentRows().map(({ json }) => typeof json === 'string' ? JSON.parse(json) as never : json as never))).toEqual([]); });
  it('refuses an area without one', () => {
    const issues = (more: object) => privateAreaIssues([{ id: 'space:cell', kind: 'space' }, parsePrivateAreaDefinition(written(more))]).map(({ path }) => path);
    expect(issues({ out: undefined })).toEqual(['out']); expect(issues({ places: [{ space: 'space:cell' }], out: undefined })).toEqual(['out']);
    expect(issues({ places: [{ space: 'space:cell' }], out: { space: 'space:cell', tileX: 1, tileY: 1 } })).toEqual(['out.space']); expect(issues({ places: [{ space: 'space:cell' }] })).toEqual([]);
  });
  it('finds the tiles from which no step leads out', () => {
    // A row of six: outside, four inside, outside. One can climb down from 3 to 4, and not back; 5 is out of reach from 4.
    const map = { width: 6, height: 1 }, inside = (tile: number) => tile >= 1 && tile <= 4, step = (from: number, to: number) => !(from === 4 && (to === 3 || to === 5));
    expect(tilesWithoutWayOut(map, step, inside, () => true, () => false)).toEqual([4]); expect(tilesWithoutWayOut(map, step, inside, () => true, tile => tile === 4)).toEqual([]); expect(tilesWithoutWayOut(map, () => true, inside, () => true, () => false)).toEqual([]);
  });
});

describe('what happens there', () => {
  const rule: TrespassRule = { askSeconds: [20, 10], closingSeconds: 60, forgetMinutes: 10 }, now = (tick: number, more: Partial<TrespassNow> = {}): TrespassNow => ({ tick: BigInt(tick), rate: 20, area: 'private_area:a', spared: false, seen: false, sought: false, ...more });
  const asked = (more: Partial<Trespass> = {}): Trespass => ({ area: 'private_area:a', stage: 'asked', sinceTick: 0n, dueTick: 400n, asked: 1, ...more });
  it('says nothing twice while there is time to go', () => { expect(stepTrespass(rule, asked(), now(399, { seen: true }))).toEqual({ row: asked() }); expect(stepTrespass(rule, asked(), now(400, { seen: true }))).toMatchObject({ row: { asked: 2, dueTick: 600n }, says: 'leave' }); });
  it('gives the last seconds of a word whether or not somebody looks at the very moment they are over', () => {
    expect(stepTrespass(rule, asked(), now(459))).toEqual({ row: asked() });
    const unseen = stepTrespass(rule, asked(), now(460)).row!; expect(unseen.stage).toBe('unseen');
    expect(stepTrespass(rule, unseen, now(461, { seen: true }))).toMatchObject({ row: { stage: 'asked', asked: 2 }, says: 'leave' });
  });
  it('counts one time and not two for somebody who goes from one closed area into the next', () => expect(stepTrespass(rule, asked(), now(100, { area: 'private_area:b', seen: true })).row).toMatchObject({ area: 'private_area:b', asked: 1, stage: 'asked' }));
  it('starts again after it was forgotten', () => { const left = asked({ stage: 'left', dueTick: 500n, asked: 2 }); expect(stepTrespass(rule, left, now(499, { seen: true })).says).toBe('intruder'); expect(stepTrespass(rule, left, now(500, { seen: true }))).toMatchObject({ says: 'leave', row: { asked: 1 } }); });
  it('is what the law of the town says', () => expect(townLawOf(registry)!.trespass).toMatchObject({ askSeconds: [20, 10], closingSeconds: 60, forgetMinutes: 10 }));
});

describe('the line on the floor', () => {
  it('runs between floor inside and floor outside, and nowhere along a wall', () => expect(areaEdges(32, 32, 16, () => true, x => x < 16)).toEqual([{ left: 16, top: 0, right: 16, bottom: 32 }]));
  it('lies in the two doorways behind the shop by day, and nowhere for whoever is welcome', () => {
    const { plan } = roomPlanForSpace(registry, STORE)!, size = registry.spaces.get('space:willow_general_store')!.sizeTiles, lines = roomAreaEdges(registry, STORE, plan, size, 12, STRANGER);
    expect(lines).toEqual([{ left: 152, top: 244, right: 176, bottom: 244 }, { left: 348, top: 244, right: 368, bottom: 244 }]);
    expect(roomAreaEdges(registry, STORE, plan, size, 12, { everywhere: true, areas: new Set() })).toEqual([]);
  });
});
