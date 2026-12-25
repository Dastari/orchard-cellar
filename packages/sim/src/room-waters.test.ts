import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './index.js';
import { positionCollides } from './movement.js';
import { placedObjectObstacles, sluiceOfWheel, turnedWheels, type PlacedObjectRow } from './object-bounds.js';
import { roomPlanCollisionForSpace, roomPlanForSpace } from './room-plan-space.js';
import { roomPlanCollision, roomPlanProblems, roomSluiceBoxes, roomWaterBoxes, type RoomPlan } from './room-plan.js';
import { lookAround, sightAlong, sightGround } from './sight-field.js';
import { FIXED_UNITS_PER_PIXEL as U, type CollisionMap } from './state.js';

const registry = bootstrapContentRegistry();
const room = { id: 'hall', shapes: [[32, 64, 320, 224]], height: 48, wall: 'drain_quay', floor: 'drain_quay_flags' } as const;
/** A hall with a brook from wall to wall and one plank over it. */
const plan: RoomPlan = { arrival: [4, 6], exit: [4, 6], rooms: [room], doors: [], waters: [{ look: 'brook', bounds: [32, 128, 320, 160] }], bridges: [[152, 120, 176, 168]],
  sluices: [{ wheel: '7', dries: [[48, 176, 80, 200]], floods: [[96, 176, 128, 200]], grates: [[240, 64, 244, 128]] }] };
const at = (x: number, y: number) => ({ x: x * U, y: y * U });

describe('water in planned rooms', () => {
  it('stops the feet but not the eye, and lets one over the planks', () => {
    const map = roomPlanCollision(plan, 24);
    // Feet reach up to twelve pixels above the point of somebody.
    expect(positionCollides(at(80, 152), map)).toBe(true); expect(positionCollides(at(80, 110), map)).toBe(false);
    for (let y = 100; y < 200; y += 4) expect(positionCollides(at(164, y), map), `${y}`).toBe(false);
    expect(sightAlong(lookAround(sightGround(map), [], 80, 100), Math.PI / 2)).toBeGreaterThan(110);
    expect(roomWaterBoxes(plan).every(([left, , right]) => right <= 152 || left >= 176)).toBe(true);
  });
  it('says what is wrong with a plan', () => {
    expect(roomPlanProblems(plan, 24)).toEqual([]);
    expect(roomPlanProblems({ ...plan, waters: [{ look: 'pool', bounds: [330, 64, 350, 90] }] }, 24)).not.toEqual([]);
    expect(roomPlanProblems({ ...plan, sluices: [plan.sluices![0]!, plan.sluices![0]!] }, 24).join()).toContain('named twice');
  });
  it('turns the ways of a wheel round', () => {
    const [sluice] = plan.sluices!;
    expect(roomSluiceBoxes(sluice!, false)).toEqual([[48, 176, 80, 200], [240, 64, 244, 128]]);
    expect(roomSluiceBoxes(sluice!, true)).toEqual([[96, 176, 128, 200]]);
  });
});

describe('the ways of the old drains', () => {
  const space = registry.spaces.get('space:old_drains_ways')!, { plan: ways, sizeTiles, sight } = roomPlanForSpace(registry, space.spaceId)!, map = roomPlanCollisionForSpace(registry, space.spaceId)!;
  const wheels = space.landmarks!.flatMap(({ decorations }) => decorations as readonly { readonly tileX: number; readonly tileY: number; readonly placeable: { readonly runtimeId: string; readonly object: string } }[]);
  const rows = (turned: ReadonlySet<string>): readonly PlacedObjectRow[] => wheels.map(({ tileX, tileY, placeable: { runtimeId, object } }) =>
    ({ id: BigInt(runtimeId), kind: object.slice('object:'.length), definitionId: object, tileX, tileY, open: turned.has(runtimeId), stateJson: JSON.stringify({ open: turned.has(runtimeId) }) }));
  const STEP = 4, size = sizeTiles * 16 / STEP, CELL = 64 * U;
  /** Every place where somebody can stand, four pixels apart. */
  const free = (turned: ReadonlySet<string>): Uint8Array => {
    const near = new Map<number, NonNullable<CollisionMap['obstacles']>[number][]>();
    for (const obstacle of [...map.obstacles ?? [], ...placedObjectObstacles(registry, rows(turned)).flat()])
      for (let y = Math.floor(obstacle.top / CELL) - 1; y <= Math.floor(obstacle.bottom / CELL) + 1; y++) for (let x = Math.floor(obstacle.left / CELL) - 1; x <= Math.floor(obstacle.right / CELL) + 1; x++) {
        const list = near.get(y * 64 + x); if (list === undefined) near.set(y * 64 + x, [obstacle]); else list.push(obstacle);
      }
    const open = new Uint8Array(size * size);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) if (map.blocked[Math.floor(j / 4) * sizeTiles + Math.floor(i / 4)] === 0)
      open[j * size + i] = positionCollides(at(i * STEP, j * STEP), { ...map, obstacles: near.get(Math.floor(j * STEP / 64) * 64 + Math.floor(i * STEP / 64)) ?? [] }) ? 0 : 1;
    return open;
  };
  const spot = (tileX: number, tileY: number, down = 8) => Math.round((tileY * 16 + down) / STEP) * size + (tileX * 16 + 8) / STEP;
  const reach = (open: Uint8Array, from: number): Int32Array => {
    const far = new Int32Array(open.length).fill(-1), queue = [from]; far[from] = 0;
    for (const place of queue) for (const next of [place + 1, place - 1, place + size, place - size]) if (open[next] === 1 && far[next]! < 0) { far[next] = far[place]! + 1; queue.push(next); }
    return far;
  };
  const portals = space.portals!, exits = portals.filter(({ fromSpace }) => fromSpace === space.id), entrances = portals.filter(({ toSpace }) => toSpace === space.id);

  it('has a valid plan that is seen by eye alone and drawn on no map', () => {
    expect(roomPlanProblems(ways, sizeTiles)).toEqual([]);
    expect([sight, ways.unmapped]).toEqual(['full', true]);
    expect(wheels.map(({ placeable }) => placeable.runtimeId).sort()).toEqual(ways.sluices!.map(({ wheel }) => wheel).sort());
    for (const row of rows(new Set())) expect(sluiceOfWheel(registry, row)).toBeDefined();
    expect([...turnedWheels(registry, rows(new Set(['3300000002'])))]).toEqual(['3300000002']);
  });
  it('has a way down and a way up at the same place, for each of the four', () => {
    expect([entrances.length, exits.length]).toEqual([4, 4]);
    for (const down of entrances) {
      const up = exits.find(({ fromTileX, fromTileY }) => fromTileX === down.toTileX && fromTileY === down.toTileY - 1);
      expect(up, down.portalKind).toMatchObject({ toTileX: down.fromTileX, toTileY: down.fromTileY + 1 });
    }
    // Whoever is still in the old tunnel finds both its ladders where they were.
    const old = registry.spaces.get('space:old_drains')!;
    expect(old.portals!.map(({ fromSpace, toSpace }) => [fromSpace, toSpace])).toEqual([[old.id, 'space:island'], [old.id, 'space:island']]);
  });
  it('leaves nobody shut in, however the wheels stand', () => {
    for (let state = 0; state < 8; state++) {
      const turned = new Set(ways.sluices!.map(({ wheel }) => wheel).filter((_, index) => (state >> index & 1) === 1)), open = free(turned), far = reach(open, spot(entrances[0]!.toTileX, entrances[0]!.toTileY));
      let lost = 0, all = 0;
      for (let place = 0; place < open.length; place++) if (open[place] === 1) { all++; if (far[place]! < 0) lost++; }
      expect(all, `${state}`).toBeGreaterThan(40_000);
      // Behind some things there is a corner in which one could stand, but which nobody can get into.
      expect(lost / all, `wheels ${state}: ${lost} of ${all}`).toBeLessThan(.002);
      for (const { toTileX, toTileY } of entrances) expect(far[spot(toTileX, toTileY)], `${toTileX},${toTileY}`).toBeGreaterThanOrEqual(0);
      for (const { fromTileX, fromTileY } of exits) expect([12, 15].some(down => far[spot(fromTileX, fromTileY, down)]! >= 0), `${fromTileX},${fromTileY}`).toBe(true);
      for (const { tileX, tileY } of wheels) expect([1, 2].some(below => far[spot(tileX, tileY + below)]! >= 0), `wheel ${tileX},${tileY}`).toBe(true);
    }
  }, 60_000);
  it('is walked through from one way out to the next in a few minutes, not in one', () => {
    const open = free(new Set()), far = entrances.map(({ toTileX, toTileY }) => reach(open, spot(toTileX, toTileY)));
    const tiles = far.flatMap((from, a) => entrances.slice(a + 1).map(({ toTileX, toTileY }) => from[spot(toTileX, toTileY)]! * STEP / 16));
    expect(Math.min(...tiles)).toBeGreaterThan(90); expect(Math.max(...tiles)).toBeGreaterThan(300);
  }, 30_000);
});
