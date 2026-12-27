/** The plan of a land as its planner writes it (`zones.json`, and one file with the bends and ways of a zone), and small tools to put lines and shapes on a field of tiles. */
import { readFileSync } from 'node:fs';
import type { WildLand } from '@orchard/sim/north-wild';

export type Corner = readonly [x: number, y: number];
export interface PlanZone {
  readonly id: string; readonly name: string; readonly biome: string; readonly elevation: number; readonly levels: readonly [number, number]; readonly areas: readonly (readonly Corner[])[];
  readonly lakes: readonly PlanSpot[]; readonly closedWoods: readonly PlanSpot[];
}
export interface PlanSpot { readonly at: Corner; readonly radius: Corner }
export interface PlanBorder { readonly id: string; readonly kind: string; readonly look: string; readonly between: readonly string[]; readonly half: number; readonly line: readonly Corner[] }
export interface PlanCrossing { readonly id: string; readonly kind: string; readonly border: string; readonly between: readonly [string, string]; readonly at: Corner; readonly width: number }
export interface PlanRiver { readonly id: string; readonly width: number; readonly look?: string; readonly border?: boolean; readonly line: readonly Corner[] }
export interface PlanPlace { readonly id: string; readonly kind: string; readonly zone: string; readonly at: Corner }
export interface LandPlan {
  readonly width: number; readonly height: number; readonly zones: readonly PlanZone[]; readonly borders: readonly PlanBorder[]; readonly crossings: readonly PlanCrossing[]; readonly rivers: readonly PlanRiver[];
  readonly landings: readonly { readonly id: string; readonly zone: string; readonly at: Corner }[]; readonly places: readonly PlanPlace[];
  readonly ridges: readonly { readonly zone: string; readonly steps: number; readonly half: number; readonly line: readonly Corner[] }[];
}
/** What bends the ways of one zone, and the ways. A gap is a place in a bend that stays open. */
export interface ZoneGround {
  readonly bends: readonly { readonly id: string; readonly kind: string; readonly look?: string; readonly line: readonly Corner[]; readonly gaps: readonly (readonly [number, number, number])[] }[];
  readonly ramps: readonly (readonly [number, number, number])[];
  readonly ways: readonly { readonly name: string; readonly kind: string; readonly line: readonly Corner[] }[];
  /** Tilled and grazed land, an ellipse each: a quilt of small fields, or one ground all over. A `lawn` is an orchard. */
  readonly fields?: readonly { readonly at: Corner; readonly radius: Corner; readonly floor?: string }[];
  /** The whole zone, one letter for each tile, from this corner on: `#` and `T` are closed woods, or whatever closes the ground there. */
  readonly grid?: { readonly from: Corner; readonly rows: readonly string[] };
  /** With a direction and not `later`: a way over water beside the roads, stepping stones and the like. */
  readonly bridges?: readonly { readonly at: Corner; readonly dir?: 'h' | 'v'; readonly half?: number; readonly later?: boolean }[];
}
export const readPlan = (file: string): LandPlan => JSON.parse(readFileSync(file, 'utf8')) as LandPlan;
export const readZoneGround = (file: string): ZoneGround => JSON.parse(readFileSync(file, 'utf8')) as ZoneGround;

/** A piece of the land, in tiles of the land. */
export interface Box { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

/** Smooth noise between -1 and 1, the same for the same place and seed. */
export function noiseField(seed: number): (x: number, y: number, size: number) => number {
  const corner = (x: number, y: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 31 - 1; };
  const ease = (t: number): number => t * t * (3 - 2 * t);
  return (x, y, size) => {
    const u = x / size, v = y / size, i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j);
    return (corner(i, j) * (1 - a) + corner(i + 1, j) * a) * (1 - b) + (corner(i, j + 1) * (1 - a) + corner(i + 1, j + 1) * a) * b;
  };
}

/** Calls `mark` for every tile of the box whose middle lies inside the ring. */
export function fillRing(ring: readonly Corner[], box: Box, mark: (index: number, x: number, y: number) => void): void {
  for (let y = 0; y < box.height; y += 1) {
    const row = box.top + y + .5, cuts: number[] = [];
    for (let n = 0; n < ring.length; n += 1) {
      const [ax, ay] = ring[n]!, [bx, by] = ring[(n + 1) % ring.length]!;
      if ((ay > row) !== (by > row)) cuts.push(ax + (row - ay) / (by - ay) * (bx - ax));
    }
    cuts.sort((a, b) => a - b);
    for (let n = 0; n + 1 < cuts.length; n += 2) for (let x = Math.max(0, Math.ceil(cuts[n]! - box.left - .5)); x < box.width && box.left + x + .5 < cuts[n + 1]!; x += 1) mark(y * box.width + x, box.left + x, box.top + y);
  }
}

/** Calls `mark` with the distance to a line for every tile at most `reach` away from it. */
export function alongLine(line: readonly Corner[], reach: number, box: Box, mark: (index: number, distance: number, x: number, y: number) => void): void {
  const near = new Map<number, number>();
  for (let n = 0; n < Math.max(1, line.length - 1); n += 1) {
    const [ax, ay] = line[n]!, [bx, by] = line[n + 1] ?? line[n]!, dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy;
    for (let y = Math.max(box.top, Math.floor(Math.min(ay, by) - reach)); y <= Math.min(box.top + box.height - 1, Math.ceil(Math.max(ay, by) + reach)); y += 1) for (let x = Math.max(box.left, Math.floor(Math.min(ax, bx) - reach)); x <= Math.min(box.left + box.width - 1, Math.ceil(Math.max(ax, bx) + reach)); x += 1) {
      const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long)), far = Math.hypot(x - ax - t * dx, y - ay - t * dy);
      if (far > reach) continue;
      const index = (y - box.top) * box.width + x - box.left; if (far < (near.get(index) ?? Infinity)) near.set(index, far);
    }
  }
  for (const [index, far] of near) mark(index, far, box.left + index % box.width, box.top + Math.floor(index / box.width));
}

/** Distance in tiles from every tile to the nearest one of the mask, close enough for a drawing. */
export function distanceTo(mask: (index: number) => boolean, { width, height }: Pick<Box, 'width' | 'height'>): Float32Array {
  const far = new Float32Array(width * height); for (let i = 0; i < far.length; i += 1) far[i] = mask(i) ? 0 : 1e6;
  const pull = (i: number, x: number, y: number, dx: number, dy: number, cost: number): void => { if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height) far[i] = Math.min(far[i]!, far[i + dy * width + dx]! + cost); };
  for (let i = 0; i < far.length; i += 1) { const x = i % width, y = (i - x) / width; pull(i, x, y, -1, 0, 1); pull(i, x, y, 0, -1, 1); pull(i, x, y, -1, -1, 1.414); pull(i, x, y, 1, -1, 1.414); }
  for (let i = far.length - 1; i >= 0; i -= 1) { const x = i % width, y = (i - x) / width; pull(i, x, y, 1, 0, 1); pull(i, x, y, 0, 1, 1); pull(i, x, y, 1, 1, 1.414); pull(i, x, y, -1, 1, 1.414); }
  return far;
}

/** What is left of a mask when everything narrower than `size` tiles goes: only tiles in a full square of it stay. Outside the box the mask goes on as at its edge. */
export function keepWide(mask: Uint8Array, size: number, { width, height }: Pick<Box, 'width' | 'height'>): Uint8Array {
  const kept = new Uint8Array(mask.length), on = (x: number, y: number): boolean => mask[Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))] === 1;
  for (let y = 1 - size; y < height; y += 1) for (let x = 1 - size; x < width; x += 1) {
    let full = true; for (let j = 0; full && j < size; j += 1) for (let i = 0; i < size; i += 1) if (!on(x + i, y + j)) { full = false; break; }
    if (full) for (let j = Math.max(0, y); j < Math.min(height, y + size); j += 1) for (let i = Math.max(0, x); i < Math.min(width, x + size); i += 1) kept[j * width + i] = 1;
  }
  return kept;
}

/** Which wild (`wild.ts`) belongs to a zone. One that is not here has none yet: other trees grow there. */
const WILD_OF: Readonly<Record<string, WildLand>> = {
  'zone:south_shore': 'shore', 'zone:tall_wood': 'wood', 'zone:high_moor': 'moor', 'zone:low_water': 'swamp', 'zone:dry_lee': 'desert', 'zone:steam_basin': 'jungle', 'zone:quiet_caps': 'mushroom', 'zone:fire_flank': 'fire', 'zone:long_winter': 'snow', 'zone:pale_wood': 'pale', 'zone:dead_north': 'dead',
};
/** The wild of every tile of a box, for the zones of a draft. */
export function wildOfZones(plan: LandPlan, zoneIds: readonly string[], box: Box): readonly (WildLand | null)[] {
  const land = new Array<WildLand | null>(box.width * box.height).fill(null);
  for (const { id, areas } of plan.zones) { const own = WILD_OF[id]; if (own !== undefined && zoneIds.includes(id)) for (const ring of areas) fillRing(ring, box, (index) => { land[index] = own; }); }
  return land;
}
