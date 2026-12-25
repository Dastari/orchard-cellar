/** How long the world may need to see a player where their own screen already shows them. */
const WAIT_MS = 1_500;

/**
 * E at a door that is in reach on the screen, while the world still sees the player a step away. It is kept until the
 * world has followed. Without it, whatever else stands there would take the key, though the door is nearer (BUG-241).
 */
export class DoorAhead {
  private wanted: { readonly door: number; readonly until: number; readonly go: () => void } | null = null;

  /** `settled` is the door in reach of the position that the world knows. */
  press(door: number, settled: number | undefined, now: number, go: () => void): void {
    this.wanted = settled === door ? null : { door, until: now + WAIT_MS, go };
    if (this.wanted === null) go();
  }
  /** Once a frame. Both are asked only while somebody waits; `ahead` is the door in reach on the screen. */
  follow(settled: () => number | undefined, ahead: () => number | undefined, now: number): void {
    const { wanted } = this;
    if (wanted === null) return;
    const there = settled() === wanted.door;
    // Walked on: they no longer want it.
    if (!there && ahead() !== wanted.door) { this.wanted = null; return; }
    // After the wait the world decides, and says why not.
    if (there || now >= wanted.until) { this.wanted = null; wanted.go(); }
  }
}
