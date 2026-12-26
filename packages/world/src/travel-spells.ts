import { isPrivateSpace } from '@orchard/sim/private-places';
import {
  FIXED_UNITS_PER_PIXEL as U, RESIDENCE_BED_TILE, RESIDENCE_ENTRY_TILE, TILE_SIZE_FIXED as T, TRAVEL, anchorTile, blinkTarget, lodestoneNetwork, portalPlace, refusePortalPlace, runtimeResourceObstacle, survivalResourceObstacle, tileAnchor, travelLanding,
  type CollisionObstacle, type Standing, type Vec2Fixed,
} from '@orchard/sim';
import { chunkAt } from './world-rules.js';
import type { SpellBehaviour, SpellMoment } from './spell-kinds.js';
import { depart, hasWoken, openPortal, payEssence, portalLanding, refuseEssence, refuseGate, refuseJourney, say, type Traveller } from './travel.js';

/**
 * The spells of the road Ways: they move their caster. The common path (`overworld-magic.ts`) has seen to the staff, the
 * Mana and the wait. Rules: wiki `Roadmap/Spellbook`, chapter Travel.
 */
/** Before the price is paid the common path drops a refused cast without a word, but whoever has waited is owed one. */
export function told(moment: SpellMoment, refusal: string | null): string | null {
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
function findBlinkEnd(moment: SpellMoment): Standing | null {
  const { ctx, s, cast, player } = moment, tiles = blinkTiles(moment), aim = tileAnchor(Math.floor(cast.aimX / T), Math.floor(cast.aimY / T));
  return blinkTarget(player, aim, s.collisionForSpace(ctx, player.spaceId), tiles, wildObstacles(moment, (tiles + 2) * 16 * U));
}
/** A few steps in no time. It is no journey: it works in a fight and in a delve, and does not count as one. */
export const blink: SpellBehaviour = {
  refuse: moment => told(moment, moment.ctx.db.rail_rider.identity.find(moment.cast.owner) !== null ? 'Get off the cart first' : (moment.ctx.db.passage_rider?.identity.find(moment.cast.owner) ?? null) !== null ? 'Wait until you are ashore' : blinkEnd(moment) === null ? 'There is no way through' : null),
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

/** What a door must keep away from: house doors and gates, beds, whoever sells there, lodestones and other doors of light. */
function portalKeepsOff({ ctx, s, player }: SpellMoment): { tileX: number; tileY: number }[] {
  const at = anchorTile(player), near = 8, tiles: { tileX: number; tileY: number }[] = [], keep = (tileX: number, tileY: number): void => { if (Math.abs(tileX - at.tileX) <= near && Math.abs(tileY - at.tileY) <= near) tiles.push({ tileX, tileY }); };
  for (const gate of ctx.db.space_portal.iter()) if (gate.fromSpace === player.spaceId) keep(gate.fromTileX, gate.fromTileY); else if (gate.toSpace === player.spaceId) keep(gate.toTileX, gate.toTileY);
  const network = lodestoneNetwork(s.contentRegistry(ctx)); if (network?.spaceId === player.spaceId) for (const stone of network.stones) { keep(stone.tileX, stone.tileY); keep(stone.tileX + 1, stone.tileY); }
  for (const other of ctx.db.travel_portal.iter()) if (other.spaceId === player.spaceId) { const { tileX, tileY } = anchorTile(other); keep(tileX, tileY); }
  if (s.homesteadForSpace(ctx, player.spaceId)?.residenceSpaceId === player.spaceId) keep(RESIDENCE_BED_TILE.tileX, RESIDENCE_BED_TILE.tileY);
  const reach = near * T, from = { x: chunkAt(player.x - reach), y: chunkAt(player.y - reach) }, to = { x: chunkAt(player.x + reach), y: chunkAt(player.y + reach) };
  for (let x = from.x; x <= to.x; x += 1) for (let y = from.y; y <= to.y; y += 1) {
    for (const { kind, tileX, tileY, carriedBy } of ctx.db.world_placeable.by_chunk.filter([player.spaceId, x, y])) if (carriedBy === undefined && /(?:^|_)(?:bed|bunk|door|gate|counter|stall)(?:_|$)/u.test(kind)) keep(tileX, tileY);
    for (const npc of ctx.db.world_npc.by_chunk.filter([player.spaceId, x, y])) if ((ctx.db.world_merchant.npcId.find(npc.id)?.shopId ?? '') !== '') { const { tileX, tileY } = anchorTile(npc); keep(tileX, tileY); }
  }
  return tiles;
}
/** The stone a door is to lead to, or why it cannot. */
function portalGoal(moment: SpellMoment) {
  const { ctx, s, cast, player } = moment, network = lodestoneNetwork(s.contentRegistry(ctx)), stone = network?.byId.get(cast.subject);
  if (!network || !stone) return 'Choose a lodestone';
  if (isPrivateSpace(player.spaceId)) return 'There is no free ground for a door here';
  if (s.spaceIsDelve(ctx, player.spaceId)) return 'No door leads out of a delve';
  if ([...ctx.db.player_lodestone.by_identity.filter(player.identity)].length < TRAVEL.portal.stones) return `Wake ${TRAVEL.portal.stones} lodestones first`;
  if (!hasWoken(ctx, player.identity, stone.id)) return `You have not woken the ${stone.name}`;
  return refuseGate(ctx, s, player.identity, stone) ?? refuseEssence(ctx, s, player.identity, TRAVEL.portal.essence) ?? { network, stone };
}
/** A door of light to a lodestone, for eight people and half a minute. Going through is a journey, opening it is none. */
export const portal: SpellBehaviour = {
  place(moment) {
    const { ctx, s, cast, player, tick } = moment, keep = portalKeepsOff(moment), collision = s.collisionForSpace(ctx, player.spaceId);
    // Once it gathers it stays where everyone sees it, unless something has come to stand there.
    const chosen = tick > cast.start ? anchorTile({ x: cast.aimX, y: cast.aimY }) : null, place = chosen === null ? portalPlace(player, player.facing, collision, keep) : refusePortalPlace(player, chosen, collision, keep) ?? chosen;
    if (typeof place !== 'string') return tileAnchor(place.tileX, place.tileY);
    return told(moment, place === 'too_near' ? 'Too near to a door, a bed, a shop or a lodestone' : 'There is no free ground for a door here')!;
  },
  refuse(moment) {
    const goal = portalGoal(moment), landing = typeof goal === 'string' ? goal : portalLanding(moment.ctx, moment.s, goal.network, goal.stone);
    return told(moment, typeof landing === 'string' ? landing : null);
  },
  release(moment) {
    const { ctx, s, cast, player, tick, practise } = moment, goal = portalGoal(moment), landing = typeof goal === 'string' ? goal : portalLanding(ctx, s, goal.network, goal.stone);
    if (typeof goal !== 'string' && typeof landing !== 'string') { payEssence(ctx, s, player.identity, TRAVEL.portal.essence); practise(); openPortal(ctx, player as Traveller, goal.network, goal.stone, { x: cast.aimX, y: cast.aimY }, landing, tick); }
    return { flightTicks: 0, stayTicks: 1 };
  },
};
