import { seaAhead, seaShift, type SeaPlace } from '@orchard/sim';
import type { ContentRegistry } from '@orchard/sim/content/registry';

/** The ground beyond the line is asked for this far ahead, in tiles: more than ten seconds under full sail. */
export const SEA_AHEAD_TILES = 96;
type Spaces = Pick<ContentRegistry, 'spaces'>;
interface Position { readonly x: number; readonly y: number }

/** Sailing from the sea of one space into that of another, without anybody seeing a line (wiki: Architecture/Large Lands). */
export class SeaLine {
  private asked = '';
  constructor(private readonly fetchSea: (spaceId: number, tileX: number, tileY: number) => boolean) {}

  /** Fetches the water beyond the line for whoever comes near it, once for each stretch of 64 tiles. */
  approach(registry: Spaces, at: SeaPlace): void {
    const next = seaAhead(registry, at, SEA_AHEAD_TILES); if (next === null) { this.asked = ''; return; }
    const key = `${next.spaceId}:${Math.floor(next.tileX / 64)}:${Math.floor(next.tileY / 64)}`;
    if (key !== this.asked && this.fetchSea(next.spaceId, next.tileX, next.tileY)) this.asked = key;
  }

  /** The place last shown, told in the space the ship has come into; null when somebody came there by another way than the sea. */
  static carried(registry: Spaces, from: number | null, to: number, shown: Position | undefined): Position | null {
    const shift = from === null || from === to || shown === undefined ? null : seaShift(registry, from, to);
    return shift === null ? null : { x: shown!.x + shift.x, y: shown!.y + shift.y };
  }
  /** Whether two places are near enough for one ship to have gone from the one to the other while a message was on its way. */
  static near(a: Position, b: Position, tiles = 6): boolean { return Math.hypot(a.x - b.x, a.y - b.y) <= tiles * 256; }
}
