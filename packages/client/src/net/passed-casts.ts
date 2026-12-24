import type { MagicCast } from '@orchard/world-bindings/types';

/** More than a picture can miss. A window in the background draws none, and must not collect for hours. */
const KEPT = 32;

/**
 * Casts whose row has gone since the last picture. The row of a burst lives only a few ticks after its release, so a
 * slow picture can miss it whole; the stage would then take the charge for one that was broken off, and show nothing.
 */
export class PassedCasts {
  private rows: MagicCast[] = [];
  /** A row that goes before its release was broken off, and says nothing new. */
  gone(row: MagicCast): void { if (row.release > 0n) { this.rows.push(row); if (this.rows.length > KEPT) this.rows.shift(); } }
  /** Each cast once. */
  take(): readonly MagicCast[] { if (this.rows.length === 0) return NONE; const { rows } = this; this.rows = []; return rows; }
  /** Non-destructive view of recently ended casts before the frame stage consumes them. */
  peek(): readonly MagicCast[] { return this.rows.length === 0 ? NONE : this.rows; }
  clear(): void { this.rows = []; }
}
const NONE: readonly MagicCast[] = [];
