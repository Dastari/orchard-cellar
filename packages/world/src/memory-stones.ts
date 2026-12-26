import { chance } from './chance.js';
import { SenderError } from 'spacetimedb/server';
import {
  EMPTY_MEMORY_STONE, anchorTile, isMarkedStone, isMemoryStone, landRound, lodestoneNetwork, markedStone, MEMORY, placeName, statelessRoll, tileAnchor, TRAVEL, travelLanding, type LodestoneLook, type LodestoneNetwork,
} from '@orchard/sim';
import type { TravelServices, WorldReducerContext as Context } from './index.js';
import type { SpellBehaviour, SpellMoment } from './spell-kinds.js';
import { told } from './travel-spells.js';
import { depart, hasWoken, noteJourney, payEssence, refuseEssence, refuseJourney, say, stoneBeside } from './travel.js';

/**
 * Memory stones: a stone in the bag that holds one place, and the two spells Mark and Recall that write and read it.
 * Rules: wiki `Roadmap/Spellbook`, chapter Memory stone. How the stone and its mark hang together: `@orchard/sim/memory-stones`.
 */
type Identity = Context['sender'];
type MemoryMark = NonNullable<ReturnType<Context['db']['memory_mark']['number']['find']>>;
type Cell = ReturnType<TravelServices['hotbarAndBackpackCells']>[number];
const FORGOTTEN = 'This stone has forgotten its place. Wipe it at a lodestone', FOREIGN = 'Somebody else marked this stone. Wipe it at a lodestone first';

const stoneAt = (ctx: Context, s: TravelServices, identity: Identity, container: string, index: number): Cell | undefined =>
  s.hotbarAndBackpackCells(ctx, identity).find(cell => cell.container === container && cell.index === index && cell.quantity > 0 && isMemoryStone(cell.itemKind));
const markIn = (ctx: Context, cell: Cell): MemoryMark | null => isMarkedStone(cell.itemKind) ? ctx.db.memory_mark.number.find(cell.durability) : null;
/** The place of a marked stone, when it is there and this character's own. */
function ownMark(ctx: Context, identity: Identity, cell: Cell): MemoryMark | string {
  const mark = markIn(ctx, cell); return mark === null ? FORGOTTEN : mark.owner.isEqual(identity) ? mark : FOREIGN;
}
/** A number that no stone has. Drawn by lot, so that a stone long forgotten does not soon point to a new place. */
function freeNumber(ctx: Context, identity: Identity, tick: bigint): number {
  for (let turn = 0; turn < 64; turn += 1) { const number = 1 + statelessRoll(chance(ctx.db, ['memory_mark', identity.toHexString(), tick.toString(), String(turn)]), MEMORY.numbers - 1); if (ctx.db.memory_mark.number.find(number) === null) return number; }
  throw new SenderError('memory_marks_full');
}

/** Whether a place may be kept, and which land it lies in. Only open land and one's own farm. */
function markable({ ctx, s, player }: SpellMoment): { tileX: number; tileY: number; look: LodestoneLook } | string {
  const network = lodestoneNetwork(s.contentRegistry(ctx)), at = anchorTile(player), { spaceId } = player; if (network === null) return 'No stone remembers here';
  if (s.spaceIsDelve(ctx, spaceId)) return 'No stone remembers a delve';
  const farm = spaceId === network.spaceId ? null : s.homesteadForSpace(ctx, spaceId);
  if (spaceId !== network.spaceId) {
    if (farm === null || farm.spaceId !== spaceId) return 'A stone remembers only places under the open sky';
    if (s.homesteadForOwner(ctx, player.identity)?.spaceId !== spaceId) return 'This farm is not yours';
  } else if (s.liveIslandCombatPolicy(ctx, spaceId)?.allowsHostileDamage({ spaceId, ...at }) === true) return 'No stone remembers a place where enemies rule';
  if (travelLanding(at, s.collisionForSpace(ctx, spaceId), { tiles: 0 }) === null) return 'You could not arrive here. Find open ground';
  return { ...at, look: farm === null ? landRound(network, at.tileX, at.tileY).look : 'grass' };
}
/** The stone that a Mark is for: `subject` names its cell. */
function chosenStone({ ctx, s, cast }: SpellMoment): { cell: Cell; mark: MemoryMark | null } | string {
  const [container = '', index = ''] = cast.subject.split(':'), cell = /^\d{1,3}$/u.test(index) ? stoneAt(ctx, s, cast.owner, container, Number(index)) : undefined;
  if (cell === undefined) return 'Choose a memory stone from your bag';
  if (!isMarkedStone(cell.itemKind)) return { cell, mark: null };
  const mark = ownMark(ctx, cast.owner, cell); return typeof mark === 'string' ? mark : { cell, mark };
}
/** Puts the place where the caster stands into a stone. What was in it is forgotten; the journeys stay as they were. */
export const mark: SpellBehaviour = {
  refuse(moment) {
    const stone = chosenStone(moment), place = typeof stone === 'string' ? stone : markable(moment);
    return told(moment, typeof place === 'string' ? place : null);
  },
  release(moment) {
    const { ctx, s, cast, player, tick, practise } = moment, stone = chosenStone(moment), place = markable(moment), network = lodestoneNetwork(s.contentRegistry(ctx));
    if (typeof stone !== 'string' && typeof place !== 'string' && network !== null) {
      const { tileX, tileY, look } = place, journeys = stone.mark?.journeys ?? Math.min(TRAVEL.stoneCharges, stone.cell.durability), row = { number: stone.mark?.number ?? freeNumber(ctx, cast.owner, tick), owner: cast.owner, spaceId: player.spaceId, tileX, tileY, look, journeys, markedTick: tick };
      if (stone.mark === null) {
        const old = [...ctx.db.memory_mark.by_owner.filter(cast.owner)].sort((a, b) => a.markedTick < b.markedTick ? -1 : a.markedTick > b.markedTick ? 1 : a.number - b.number);
        for (const { number } of old.slice(0, Math.max(0, old.length - MEMORY.marks + 1))) ctx.db.memory_mark.number.delete(number);
        ctx.db.memory_mark.insert(row);
      } else ctx.db.memory_mark.number.update(row);
      s.writeInventorySlot(ctx, { ...stone.cell, itemKind: markedStone(look, journeys), durability: row.number }); practise();
      say(ctx, cast.owner, `The stone remembers this place: ${placeName(network, row).name}`, tick);
    }
    return { flightTicks: 0, stayTicks: 20 };
  },
};

/** The stone that a Recall is for: `subject` begins with the number of its mark. */
function recalled({ ctx, s, cast }: SpellMoment): { network: LodestoneNetwork; cell: Cell; mark: MemoryMark } | string {
  const network = lodestoneNetwork(s.contentRegistry(ctx)), number = Number.parseInt(cast.subject, 10), cell = s.hotbarAndBackpackCells(ctx, cast.owner).find(one => one.quantity > 0 && isMarkedStone(one.itemKind) && one.durability === number);
  if (network === null || cell === undefined) return 'Choose a marked stone from your bag';
  const mark = ownMark(ctx, cast.owner, cell); if (typeof mark === 'string') return mark;
  return mark.journeys > 0 ? { network, cell, mark } : 'The stone is empty. Fill it at a lodestone';
}
/** Where one comes out at the place, or why not. */
function recallLanding({ ctx, s, player }: SpellMoment, network: LodestoneNetwork, mark: MemoryMark): { spaceId: number; x: number; y: number } | string {
  const { spaceId, tileX, tileY } = mark, home = spaceId === network.spaceId;
  if (!home && s.homesteadForOwner(ctx, player.identity)?.spaceId !== spaceId) return 'That farm is not yours any more';
  const { land } = landRound(network, tileX, tileY); if (home && land !== network.homeLand && !s.landIsOpen(ctx, land)) return 'That land cannot be reached now';
  const policy = home ? s.liveIslandCombatPolicy(ctx) : undefined, landing = travelLanding({ tileX, tileY }, s.collisionForSpace(ctx, spaceId), { allowed: (x, y) => policy?.allowsHostileDamage({ spaceId, tileX: x, tileY: y }) !== true });
  return landing === null ? 'There is no free ground at that place any more' : { spaceId, ...tileAnchor(landing.tileX, landing.tileY) };
}
/** Back to the place in a stone: a journey like any other, for one Essence and one of the stone's ten. */
export const recall: SpellBehaviour = {
  place(moment) {
    const { cast, player } = moment, found = recalled(moment); if (typeof found === 'string') return told(moment, found)!;
    // Everyone near sees which land opens round the caster, but not where in it.
    return { x: player.x, y: player.y, subject: `${Number.parseInt(cast.subject, 10)}:${found.mark.look}` };
  },
  refuse(moment) {
    const { ctx, s, player, tick } = moment, found = recalled(moment); if (typeof found === 'string') return told(moment, found);
    const landing = recallLanding(moment, found.network, found.mark);
    return told(moment, refuseJourney(ctx, s, player, tick) ?? (typeof landing === 'string' ? landing : refuseEssence(ctx, s, player.identity, TRAVEL.recall.essence)));
  },
  release(moment) {
    const { ctx, s, player, tick, practise } = moment, found = recalled(moment), landing = typeof found === 'string' ? found : recallLanding(moment, found.network, found.mark);
    if (typeof found !== 'string' && typeof landing !== 'string') {
      const journeys = found.mark.journeys - 1; payEssence(ctx, s, player.identity, TRAVEL.recall.essence); ctx.db.memory_mark.number.update({ ...found.mark, journeys });
      if (journeys === 0) s.writeInventorySlot(ctx, { ...found.cell, itemKind: markedStone('grass', 0) });
      practise(); noteJourney(ctx, player.identity, tick); depart(ctx, s, player, 'recall', landing, tick);
    }
    return { flightTicks: 0, stayTicks: 1 };
  },
};

/** At an awake lodestone: fills a memory stone again, or wipes the place out of it. Wiping gives no journeys back. */
export function tendMemoryStone(ctx: Context, s: TravelServices, { stone: id, container, index, wipe }: { stone: string; container: string; index: number; wipe: boolean }): void {
  const p = ctx.db.player_position.identity.find(ctx.sender), tick = ctx.db.world_clock.id.find(0)?.authorityTick; if (p === null || tick === undefined) throw new SenderError('player_not_ready');
  const { stone } = stoneBeside(ctx, s, p, id); if (!hasWoken(ctx, p.identity, stone.id)) throw new SenderError(`${stone.name} still sleeps. Hold your hand on it`);
  if (s.tradeForPlayer(ctx, p.identity) !== null) throw new SenderError('Finish the trade first');
  const cell = stoneAt(ctx, s, p.identity, container, index); if (cell === undefined) throw new SenderError('Choose a memory stone from your bag');
  if (wipe) {
    if (!isMarkedStone(cell.itemKind)) return; const mark = markIn(ctx, cell); if (mark !== null) ctx.db.memory_mark.number.delete(mark.number);
    s.writeInventorySlot(ctx, { ...cell, itemKind: EMPTY_MEMORY_STONE, durability: Math.min(TRAVEL.stoneCharges, mark?.journeys ?? 0) }); say(ctx, p.identity, 'The stone is wiped clean', tick); return;
  }
  const mark = isMarkedStone(cell.itemKind) ? ownMark(ctx, p.identity, cell) : null; if (typeof mark === 'string') throw new SenderError(mark);
  if ((mark?.journeys ?? cell.durability) >= TRAVEL.stoneCharges) throw new SenderError('This stone is full');
  const poor = refuseEssence(ctx, s, p.identity, TRAVEL.refillEssence); if (poor !== null) throw new SenderError(poor);
  payEssence(ctx, s, p.identity, TRAVEL.refillEssence);
  if (mark === null) s.writeInventorySlot(ctx, { ...cell, durability: TRAVEL.stoneCharges });
  else { ctx.db.memory_mark.number.update({ ...mark, journeys: TRAVEL.stoneCharges }); s.writeInventorySlot(ctx, { ...cell, itemKind: markedStone(mark.look as LodestoneLook, TRAVEL.stoneCharges) }); }
  say(ctx, p.identity, 'The stone is full again: ten journeys', tick);
}
