import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, bootstrapContentRows } from './content/bootstrap-registry.js';
import { buildContentRegistry, type ContentRegistry } from './content/registry.js';
import { runtimeSpacePortalPlans } from './content/runtime.js';
import { parseSpaceContentDefinition } from './content/world-definition.js';
import { hearthInteriorCollision, hearthInteriorForSpace, hearthInteriorRescueTile, runtimeHearthInteriorForSpace } from './hearth-interiors.js';
import { villageHousing } from './living/harbour.js';
import { roomPlanHomes } from './living/room-homes.js';
import { PLAYER_HITBOX_FOOT_OFFSET, positionCollides } from './movement.js';
import { roomHasClock } from './room-clock.js';
import type { RoomPlan } from './room-plan.js';
import { roomPlanCollisionForSpace, roomPlanForSpace, roomPlanRescueTile } from './room-plan-space.js';
import { TILE_SIZE_FIXED, type CollisionMap } from './state.js';

const registry = bootstrapContentRegistry(), HOUSES = roomPlanHomes(registry).filter(({ kind }) => kind !== 'room');
const centre = (tileX: number, tileY: number) => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED });
const beside = [[0, 1], [1, 0], [-1, 0], [0, -1]] as const;
/** Every tile on whose middle the feet of somebody can stand who came in by the door, in steps of two pixels: feet are six pixels below a position. */
function reached(map: CollisionMap, from: { readonly tileX: number; readonly tileY: number }): (tileX: number, tileY: number) => boolean {
  const step = TILE_SIZE_FIXED / 8, side = map.width * 8, start = (from.tileY * 8 + 7) * side + from.tileX * 8 + 4, seen = new Set([start]), queue = [start];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) for (const next of [at - 1, at + 1, at - side, at + side]) {
    if (seen.has(next) || positionCollides({ x: next % side * step, y: Math.floor(next / side) * step }, map)) continue;
    seen.add(next); queue.push(next);
  }
  return (tileX, tileY) => seen.has((tileY * 8 + 7) * side + tileX * 8 + 4);
}

describe('houses of the village drawn from a floor plan', () => {
  it('has all twenty-two', () => {
    expect(HOUSES.map(({ kind }) => kind).sort()).toEqual(['bakery', 'barn', 'barn', 'carpenter', 'farmhouse', 'furnisher', 'garden-cottage', 'general-store', 'general-store', 'greenhouse', 'guild', 'inn', 'orchard-cottage', 'river-cottage', 'river-house', 'river-house', 'river-hut', 'rope-walk', 'school', 'smith', 'square-house', 'tide-house']);
  });

  it.each(HOUSES)('$kind leads from the door to the counter, to every bed, cupboard and seat, and to a table', (house) => {
    const map = hearthInteriorCollision(house.spaceId), free = reached(map, house.arrival);
    for (const { tileX, tileY } of [house.exit, house.approach, house.service]) expect(free(tileX, tileY), `${tileX},${tileY}`).toBe(true);
    expect((house.approach.tileX - house.service.tileX) ** 2 + (house.approach.tileY - house.service.tileY) ** 2).toBeLessThanOrEqual(9);
    // A counter right behind the door is reached in one straight line. In the bakery, the school and the newer houses it stands beside the way.
    if (house.kind !== 'bakery' && house.kind !== 'school') for (let y = house.approach.tileY; y <= 27; y++) expect(free(16, y), `16,${y}`).toBe(true);
    for (const { id, kind, tileX, tileY } of house.furniture) {
      if (kind.endsWith('_bed')) expect(free(tileX, tileY + 1), id).toBe(true);
      else if (/_(cupboard|wardrobe|chair|chair_up|bench|stool)$/.test(kind)) expect(beside.some(([x, y]) => free(tileX + x, tileY + y)) || free(tileX, tileY), id).toBe(true);
    }
    // People of the village eat standing on the tile next to a table; one that is full of chairs is for guests, as is the only one of the Tide House.
    const tables = house.furniture.filter(({ kind }) => kind.endsWith('_dining_table'));
    expect(tables.length === 0 || house.kind === 'tide-house' || tables.some(({ tileX, tileY }) => beside.some(([x, y]) => free(tileX + x, tileY + y))), 'a table to eat at').toBe(true);
  });

  it.each(HOUSES)('$kind gives everyone of its household a bed and a cupboard they can stand at', (house) => {
    const map = hearthInteriorCollision(house.spaceId), free = reached(map, house.arrival);
    for (const { actor, interior, bed, storage } of villageHousing(registry).assignments) {
      if (interior.spaceId !== house.spaceId) continue;
      expect(free(bed.tileX, bed.tileY + 1), actor.id).toBe(true);
      expect(beside.some(([x, y]) => free(storage.tileX + x, storage.tileY + y)), actor.id).toBe(true);
    }
  });

  it.each(HOUSES)('$kind leaves free the places where its people stand at work', (house) => {
    const free = reached(hearthInteriorCollision(house.spaceId), house.arrival);
    for (const { id, home, retired } of registry.npcs.values()) if (retired !== true && home?.spaceId === house.spaceId) expect(free(home.tileX, home.tileY), id).toBe(true);
  });

  it.each(HOUSES)('$kind lets people walk from tile to tile into every one of its rooms', ({ spaceId, arrival }) => {
    const map = hearthInteriorCollision(spaceId), clear = (x: number, y: number) => !positionCollides({ x: Math.round((x + .5) * TILE_SIZE_FIXED), y: Math.round((y + .5) * TILE_SIZE_FIXED) }, map);
    const seen = new Set([`${arrival.tileX},${arrival.tileY}`]), queue = [[arrival.tileX, arrival.tileY] as const];
    for (let at = queue.pop(); at !== undefined; at = queue.pop()) for (const [a, b] of beside) {
      const [x, y] = at, next = `${x + a},${y + b}`;
      if (seen.has(next) || ![1, 2, 3, 4, 5, 6, 7, 8].every(part => clear(x + a * part / 8, y + b * part / 8))) continue;
      seen.add(next); queue.push([x + a, y + b]);
    }
    for (const { id, shapes } of roomPlanForSpace(registry, spaceId)!.plan.rooms) {
      const inside = [...seen].map(tile => tile.split(',').map(Number) as [number, number]).filter(([x, y]) => shapes.some(shape => shape.length === 4 && x * 16 >= shape[0] && x * 16 + 16 <= shape[2] && y * 16 >= shape[1] && y * 16 + 16 <= shape[3]));
      expect(inside.length, id).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(HOUSES)('$kind only holds things that have a recipe', ({ spaceId }) => {
    const recipes = new Set([...registry.recipes.values()].filter(({ retired }) => retired !== true).map(({ output }) => output.item));
    const missing = roomPlanForSpace(registry, spaceId)!.plan.things!.map(({ object }) => object)
      .filter((object) => { const item = registry.objects.get(object)?.components.placement?.item; return item === undefined || !recipes.has(item); });
    expect(missing).toEqual([]);
  });

  it.each(HOUSES)('$kind keeps its door to the village on the last row of its floor', ({ spaceId, arrival, exit }) => {
    const portals = runtimeSpacePortalPlans(registry), into = portals.filter(({ toSpaceId }) => toSpaceId === spaceId), out = portals.filter(({ fromSpaceId }) => fromSpaceId === spaceId);
    expect([into.length, out.length]).toEqual([1, 1]);
    expect([into[0]!.toTileX, into[0]!.toTileY, out[0]!.fromTileX, out[0]!.fromTileY]).toEqual([arrival.tileX, arrival.tileY, exit.tileX, exit.tileY]);
    expect([out[0]!.toTileX, out[0]!.toTileY]).toEqual([into[0]!.fromTileX, into[0]!.fromTileY + 1]);
    const { blocked, width } = roomPlanCollisionForSpace(registry, spaceId)!;
    expect([blocked[exit.tileY * width + exit.tileX], blocked[(exit.tileY + 1) * width + exit.tileX]]).toEqual([0, 1]);
  });

  it.each(HOUSES)('$kind is one house for services, and no old list of tiles for what draws or blocks', ({ spaceId }) => {
    expect(runtimeHearthInteriorForSpace(registry, spaceId)?.kind).toBeDefined();
    expect(hearthInteriorForSpace(registry, spaceId)).toBeNull();
    expect(hearthInteriorCollision(registry, spaceId)).toBe(roomPlanCollisionForSpace(registry, spaceId));
  });

  it('puts somebody saved where a wall now stands on the doormat, and leaves everyone else where they are', () => {
    const at = (tileX: number, tileY: number) => { const { x, y } = centre(tileX, tileY); return { spaceId: 65_520, x, y: y + PLAYER_HITBOX_FOOT_OFFSET }; };
    expect(hearthInteriorRescueTile(registry, at(13, 17))).toBeNull();
    expect(roomPlanRescueTile(registry, at(13, 17))).toEqual({ tileX: 16, tileY: 26 });
    expect(roomPlanRescueTile(registry, at(16, 26))).toBeNull();
  });

  it('hears the clock of the taproom at its tables, and not in the kitchen', () => {
    const inn = { spaceId: 65_520, generator: 'room_plan' } as const;
    expect(roomHasClock(registry, inn, { tileX: 16, tileY: 24 }, [])).toBe(true);
    expect(roomHasClock(registry, inn, { tileX: 18, tileY: 14 }, [])).toBe(false);
  });
});

describe('the house a floor plan says it is', () => {
  const row = bootstrapContentRows().find(({ id }) => id === 'space:willow_inn')!, space = JSON.parse(String(row.json));
  const errors = (house: unknown) => buildContentRegistry(bootstrapContentRows().map((entry) => entry.id === row.id ? { ...entry, json: { ...space, roomPlan: { ...space.roomPlan, house } } } : entry)).report.errors;
  it('needs a kind the village knows', () => {
    expect(() => parseSpaceContentDefinition({ ...space, roomPlan: { ...space.roomPlan, house: { ...space.roomPlan.house, kind: 'palace' } } })).toThrow();
  });
  it('needs a place to serve and a place to be served that are floor', () => {
    expect(errors(space.roomPlan.house)).toEqual([]);
    expect(errors({ ...space.roomPlan.house, service: [13, 17] })).not.toEqual([]);
    expect(errors({ ...space.roomPlan.house, approach: [1, 1] })).not.toEqual([]);
  });
  it('is no house without saying so', () => {
    const plan: { -readonly [Key in keyof RoomPlan]: RoomPlan[Key] } = { ...registry.spaces.get('space:willow_inn')!.roomPlan! };
    delete plan.house;
    const silent: ContentRegistry = { ...registry, spaces: new Map([...registry.spaces, ['space:willow_inn', { ...registry.spaces.get('space:willow_inn')!, roomPlan: plan }]]) };
    expect(runtimeHearthInteriorForSpace(silent, 65_520)).toBeNull();
    expect(roomPlanHomes(silent).find(({ spaceId }) => spaceId === 65_520)?.kind).toBe('room');
  });
});
