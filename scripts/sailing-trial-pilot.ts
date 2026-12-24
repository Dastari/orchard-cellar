import { TILE_SIZE_FIXED, type Vec2Fixed } from '@orchard/sim';
import { HEADING_TURN, glideLeft, headingBetween, wrapHeading, type Sailing, type Ship } from '@orchard/sim/sailing';
import type { ShipHelm } from '../packages/client/src/ship-helm.js';

/** An automatic helmsman for trials. It uses the ship only through the keys a player has: a press for more or less sail, and left and right held. */
export class TrialPilot {
  private at = 0; private slow = 0; private astern = 0; private pressed = 0;
  constructor(private readonly way: readonly Vec2Fixed[], /** How near counts as there, in tiles. */ private readonly near = 1.5) {}

  /** Lying still at the end of the way. */ arrived = false;
  /** How often it had to back off. */ backed = 0;

  /** The direction held in this step. */
  hold(helm: ShipHelm, state: Sailing, ship: Ship): 'idle' | 'left' | 'right' | 'down' {
    const far = (to: Vec2Fixed) => Math.hypot(to.x - state.x, to.y - state.y) / TILE_SIZE_FIXED;
    while (this.at < this.way.length - 1 && far(this.way[this.at]!) < 3) this.at += 1;
    const goal = this.way[this.at]!, last = this.at === this.way.length - 1, left = far(goal);
    this.pressed -= 1;
    const sail = (wanted: number) => { if (this.pressed <= 0 && state.throttle !== wanted) { helm.tap(state.throttle < wanted ? 'up' : 'down'); this.pressed = 12; } };
    if (last && left < this.near) { sail(0); this.arrived = state.speed === 0 && state.throttle === 0; return 'idle'; }
    if (this.astern > 0) { this.astern -= 1; sail(0); return state.throttle === 0 && this.pressed <= 0 ? 'down' : 'idle'; }
    this.slow = Math.abs(state.speed) < ship.poleSpeed / 2 ? this.slow + 1 : 0;
    if (this.slow > 180) { this.slow = 0; this.astern = 150; this.backed += 1; return 'idle'; }
    const bearing = wrapHeading(Math.round(Math.atan2(goal.x - state.x, state.y - goal.y) / (2 * Math.PI) * HEADING_TURN)), off = headingBetween(state.heading, bearing);
    // It comes in under half sail and lets the ship glide over the last stretch.
    if (last && glideLeft(state, ship) / TILE_SIZE_FIXED >= left - this.near / 2) sail(0);
    else sail(Math.abs(off) > HEADING_TURN / 8 || (last && left < 14) ? 1 : 2);
    return Math.abs(off) < HEADING_TURN / 90 ? 'idle' : off > 0 ? 'right' : 'left';
  }
}
