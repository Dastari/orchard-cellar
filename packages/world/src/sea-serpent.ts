import { chance, type ChanceDb } from './chance.js';
import type { Identity } from 'spacetimedb';
import { table, t } from 'spacetimedb/server';
import { calendarAtTick, SIM_STEPS_PER_AUTHORITY_TICK, statelessRoll, type CollisionMap, type ContentRegistry } from '@orchard/sim';
import { positionCollides } from '@orchard/sim/movement';
import type { Sailing, Ship } from '@orchard/sim/sailing';
import { GOODS_LAST } from '@orchard/sim/sea-drift';
import { huntHurt, huntPlace, stepHunt, type Hunt, type Hunted, type HuntPhase } from '@orchard/sim/sea-serpent';
import { waterPiece } from '@orchard/sim/sea-chart';
import { lairAt, seaOf } from '@orchard/sim/sea-streams';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import { travelPace } from '@orchard/sim/travel-pace';
import type { WorldReducerContext } from './index.js';
import { chunkAt } from './world-rules.js';

/** A serpent and the ship it hunts. The creature itself is a row of world_npc, so arrows and spells find it like any other. */
export const sea_hunt = table({ name: 'sea_hunt', public: true }, {
  npcId: t.u64().primaryKey(), boatId: t.u64().unique(), spaceId: t.u16(), lair: t.string(), phase: t.string(), sinceTick: t.u64(),
  fromX: t.i32(), fromY: t.i32(), toX: t.i32(), toY: t.i32(), missed: t.u8(), struck: t.bool(), maximumHealth: t.u32(), /** The ship was under way with somebody at the helm at this tick. */ seenTick: t.u64(),
});
export const SERPENT = 'sea_serpent';
const FIRST_ID = 8_950_000_000_000n;
/** One in so many new squares of its water (8 by 8 tiles) brings it up. After a hunt a ship is left alone for a while. */
export const MEETS = 7, PEACE = 20n * 60n * 6n;
/** Without a helmsman for so long it goes. */
const FORGETS = 60n;
/** Once in so many ticks at sea the crew mends one part of a hull that is hunted no more. */
export const MENDS = 20n * 15n;
type Db = Pick<WorldReducerContext['db'], 'sea_hunt' | 'sea_drift' | 'world_npc'> & ChanceDb;
type Npc = NonNullable<ReturnType<Db['world_npc']['id']['find']>>;
interface Under { readonly id: bigint; readonly kind: string }
interface Place { readonly spaceId: number; readonly x: number; readonly y: number }
export interface HuntServices {
  /** Takes this much from the hull; false when that sinks the ship. */ readonly hit: (boatId: bigint, hurt: number) => boolean;
  /** One part of the hull is whole again. */ readonly mend: (boatId: bigint) => void;
}

const wet = (at: { readonly x: number; readonly y: number }, water: CollisionMap): boolean => [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].every(([dx, dy]) => !positionCollides({ x: at.x + dx! * TILE_SIZE_FIXED, y: at.y + dy! * TILE_SIZE_FIXED }, water));
/** What it held drifts where it was. */
function letGo(db: Db, at: Place, many: number, tick: bigint): void {
  for (let one = 0; one < many; one += 1) {
    const x = at.x + Math.round(Math.cos(one * 2.1) * TILE_SIZE_FIXED * 1.6), y = at.y + Math.round(Math.sin(one * 2.1) * TILE_SIZE_FIXED * 1.6);
    db.sea_drift.insert({ id: 0n, spaceId: at.spaceId, chunkX: chunkAt(x), chunkY: chunkAt(y), x, y, kind: 'chest', left: 1, sinksAtTick: tick + GOODS_LAST, diveTick: 0n });
  }
}

/** It comes up beside a ship. False where there is no room for it. */
export function beginHunt(db: Db, lair: NonNullable<ReturnType<typeof lairAt>>, boat: Pick<Under, 'id'>, target: Hunted, spaceId: number, water: CollisionMap, seed: readonly (string | number | bigint)[], tick: bigint): boolean {
  const at = huntPlace(seed, target), npcId = FIRST_ID + boat.id % 1_000_000_000n;
  if (!wet(at, water) || db.world_npc.id.find(npcId) !== null) return false;
  db.world_npc.insert({ id: npcId, kind: SERPENT, displayName: lair.name, x: at.x, y: at.y, homeX: at.x, homeY: at.y, chunkX: chunkAt(at.x), chunkY: chunkAt(at.y), facing: at.x < target.x ? 'right' : 'left', moving: true, rider: undefined,
    wanderDirection: 'idle', nextDecisionTick: tick, authorityTick: tick, health: lair.health, spaceId: spaceId, lastHitCritical: false, panicUntilTick: undefined, panicSource: undefined, panicSourceX: 0, panicSourceY: 0, residentAction: '', residentMood: '', deck: false });
  db.sea_hunt.insert({ npcId, boatId: boat.id, spaceId: spaceId, lair: lair.id, phase: 'rise', sinceTick: tick, fromX: 0, fromY: 0, toX: 0, toY: 0, missed: 0, struck: false, maximumHealth: lair.health, seenTick: tick });
  return true;
}

/** One tick of a ship with somebody at the helm. */
export function stepSeaHunt(db: Db, registry: ContentRegistry, boat: Under, ship: Ship, state: Pick<Sailing, 'x' | 'y' | 'heading' | 'speed'>, from: Place, water: CollisionMap, calendarTick: bigint, tick: bigint, services: HuntServices): void {
  const sea = seaOf(registry, from.spaceId), row = db.sea_hunt.boatId.find(boat.id);
  if (sea === null || sea.lairs.length === 0 && row === null) return;
  if ((row === null || row.phase === 'gone') && tick % MENDS === 0n) services.mend(boat.id);
  const target: Hunted = { x: state.x, y: state.y, heading: state.heading, way: state.speed * SIM_STEPS_PER_AUTHORITY_TICK / 256, ship };
  if (row === null) {
    const before = waterPiece(from), piece = waterPiece(state);
    if (before[0] === piece[0] && before[1] === piece[1]) return;
    const lair = lairAt(sea, state, calendarAtTick(Number(calendarTick) * SIM_STEPS_PER_AUTHORITY_TICK).hour), seed = chance(db, ['sea.hunt', boat.id, tick]);
    if (lair === null || statelessRoll([...seed, 'hunt.any'], MEETS) !== 0) return;
    beginHunt(db, lair, boat, target, from.spaceId, water, seed, tick);
    return;
  }
  if (row.phase === 'gone') { if (row.sinceTick + PEACE < tick) db.sea_hunt.npcId.delete(row.npcId); return; }
  const npc = db.world_npc.id.find(row.npcId), lair = sea.lairs.find(({ id }) => id === row.lair) ?? null;
  if (npc === null || npc.health === 0 || lair === null) { endHunt(db, row.npcId, tick); return; }
  const now: Hunt = { x: npc.x, y: npc.y, phase: row.phase as HuntPhase, sinceTick: row.sinceTick, fromX: row.fromX, fromY: row.fromY, toX: row.toX, toY: row.toY, missed: row.missed, struck: row.struck };
  let { hunt, event } = stepHunt(now, target, tick, lair.rams, travelPace(registry));
  // It keeps to its water: it follows a ship no farther than a screen beyond, and never into the shallows.
  const out = Math.hypot((lair.at[0] + .5) * TILE_SIZE_FIXED - state.x, (lair.at[1] + .5) * TILE_SIZE_FIXED - state.y) > (lair.radius + 24) * TILE_SIZE_FIXED;
  if (hunt.phase !== 'dive' && hunt.phase !== 'gone' && (out || !wet(hunt, water))) { hunt = { ...now, phase: 'dive', sinceTick: tick }; event = null; }
  if (hunt.phase === 'gone') { endHunt(db, row.npcId, tick); return; }
  const facing = hunt.phase === 'warn' || hunt.phase === 'ram' ? hunt.toX < hunt.fromX ? 'left' : 'right' : hunt.x === npc.x ? npc.facing : hunt.x < npc.x ? 'left' : 'right';
  if (hunt.x !== npc.x || hunt.y !== npc.y || facing !== npc.facing) db.world_npc.id.update({ ...npc, x: Math.round(hunt.x), y: Math.round(hunt.y), chunkX: chunkAt(hunt.x), chunkY: chunkAt(hunt.y), facing, authorityTick: tick });
  if (hunt.phase !== row.phase || hunt.struck !== row.struck || tick - row.seenTick >= 20n) db.sea_hunt.npcId.update({ ...row, phase: hunt.phase, sinceTick: hunt.sinceTick, fromX: hunt.fromX, fromY: hunt.fromY, toX: hunt.toX, toY: hunt.toY, missed: hunt.missed, struck: hunt.struck, seenTick: tick });
  if (event === 'spent') letGo(db, { spaceId: from.spaceId, x: Math.round(hunt.x), y: Math.round(hunt.y) }, lair.spent, tick);
  if (event === 'struck' && !services.hit(boat.id, lair.hurt)) endHunt(db, row.npcId, tick);
}
/** The creature goes; the row stays for a while and keeps others away from this ship. */
function endHunt(db: Db, npcId: bigint, tick: bigint): void {
  db.world_npc.id.delete(npcId);
  const row = db.sea_hunt.npcId.find(npcId);
  if (row !== null) db.sea_hunt.npcId.update({ ...row, phase: 'gone', sinceTick: tick });
}
/** Once a second: hunts whose ship lies without a helmsman or is lost, and rows that have done their time. */
export function sweepSeaHunts(db: Db, tick: bigint): void {
  for (const row of [...db.sea_hunt.iter()]) if (row.phase === 'gone') { if (row.sinceTick + PEACE < tick) db.sea_hunt.npcId.delete(row.npcId); } else if (row.seenTick + FORGETS < tick) endHunt(db, row.npcId, tick);
}

/** Whether a blow finds it. Nobody owns a hunt: whoever is near may help. */
export const serpentOpen = (db: Pick<Db, 'sea_hunt'>, npc: Pick<Npc, 'id' | 'health'>): boolean => { const row = db.sea_hunt.npcId.find(npc.id); return row !== null && npc.health > 0 && huntHurt(row.phase) > 0; };
export interface SerpentServices { readonly experience: (who: Identity, amount: number) => void; readonly dealt: (who: Identity, centi: number) => void; readonly slain: (who: Identity) => void }
/** A blow at it. Returns what counted, in points of health. */
export function hurtSerpent(db: Db, registry: ContentRegistry, npc: Npc, who: Identity, damageCenti: number, critical: boolean, tick: bigint, services: SerpentServices): number {
  const row = db.sea_hunt.npcId.find(npc.id);
  if (row === null || damageCenti <= 0 || !serpentOpen(db, npc)) return 0;
  const applied = Math.min(npc.health, Math.max(1, Math.ceil(damageCenti * huntHurt(row.phase) / 100))), health = npc.health - applied;
  services.dealt(who, applied * 100);
  if (health > 0) { db.world_npc.id.update({ ...npc, health, lastHitCritical: critical, authorityTick: tick }); return applied; }
  const lair = seaOf(registry, npc.spaceId)?.lairs.find(({ id }) => id === row.lair);
  endHunt(db, npc.id, tick); services.slain(who);
  if (lair !== undefined) { letGo(db, npc, lair.slain, tick); services.experience(who, lair.experience); }
  return applied;
}
