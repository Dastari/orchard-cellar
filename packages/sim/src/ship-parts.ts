import { SHIP_DATA, buildShip, sailingShip, type Ship, type ShipData } from './sailing.js';
import data from './ship-parts.json' with { type: 'json' };

/**
 * Parts that somebody fits to a ship (wiki Roadmap/The Crossing North). They stay with that ship and come back to its owner when it is lost. World and the
 * client's prediction both sail the fitted ship, so a part changes what the ship is, never one of its steps.
 */
export interface ShipPart {
  /** What it does, for the player. */ readonly words: string;
  readonly item: string;
  /** Thousandths of what the ship has without it. */ readonly speed?: number; readonly steering?: number; readonly waves?: number;
  /** All sails may stay up in the highest waves. */ readonly stormSail?: boolean;
  /** Tiles it lights. */ readonly light?: number;
}
export const SHIP_PARTS: Readonly<Record<string, ShipPart>> = data;
export const shipPartOf = (item: string): string | null => Object.keys(SHIP_PARTS).find(id => SHIP_PARTS[id]!.item === item) ?? null;

export function fitted(from: ShipData, parts: readonly string[]): ShipData {
  let ship = from;
  for (const { speed = 1_000, steering = 1_000, waves = 1_000, stormSail = false } of parts.flatMap(id => SHIP_PARTS[id] ?? [])) ship = {
    ...ship, speed: ship.speed * speed / 1_000, steering: ship.steering * steering / 1_000,
    ...(ship.waves === undefined ? {} : { waves: { slow: ship.waves.slow * waves / 1_000, sail: stormSail ? ship.throttle.length - 1 : ship.waves.sail } }),
  };
  return ship;
}
const built = new Map<string, Ship>();
/** The ship of this kind with these parts; null for what nobody sails. */
export function fittedShip(kind: string, parts: readonly string[] = []): Ship | null {
  const from = SHIP_DATA[kind];
  if (from === undefined || parts.length === 0) return sailingShip(kind);
  // In one order, or two sides could round differently.
  const known = Object.keys(SHIP_PARTS).filter(id => parts.includes(id)), key = `${kind}:${known.join()}`;
  let ship = built.get(key);
  if (ship === undefined) built.set(key, ship = buildShip(fitted(from, known)));
  return ship;
}

/** How many tiles a fitted lantern lights; 0 without one. */
export const sternLight = (parts: readonly string[] = []): number => Math.max(0, ...parts.map(id => SHIP_PARTS[id]?.light ?? 0));

/** How full a hold looks from outside: 0 empty, then a third, two thirds, full. */
export const holdLevel = (stacks: number, capacity: number): 0 | 1 | 2 | 3 =>
  stacks <= 0 ? 0 : stacks * 3 <= capacity ? 1 : stacks * 3 <= capacity * 2 ? 2 : 3;

/** Whether the net of a ship is in the water: under the sail it is towed with, and moving ahead. */
export const netOut = (kind: string, helm: { readonly throttle: number; readonly speed: number; readonly anchor: string } | null): boolean =>
  helm !== null && SHIP_DATA[kind]?.net !== undefined && helm.throttle === SHIP_DATA[kind]!.net!.sail && helm.speed > 0 && helm.anchor === 'up';
