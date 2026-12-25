import { layUp, stepSailing, takeOrder, type HelmOrder, type NoAnchor, type Sailing, type SailingWeather, type Ship } from '@orchard/sim/sailing';
import { SIM_STEPS_PER_AUTHORITY_TICK } from '@orchard/sim/net-timing';
import type { CollisionMap } from '@orchard/sim';

/** The ship as the world last told it. */
export interface HelmReport {
  readonly sailing: Sailing;
  /** The last order the world has taken, and the tick it took it in. */ readonly sequence: number; readonly orderTick: bigint;
  /** The tick this report is from. */ readonly tick: bigint;
}
export interface HelmSea { readonly ship: Ship; readonly water: CollisionMap; readonly keepOpen: readonly NoAnchor[]; readonly weather: SailingWeather }

/** The longest way the prediction runs ahead of the world: two seconds. */
export const MAX_LEAD_STEPS = 120;
/** A clock that is out by more than this, or has not been compared for so long, is set at once. A smaller difference is followed slowly. */
const CLOCK_JUMP = 30, DRIFT = 1 / 16, SETTLE = 1 / 4;

/**
 * The ship under the player's own hand. World and client run the same steps, so the client starts from the last report and runs it ahead to now,
 * with the orders the world has not taken yet at the moments they were given.
 *
 * "Now" comes from the orders: one given at the client's step 700 and taken in the world's step 640 puts the client 60 ahead. Between orders the
 * two clocks may drift apart, for a busy world makes fewer ticks a second. How reports arrive shows that, smoothed, so that a late one moves nothing.
 */
export class HelmPrediction {
  private step = 0;
  private orders: { readonly sequence: number; readonly step: number; readonly order: HelmOrder }[] = [];
  private measured = -1;
  /** The client's step minus the world's, for the same moment of the voyage, and the same when reports arrive. */
  private ahead: number | null = null;
  private arrival = 0;
  private sinceReport = 0;
  /** Steps under way without a word from the world. A ship at rest has nothing to report. */
  private unheard = 0;
  state: Sailing | null = null;
  /** How many steps the last report was run ahead. */ lead = 0;

  /** Notes an order as it is sent and follows it at once. */
  give(sequence: number, order: HelmOrder, sea: HelmSea): void {
    this.orders.push({ sequence, step: this.step, order });
    if (this.state !== null) this.state = this.take(this.state, order, sea);
  }

  receive({ sailing, sequence, orderTick, tick }: HelmReport, sea: HelmSea): Sailing {
    const world = Number(tick) * SIM_STEPS_PER_AUTHORITY_TICK, arrival = this.step - world, taken = this.orders.find(order => order.sequence === sequence);
    if (this.ahead === null) { this.ahead = arrival; this.arrival = arrival; }
    const drift = (arrival - this.arrival) * DRIFT;
    this.arrival += drift; this.ahead += drift;
    if (taken !== undefined && sequence !== this.measured) {
      const measured = taken.step - Number(orderTick) * SIM_STEPS_PER_AUTHORITY_TICK, out = measured - this.ahead;
      if (this.measured < 0 || this.sinceReport > CLOCK_JUMP || Math.abs(out) > CLOCK_JUMP) { this.ahead = measured; this.arrival = arrival; } else this.ahead += out * SETTLE;
      this.measured = sequence;
    }
    this.orders = this.orders.filter(order => order.sequence >= sequence);
    const waiting = this.orders.filter(order => order.sequence > sequence);
    this.lead = Math.max(0, Math.min(MAX_LEAD_STEPS, Math.round(arrival - this.ahead)));
    this.sinceReport = 0; this.unheard = 0;
    let state = sailing;
    for (let at = this.step - this.lead; at < this.step; at += 1) {
      while (waiting[0] !== undefined && waiting[0].step <= at) state = this.take(state, waiting.shift()!.order, sea);
      state = stepSailing(state, sea.ship, sea.water, sea.weather);
    }
    for (const { order } of waiting) state = this.take(state, order, sea);
    return this.state = state;
  }

  /** One sixtieth of a second. Without word from the world for too long the ship waits where it is. */
  advance(sea: HelmSea): void {
    this.step += 1; this.sinceReport += 1;
    if (this.state === null) return;
    this.unheard = this.state.speed === 0 ? 0 : this.unheard + 1;
    this.state = this.unheard > MAX_LEAD_STEPS ? layUp(this.state, sea.ship) : stepSailing(this.state, sea.ship, sea.water, sea.weather);
  }

  private take(state: Sailing, order: HelmOrder, { ship, water, keepOpen }: HelmSea): Sailing { return takeOrder(state, ship, order, () => water, keepOpen); }
}
