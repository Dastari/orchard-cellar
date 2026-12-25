/** The view leans towards a great foe, so that its head is not under its own plate while one stands at its feet. */
export interface LeanFoe { readonly x: number; readonly y: number; readonly high: number }
/** All in world pixels: `room` is what the plate takes at the head of the window. Shares are of the window. */
export const BOSS_LEAN = { upShare: 0.2, sideShare: 0.08, sidePull: 0.2, room: 34, easeMs: 420 } as const;

export function bossLeanTo(foe: LeanFoe | null, player: { readonly x: number; readonly y: number }, view: { readonly width: number; readonly height: number }): { readonly x: number; readonly y: number } {
  if (foe === null) return { x: 0, y: 0 };
  const hidden = player.y - view.height / 2 + BOSS_LEAN.room - (foe.y - foe.high), side = BOSS_LEAN.sideShare * view.width;
  return { x: Math.max(-side, Math.min(side, (foe.x - player.x) * BOSS_LEAN.sidePull)), y: -Math.max(0, Math.min(BOSS_LEAN.upShare * view.height, hidden)) };
}

/** Goes there softly and comes back softly. */
export class BossLean {
  private x = 0; private y = 0; private at = 0;
  next(to: { readonly x: number; readonly y: number }, now: number): { readonly x: number; readonly y: number } {
    const share = 1 - Math.exp(-Math.max(0, Math.min(100, now - this.at)) / BOSS_LEAN.easeMs); this.at = now;
    this.x += (to.x - this.x) * share; this.y += (to.y - this.y) * share;
    if (to.x === 0 && to.y === 0 && Math.hypot(this.x, this.y) < 0.25) this.x = this.y = 0;
    return { x: this.x, y: this.y };
  }
}
