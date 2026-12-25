import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseSpaceContentDefinition } from './content/world-definition.js';
import { positionCollides } from './movement.js';
import { curveBoxes, roomPlanCollision, roomPlanProblems, roomPlanShapes, roomPlanWallBoxes, roomShapeDistance, roomWallHeight, type RoomPlan, type RoomPlanRoom } from './room-plan.js';
import { roomGapBoxes, roomPlanCollisionForSpace, roomPlanForSpace, roomPlanRescueTile, roomSightCollision } from './room-plan-space.js';
import { sightLines } from './sight-lines.js';
import { FIXED_UNITS_PER_PIXEL, type CollisionMap } from './state.js';

const TOWER = 65_518;
const room = (shapes: RoomPlan['rooms'][number]['shapes'], id = 'room') => ({ id, shapes, height: 48, wall: 'panelled', floor: 'boards' }) as const;
const collides = (map: CollisionMap, x: number, y: number) => positionCollides({ x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL }, map);
/** Everywhere the foot box can walk, pixel by pixel, from a starting point. */
function walk(map: CollisionMap, startX: number, startY: number) {
  const size = map.width * 16, seen = new Uint8Array(size * size), queue = [startY * size + startX], rim: [number, number][] = [];
  seen[queue[0]!] = 1;
  let places = 0, outside = false;
  while (queue.length > 0) {
    const at = queue.pop()!, x = at % size, y = Math.floor(at / size);
    places += 1;
    let edge = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const X = x + dx, Y = y + dy;
      if (X < 8 || Y < 8 || X >= size - 8 || Y >= size - 8) { outside = true; continue; }
      if (seen[Y * size + X] === 1) continue;
      if (collides(map, X, Y)) { edge = true; continue; }
      seen[Y * size + X] = 1; queue.push(Y * size + X);
    }
    if (edge) rim.push([x, y]);
  }
  return { places, outside, rim, reached: (x: number, y: number) => seen[y * size + x] === 1 };
}
/** The four corners of the foot box round a position, in pixels, found by asking the collision itself. */
const FOOT = (() => {
  const wall = (left: number, top: number, right: number, bottom: number): CollisionMap => ({ width: 8, height: 8, blocked: new Uint8Array(64), obstacles: [{
    left: left * FIXED_UNITS_PER_PIXEL, top: top * FIXED_UNITS_PER_PIXEL, right: right * FIXED_UNITS_PER_PIXEL - 1, bottom: bottom * FIXED_UNITS_PER_PIXEL - 1 }] });
  const hit = Array.from({ length: 41 }, (_, i) => i - 20);
  const across = hit.filter(d => collides(wall(64 + d, 0, 65 + d, 128), 64, 64)), down = hit.filter(d => collides(wall(0, 64 + d, 128, 65 + d), 64, 64));
  const [left, right, top, bottom] = [across[0]!, across.at(-1)! + 1, down[0]!, down.at(-1)! + 1];
  return [[left, top], [right, top], [left, bottom], [right, bottom]] as const;
})();

describe('round floor plans', () => {
  it.each([[7, 56], [11, 88], [15, 120]])('keeps feet within two pixels of a round wall %i tiles across', (_tiles, radius) => {
    const plan: RoomPlan = { arrival: [9, 9], exit: [9, 9], rooms: [room([[160, 160, radius]])], doors: [] };
    expect(roomPlanProblems(plan, 20)).toEqual([]);
    const map = roomPlanCollision(plan, 20), result = walk(map, 160, 160);
    expect(result.outside).toBe(false);
    let over = -Infinity, gap = -Infinity;
    for (const [x, y] of result.rim) {
      const far = Math.max(...FOOT.map(([dx, dy]) => Math.hypot(x + dx - 160, y + dy - 160) - radius));
      over = Math.max(over, far); gap = Math.max(gap, -far);
    }
    expect(over).toBeLessThanOrEqual(2.05);
    expect(gap).toBeLessThanOrEqual(2.05);
  });

  it('leaves no open pocket outside the circle where somebody could be put', () => {
    const map = roomPlanCollision({ arrival: [9, 9], exit: [9, 9], rooms: [room([[160, 160, 88]])], doors: [] }, 20);
    for (let y = 8; y < 312; y += 2) for (let x = 8; x < 312; x += 2)
      if (Math.hypot(x - 160, y - 160) > 100) expect(collides(map, x, y), `${x},${y}`).toBe(true);
  });

  it('covers the whole ring behind a curve', () => {
    const boxes = curveBoxes(88);
    for (let a = 0; a < 720; a += 1) for (const r of [90, 96, 100]) {
      const x = Math.cos(a * Math.PI / 360) * r, y = Math.sin(a * Math.PI / 360) * r;
      expect(boxes.some(([left, top, right, bottom]) => x >= left && x < right && y >= top && y < bottom), `${a},${r}`).toBe(true);
    }
  });

  it('opens one shape into another: a square room with a round end', () => {
    const plan: RoomPlan = { arrival: [12, 9], exit: [12, 9], rooms: [room([[160, 96, 280, 224], [160, 160, 64]])], doors: [] };
    const map = roomPlanCollision(plan, 20), result = walk(map, 240, 160);
    expect(result.reached(110, 160)).toBe(true);
    expect(result.outside).toBe(false);
  });

  it('says what is wrong with a plan', () => {
    const good: RoomPlan = { arrival: [9, 9], exit: [9, 9], rooms: [room([[160, 160, 88]])], doors: [] };
    expect(roomPlanProblems({ ...good, exit: [2, 2] }, 20)).toEqual(['exit: stands in a wall']);
    expect(roomPlanProblems({ ...good, rooms: [room([[160, 160, 20]])] }, 20)[0]).toContain('radius of 32');
    expect(roomPlanProblems({ ...good, rooms: [room([[60, 160, 88]])] }, 20)[0]).toContain('too close to the edge');
    expect(roomPlanProblems({ ...good, rooms: [...good.rooms, ...good.rooms] }, 20)[0]).toContain('two rooms have this name');
    expect(roomPlanProblems({ ...good, rooms: [{ ...good.rooms[0]!, inlays: [{ look: 'teal_runner', shape: [160, 160, 30] }] }] }, 20)[0]).toContain('another shape');
  });

  it('refuses a wall or floor nobody can paint', () => {
    const space = { ...bootstrapContentRegistry().spaces.get('space:mage_tower_ground')! };
    const plan = space.roomPlan!;
    expect(() => parseSpaceContentDefinition({ ...space, roomPlan: { ...plan, rooms: [{ ...plan.rooms[0]!, wall: 'marzipan' }] } })).toThrow(/expected one of/u);
    const old = (worn: unknown) => () => parseSpaceContentDefinition({ ...space, roomPlan: { ...plan, rooms: [{ ...plan.rooms[0]!, worn }] } });
    expect(old({ seed: 1, cracks: [{ points: [[1, 1], [9, 9]], width: 7, seed: 2 }], roots: [{ at: [4, 4], radius: 20, arms: 3, from: -80, to: 10, seed: 3 }] })).not.toThrow();
    // A crack needs two ends; between two equal points it has no direction.
    expect(old({ seed: 1, cracks: [{ points: [[1, 1], [1, 1]], width: 7, seed: 2 }] })).toThrow(/different points/u);
  });
});

describe('the ground floor of the mage tower', () => {
  const registry = bootstrapContentRegistry(), plan = roomPlanForSpace(registry, TOWER)!.plan, map = roomPlanCollisionForSpace(registry, TOWER)!;
  const middle = ([x, y]: readonly [number, number]) => [x * 16 + 8, y * 16 + 8] as const;

  it('lets a visitor walk from the door mat into every room and out again, and nowhere else', () => {
    const result = walk(map, ...middle(plan.arrival));
    expect(result.outside).toBe(false);
    expect(result.reached(...middle(plan.exit))).toBe(true);
    // Furniture may stand on the very middle, so any spot round it will do.
    for (const shape of roomPlanShapes(plan)) {
      const [x, y] = shape.length === 3 ? shape : [Math.round((shape[0] + shape[2]) / 2), Math.round((shape[1] + shape[3]) / 2)];
      const near = Array.from({ length: 49 }, (_, i) => [x + (i % 7 - 3) * 12, y + (Math.floor(i / 7) - 3) * 12] as const).filter(([a, b]) => roomShapeDistance(shape, a, b) < 0);
      expect(near.some(([a, b]) => result.reached(a, b)), `${shape.join(',')}`).toBe(true);
    }
    // No corner of the foot box gets deeper into any wall than two pixels.
    const shapes = roomPlanShapes(plan);
    for (const [x, y] of result.rim) for (const [dx, dy] of FOOT)
      expect(Math.min(...shapes.map(shape => roomShapeDistance(shape, x + dx, y + dy)))).toBeLessThanOrEqual(2.05);
  });

  it('is open to everybody on every floor, and its one door stands on the island', () => {
    const tower = [...registry.spaces.values()].filter(space => space.id.startsWith('space:mage_tower_')), ids = new Set<string>(tower.map(space => space.id));
    expect(tower).toHaveLength(5);
    expect(tower.filter(space => space.ownerOnly === true)).toEqual([]);
    const doors = [...registry.spaces.values()].flatMap(entry => entry.portals ?? []).filter(portal => ids.has(portal.toSpace) && !ids.has(portal.fromSpace));
    expect(doors.map(door => [door.fromSpace, door.toSpace])).toEqual([['space:island', 'space:mage_tower_ground']]);
  });

  it('brings somebody saved inside a wall back to the door mat', () => {
    const at = (x: number, y: number) => ({ spaceId: TOWER, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL });
    expect(roomPlanRescueTile(registry, at(30, 30))).toEqual({ tileX: 21, tileY: 15 });
    expect(roomPlanRescueTile(registry, at(128, 150))).toBeNull();
    expect(roomPlanRescueTile(registry, { ...at(30, 30), spaceId: 0 })).toBeNull();
  });
});

describe("the Farmers' Union hall", () => {
  const UNION_HALL = 65_506;
  const registry = bootstrapContentRegistry();
  const space = registry.spaces.get('space:farmers_union_hall')!;
  const plan = roomPlanForSpace(registry, UNION_HALL)!.plan;
  const map = roomPlanCollisionForSpace(registry, UNION_HALL)!;
  const middle = ([x, y]: readonly [number, number]) => [x * 16 + 8, y * 16 + 8] as const;

  it('has a valid plan and lets a visitor walk into all three rooms and back to the door', () => {
    expect(roomPlanProblems(plan, space.sizeTiles)).toEqual([]);
    const result = walk(map, ...middle(plan.arrival));
    expect(result.outside).toBe(false);
    expect(result.reached(...middle(plan.exit))).toBe(true);
    for (const entry of plan.rooms) {
      for (const shape of entry.shapes) {
        const [x, y] = shape.length === 3 ? shape : [Math.round((shape[0] + shape[2]) / 2), Math.round((shape[1] + shape[3]) / 2)];
        const near = Array.from({ length: 49 }, (_, i) => [x + (i % 7 - 3) * 12, y + (Math.floor(i / 7) - 3) * 12] as const).filter(([a, b]) => roomShapeDistance(shape, a, b) < 0);
        expect(near.some(([a, b]) => result.reached(a, b)), `${entry.id}:${shape.join(',')}`).toBe(true);
      }
    }
    const shapes = roomPlanShapes(plan);
    for (const [x, y] of result.rim) for (const [dx, dy] of FOOT)
      expect(Math.min(...shapes.map(shape => roomShapeDistance(shape, x + dx, y + dy)))).toBeLessThanOrEqual(2.05);
  });

  it('is open to every visitor from the island gateway and exits onto the doorstep', () => {
    expect(space.ownerOnly).not.toBe(true);
    const enter = space.portals?.find(portal => portal.portalKind === 'farmers_union_enter');
    const exit = space.portals?.find(portal => portal.portalKind === 'farmers_union_exit');
    expect(enter).toMatchObject({ fromSpace: 'space:island', fromTileX: 374, fromTileY: 410, toSpace: 'space:farmers_union_hall', toTileX: 16, toTileY: 17 });
    expect(exit).toMatchObject({ fromSpace: 'space:farmers_union_hall', fromTileX: 16, fromTileY: 18, toSpace: 'space:island', toTileX: 374, toTileY: 411 });
  });

  it('brings somebody saved inside a wall back to the hall arrival tile', () => {
    const at = (x: number, y: number) => ({ spaceId: UNION_HALL, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL });
    expect(roomPlanRescueTile(registry, at(20, 20))).toEqual({ tileX: 16, tileY: 17 });
    expect(roomPlanRescueTile(registry, at(260, 260))).toBeNull();
  });
});

describe("the Ashguard hall", () => {
  const ASHGUARD_HALL = 65_507;
  const registry = bootstrapContentRegistry();
  const space = registry.spaces.get('space:ashguard_hall')!;
  const plan = roomPlanForSpace(registry, ASHGUARD_HALL)!.plan;
  const map = roomPlanCollisionForSpace(registry, ASHGUARD_HALL)!;
  const middle = ([x, y]: readonly [number, number]) => [x * 16 + 8, y * 16 + 8] as const;

  it('has a valid plan and lets a visitor walk into all three rooms and back to the door', () => {
    expect(roomPlanProblems(plan, space.sizeTiles)).toEqual([]);
    const result = walk(map, ...middle(plan.arrival));
    expect(result.outside).toBe(false);
    expect(result.reached(...middle(plan.exit))).toBe(true);
    for (const entry of plan.rooms) {
      for (const shape of entry.shapes) {
        const [x, y] = shape.length === 3 ? shape : [Math.round((shape[0] + shape[2]) / 2), Math.round((shape[1] + shape[3]) / 2)];
        const near = Array.from({ length: 49 }, (_, i) => [x + (i % 7 - 3) * 12, y + (Math.floor(i / 7) - 3) * 12] as const).filter(([a, b]) => roomShapeDistance(shape, a, b) < 0);
        expect(near.some(([a, b]) => result.reached(a, b)), `${entry.id}:${shape.join(',')}`).toBe(true);
      }
    }
    const shapes = roomPlanShapes(plan);
    for (const [x, y] of result.rim) for (const [dx, dy] of FOOT)
      expect(Math.min(...shapes.map(shape => roomShapeDistance(shape, x + dx, y + dy)))).toBeLessThanOrEqual(2.05);
  });

  it('is open to every visitor from its yard in Quench and exits onto the doorstep', () => {
    expect(space.ownerOnly).not.toBe(true);
    const enter = space.portals?.find(portal => portal.portalKind === 'ashguard_hall_enter');
    const exit = space.portals?.find(portal => portal.portalKind === 'ashguard_hall_exit');
    expect(enter).toMatchObject({ fromSpace: 'space:island', fromTileX: 671, fromTileY: 171, toSpace: 'space:ashguard_hall', toTileX: 16, toTileY: 17 });
    expect(exit).toMatchObject({ fromSpace: 'space:ashguard_hall', fromTileX: 16, fromTileY: 18, toSpace: 'space:island', toTileX: 671, toTileY: 172 });
  });

  it('brings somebody saved inside a wall back to the hall arrival tile', () => {
    const at = (x: number, y: number) => ({ spaceId: ASHGUARD_HALL, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL });
    expect(roomPlanRescueTile(registry, at(20, 20))).toEqual({ tileX: 16, tileY: 17 });
    expect(roomPlanRescueTile(registry, at(264, 270))).toBeNull();
  });
});

describe('the sunken court', () => {
  const registry = bootstrapContentRegistry(), space = registry.spaces.get('space:sunken_court')!, { plan } = roomPlanForSpace(registry, space.spaceId)!, map = roomPlanCollisionForSpace(registry, space.spaceId)!;
  const middle = ([x, y]: readonly [number, number]) => [x * 16 + 8, y * 16 + 8] as const;
  it('has a valid plan and lets a visitor walk into its hall and back to the door', () => {
    expect(roomPlanProblems(plan, space.sizeTiles)).toEqual([]);
    const result = walk(map, ...middle(plan.arrival));
    expect([result.outside, result.reached(...middle(plan.exit))]).toEqual([false, true]);
    for (const entry of plan.rooms) for (const shape of entry.shapes) {
      const [x, y] = shape.length === 3 ? shape : [(shape[0] + shape[2]) / 2 | 0, (shape[1] + shape[3]) / 2 | 0];
      const near = Array.from({ length: 81 }, (_, i) => [x + (i % 9 - 4) * 10, y + (Math.floor(i / 9) - 4) * 10] as const).filter(([a, b]) => roomShapeDistance(shape, a, b) < -4);
      expect(near.filter(([a, b]) => result.reached(a, b)).length / near.length, entry.id).toBeGreaterThan(0.25);
    }
  });
  it('is entered from the island and left onto the tile before its door', () => {
    const portal = (kind: string) => space.portals?.find(({ portalKind }) => portalKind === kind);
    expect(portal('sunken_court_enter')).toMatchObject({ fromSpace: 'space:island', fromTileX: 303, fromTileY: 445, toTileX: plan.arrival[0], toTileY: plan.arrival[1] });
    expect(portal('sunken_court_exit')).toMatchObject({ fromTileX: plan.exit[0], fromTileY: plan.exit[1], toSpace: 'space:island', toTileX: 303, toTileY: 446 });
  });
});

describe('the wood lodge', () => {
  const registry = bootstrapContentRegistry(), space = registry.spaces.get('space:wood_lodge')!, { plan } = roomPlanForSpace(registry, space.spaceId)!, map = roomPlanCollisionForSpace(registry, space.spaceId)!;
  const middle = ([x, y]: readonly [number, number]) => [x * 16 + 8, y * 16 + 8] as const;
  it('has a valid plan and lets a visitor walk into all three rooms and back to the door', () => {
    expect(roomPlanProblems(plan, space.sizeTiles)).toEqual([]);
    const result = walk(map, ...middle(plan.arrival));
    expect([result.outside, result.reached(...middle(plan.exit))]).toEqual([false, true]);
    for (const entry of plan.rooms) for (const shape of entry.shapes) {
      const [x, y] = shape.length === 3 ? shape : [(shape[0] + shape[2]) / 2 | 0, (shape[1] + shape[3]) / 2 | 0];
      const near = Array.from({ length: 81 }, (_, i) => [x + (i % 9 - 4) * 10, y + (Math.floor(i / 9) - 4) * 10] as const).filter(([a, b]) => roomShapeDistance(shape, a, b) < -4);
      expect(near.filter(([a, b]) => result.reached(a, b)).length / near.length, entry.id).toBeGreaterThan(0.25);
    }
  });
  it('is entered from the island and left onto the tile before its door', () => {
    const portal = (kind: string) => space.portals?.find(({ portalKind }) => portalKind === kind);
    expect(portal('wood_lodge_enter')).toMatchObject({ fromSpace: 'space:island', fromTileX: 530, fromTileY: 499, toTileX: plan.arrival[0], toTileY: plan.arrival[1] });
    expect(portal('wood_lodge_exit')).toMatchObject({ fromTileX: plan.exit[0], fromTileY: plan.exit[1], toSpace: 'space:island', toTileX: 530, toTileY: 500 });
  });
});

describe('the old drains', () => {
  const registry = bootstrapContentRegistry(), space = registry.spaces.get('space:old_drains')!, { plan } = roomPlanForSpace(registry, space.spaceId)!, map = roomPlanCollisionForSpace(registry, space.spaceId)!;
  const middle = ([x, y]: readonly [number, number]) => [x * 16 + 8, y * 16 + 8] as const;
  it('has a valid plan and lets a visitor walk into it and back to the door', () => {
    expect(roomPlanProblems(plan, space.sizeTiles)).toEqual([]);
    const result = walk(map, ...middle(plan.arrival));
    expect([result.outside, result.reached(...middle(plan.exit))]).toEqual([false, true]);
    for (const entry of plan.rooms) for (const shape of entry.shapes) {
      const [x, y] = shape.length === 3 ? shape : [(shape[0] + shape[2]) / 2 | 0, (shape[1] + shape[3]) / 2 | 0];
      const near = Array.from({ length: 81 }, (_, i) => [x + (i % 9 - 4) * 10, y + (Math.floor(i / 9) - 4) * 10] as const).filter(([a, b]) => roomShapeDistance(shape, a, b) < -4);
      expect(near.filter(([a, b]) => result.reached(a, b)).length / near.length, entry.id).toBeGreaterThan(0.25);
    }
  });
  it('is left by both ladders; the ways down now lead to the new tunnels', () => {
    const walked = walk(map, ...middle(plan.arrival)), exits = space.portals!;
    expect(exits.map(({ fromTileX, fromTileY, toSpace, toTileX, toTileY }) => [fromTileX, fromTileY, toSpace, toTileX, toTileY])).toEqual([[...plan.exit, 'space:island', 203, 402], [27, 8, 'space:island', 162, 397]]);
    for (const { fromTileX, fromTileY } of exits) expect(walked.reached(...middle([fromTileX, fromTileY]))).toBe(true);
  });
});

describe('a wall under a ridge', () => {
  const tent = { id: 'tent', shapes: [[40, 80, 120, 160]], height: 60, eaves: 30, wall: 'tent_canvas', floor: 'trodden_earth' } as const satisfies RoomPlanRoom;
  it('is highest in the middle and falls to both sides alike', () => {
    expect(roomWallHeight(tent, 80)).toBeCloseTo(60);
    expect(roomWallHeight(tent, 40)).toBeCloseTo(30);
    for (let x = 41; x <= 80; x += 1) { expect(roomWallHeight(tent, x)).toBeGreaterThan(roomWallHeight(tent, x - 1)); expect(roomWallHeight(tent, 160 - x)).toBeCloseTo(roomWallHeight(tent, x)); }
    expect(roomWallHeight({ shapes: tent.shapes, height: 60 }, 41)).toBe(60);
  });
  it('needs one rectangle, and eaves below the ridge', () => {
    const plan = (room: RoomPlanRoom): RoomPlan => ({ arrival: [5, 8], exit: [5, 9], rooms: [room], doors: [{ bounds: [72, 160, 88, 176], floor: 'trodden_earth' }] });
    const ridge = (room: RoomPlanRoom) => roomPlanProblems(plan(room), 16).filter(words => words.includes('ridge'));
    expect(ridge(tent)).toEqual([]);
    for (const wrong of [{ eaves: 70 }, { eaves: 8 }, { shapes: [[80, 120, 40]] as const }]) expect(ridge({ ...tent, ...wrong })).toHaveLength(1);
  });
});
describe('solid parts and posts', () => {
  const inside = (boxes: ReturnType<typeof roomPlanWallBoxes>, x: number, y: number) => boxes.some(([left, top, right, bottom]) => x >= left && x < right && y >= top && y < bottom);
  const room = { id: 'room', shapes: [[32, 80, 160, 208]] as const, solid: [[64, 128, 128, 144]] as const, height: 48, wall: 'stone', floor: 'slate' } as const;
  it('blocks a pillar in a room and leaves the floor round it open', () => {
    const boxes = roomPlanWallBoxes({ arrival: [3, 6], exit: [3, 6], rooms: [room], doors: [] });
    expect(inside(boxes, 96, 136)).toBe(true);
    for (const [x, y] of [[96, 120], [96, 150], [60, 136], [132, 136]] as const) expect(inside(boxes, x, y)).toBe(false);
  });
  it('closes floor beside and behind a thing only where feet would get caught', () => {
    // A thing 20 wide and 10 deep, and a wall to its left and behind it.
    const closed = (left: number, behind: number) => roomGapBoxes([[100, 100, 120, 110]], (x, y) => x < 100 - left || y < 100 - behind || (x >= 100 && x < 120 && y >= 100 && y < 110));
    expect(closed(11, 40)).toEqual([[89, 100, 100, 110]]);
    expect(closed(12, 40)).toEqual([]);
    expect(closed(40, 9)).toEqual([[100, 91, 120, 100]]);
    // Its height covers this floor, but the way stays open up to its back.
    expect(closed(40, 10)).toEqual([]);
  });
  it('leads a doorway through a solid part, between its posts', () => {
    const boxes = roomPlanWallBoxes({ arrival: [3, 6], exit: [3, 6], rooms: [room], doors: [{ bounds: [80, 128, 112, 144], floor: 'slate', posts: 'front' }] });
    expect(inside(boxes, 96, 136)).toBe(false); expect(inside(boxes, 82, 136)).toBe(true); expect(inside(boxes, 110, 136)).toBe(true);
  });
});

describe('looking over the things in a room', () => {
  const registry = bootstrapContentRegistry(), SMITHY = registry.spaces.get('space:willow_smith')!.spaceId, at = (x: number, y: number) => ({ x: x * 16 * FIXED_UNITS_PER_PIXEL, y: y * 16 * FIXED_UNITS_PER_PIXEL });
  it('goes over a counter, which still stops feet and arrows', () => {
    const behind = at(16.5, 22.875), before = at(16.5, 24.6);
    expect(sightLines(roomPlanCollisionForSpace(registry, SMITHY)!).blocked(behind, before)).toBe(true);
    expect(sightLines(roomSightCollision(registry, SMITHY)!).blocked(behind, before)).toBe(false);
  });
  it('ends at a tall shelf and at every wall', () => {
    const { plan } = roomPlanForSpace(registry, registry.spaces.get('space:willow_general_store')!.spaceId)!, shelf = plan.things!.find(({ object }) => object === 'object:furniture_store_shelf')!;
    const [x, y] = [shelf.at[0] / 16, shelf.at[1] / 16], map = roomSightCollision(registry, registry.spaces.get('space:willow_general_store')!.spaceId)!;
    expect(sightLines(map).blocked(at(x, y - 2), at(x, y + 1))).toBe(true);
    expect(roomSightCollision(registry, SMITHY)!.obstacles).toEqual(expect.arrayContaining([...roomPlanCollision(roomPlanForSpace(registry, SMITHY)!.plan, roomPlanForSpace(registry, SMITHY)!.sizeTiles).obstacles!]));
  });
  it('knows no height for a place without a plan', () => { expect(roomSightCollision(registry, 0)).toBeNull(); });
});
