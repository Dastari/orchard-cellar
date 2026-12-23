import {
  FIXED_UNITS_PER_PIXEL as U, RESIDENCE_ENTRY_TILE, TILE_SIZE_FIXED as T, blinkTarget, runtimeResourceObstacle, survivalResourceObstacle, tileAnchor, travelLanding,
  type CollisionObstacle, type Vec2Fixed,
} from '@orchard/sim';
import { chunkAt } from './world-rules.js';
import type { SpellBehaviour, SpellMoment } from './spell-kinds.js';
import { depart, refuseJourney, say } from './travel.js';

/**
 * The spells of the road Ways: they move their caster. The common path (`overworld-magic.ts`) has seen to the staff, the
 * Mana and the wait. Rules: wiki `Roadmap/Spellbook`, chapter Travel.
 */
/** Before the price is paid the common path drops a refused cast without a word, but whoever has waited is owed one. */
function told(moment: SpellMoment, refusal: string | null): string | null {
  if (refusal !== null && moment.tick > moment.cast.start) say(moment.ctx, moment.cast.owner, `${refusal}. Nothing was paid`, moment.tick);
  return refusal;
}

/** Trees, stumps and rocks near somebody, as the boxes that the collision map has for them. */
function wildObstacles({ ctx, s, player }: SpellMoment, reach: number): CollisionObstacle[] {
  const registry = s.contentRegistry(ctx), boxes: CollisionObstacle[] = [], from = { x: chunkAt(player.x - reach), y: chunkAt(player.y - reach) }, to = { x: chunkAt(player.x + reach), y: chunkAt(player.y + reach) };
  for (let x = from.x; x <= to.x; x += 1) for (let y = from.y; y <= to.y; y += 1) {
    for (const row of ctx.db.world_resource.by_chunk.filter([player.spaceId, x, y])) boxes.push(runtimeResourceObstacle(registry, row, row.tileX, row.tileY) ?? survivalResourceObstacle(row.kind, row.tileX, row.tileY, registry));
  }
  return boxes;
}
/** The row's range reaches a little further than the steps it stands for, because the middle of a tile is not where one stands. */
const blinkTiles = (moment: SpellMoment): number => Math.floor(moment.numbers.range / 16);
/** Checked and gone in one tick: the way is looked for once. */
const ENDS = new WeakMap<object, { readonly of: string; readonly end: Vec2Fixed | null }>();
function blinkEnd(moment: SpellMoment): Vec2Fixed | null {
  const { cast, player, tick } = moment, of = [tick, player.spaceId, player.x, player.y, cast.aimX, cast.aimY, blinkTiles(moment)].join(), known = ENDS.get(player); if (known?.of === of) return known.end;
  const end = findBlinkEnd(moment); ENDS.set(player, { of, end }); return end;
}
function findBlinkEnd(moment: SpellMoment): Vec2Fixed | null {
  const { ctx, s, cast, player } = moment, tiles = blinkTiles(moment), aim = tileAnchor(Math.floor(cast.aimX / T), Math.floor(cast.aimY / T));
  return blinkTarget(player, aim, s.collisionForSpace(ctx, player.spaceId), tiles, wildObstacles(moment, (tiles + 2) * 16 * U));
}
/** A few steps in no time. It is no journey: it works in a fight and in a delve, and does not count as one. */
export const blink: SpellBehaviour = {
  refuse: moment => told(moment, moment.ctx.db.rail_rider.identity.find(moment.cast.owner) !== null ? 'Get off the cart first' : blinkEnd(moment) === null ? 'There is no way through' : null),
  release(moment) {
    const { ctx, s, player, tick, practise } = moment, end = blinkEnd(moment);
    if (end !== null) { depart(ctx, s, player, 'blink', { spaceId: player.spaceId, ...end }, tick); practise(); }
    // Kept for a second, so that every client sees it go and nobody takes it for a broken cast.
    return { flightTicks: 0, stayTicks: 20 };
  },
};

/** Where somebody comes out at home: before the hearth when there is one, else inside the door. */
function homeLanding({ ctx, s, player }: SpellMoment): { spaceId: number; x: number; y: number } | string {
  const spaceId = s.homesteadForOwner(ctx, player.identity)?.residenceSpaceId;
  if (spaceId === undefined) return 'You have no hearth of your own yet';
  if (spaceId === player.spaceId) return 'You are at home';
  const hearth = [...ctx.db.world_placeable.by_chunk.filter(spaceId)].find(({ kind, carriedBy }) => kind === HEARTH && carriedBy === undefined), collision = s.collisionForSpace(ctx, spaceId);
  const landing = (hearth && travelLanding({ tileX: hearth.tileX, tileY: hearth.tileY + 1 }, collision)) ?? travelLanding(RESIDENCE_ENTRY_TILE, collision);
  return landing === null ? 'There is no free floor at home' : { spaceId, ...tileAnchor(landing.tileX, landing.tileY) };
}
const HEARTH = 'furniture_rustic_hearth';
/** Home to one's own hearth. A journey in all but the two minutes between journeys: it has a longer wait of its own. */
export const home: SpellBehaviour = {
  refuse(moment) {
    const { ctx, s, player, tick } = moment, landing = homeLanding(moment);
    return told(moment, typeof landing === 'string' ? landing : refuseJourney(ctx, s, player, tick, false));
  },
  release(moment) {
    const { ctx, s, player, tick, practise } = moment, landing = homeLanding(moment);
    if (typeof landing !== 'string') { practise(); depart(ctx, s, player, 'hearth', landing, tick); }
    return { flightTicks: 0, stayTicks: 1 };
  },
};
