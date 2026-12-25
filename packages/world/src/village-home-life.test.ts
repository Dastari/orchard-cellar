import { expect, it } from 'vitest';
import { bootstrapContentRegistry, hearthInteriorCollision, positionCollides, TILE_SIZE_FIXED } from '@orchard/sim';
import { roomPlanCollisionForSpace } from '@orchard/sim/room-plan-space';
import { listedHouses } from '@orchard/sim/listed-houses-fixture';
import { activitySites } from './resident-autonomy.js';
import { residentRoster } from './residents.js';

const registry = bootstrapContentRegistry(), before = residentRoster(listedHouses().registry);
/** Places on the middle of a tile that somebody can walk to who gets up from their bed, from tile to tile. */
function reached(spaceId: number, from: { readonly x: number; readonly y: number }): ReadonlySet<string> {
  const map = hearthInteriorCollision(registry, spaceId) ?? roomPlanCollisionForSpace(registry, spaceId)!, seen = new Set<string>(), queue = [from];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) for (const [a, b] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
    const next = { x: at.x + a * TILE_SIZE_FIXED, y: at.y + b * TILE_SIZE_FIXED }, key = `${next.x},${next.y}`, { x, y } = at;
    // The bed itself is solid: they get up on the side that is free.
    if (seen.has(key) || !(at === from ? [8] : [2, 4, 6, 8]).every(part => !positionCollides({ x: x + a * TILE_SIZE_FIXED * part / 8, y: y + b * TILE_SIZE_FIXED * part / 8 }, map))) continue;
    seen.add(key); queue.push(next);
  }
  return seen;
}

it('leaves everybody of the village at least what they could do in their old house, at a place they can walk to', () => {
  for (const plan of residentRoster(registry)) {
    const old = before.find(({ id }) => id === plan.id)!.sites!, bed = plan.sites!.sleep![0]!, free = reached(bed.spaceId, bed);
    for (const [activity, places] of Object.entries(old)) {
      // Sleeping, care and shelter are at the bed, which is there for everybody.
      if (places.length <= 1) continue;
      const now = plan.sites![activity as keyof typeof old]!;
      expect(now.some(({ x, y }) => free.has(`${x},${y}`)), `${plan.role ?? plan.id} ${activity}`).toBe(true);
    }
  }
});

it('knows by its name what a piece of furniture is good for', () => {
  const bed = { spaceId: 1, x: 0, y: 0 }, uses = (kind: string) => { const { rest, read, wash } = activitySites([{ id: kind, kind, tileX: 8, tileY: 8 }], bed); return [rest.length > 0, read.length > 0, wash[0] !== bed]; };
  for (const kind of ['furniture_farm_chair_up', 'furniture_old_house_armchair_left', 'furniture_old_house_settle', 'furniture_inn_stool']) expect(uses(kind), kind).toEqual([true, false, false]);
  for (const kind of ['furniture_old_house_bookcase_narrow', 'furniture_old_house_writing_desk', 'furniture_old_house_letter_table']) expect(uses(kind), kind).toEqual([false, true, false]);
  for (const kind of ['furniture_old_house_wash_stand', 'furniture_old_house_bathtub']) expect(uses(kind), kind).toEqual([false, false, true]);
  // One works at these and does not sit down on them.
  for (const kind of ['furniture_joiner_bench', 'furniture_yard_potting_bench']) expect(uses(kind), kind).toEqual([false, false, false]);
});
