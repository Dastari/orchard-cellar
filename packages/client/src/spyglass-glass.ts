import { SPYGLASS, spyglassTurn, spyglassWay } from '@orchard/sim/spyglass';
import { spyglassViewTile } from './net/spyglass-window.js';

/** What the glass needs of the connection. The world's row alone says whether one looks, and where. */
export interface SpyglassNetwork {
  ownSpyglassLook(): { readonly way: number } | null;
  lookThroughSpyglass(way: number): Promise<void>;
  lowerSpyglass(): Promise<void>;
}
export interface SpyglassStand {
  /** The player in pixels of the world. */ readonly x: number; readonly y: number;
  readonly outside: boolean; readonly worldSizeTiles: number; readonly now: number; readonly calm: boolean;
}

const TILE = 16;
/** The world turns the glass once in this time at most; a call that comes too soon is left out there. */
const TURN_MS = SPYGLASS.turnTicks * 50, ASK_MS = 200;
/** Ways in a second. A little faster than the world turns, so the picture never falls behind. */
const PAN = 1000 / TURN_MS * 1.15;
const DIRECTIONS: Record<string, readonly [number, number]> = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], upLeft: [-1, -1], upRight: [1, -1], downLeft: [-1, 1], downRight: [1, 1],
};
const STEER = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
/** These lower the glass. */
const LOWER = new Set(['KeyE', 'KeyF', 'Escape', 'Space']);
/** These work as always: chat, the size of the picture and of the interface, and the diagnostics. */
const PASS = new Set(['Enter', 'NumpadEnter', 'Minus', 'Equal', 'NumpadSubtract', 'NumpadAdd', 'F3', 'F11']);

export function spyglassKey(code: string): 'steer' | 'lower' | 'pass' | 'swallow' {
  return STEER.has(code) ? 'steer' : LOWER.has(code) ? 'lower' : PASS.has(code) ? 'pass' : 'swallow';
}
export function facingWay(facing: string): number {
  const [right, down] = DIRECTIONS[facing] ?? DIRECTIONS['down']!;
  return spyglassWay(right, down)!;
}

/** The player's side of the spyglass: asks the world, and says for each picture where the eye is. */
export class Spyglass {
  /** One looks: the picture is far away, and the keys turn the glass. */
  looking = false;
  private shown: number | null = null;
  private way = -1;
  private frameAt = 0;
  private turnedAt = 0;
  private askedAt = -Infinity;
  private lowered = false;
  private hand: readonly [number, number] | null = null;
  constructor(private readonly network: SpyglassNetwork) {}

  raise(facing: string): Promise<void> { this.lowered = false; return this.network.lookThroughSpyglass(facingWay(facing)); }
  /** The eye is back at once; the world hears of it as soon as it can. */
  lower(): Promise<void> {
    this.lowered = true; this.looking = false; this.hand = null;
    return this.network.lowerSpyglass().catch((error: unknown) => { this.lowered = false; throw error; });
  }
  /** Where the pointer pulls, from the middle of the round, or null when it is let go. */
  pull(hand: readonly [number, number] | null): void { this.hand = this.looking ? hand : null; }

  /** The middle of the picture in pixels of the world, or null while nobody looks. */
  frame({ x, y, outside, worldSizeTiles, now, calm }: SpyglassStand): { readonly x: number; readonly y: number } | null {
    const row = outside ? this.network.ownSpyglassLook() : null;
    if (row === null) this.lowered = false;
    this.looking = row !== null && !this.lowered;
    if (row === null || this.lowered) { this.shown = null; this.hand = null; this.way = -1; return null; }
    if (row.way !== this.way) { this.way = row.way; this.turnedAt = now; }
    const round = SPYGLASS.ways, off = (row.way - (this.shown ?? row.way) + round * 1.5) % round - round / 2;
    const step = Math.max(0, now - this.frameAt) / 1000 * PAN;
    this.frameAt = now;
    this.shown = calm || this.shown === null || Math.abs(off) <= step ? row.way : (this.shown + Math.sign(off) * step + round) % round;
    const tileX = Math.floor(x / TILE), tileY = Math.floor(y / TILE), low = Math.floor(this.shown) % round, part = this.shown % 1;
    const from = spyglassViewTile(tileX, tileY, low, worldSizeTiles), to = spyglassViewTile(tileX, tileY, (low + 1) % round, worldSizeTiles);
    return { x: x + (from[0] + (to[0] - from[0]) * part - tileX) * TILE, y: y + (from[1] + (to[1] - from[1]) * part - tileY) * TILE };
  }

  /** Turns step by step towards the held keys, the stick or the pointer. */
  turn(direction: string, now: number): Promise<void> | null {
    if (!this.looking || this.way < 0) return null;
    const pull = this.hand ?? DIRECTIONS[direction] ?? null, wanted = pull === null ? null : spyglassWay(pull[0], pull[1]);
    if (wanted === null || wanted === this.way || now - this.turnedAt < TURN_MS - ASK_MS / 4 || now - this.askedAt < ASK_MS) return null;
    this.askedAt = now;
    return this.network.lookThroughSpyglass(spyglassTurn(this.way, wanted));
  }
}
