import type { DbConnection, EventContext } from '@orchard/world-bindings';
import type { Identity } from 'spacetimedb';

type Change<R> = (ctx: EventContext, row: R) => void;
type Update<R> = (ctx: EventContext, old: R, row: R) => void;
interface Rows<R> {
  iter(): Iterable<R>;
  onInsert(fn: Change<R>): void;
  onUpdate(fn: Update<R>): void;
  onDelete(fn: Change<R>): void;
}

type Keyed = { id: bigint | string } | { identity: Identity };
const key = (row: Keyed) => 'id' in row ? row.id : row.identity?.toHexString();

/** SDK callbacks run after both caches have applied the transaction. A crossing can
 * report insert or delete first. Keep the previous row until the insert so either
 * order delivers one update and preserves the player's animation and prediction. */
export function pairedRows<R extends Keyed>(open: Rows<R>, room: Rows<R>) {
  const previous = new Map<string | bigint, R>();
  let insert: Change<R> | undefined, update: Update<R> | undefined, remove: Change<R> | undefined;
  for (const source of [open, room]) {
    for (const row of source.iter()) previous.set(key(row), row);
    source.onInsert((ctx, row) => {
      const id = key(row), old = previous.get(id);
      previous.set(id, row);
      if (old === undefined) insert?.(ctx, row);
      else update?.(ctx, old, row);
    });
    source.onUpdate((ctx, old, row) => {
      previous.set(key(row), row);
      update?.(ctx, old, row);
    });
    source.onDelete((ctx, row) => {
      const id = key(row);
      const other = source === open ? room : open;
      for (const next of other.iter()) if (key(next) === id) return;
      previous.delete(id);
      remove?.(ctx, row);
    });
  }
  return {
    onInsert(fn: Change<R>) { insert = fn; },
    onUpdate(fn: Update<R>) { update = fn; },
    onDelete(fn: Change<R>) { remove = fn; },
    *iter() { yield* open.iter(); yield* room.iter(); },
  };
}

function people<R extends { identity: Identity }>(open: Rows<R> & { identity: { find(id: Identity): R | null } }, room: Rows<R>) {
  return {
    ...pairedRows(open, room),
    identity: { find(id: Identity) {
      const row = open.identity.find(id);
      if (row !== null) return row;
      for (const person of room.iter()) if (person.identity.isEqual(id)) return person;
      return null;
    } },
  };
}

function bind(db: DbConnection['db']) {
  return {
    playerPosition: people(db.playerPosition, db.roomPlayerPosition),
    playerJumpState: people(db.playerJumpState, db.roomPlayerJumpState),
    worldItem: pairedRows(db.worldItem, db.roomWorldItem),
    worldProjectile: pairedRows(db.worldProjectile, db.roomWorldProjectile),
    worldPlaceable: pairedRows(db.worldPlaceable, db.roomWorldPlaceable),
    worldChest: pairedRows(db.worldChest, db.roomWorldChest),
    worldCombatTarget: pairedRows(db.worldCombatTarget, db.roomWorldCombatTarget),
    worldNpc: pairedRows(db.worldNpc, db.roomWorldNpc),
    magicCast: pairedRows(db.magicCast, db.roomMagicCast),
    spellState: pairedRows(db.spellState, db.roomSpellState),
    travelCast: pairedRows(db.travelCast, db.roomTravelCast),
    travelPassage: pairedRows(db.travelPassage, db.roomTravelPassage),
    spyglassLook: people(db.spyglassLook, db.roomSpyglassLook),
    climbingRope: pairedRows(db.climbingRope, db.roomClimbingRope),
    worldCampfireState: pairedRows(db.worldCampfireState, db.roomWorldCampfireState),
  };
}

const connections = new WeakMap<DbConnection, ReturnType<typeof bind>>();
export function roomRows(connection: DbConnection) {
  let rows = connections.get(connection);
  if (!rows) {
    rows = bind(connection.db);
    connections.set(connection, rows);
  }
  return rows;
}
