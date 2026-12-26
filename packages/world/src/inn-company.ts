import { FIXED_UNITS_PER_PIXEL as pixel, positionCollides, TILE_SIZE_FIXED as tile, type ContentRegistry } from '@orchard/sim';
import { seatSide } from '@orchard/sim/living/room-homes';
import { roomHolds } from '@orchard/sim/room-plan';
import { roomPlanCollisionForSpace, roomPlanForSpace } from '@orchard/sim/room-plan-space';
import { advance, site, type Site } from './resident-route.js';

export type Place = Site & { via?: Site; seated: boolean; facing: string; near: string[] };
export const placeKey = (p: Site) => [p.spaceId, p.x, p.y].join('/');

// Freight duties change the NPC registry, but share the same floor and furniture.
const layouts = new WeakMap<ContentRegistry['spaces'], {
  spaceId: number; objects: ContentRegistry['objects']; room: ReturnType<typeof buildTaproom>;
}>();
export function taproom(registry: ContentRegistry, spaceId: number) {
  const known = layouts.get(registry.spaces);
  if (known?.spaceId === spaceId && known.objects === registry.objects) return known.room;
  const room = buildTaproom(registry, spaceId);
  layouts.set(registry.spaces, { spaceId, objects: registry.objects, room });
  return room;
}

function buildTaproom(registry: ContentRegistry, spaceId: number) {
  const plan = roomPlanForSpace(registry, spaceId)?.plan;
  const room = plan?.rooms.find(r => r.id === 'taproom');
  const map = roomPlanCollisionForSpace(registry, spaceId);
  if (!room || !map || !plan?.house) return;
  const places: Place[] = [], standing: Place[] = [];
  const byGoal = new Map<string, Place>();
  // Flood the public room from the entrance. A clear tile can be fenced in
  // by chairs, so check the whole step between centres just as a walker does.
  const queue = [plan.arrival];
  const reachable = new Set([plan.arrival[1] * map.width + plan.arrival[0]]);
  const directions = [[0, -1], [-1, 0], [1, 0], [0, 1]] as const;
  for (const [x, y] of queue) {
    const from = site(spaceId, x, y);
    for (const [dx, dy] of directions) {
      const i = x + dx, j = y + dy, key = j * map.width + i;
      if (reachable.has(key) || !roomHolds(room, 16 * i + 8, 16 * j + 8)) continue;
      const to = site(spaceId, i, j);
      if (positionCollides(to, map) || !advance(map, from, to, tile / pixel)) continue;
      reachable.add(key);
      queue.push([i, j]);
    }
  }
  const clear = (x: number, y: number, seated = false) => {
    const p = site(spaceId, x, y);
    // The front door, the aisle to the kitchen, the cross passage to
    // the bedrooms, and both sides of the counter stay open.
    return x !== plan.arrival[0] && (seated || y !== 23) &&
      ![plan.house!.service, plan.house!.approach].some(([a, b]) => a === x && b === y) &&
      reachable.has(y * map.width + x) && !byGoal.has(placeKey(p));
  };
  function add(position: Site, facing: string, seated: boolean, via?: Site) {
    const point: Place = { ...position, ...(via && { via }), seated, facing, near: [] };
    (seated ? places : standing).push(point);
    byGoal.set(placeKey(point), point);
  }
  for (const { object, at: [x, foot] } of plan.things ?? []) {
    const facing = seatSide(object.slice('object:'.length));
    if (!facing || !roomHolds(room, x, foot - 1)) continue;
    // Check the last few pixels of a long reach beyond the tile centre.
    const options = [];
    for (let i = Math.floor(x / 16) - 2; i <= Math.floor(x / 16) + 2; i++)
      for (let j = Math.floor(foot / 16) - 2; j <= Math.floor(foot / 16) + 2; j++) {
        if (!clear(i, j, true)) continue;
        const dx = x - (16 * i + 8), dy = foot - 4 - (16 * j + 8);
        options.push({ point: site(spaceId, i, j), distance: Math.hypot(dx, dy), dy });
      }
    for (const { point, distance, dy } of options.sort((a, b) => a.distance - b.distance)) {
      const reach = distance <= 36 ? 0 : Math.sign(dy) * 4;
      if (Math.hypot(x - point.x / pixel, dy - reach) > 36) continue;
      const at = { ...point, y: point.y + reach * pixel };
      if (!advance(map, point, at, 4)) continue;
      add(at, facing, true, reach ? point : undefined);
      break;
    }
  }
  // Small groups by the hearth, on the guest side of the bar and by the cask table.
  for (const [x, y, facing] of [
    [19, 21, 'right'], [20, 20, 'left'], [18, 20, 'right'],
    [14, 24, 'right'], [15, 25, 'left'],
    [22, 21, 'right'], [24, 20, 'left'], [23, 19, 'down'],
    [9, 24, 'right'], [11, 24, 'left'],
    [23, 25, 'up'], [24, 24, 'left'],
    [14, 26, 'up'], [13, 25, 'right'],
    [17, 25, 'right'], [17, 24, 'down'],
    [24, 22, 'left'], [20, 22, 'up'], [15, 21, 'right'],
    [12, 24, 'left'], [9, 22, 'right'], [11, 22, 'left'],
  ] as const) if (clear(x, y)) add(site(spaceId, x, y), facing, false);
  for (const a of byGoal.values()) {
    const distance = (b: Site) => Math.hypot(b.x - a.x, b.y - a.y);
    a.near = [...byGoal.values()].filter(b => b !== a && distance(b) <= 3.25 * tile)
      .sort((b, c) => distance(b) - distance(c)).map(placeKey);
  }
  return { places, standing, byGoal };
}
