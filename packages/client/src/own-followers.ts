import type { Direction } from '@orchard/sim';
import type { OwnRow } from './gameplay-own-shown.js';

/**
 * Somebody of a quest's own who walks along with the player. Design: wiki `Roadmap/Quest System`, "More kinds of steps".
 *
 * The world only says that they are with the player. Where they walk is a picture, so it is worked out here: they take
 * the way the player took, a little behind, and so never go through a wall or over water where the player did not.
 */
export interface FollowedPlayer { readonly spaceId: number; /** Where the feet of the player are, in pixels. */ readonly x: number; readonly y: number }
interface Spot { readonly x: number; readonly y: number }
interface Walker { spaceId: number; x: number; y: number; facing: Direction; moving: boolean; way: Spot[]; seen: number }

/** How far they stay behind. The second one walks behind the first. */
export const FOLLOW_GAP = 22, FOLLOW_GAP_EACH = 14;
/** Beyond this they were lost, by a door or a spell, and are simply there again. */
export const FOLLOW_LOST = 20 * 16;
/** They walk at this speed at least, in pixels a second, and faster the farther behind they are. */
const WALK = 48, CATCH_UP = 3;
/** A new step of the way is kept after this many pixels. */
const STEP = 6;
/** After a pause such as a hidden tab nobody leaps. */
const LONGEST_STEP_MS = 100;

const facingOf = (dx: number, dy: number, before: Direction): Direction => dx === 0 && dy === 0 ? before : Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';

export class OwnFollowers {
  private readonly walkers = new Map<bigint, Walker>();
  private lastMs: number | undefined; private turn = 0;

  /** Moves them for this picture. */
  step(rows: readonly OwnRow[], player: FollowedPlayer, nowMs: number): void {
    const ms = Math.max(0, Math.min(LONGEST_STEP_MS, nowMs - (this.lastMs ?? nowMs))); this.lastMs = nowMs; this.turn += 1;
    let place = 0;
    for (const row of rows) if (row.kind === 'follower') this.walk(row, player, FOLLOW_GAP + FOLLOW_GAP_EACH * place++, ms);
    for (const [id, { seen }] of this.walkers) if (seen !== this.turn) this.walkers.delete(id);
  }

  /** The rows with those who walk along where they are now. Everybody else is left as they are. */
  placed(rows: readonly OwnRow[]): readonly OwnRow[] {
    if (this.walkers.size === 0) return rows;
    return rows.flatMap((row) => {
      if (row.kind !== 'follower') return [row];
      const walker = this.walkers.get(row.npcId);
      return walker === undefined ? [] : [{ ...row, kind: 'person', along: true, spaceId: walker.spaceId, tileX: (walker.x - 8) / 16, tileY: walker.y / 16 - 1, facing: walker.facing, moving: walker.moving }];
    });
  }

  private walk(row: OwnRow, player: FollowedPlayer, gap: number, ms: number): void {
    let walker = this.walkers.get(row.npcId);
    if (walker === undefined) {
      // They set out from where they stood, when that is near.
      walker = { spaceId: row.spaceId, x: row.tileX * 16 + 8, y: (row.tileY + 1) * 16, facing: row.facing as Direction, moving: false, way: [], seen: 0 };
      this.walkers.set(row.npcId, walker);
    }
    walker.seen = this.turn;
    const away = Math.hypot(player.x - walker.x, player.y - walker.y);
    if (walker.spaceId !== player.spaceId || away > FOLLOW_LOST) {
      Object.assign(walker, { spaceId: player.spaceId, x: player.x, y: player.y, moving: false, way: [] });
      return;
    }
    if (away <= gap) { walker.moving = false; walker.way = []; return; }
    const { way } = walker, last = way.at(-1);
    if (last === undefined || Math.hypot(player.x - last.x, player.y - last.y) >= STEP) way.push({ x: player.x, y: player.y });
    // How much of the way is left until they are near enough.
    let left = -gap, from: Spot = walker;
    for (const spot of [...way, player]) { left += Math.hypot(spot.x - from.x, spot.y - from.y); from = spot; }
    let go = Math.min(left, Math.max(WALK, left * CATCH_UP) * ms / 1_000);
    walker.moving = go > 0 || walker.moving && left > 0;
    while (go > 0) {
      const next = way[0] ?? player, dx = next.x - walker.x, dy = next.y - walker.y, far = Math.hypot(dx, dy);
      if (far > 0) walker.facing = facingOf(dx, dy, walker.facing);
      if (far > go) { walker.x += dx / far * go; walker.y += dy / far * go; return; }
      walker.x = next.x; walker.y = next.y; go -= far;
      if (way.length === 0) return;
      way.shift();
    }
  }
}
