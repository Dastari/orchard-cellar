import { homesteadRoleAtLeast, type HomesteadEffectiveRole } from '../homestead-access.js';

export const directions = ['north', 'east', 'south', 'west'] as const;
export type Direction = (typeof directions)[number];
export interface Tile {
  spaceId: number;
  tileX: number;
  tileY: number;
}
export type Port = Tile & { direction: Direction };
export type Land =
  { kind: 'plot'; role: HomesteadEffectiveRole | null } | { kind: 'mine' | 'route'; authorized: boolean };
export interface RailWorld {
  // Resolve bounds, ownership and easements from authority data. Null outside them.
  land(actor: string, t: Tile): Land | null;
  clear(t: Tile): boolean;
  /** How high the land lies there. Without it all of it is flat. */
  level?(t: Tile): number;
  loaded(t: Tile): boolean;
  travel(actor: string, t: Tile): boolean;
  /** Whose trains an actor runs, when several characters share one farm. Without it everybody has their own. */
  keeper?(actor: string): string;
  canBoard(actor: string, owner: string, t: Tile): boolean;
  canStand(actor: string, t: Tile): boolean;
  waterSource(t: Tile): boolean;
}
export function allowed(w: RailWorld, actor: string, t: Tile) {
  const land = w.land(actor, t);
  return land?.kind === 'plot' ? homesteadRoleAtLeast(land.role, 'builder') : land?.authorized === true;
}
export function valid(t: Tile) {
  return (
    Number.isInteger(t.spaceId) &&
    t.spaceId >= 0 &&
    t.spaceId <= 65535 &&
    Number.isSafeInteger(t.tileX) &&
    Number.isSafeInteger(t.tileY)
  );
}
export function key(t: Tile) {
  return [t.spaceId, t.tileX, t.tileY].join(':');
}
export function opposite(d: Direction) {
  return directions[(directions.indexOf(d) + 2) % 4]!;
}
export function step(t: Tile, d: Direction): Tile {
  return {
    spaceId: t.spaceId,
    tileX: t.tileX + Number(d === 'east') - Number(d === 'west'),
    tileY: t.tileY + Number(d === 'south') - Number(d === 'north'),
  };
}
export function toward(a: Tile, b: Tile) {
  return directions.find((d) => key(step(a, d)) === key(b));
}
export type Fixture = 'track' | 'buffer_stop' | 'station' | 'signal';
export interface Rail extends Tile {
  fixture: Fixture;
  links: Direction[];
  branch: 0 | 1;
  red: boolean;
}
export type Network = Record<string, Rail>;
export function visual(r: Rail) {
  if (r.fixture !== 'track') return r.fixture;
  if (r.links.length === 3) return 'rail_switch';
  return r.links.length === 2 && opposite(r.links[0]!) !== r.links[1] ? 'rail_corner' : 'rail_straight';
}
// At a T the leg off the through line is the diverging route.
export function exit(r: Rail, entry: Direction) {
  if (!r.links.includes(entry)) return undefined;
  if (r.links.length !== 3) return r.links.find((d) => d !== entry);
  const through = r.links.filter((d) => r.links.includes(opposite(d)));
  const stem = through[0]!;
  return entry === stem ? (r.branch ? r.links.find((d) => !through.includes(d)) : through[1]) : stem;
}
export type Preview =
  | { ok: false; reason: 'invalid' | 'blocked' | 'permission' | 'occupied' | 'junction' | 'cliff' }
  /** `apart`: beside it lies a track at another height, which it does not join. */
  | { ok: true; changes: Rail[]; apart: boolean };
export function preview(
  net: Network,
  w: RailWorld,
  busy: (t: Tile) => boolean,
  actor: string,
  t: Tile,
  fixture: Fixture,
): Preview {
  if (!valid(t) || !['track', 'station', 'signal', 'buffer_stop'].includes(fixture))
    return { ok: false, reason: 'invalid' };
  if (net[key(t)] || !w.loaded(t) || !w.clear(t)) return { ok: false, reason: 'blocked' };
  const rail: Rail = {
    spaceId: t.spaceId,
    tileX: t.tileX,
    tileY: t.tileY,
    fixture,
    links: [],
    branch: 0,
    red: false,
  };
  const changes = [rail];
  const level = w.level?.(t) ?? 0;
  let apart = false;
  for (const d of directions) {
    const n = net[key(step(t, d))];
    if (!n) continue;
    // No track goes up or down a hill. One from before this rule keeps its links.
    if ((w.level?.(n) ?? 0) !== level) {
      apart = true;
      continue;
    }
    rail.links.push(d);
    changes.push({
      ...n,
      links: directions.filter((v) => v === opposite(d) || n.links.includes(v)),
      branch: 0,
    });
  }
  if (apart && !rail.links.length) return { ok: false, reason: 'cliff' };
  for (const r of changes) {
    if (!allowed(w, actor, r)) return { ok: false, reason: 'permission' };
    if (!w.loaded(r) || busy(r)) return { ok: false, reason: 'occupied' };
    if (r.links.length > (r.fixture === 'buffer_stop' ? 1 : r.fixture === 'track' ? 3 : 2))
      return { ok: false, reason: 'junction' };
  }
  return { ok: true, changes, apart };
}
