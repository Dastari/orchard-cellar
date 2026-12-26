import {
  STUCK_STEPS, facingHeading, headingFacing, layUp, leaveHelm, startSailing, stepSailing, takeOrder, workFree,
  type Helm, type HelmOrder, type NoAnchor, type Sailing, type SailingWeather, type Ship,
} from '@orchard/sim/sailing';
import { SIM_STEPS_PER_AUTHORITY_TICK } from '@orchard/sim/net-timing';
import type { CollisionMap, Direction } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';
import { chunkAt } from './world-rules.js';

type Identity = WorldReducerContext['sender'];
type HelmDb = Pick<WorldReducerContext['db'], 'ship_helm'>;
export type ShipHelmRow = NonNullable<ReturnType<HelmDb['ship_helm']['boatId']['find']>>;

/** After so long without a word from the helm the sails come down. The client repeats its last order every second. */
export const HELM_SILENCE_MICROS = 3_000_000n;

/** Where the ship lies according to the world: its own row for an empty ship, the pilot's place for a manned one. */
export interface ShipBerth { readonly x: number; readonly y: number; readonly facing: Direction; readonly spaceId: number }
interface Boat { readonly id: bigint; readonly health: number; readonly rider: Identity | undefined }

export const sailingOf = (row: ShipHelmRow): Sailing => ({
  x: row.x, y: row.y, heading: row.heading, partX: row.partX, partY: row.partY, speed: row.speed, rudder: row.rudder, steer: row.steer as Helm,
  throttle: row.throttle, pole: row.pole as Helm, anchor: row.anchor as Sailing['anchor'], anchorSteps: row.anchorSteps, touching: row.touching,
  openX: row.openX, openY: row.openY,
});
/** The row is right as long as nothing else has moved the ship: a teleport, a new map, or a client that steers the old way. An empty ship shows that
 * in its facing too. A pilot's facing says nothing, for it turns with every aimed shot. */
function sailingAt(row: ShipHelmRow | null, ship: Ship, { x, y, facing }: ShipBerth): Sailing {
  if (row === null || (row.pilot === undefined && headingFacing(row.heading) !== facing)) return startSailing(ship, { x, y, heading: facingHeading(facing) });
  return row.x === x && row.y === y ? sailingOf(row) : startSailing(ship, { x, y, heading: row.heading });
}

/** The helm of this boat while its rider holds it. Null for a rowing boat, and for a rider who steers the old way. */
export function mannedHelm(db: HelmDb, boat: Boat | null, rider: Identity): ShipHelmRow | null {
  if (boat === null) return null;
  const row = db.ship_helm.boatId.find(boat.id);
  return row?.pilot?.isEqual(rider) === true ? row : null;
}

/** What a pilot orders who looks far away through a spyglass: the sails stay as they are, and the ship goes straight on. */
export const keepCourse = (row: Pick<ShipHelmRow, 'throttle'> | null, ship: Ship): HelmOrder => ({ throttle: row?.throttle ?? ship.neutral, steer: 0, pole: 0, anchor: 0 });

export type HelmAnswer = 'taken' | 'heard' | 'not_aboard';
/** An order from the client. The first one takes the helm. One that arrives twice only says that somebody is still there. */
export function orderHelm(db: HelmDb, boat: Boat | null, pilot: Identity, ship: Ship, berth: ShipBerth, sequence: number, order: HelmOrder,
  water: () => CollisionMap, keepOpen: readonly NoAnchor[], tick: bigint, nowMicros: bigint): HelmAnswer {
  if (boat === null || boat.health === 0 || boat.rider?.isEqual(pilot) !== true) return 'not_aboard';
  const row = db.ship_helm.boatId.find(boat.id), manned = row?.pilot?.isEqual(pilot) === true;
  if (row !== null && manned && sequence <= row.sequence) {
    // Only the last one counts, not one that was overtaken.
    if (sequence === row.sequence) db.ship_helm.boatId.update({ ...row, heardAtMicros: nowMicros });
    return 'heard';
  }
  const state = takeOrder(sailingAt(row, ship, berth), ship, order, water, keepOpen);
  const next: ShipHelmRow = {
    boatId: boat.id, pilot, spaceId: berth.spaceId, chunkX: chunkAt(state.x), chunkY: chunkAt(state.y), ...state,
    sequence, orderTick: tick, authorityTick: tick, heardAtMicros: nowMicros,
  };
  if (row === null) db.ship_helm.insert(next); else db.ship_helm.boatId.update(next);
  return 'taken';
}

/** One tick of the world for a manned ship. */
export function sailHelm(db: HelmDb, row: ShipHelmRow, ship: Ship, berth: ShipBerth, water: CollisionMap, weather: SailingWeather, tick: bigint, nowMicros: bigint): Sailing {
  const before = sailingAt(row, ship, berth);
  let state = nowMicros - row.heardAtMicros > HELM_SILENCE_MICROS ? leaveHelm(before, ship) : before;
  for (let step = 0; step < SIM_STEPS_PER_AUTHORITY_TICK; step += 1) state = stepSailing(state, ship, water, weather);
  // Three seconds of pushing without getting anywhere: the crew works the ship free, or nobody could ever sail it again.
  if (state.pole !== 0 && state.touching >= STUCK_STEPS) state = workFree(state, ship, water) ?? state;
  const next: ShipHelmRow = { ...row, spaceId: berth.spaceId, chunkX: chunkAt(state.x), chunkY: chunkAt(state.y), ...state };
  // A ship at rest costs nothing.
  if ((Object.keys(next) as (keyof ShipHelmRow)[]).some(key => next[key] !== row[key])) db.ship_helm.boatId.update({ ...next, authorityTick: tick });
  return state;
}

/** A pilot who walks on a ship at rest has a client that steers the old way: the setting was changed and the page loaded again. Then the helm is given up,
 * for the new helm never sends steps and would leave that player stuck. */
export const steersTheOldWay = (row: ShipHelmRow, walking: string | undefined): boolean => row.speed === 0 && walking !== undefined && walking !== 'idle';

/** Nobody is at the helm any more: the pilot stepped off or left the game. The anchor stays as it is. */
export function layUpShip(db: HelmDb, boatId: bigint, ship: Ship | null, tick: bigint): void {
  const row = db.ship_helm.boatId.find(boatId);
  if (row === null || ship === null) return;
  db.ship_helm.boatId.update({ ...row, ...layUp(sailingOf(row), ship), pilot: undefined, authorityTick: tick });
}
