import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, campThingPlans, isCampThingId, runtimeLandmarkPlaceablePlans, type ContentRegistry } from '@orchard/sim';
import { campThingRow, campThingTiles, settleCampThings, type CampGrounds } from './camp-things.js';

const fire = { id: 'object:fire', components: { states: { lit: { type: 'bool', default: true } }, collision: { footprint: [[15]] } } };
const crates = { id: 'object:crates', components: { collision: { footprint: [[15, 15, 15]] } } };
const content = (npcThings: object[], campThings: object[] = [], spaceId = 0) => ({ objects: new Map([fire, crates].map(object => [object.id, object])),
  npcs: new Map([['npc:cook', { home: { spaceId, tileX: 0, tileY: 0 }, things: npcThings }]]), encounters: new Map([['encounter:camp', { things: campThings }]]) }) as unknown as ContentRegistry;
const at = (object: string, tileX: number, tileY: number) => ({ object, tileX, tileY });
function world(taken: readonly string[] = []) {
  const rows = new Map<bigint, ReturnType<typeof campThingRow<string>>>(); let writes = 0;
  const grounds: CampGrounds<ReturnType<typeof campThingRow<string>>> = { find: id => rows.get(id) ?? null, own: () => rows.values(),
    taken: plan => campThingTiles(plan).some(({ tileX, tileY }) => taken.includes(`${tileX},${tileY}`)),
    put: plan => { writes++; rows.set(plan.id, campThingRow(plan, 'world')); }, light: (row, lit) => { writes++; rows.set(row.id, { ...row, lit }); }, remove: row => { writes++; rows.delete(row.id); } };
  return { rows, grounds, writes: () => writes, names: () => [...rows.values()].map(row => `${row.kind}@${row.tileX},${row.tileY}`).sort() };
}

describe('what stands in a camp', () => {
  it('is put up once, with its fire lit, and then left alone', () => {
    const { grounds, writes, names, rows } = world(), registry = content([at('object:fire', 3, 4)], [at('object:crates', 8, 9)]);
    settleCampThings(registry, grounds); expect(names()).toEqual(['crates@8,9', 'fire@3,4']); expect([...rows.values()].map(row => row.lit).sort()).toEqual([false, true]);
    const before = writes(); settleCampThings(registry, grounds); expect(writes()).toBe(before);
    for (const id of rows.keys()) expect(isCampThingId(id)).toBe(true);
  });
  it('goes when the content no longer names it, and changes when the content says so', () => {
    const { grounds, names } = world(); settleCampThings(content([at('object:fire', 3, 4), at('object:crates', 8, 9)]), grounds);
    settleCampThings(content([at('object:crates', 3, 4)]), grounds); expect(names()).toEqual(['crates@3,4']);
  });
  it('leaves the stations of the houses alone, though two of them have numbers from the range of the camps', () => {
    const registry = bootstrapContentRegistry(), { grounds, rows } = world(), stations = runtimeLandmarkPlaceablePlans(registry).filter(({ runtimeId }) => isCampThingId(runtimeId));
    // No new one may be added here: give a new station a number outside the street lamps and the camps.
    expect(stations.map(({ objectDefinitionId }) => objectDefinitionId).sort()).toEqual(['object:furniture_ropewalk_wheel', 'object:furniture_tide_galley_stove']);
    const [some] = campThingPlans(registry);
    const stray = campThingRow({ ...some!, id: 3_999_999_999n }, 'world'); rows.set(stray.id, stray);
    for (const { runtimeId } of stations) rows.set(runtimeId, campThingRow({ ...some!, id: runtimeId }, 'world'));
    settleCampThings(registry, grounds); expect(rows.has(stray.id)).toBe(false); for (const { runtimeId } of stations) expect(rows.has(runtimeId)).toBe(true);
  });
  it('never stands on somebody or on what a player built, on none of its tiles', () => {
    const { grounds, names } = world(['10,9']); settleCampThings(content([at('object:fire', 3, 4), at('object:crates', 8, 9)]), grounds);
    expect(names()).toEqual(['fire@3,4']);
  });
  it('keeps the fire of a camp going', () => {
    const { grounds, rows } = world(), registry = content([at('object:fire', 3, 4)]); settleCampThings(registry, grounds);
    const [row] = rows.values(); rows.set(row!.id, { ...row!, lit: false }); settleCampThings(registry, grounds); expect(rows.get(row!.id)!.lit).toBe(true);
  });
  it('stands in the land where the person has their home', () => {
    const { grounds, rows } = world(), away = content([at('object:fire', 3, 4)], [at('object:crates', 3, 4)], 1); settleCampThings(away, grounds);
    expect([...rows.values()].map(row => [row.spaceId, row.kind])).toEqual([[1, 'fire'], [0, 'crates']]);
    for (const id of rows.keys()) expect(isCampThingId(id)).toBe(true);
  });
  it('gives a tile to the first who claims it, and skips what is not in the content', () => {
    expect(campThingPlans(content([at('object:fire', 3, 4)], [at('object:crates', 3, 4), at('object:gone', 5, 5)])).map(plan => plan.object)).toEqual(['object:fire']);
  });
});
