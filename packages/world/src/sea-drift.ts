import { chance, type ChanceDb } from './chance.js';
import { table, t } from 'spacetimedb/server';
import { rollLoot, runtimeMaxStack, type CollisionMap, type ContentRegistry } from '@orchard/sim';
import { positionCollides } from '@orchard/sim/movement';
import type { Sailing } from '@orchard/sim/sailing';
import { DIVE_TICKS, DRIFT_MOST, GOODS_LAST, WRECK_DIVES, WRECK_LASTS, driftInReach, driftKind, driftPlace } from '@orchard/sim/sea-drift';
import { waterPiece } from '@orchard/sim/sea-chart';
import { foulWeather, seaOf } from '@orchard/sim/sea-streams';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import type { WeatherMode } from '@orchard/sim/weather';
import { openHold, writeHold } from './filled-containers.js';
import { showLoad } from './ship-outfit.js';
import type { WorldReducerContext } from './index.js';
import { chunkAt } from './world-rules.js';

/** Goods adrift and wrecks. Everybody sees them; the first ship there has them. */
export const sea_drift = table({ name: 'sea_drift', public: true, indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }] }, {
  id: t.u64().primaryKey().autoInc(), spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(), x: t.i32(), y: t.i32(),
  kind: t.string(), /** Dives left in a wreck; 1 for goods. */ left: t.u8(), sinksAtTick: t.u64(), /** When the crew beside a wreck comes up next; 0 while nobody dives. */ diveTick: t.u64(),
});
type Db = Pick<WorldReducerContext['db'], 'sea_drift' | 'ship_outfit' | 'ship_hold' | 'container' | 'placeable_container_cell' | 'inventory_overflow' | 'inventory_overflow_retry'> & ChanceDb;
interface Boat { readonly id: bigint; readonly kind: string }
interface Place { readonly spaceId: number; readonly x: number; readonly y: number }
export interface SeaHour { readonly weather: WeatherMode; readonly calendarTick: bigint; readonly tick: bigint; /** Real minutes of a day. */ readonly dayMinutes?: number }

/** Puts goods into the hold. What finds no room goes back into the sea. Returns how many pieces came aboard. */
function stow(db: Db, registry: ContentRegistry, boatId: bigint, drops: readonly { readonly itemKind: string; readonly quantity: number; readonly label?: string }[]): number {
  const row = db.ship_hold.boatId.find(boatId);
  if (row === null) return 0;
  const hold = openHold(db, row), cells = hold.cells.map(cell => ({ ...cell }));
  let stowed = 0;
  for (const { itemKind, quantity, label } of drops) {
    const most = runtimeMaxStack(registry, itemKind) ?? 1;
    let left = quantity;
    for (const cell of cells) if (cell.itemKind === itemKind && cell.label === label && cell.contents === undefined && cell.durability === 0 && cell.quantity < most) { const more = Math.min(left, most - cell.quantity); cell.quantity += more; left -= more; if (left === 0) break; }
    for (let index = 0; index < hold.capacity && left > 0; index += 1) if (!cells.some(cell => cell.index === index)) { const more = Math.min(left, most); cells.push({ index, itemKind, quantity: more, durability: 0, lit: false, ...(label === undefined ? {} : { label }) }); left -= more; }
    stowed += quantity - left;
  }
  if (stowed > 0) { writeHold(db, hold, cells.sort((a, b) => a.index - b.index)); showLoad(db, boatId); }
  return stowed;
}

/** One tick of a boat or a ship, under way or at rest: what lies in reach comes aboard, and new water may hold something. */
export function sailPastDrift(db: Db, registry: ContentRegistry, boat: Boat, beam: number, state: Pick<Sailing, 'x' | 'y' | 'heading' | 'speed'>, from: Place, water: CollisionMap, { weather, calendarTick, tick, dayMinutes }: SeaHour): void {
  const sea = seaOf(registry, from.spaceId);
  if (sea === null) return;
  const seed = chance(db, ['sea.drift', boat.id, tick]), room = db.ship_hold.boatId.find(boat.id);
  for (const row of [...db.sea_drift.by_space.filter(from.spaceId)]) {
    if (row.sinksAtTick <= tick) { db.sea_drift.id.delete(row.id); continue; }
    if (room === null || !driftInReach(row.kind, state, beam, row)) continue;
    const drops = () => rollLoot(registry.loots, { lootId: `loot:sea_${row.kind}`, seedParts: [...seed, row.id] }).drops;
    if (row.kind !== 'wreck') { if (stow(db, registry, boat.id, drops()) > 0) db.sea_drift.id.delete(row.id); continue; }
    // The crew dives only from a ship that lies still.
    if (state.speed !== 0) continue;
    if (row.diveTick === 0n || row.diveTick + DIVE_TICKS < tick) db.sea_drift.id.update({ ...row, diveTick: tick + DIVE_TICKS });
    else if (row.diveTick <= tick && stow(db, registry, boat.id, drops()) > 0) {
      if (row.left <= 1) db.sea_drift.id.delete(row.id); else db.sea_drift.id.update({ ...row, left: row.left - 1, diveTick: tick + DIVE_TICKS });
    }
  }
  const before = waterPiece(from), piece = waterPiece(state);
  if (before[0] === piece[0] && before[1] === piece[1] || Number(db.sea_drift.count()) >= DRIFT_MOST) return;
  const kind = driftKind(seed, sea.swellAt(state, foulWeather(weather, calendarTick, dayMinutes)));
  if (kind === null) return;
  const { tileX, tileY } = driftPlace(seed, state), x = Math.round((tileX + .5) * TILE_SIZE_FIXED), y = Math.round((tileY + .5) * TILE_SIZE_FIXED), clear = kind === 'wreck' ? 4 : 2;
  for (let dy = -clear; dy <= clear; dy += clear) for (let dx = -clear; dx <= clear; dx += clear) if (positionCollides({ x: x + dx * TILE_SIZE_FIXED, y: y + dy * TILE_SIZE_FIXED }, water)) return;
  db.sea_drift.insert({ id: 0n, spaceId: from.spaceId, chunkX: chunkAt(x), chunkY: chunkAt(y), x, y, kind, left: kind === 'wreck' ? WRECK_DIVES : 1, sinksAtTick: tick + (kind === 'wreck' ? WRECK_LASTS : GOODS_LAST), diveTick: 0n });
}
