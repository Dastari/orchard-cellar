import { isProtectedPlace, TILE_SIZE_FIXED as T } from '@orchard/sim';
import type { Point } from '@orchard/sim/pixel-magic';
import { planPlaceableLightEffect } from './content/object-runtime.js';
import type { SpellMoment } from './spell-kinds.js';
import { chunkAt } from './world-rules.js';

/** Fires that spells light, feed and put out. */
type Placed = NonNullable<ReturnType<SpellMoment['ctx']['db']['world_placeable']['id']['find']>>;
/** Those that stand in the open: rain puts them out. */
const OPEN_FIRES = new Set(['campfire', 'cooking_fire', 'camp_cooking_fire', 'standing_torch']);
/** A fire takes the gift of a spell once in this time, so wood and coal keep their worth. */
export const FED_TICKS = 6_000n;

function light({ ctx, s }: SpellMoment, row: Placed, lit: boolean): Placed {
  const next = { ...row, ...planPlaceableLightEffect(s.contentRegistry(ctx), row, lit) };
  ctx.db.world_placeable.id.update(next);
  const landmark = ctx.db.world_campfire_state.id.find(row.id);
  if (landmark && s.isAuthoredLandmarkPlaceable(ctx, row.id)) ctx.db.world_campfire_state.id.update({ ...landmark, lit, manualOverride: true });
  return next;
}
/** Lights it and adds the fuel to what burns there. */
export function kindleFire(moment: SpellMoment, row: Placed, fuelTicks: number): void {
  const { ctx, s } = moment;
  // First what happened until now, with the fuel there was.
  const settled = s.settleProcessorPlaceable(ctx, row), burning = ctx.db.station_fire.placeableId.find(row.id);
  if (burning) ctx.db.station_fire.placeableId.update({
    ...burning, burningKind: burning.burningKind ?? 'plank',
    burnTicksLeft: burning.burnTicksLeft + Math.floor(fuelTicks * burning.fuelPermille / 1_000),
  });
  // A furnace shows its fire while it works; everything else is lit or not.
  const lit = settled.lit || settled.kind === 'furnace' ? settled : light(moment, settled, true);
  if (burning) s.settleProcessorPlaceable(ctx, lit);
}
export const feedsFire = ({ ctx }: SpellMoment, row: Placed): boolean => ctx.db.station_fire.placeableId.find(row.id) !== null;

/** The placed fires of a square that the caster may light or put out. */
function* firesNear({ ctx, s, cast, player }: SpellMoment, aim: Point, radiusTiles: number, lit: boolean): Iterable<Placed> {
  const registry = s.contentRegistry(ctx), reach = radiusTiles * T + T / 2;
  for (let chunkX = chunkAt(aim.x - reach); chunkX <= chunkAt(aim.x + reach); chunkX += 1) for (let chunkY = chunkAt(aim.y - reach); chunkY <= chunkAt(aim.y + reach); chunkY += 1) {
    for (const row of [...ctx.db.world_placeable.by_chunk.filter([cast.spaceId, chunkX, chunkY])]) {
      if (row.lit === lit && !row.carriedBy && OPEN_FIRES.has(row.kind)
        && Math.abs(row.tileX * T + T / 2 - aim.x) <= reach && Math.abs(row.tileY * T + T / 2 - aim.y) <= reach
        && !isProtectedPlace(registry, cast.spaceId, row.tileX, row.tileY) && s.mutableFarmTileAuthorized(ctx, player, row.tileX, row.tileY)) yield row;
    }
  }
}
/** Puts out the open fires round a point; with `apply` false it only says whether there is one. */
export function douseFires(moment: SpellMoment, aim: Point, radiusTiles: number, apply: boolean): number {
  let doused = 0;
  for (const row of firesNear(moment, aim, radiusTiles, true)) {
    doused += 1;
    if (!apply) break;
    const out = light(moment, moment.s.settleProcessorPlaceable(moment.ctx, row), false);
    if (feedsFire(moment, out)) moment.s.settleProcessorPlaceable(moment.ctx, out);
  }
  return doused;
}
/** Lights the open fires round a point, without giving them fuel. */
export function lightFires(moment: SpellMoment, aim: Point, radiusTiles: number): void {
  for (const row of firesNear(moment, aim, radiusTiles, false)) kindleFire(moment, row, 0);
}
