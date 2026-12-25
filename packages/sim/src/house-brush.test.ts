import { describe, expect, it } from 'vitest';
import { HouseBrush, houseSpot, withHouseChange, type HouseBrushWorld, type HousePointer, type HouseStroke, type HouseTool } from './house-brush.js';
import { HOUSE_PLANS } from './house-plans.js';
import { housePrefabs } from './house-prefabs.js';
import { HOUSE_LOOKS, HOUSE_PART_NAMES } from './house-set.js';
import { mapHouses } from './map-houses.js';
import { createEmptyMapDocument } from './terrain-lab.js';
import { migrateMapDocumentV2, normalizeMapDocumentV3, parseMapDocumentV3, serializeMapDocumentV3, type MapDocumentV3, type MapObjectInstance } from './map-document-v3.js';

const pictures = () => ({ assetId: 1, revision: 'a'.repeat(64) });
let stroke = 0;
const world = (document: MapDocumentV3, more: Partial<HouseBrushWorld> = {}): HouseBrushWorld => ({ document, pictures, elevationAt: () => 0, stamp: `t${stroke += 1}`, ...more });
const house = (more: Partial<Extract<HouseTool, { kind: 'house' }>['choice']> = {}): HouseTool => ({ kind: 'house', choice: { look: 'old', storeys: 2, pitch: 'normal', edge: 'eaves', ...more } });
const at = (tileX: number, tileY: number): HousePointer => ({ tileX, tileY });
/** A place on the front wall of a house: so many pixels over the foot of a tile. */
const over = (tileX: number, tileY: number, up: number, right = 0): HousePointer => { const x = tileX * 16 + 8 + right, y = (tileY + 1) * 16 - up; return { tileX: Math.floor(x / 16), tileY: Math.floor(y / 16), x, y }; };
function draw(where: HouseBrushWorld, tool: HouseTool, points: readonly HousePointer[], erase = false): HouseStroke {
  const brush = new HouseBrush(where, tool); brush.erase = erase; brush.begin(points[0]!); for (const point of points.slice(1)) brush.drag(point); return brush.end();
}
function after(document: MapDocumentV3, tool: HouseTool, points: readonly HousePointer[], erase = false): MapDocumentV3 {
  const done = draw(world(document), tool, points, erase); if (!done.ok) throw new Error(done.why); return withHouseChange(document, done.change);
}
const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'houses', title: 'Houses', width: 40, height: 40 })), manor = after(empty, house(), [at(10, 10), at(17, 13)]);

describe('the brush for houses', () => {
  it('paints a field from corner to corner, whichever way it is drawn, as a map that can be stored', () => {
    expect(mapHouses(manor).tiles.size).toBe(32);
    expect(mapHouses(after(empty, house(), [at(17, 13), at(3, 3), at(10, 10)])).pieces.length).toBe(mapHouses(manor).pieces.length);
    expect(parseMapDocumentV3(serializeMapDocumentV3(manor))).toEqual(normalizeMapDocumentV3(manor));
  });
  it('shows the house while the pointer moves and changes nothing before the end', () => {
    const where = world(empty), brush = new HouseBrush(where, house()); expect(brush.ghost()).toBeNull();
    brush.begin(at(4, 4)); brush.drag(at(8, 7)); const ghost = brush.ghost()!; expect(ghost.why).toBeNull(); expect(ghost.touched).toHaveLength(20); expect(mapHouses(ghost.document).tiles.size).toBe(20);
    brush.drag(at(6, 5)); expect(brush.ghost()!.touched).toHaveLength(6); expect(where.document.objects).toHaveLength(0);
    brush.cancel(); expect(brush.ghost()).toBeNull(); expect(brush.end()).toEqual({ ok: false, why: 'Nothing was drawn.' });
  });
  it('draws free lines without gaps, also when the pointer jumps', () => {
    const done = draw(world(empty), { ...house(), shape: 'free' } as HouseTool, [at(2, 2), at(12, 2), at(12, 9)]); expect(done.ok && done.change.added).toHaveLength(18);
  });
  it('changes tiles of a house that is there and keeps their names', () => {
    const higher = draw(world(manor), house({ storeys: 3 }), [at(10, 10), at(11, 13)]); if (!higher.ok) throw new Error(higher.why);
    expect(higher.change.added).toEqual([]); expect(higher.change.changed).toHaveLength(8); expect(higher.change.prefabs).toEqual([]);
    expect(withHouseChange(manor, higher.change).objects.map(({ id }) => id)).toEqual(manor.objects.map(({ id }) => id));
    expect(draw(world(manor), house(), [at(10, 10), at(17, 13)])).toEqual({ ok: false, why: 'The house is like this already.' });
  });
  it('leaves out what is taken, higher ground and the edge of the map', () => {
    const tree = { ...Object.fromEntries(Object.entries(manor.objects[0]!).filter(([name]) => name !== 'state')) as unknown as MapObjectInstance, id: 'tree', prefabId: 'tree', tileX: 5, tileY: 5 };
    const planted: MapDocumentV3 = { ...empty, objects: [tree], prefabs: [{ ...manor.prefabs[0]!, id: 'tree', placements: [{ ...manor.prefabs[0]!.placements[0]!, assetName: 'prop_tree' }] }] };
    const done = draw(world(planted), house(), [at(4, 4), at(6, 6)]); expect(done.ok && [done.change.added.length, done.change.skipped]).toEqual([8, [at(5, 5)]]);
    const hill = draw(world(empty, { elevationAt: ({ tileX }) => (tileX > 5 ? 1 : 0) }), house(), [at(4, 4), at(7, 5)]); expect(hill.ok && [hill.change.added.length, hill.change.skipped.length]).toEqual([4, 4]);
    const edge = draw(world(empty), house(), [at(38, 38), at(41, 39)]); expect(edge.ok && edge.change.added).toHaveLength(4);
    expect(draw(world(planted), house(), [at(5, 5)])).toEqual({ ok: false, why: 'There is no free, level ground here.' });
  });

  it('hangs a window where the pointer is, the short one under the eaves', () => {
    const low = draw(world(manor), { kind: 'part', name: 'window' }, [over(12, 13, 12)]), high = draw(world(manor), { kind: 'part', name: 'window' }, [over(12, 13, 44)]);
    expect(low.ok && low.change.added[0]).toMatchObject({ tileX: 12, tileY: 13, state: { storey: 1 } }); expect(high.ok && high.change.added[0]!.state).toMatchObject({ storey: 2, kind: 'short' });
    const chosen = draw(world(manor), { kind: 'part', name: 'window', state: { light: 'lit' } }, [over(12, 13, 44)]); expect(chosen.ok && chosen.change.added[0]!.state).toMatchObject({ light: 'lit' });
  });
  it('has a place on some house for every part, and says why where there is none', () => {
    const houses = [manor, after(empty, house({ edge: 'gable' }), [at(10, 10), at(17, 13)]), after(empty, house({ edge: 'tower', storeys: 3 }), [at(10, 10), at(13, 13)])];
    for (const name of HOUSE_PART_NAMES) expect(houses.some(document => {
      for (let up = 4; up < 180; up += 8) for (let tileX = 10; tileX < 18; tileX += 1) if (draw(world(document), { kind: 'part', name }, [over(tileX, 13, up)]).ok) return true;
      return false;
    }), name).toBe(true);
    expect(draw(world(manor), { kind: 'part', name: 'window' }, [at(30, 30)])).toEqual({ ok: false, why: 'This belongs on the front wall of a house.' });
    expect(draw(world(manor), { kind: 'part', name: 'chimney' }, [over(12, 13, 8)])).toEqual({ ok: false, why: 'This belongs on a roof.' });
    expect(draw(world(manor), { kind: 'part', name: 'attic' }, [over(12, 13, 70)])).toEqual({ ok: false, why: 'This belongs on a gable.' });
    expect(houseSpot(empty, 'door', 100, 100)).toBeNull();
  });
  it('puts no part over another one', () => {
    const door: HouseTool = { kind: 'part', name: 'door' }, once = after(manor, door, [over(13, 13, 10)]);
    expect(draw(world(once), door, [over(13, 13, 10)])).toEqual({ ok: false, why: 'Something hangs here already.' });
    expect(draw(world(once), { kind: 'part', name: 'window' }, [over(13, 13, 10, 6)]).ok).toBe(false); expect(draw(world(once), { kind: 'part', name: 'window' }, [over(13, 13, 44)]).ok).toBe(true); expect(draw(world(once), { kind: 'part', name: 'ivy' }, [over(13, 13, 10)]).ok).toBe(true);
    expect(draw(world(empty), { kind: 'part', name: 'door' }, [over(13, 13, 10)]).ok).toBe(false);
  });

  it('takes away tiles with the parts on them, and single parts', () => {
    const lit = after(after(manor, { kind: 'part', name: 'window' }, [over(11, 13, 12)]), { kind: 'part', name: 'window' }, [over(16, 13, 12)]); expect(mapHouses(lit).parts.size).toBe(2);
    const less = after(lit, house(), [at(10, 10), at(12, 13)], true); expect([mapHouses(less).tiles.size, mapHouses(less).parts.size, mapHouses(less).left]).toEqual([20, 1, []]);
    const plain = after(lit, { kind: 'part', name: 'window' }, [over(16, 13, 12)], true); expect([mapHouses(plain).tiles.size, [...mapHouses(plain).parts.values()].map(({ tileX }) => tileX)]).toEqual([32, [11]]);
    expect(draw(world(empty), house(), [at(3, 3)], true)).toEqual({ ok: false, why: 'No house stands here.' }); expect(draw(world(manor), { kind: 'part', name: 'window' }, [over(11, 13, 12)], true)).toEqual({ ok: false, why: 'No part of a house is here.' });
  });
  it('leaves no window in the map that has lost its wall', () => {
    const upper = after(manor, { kind: 'part', name: 'window' }, [over(12, 13, 44)]), low = after(upper, house({ storeys: 1 }), [at(10, 10), at(17, 13)]);
    expect([mapHouses(upper).parts.size, mapHouses(low).parts.size, low.objects.length]).toEqual([1, 0, 32]);
    // The wall with the door lies inside the house once the house grows to the front.
    const door = after(manor, { kind: 'part', name: 'door' }, [over(13, 13, 10)]); expect(mapHouses(after(door, house(), [at(10, 14), at(17, 15)])).parts.size).toBe(0); expect(mapHouses(after(door, house(), [at(10, 8), at(17, 9)])).parts.size).toBe(1);
  });
  it('puts up a whole house at once, with all its parts, or nothing', () => {
    for (const plan of HOUSE_PLANS) {
      const tool: HouseTool = { kind: 'plan', plan }, there = after(empty, tool, [at(3, 3), at(18, 20)]), houses = mapHouses(there), count = plan.rows.join('').replaceAll('.', '').length;
      expect([houses.tiles.size, houses.parts.size, houses.left], plan.id).toEqual([count, plan.parts.length, []]);
      expect(Math.max(...[...houses.tiles.values()].map(({ tileY }) => tileY)), plan.id).toBe(20); expect(new Set(there.objects.map(({ id }) => id)).size).toBe(there.objects.length);
      expect(parseMapDocumentV3(serializeMapDocumentV3(there))).toEqual(normalizeMapDocumentV3(there));
      expect(draw(world(there), tool, [at(20, 19)]), plan.id).toEqual({ ok: false, why: 'There is not enough free, level ground for this house.' });
      expect(draw(world(empty), tool, [at(2, 20)]).ok, plan.id).toBe(false); expect(draw(world(empty, { elevationAt: ({ tileX }) => (tileX > 18 ? 1 : 0) }), tool, [at(18, 20)]).ok, plan.id).toBe(false);
      // Taken away, it goes as a whole and leaves its neighbour alone.
      const two = after(there, house(), [at(2, 30), at(5, 33)]), left = after(two, tool, [at(18, plan.rows.length > 3 ? 17 : 20)], true); expect([mapHouses(left).tiles.size, left.objects.length], plan.id).toEqual([16, 16]);
    }
  });
  it('knows one kind of object for each stone and each part', () => {
    const prefabs = housePrefabs(pictures); expect(new Set(prefabs.map(({ id }) => id)).size).toBe(prefabs.length); expect(prefabs).toHaveLength(HOUSE_LOOKS.length + HOUSE_PART_NAMES.length);
  });
});
