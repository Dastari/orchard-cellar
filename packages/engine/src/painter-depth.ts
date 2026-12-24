import type { WorldDepthItem } from './renderer.js';

const TILE_PIXELS = 16;
/** Rows by which raised ground and rock are laid ahead of their own row. Whoever stands on a hill may hang over the next rows (roots, a
 * shadow, a plank across a brook), so the ground there is laid before them, but never ahead of the back edge of the hill. */
export const LAID_AHEAD_ROWS = 8;
/** What lies on the lowest ground comes before everything. */
export const LAID_FIRST = -(2 ** 30);

/** The place of an item from back to front. Without a row of its own it is taken from the drawn foot and the height that lifted it. */
export function worldMapY(item: Pick<WorldDepthItem, 'footY' | 'mapY' | 'elevationLayer' | 'depthPhase'>): number {
  if (item.mapY !== undefined) return item.mapY;
  const lift = (item.elevationLayer ?? 0) * TILE_PIXELS;
  if (item.depthPhase !== 'surface') return item.footY + lift;
  return lift === 0 ? LAID_FIRST : item.footY + lift - LAID_AHEAD_ROWS * TILE_PIXELS;
}

export enum WorldItemKind {
  Static, Player, Npc, Merchant, RogueEnemy, Boat, CombatTarget, Hive, Placeable,
}
export interface WorldItemIdentity {
  readonly hash: number;
  readonly debug: string;
  readonly kind: WorldItemKind;
  order: number;
  seen: number;
  /** How far the cover round the player is open, and since when; see player-cover.ts. */
  opened?: number;
  openedAt?: number;
}
const kinds: Readonly<Record<string, WorldItemKind>> = {
  player: WorldItemKind.Player, npc: WorldItemKind.Npc, merchant: WorldItemKind.Merchant,
  'rogue-enemy': WorldItemKind.RogueEnemy, boat: WorldItemKind.Boat,
  'combat-target': WorldItemKind.CombatTarget, hive: WorldItemKind.Hive, placeable: WorldItemKind.Placeable,
};
/** Hash is identity only. Lexical ranks preserve the previous locale ordering,
 * including when two strings have equal hashes or new identities stream in. */
export class WorldItemIdentities {
  private readonly byName = new Map<string, WorldItemIdentity>();
  private readonly ordered: WorldItemIdentity[] = [];
  private needsRanking = false;
  private generation = 0;
  private retired = 0;
  private peak = 0;
  constructor(private readonly retainedLimit = 4096) {}
  beginFrame(): void { this.generation++; }
  /** Retire expired projectile/streamed names. Oversized active queues keep their
   * item-owned ranks for this draw but retain no identity cache across frames. */
  finishFrame(): void {
    let write = 0;
    for (const identity of this.ordered) {
      if (identity.seen === this.generation) this.ordered[write++] = identity;
      else { this.byName.delete(identity.debug); this.retired++; }
    }
    this.ordered.length = write;
    if (write > this.retainedLimit) { this.retired += write; this.clear(); }
  }
  get diagnostics() { return { retained: this.byName.size, limit: this.retainedLimit, retired: this.retired, peak: this.peak }; }
  get(name: string): WorldItemIdentity {
    const existing = this.byName.get(name);
    if (existing !== undefined) { existing.seen = this.generation; return existing; }
    let hash = 2166136261;
    for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
    const identity = { hash: hash >>> 0, debug: name,
      kind: kinds[name.slice(0, name.indexOf(':'))] ?? WorldItemKind.Static, order: -1, seen: this.generation };
    this.ordered.push(identity);
    this.needsRanking = true;
    this.byName.set(name, identity);
    this.peak = Math.max(this.peak, this.byName.size);
    return identity;
  }
  /** Rank once after all producers enqueue. Re-ranking the suffix on every
   * insertion makes a cold or over-budget camera quadratic in visible items. */
  prepareOrder(): void {
    if (!this.needsRanking) return;
    this.ordered.sort((a, b) => a.debug.localeCompare(b.debug));
    let rank = 0;
    for (let i = 0; i < this.ordered.length; i++) {
      const current = this.ordered[i]!;
      if (i && this.ordered[i - 1]!.debug.localeCompare(current.debug) !== 0) rank++;
      current.order = rank;
    }
    this.needsRanking = false;
  }
  clear(): void { this.byName.clear(); this.ordered.length = 0; this.needsRanking = false; }
}
export function prepareWorldDepthItem(item: WorldDepthItem, identities: WorldItemIdentities): void {
  const identity = item.sortIdentity ?? identities.get(item.debugTie ?? String(item.tie));
  const phase = item.depthPhase === 'surface' ? 0 : item.depthPhase === 'boundary' ? 1 : 2;
  const depth = item.footY + (item.depthOffset ?? 0);
  // Two packed numeric keys separate plane/underlay and depth-bin/phase.
  // Keep exact fractional depth within a bin: packing must not round actors
  // across a cliff boundary or let phase override a smaller actual foot Y.
  const mutable = item as { kind: WorldItemKind; tie: number; debugTie: string;
    sortIdentity: WorldItemIdentity; sortRow: number; sortPlane: number; sortKey: number; sortDepth: number };
  mutable.kind = identity.kind;
  mutable.tie = identity.hash;
  mutable.debugTie = identity.debug;
  mutable.sortIdentity = identity;
  mutable.sortRow = worldMapY(item);
  mutable.sortPlane = (item.elevationLayer ?? 0) * 2 + (phase === 0 ? 0 : 1);
  mutable.sortKey = Math.floor(depth * 16) * 4 + phase;
  mutable.sortDepth = depth;
}
type PreparedDepthFields = Pick<WorldDepthItem, 'sortKey' | 'sortRow' | 'sortPlane' | 'sortDepth' | 'sortIdentity'>;
export function comparePreparedWorldDepthItems(left: PreparedDepthFields, right: PreparedDepthFields): number {
  const a = left.sortKey!, b = right.sortKey!;
  return left.sortRow! - right.sortRow! || left.sortPlane! - right.sortPlane! || Math.floor(a / 4) - Math.floor(b / 4)
    || left.sortDepth! - right.sortDepth! || (a & 3) - (b & 3)
    || compareIdentities(left.sortIdentity!, right.sortIdentity!);
}
// Standalone comparisons can happen before the queue has been finalized.
function compareIdentities(a: WorldItemIdentity, b: WorldItemIdentity): number {
  return a.order < 0 || b.order < 0 ? a.debug.localeCompare(b.debug) : a.order - b.order;
}
