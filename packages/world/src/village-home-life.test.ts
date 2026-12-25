import { expect, it } from 'vitest';
import { bootstrapContentRegistry, hearthInteriorCollision, positionCollides, TILE_SIZE_FIXED } from '@orchard/sim';
import { listedHouses } from '@orchard/sim/listed-houses-fixture';
import { activitySites } from './resident-autonomy.js';
import { residentRoster } from './residents.js';

const registry = bootstrapContentRegistry(), before = residentRoster(listedHouses().registry);
/** Tiles on whose middle somebody can stand who gets up from their bed, walking from tile to tile. */
function reached(spaceId: number, from: { readonly tileX: number; readonly tileY: number }): ReadonlySet<string> {
  const map = hearthInteriorCollision(registry, spaceId)!, clear = (x: number, y: number) => !positionCollides({ x: Math.round((x + .5) * TILE_SIZE_FIXED), y: Math.round((y + .5) * TILE_SIZE_FIXED) }, map);
  const seen = new Set([`${from.tileX},${from.tileY}`]), queue = [[from.tileX, from.tileY] as const];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) for (const [a, b] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
    const next = [at[0] + a, at[1] + b] as const;
    if (seen.has(next.join()) || ![2, 4, 6, 8].every(part => clear(at[0] + a * part / 8, at[1] + b * part / 8))) continue;
    seen.add(next.join()); queue.push(next);
  }
  return seen;
}

it('leaves everybody of the village at least what they could do in their old house, at a place they can walk to', () => {
  for (const plan of residentRoster(registry)) {
    const old = before.find(({ id }) => id === plan.id)!.sites!, bed = plan.sites!.sleep![0]!, free = reached(bed.spaceId, bed);
    for (const [activity, places] of Object.entries(old)) {
      if (places.length === 0) continue;
      const now = plan.sites![activity as keyof typeof old]!;
      expect(now.some(({ tileX, tileY }) => free.has(`${tileX},${tileY}`)), `${plan.role ?? plan.id} ${activity}`).toBe(true);
    }
  }
});

it('knows by its name what a piece of furniture is good for', () => {
  const bed = { spaceId: 1, tileX: 1, tileY: 1 }, uses = (kind: string) => { const { rest, read, wash } = activitySites([{ id: kind, kind, tileX: 8, tileY: 8 }], bed); return [rest.length > 0, read.length > 0, wash.some(({ tileX }) => tileX > 6)]; };
  for (const kind of ['furniture_farm_chair_up', 'furniture_old_house_armchair_left', 'furniture_old_house_settle', 'furniture_inn_stool']) expect(uses(kind), kind).toEqual([true, false, false]);
  for (const kind of ['furniture_old_house_bookcase_narrow', 'furniture_old_house_writing_desk', 'furniture_old_house_letter_table']) expect(uses(kind), kind).toEqual([false, true, false]);
  for (const kind of ['furniture_old_house_wash_stand', 'furniture_old_house_bathtub']) expect(uses(kind), kind).toEqual([false, false, true]);
  // One works at these and does not sit down on them.
  for (const kind of ['furniture_joiner_bench', 'furniture_yard_potting_bench']) expect(uses(kind), kind).toEqual([false, false, false]);
});
