import { GALE, HEADING_TURN, anchorRefusal, headingBetween, headingPicture, windAt, type AnchorRefusal, type Helm, type HelmOrder, type NoAnchor, type Sailing, type SailingWeather, type Ship } from '@orchard/sim/sailing';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim/state';
import type { CollisionMap, Direction, Vec2Fixed } from '@orchard/sim';
import type { ShipHelm as ShipHelmTableRow } from '@orchard/world-bindings/types';
import type { UiHelmModel } from '@orchard/ui/game';
import { HelmPrediction, type HelmReport, type HelmSea } from './net/helm-prediction.js';

/** The way a ship is steered is settled when its pilot boards it: the setting may change on board, but takes effect the next time. */
export class SteeringChoice {
  private boatId: bigint | null = null; private chosen = false; private told = false;
  /** Whether the ship this player is on goes by the new helm. */
  use(boatId: bigint | null, wanted: boolean): boolean {
    if (boatId !== this.boatId) { this.boatId = boatId; this.chosen = wanted; this.told = false; }
    return boatId !== null && this.chosen;
  }
  /** True once, when the setting has been changed on board. */
  changed(wanted: boolean): boolean {
    if (this.boatId === null || wanted === this.chosen) { this.told = false; return false; }
    const news = !this.told; this.told = true;
    return news;
  }
}
/** How long the ship on the screen takes back to its true place: a tenth of a second for the usual pixels, half a second after a break in the line. */
export const glideSeconds = ({ from, to }: Correction): number => Math.max(.1, Math.min(.5, Math.hypot(from.x - to.x, from.y - to.y) / FIXED_UNITS_PER_PIXEL / 200));

/** The row `ship_helm` of the world, as far as the helm needs it. */
export interface ShipHelmRow extends Sailing { readonly sequence: number; readonly orderTick: bigint; readonly authorityTick: bigint }
export interface HelmView {
  readonly boatId: bigint;
  /** The ship as it is fitted out; null for a rowing boat. */ readonly ship: Ship | null;
  /** The world's row for this boat, and whether this player is the one at its helm. */ readonly row: ShipHelmRow | null; readonly mine: boolean;
  readonly direction: Direction | 'idle';
  readonly water: CollisionMap; readonly keepOpen: readonly NoAnchor[]; readonly weather: SailingWeather;
}
export const helmRow = (row: ShipHelmTableRow): ShipHelmRow => row as ShipHelmTableRow & Pick<Sailing, 'steer' | 'pole' | 'anchor'>;
export type SendHelm = (boatId: bigint, sequence: number, order: HelmOrder) => void;

/** The world saw the ship somewhere else than the prediction. */
export interface Correction { readonly from: Vec2Fixed; readonly to: Vec2Fixed }

const REPEAT_STEPS = 60, ASK_AGAIN_STEPS = 120;
const goesUp = (direction: Direction | 'idle') => direction === 'up' || direction === 'upLeft' || direction === 'upRight';
const goesDown = (direction: Direction | 'idle') => direction === 'down' || direction === 'downLeft' || direction === 'downRight';
const sideways = (direction: Direction | 'idle'): Helm => /left$/iu.test(direction) ? -1 : /right$/iu.test(direction) ? 1 : 0;

/**
 * Turns the movement keys into orders for a ship: a press up or down sets one step more or less sail, left and right hold the rudder, and holding
 * down with the sails furled pushes the ship astern with the pole. Orders are worked out from what the ship does, not from what was ordered before,
 * so a sail that the world has lowered stays down until the player raises it.
 */
export class ShipHelm {
  private prediction = new HelmPrediction();
  private boatId: bigint | null = null;
  private sequence = 0; private last: HelmOrder | null = null;
  private quiet = 0; private asked = 0;
  private seen = ''; private manned = false;
  private wasUp = false; private wasDown = false; private pushing = false;
  private taps = 0; private wantsAnchor: Helm = 0; private tying = false;
  private sea: HelmSea | null = null;

  constructor(private readonly send: SendHelm) {}

  get state(): Sailing | null { return this.manned ? this.prediction.state : null; }
  /** The ship this player is on, while it goes by this helm. */
  get boat(): bigint | null { return this.boatId; }
  get ship(): Ship | null { return this.sea?.ship ?? null; }

  /** A key that went down, for one that is let go again before the next step looks. */
  tap(direction: 'up' | 'down'): void { if (this.manned) this.taps += direction === 'up' ? 1 : -1; }
  /** Lets the anchor go or hauls it up. Says why not when it may not go down here. */
  anchor(): AnchorRefusal | null {
    const { state, sea } = this;
    if (state === null || sea === null || state.anchor === 'raising') return 'busy';
    if (state.anchor !== 'up') { this.wantsAnchor = -1; return null; }
    const refusal = anchorRefusal(state, sea.ship, sea.water, sea.keepOpen);
    if (refusal === null) this.wantsAnchor = 1;
    return refusal;
  }
  /** Whether the anchor would be refused here, for the picture of it. */
  get anchorRefused(): boolean { const { state, sea } = this; return state !== null && sea !== null && state.anchor === 'up' && anchorRefusal(state, sea.ship, sea.water, sea.keepOpen) !== null; }
  /** Lowers the sails for somebody who wants to get off. Setting a sail again takes that back. */
  tieUp(): void { this.tying = true; }
  /** True once: the ship lies still and its pilot still wants to get off. */
  tiedUp(): boolean { if (!this.tying || this.state === null || this.state.speed !== 0) return false; this.tying = false; return true; }
  underWay(): boolean { const { state, ship } = this; return state !== null && ship !== null && Math.abs(state.speed) > ship.poleSpeed; }

  /** One sixtieth of a second. `null` when nobody sails here: on foot, on a horse, in a rowing boat. */
  update(view: HelmView | null): { readonly state: Sailing | null; readonly corrected: Correction | null } | null {
    const ship = view?.ship ?? null;
    if (view === null || ship === null) { if (this.boatId !== null) this.leave(); return null; }
    if (view.boatId !== this.boatId) { this.leave(); this.boatId = view.boatId; }
    const sea = this.sea = { ship, water: view.water, keepOpen: view.keepOpen, weather: view.weather };
    const corrected = this.hear(view, sea);
    if (!this.manned) this.takeHelm(view, sea);
    else this.steer(view.direction, sea);
    this.prediction.advance(sea);
    return { state: this.state, corrected };
  }

  private leave(): void {
    this.prediction = new HelmPrediction(); this.boatId = null; this.sea = null; this.last = null; this.manned = false;
    this.sequence = 0; this.asked = 0; this.quiet = 0; this.seen = ''; this.taps = 0; this.wantsAnchor = 0; this.pushing = false; this.tying = false;
  }
  private hear({ row, mine, direction }: HelmView, sea: HelmSea): Correction | null {
    if (row === null || !mine) { if (this.manned) { this.manned = false; this.prediction = new HelmPrediction(); this.asked = 0; } return null; }
    const now = `${row.authorityTick}:${row.sequence}`;
    if (this.manned && now === this.seen) return null;
    this.seen = now; this.sequence = Math.max(this.sequence, row.sequence);
    const before = this.manned ? this.prediction.state : null;
    if (!this.manned) { this.manned = true; this.taps = 0; this.wasUp = goesUp(direction); this.wasDown = goesDown(direction); }
    const report: HelmReport = { sailing: row, sequence: row.sequence, orderTick: row.orderTick, tick: row.authorityTick };
    const after = this.prediction.receive(report, sea);
    return before === null || (before.x === after.x && before.y === after.y) ? null : { from: before, to: after };
  }
  private takeHelm({ row }: HelmView, sea: HelmSea): void {
    if (this.asked > 0) { this.asked = (this.asked + 1) % ASK_AGAIN_STEPS; return; }
    this.asked = 1; this.sequence = Math.max(this.sequence, row?.sequence ?? 0);
    this.give({ throttle: sea.ship.neutral, steer: 0, pole: 0, anchor: 0 }, sea);
  }
  private steer(direction: Direction | 'idle', sea: HelmSea): void {
    const { ship } = sea, state = this.prediction.state!, up = goesUp(direction), down = goesDown(direction);
    let presses = this.taps;
    if (presses === 0) presses = (up && !this.wasUp ? 1 : 0) - (down && !this.wasDown ? 1 : 0);
    this.taps = 0;
    if (presses > 0) this.tying = false; else if (this.tying) presses = ship.neutral - state.throttle;
    // The pole only for a press that began with the sails down, or lowering the sail for a moment too long would push the ship astern.
    if (!down) this.pushing = false; else if (!this.wasDown) this.pushing = state.throttle === ship.neutral;
    this.wasUp = up; this.wasDown = down;
    const free = state.anchor === 'up' && this.wantsAnchor !== 1;
    const throttle = free ? Math.max(ship.neutral, Math.min(ship.throttle.length - 1, state.throttle + presses)) : state.throttle;
    const order: HelmOrder = { throttle, steer: sideways(direction), pole: free && this.pushing && throttle === ship.neutral ? -1 : 0, anchor: this.wantsAnchor };
    this.wantsAnchor = 0;
    if (order.anchor !== 0 || order.throttle !== state.throttle || order.steer !== state.steer || order.pole !== state.pole) { this.give(order, sea); return; }
    this.quiet += 1;
    // Whatever moves the ship has to be asked for again and again, or a lost connection would leave it sailing.
    if (this.quiet >= REPEAT_STEPS && (state.throttle !== ship.neutral || state.steer !== 0 || state.pole !== 0)) {
      this.quiet = 0;
      this.send(this.boatId!, this.sequence, this.last ?? order);
    }
  }
  private give(order: HelmOrder, sea: HelmSea): void {
    this.sequence += 1; this.quiet = 0; this.last = order;
    this.prediction.give(this.sequence, order, sea);
    this.send(this.boatId!, this.sequence, order);
  }
}

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
const SAILS: Readonly<Record<string, string>> = { furled: 'Sails down', half: 'Half sail', full: 'Full sail' };
const ANCHORS = { up: '', falling: 'anchor going down', down: 'at anchor', raising: 'anchor coming up' } as const;
/** What one feels on deck without any instrument: high waves first, then a stream, then the wind. */
function windOnDeck(state: Sailing, weather: SailingWeather): string {
  if ((weather.swell?.(state) ?? 0) >= GALE) return 'waves running high';
  const { wind, stream } = windAt(weather, state);
  if (stream !== null && stream.part >= 500) {
    const along = Math.abs(headingBetween(state.heading, stream.heading));
    if (along <= HEADING_TURN / 6) return 'with the stream';
    if (along >= HEADING_TURN / 3) return 'wrong way in a stream';
  }
  const off = Math.abs(headingBetween(state.heading, wind));
  return off <= HEADING_TURN / 8 ? 'wind from behind' : off < HEADING_TURN * 3 / 8 ? 'wind from the side' : 'wind from ahead';
}
function doing(state: Sailing, ship: Ship): string {
  const words = ANCHORS[state.anchor] || (state.pole === 0 ? SAILS[ship.throttleIds[state.throttle] ?? ''] ?? '' : 'Pushing astern');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}
/** What the helm display shows. */
export function helmModel(state: Sailing, ship: Ship, weather: SailingWeather, compass: boolean, anchorRefused: boolean): UiHelmModel {
  const words = doing(state, ship);
  return { heading: state.heading / HEADING_TURN, windFrom: (windAt(weather, state).wind / HEADING_TURN + .5) % 1, steer: state.steer, compass, anchorRefused,
    sail: Math.max(0, Math.min(2, state.throttle - ship.neutral)) as UiHelmModel['sail'], anchor: state.anchor === 'falling' ? 'dropping' : state.anchor,
    words: state.anchor === 'up' ? `${words}, ${windOnDeck(state, weather)}` : words };
}
/** One line for screens too small for the display. Course and winds by name only for a captain with a compass (UI-D6). */
export function helmLine(state: Sailing, ship: Ship, weather: SailingWeather, compass: boolean): string {
  const from = POINTS[(headingPicture(windAt(weather, state).wind, 8) + 4) % 8]!;
  return `${doing(state, ship)}, ${compass ? `heading ${POINTS[headingPicture(state.heading, 8)]!}, wind from the ${from}` : windOnDeck(state, weather)}`;
}
/** What the sea does to a ship, told as it begins. A stream is explained once in a visit, the crew speaks each time it takes in sail. */
export class SeaNews {
  private inStream = false; private explained = false; private throttle = 0; private high = false;
  tell(state: Sailing | null, ship: Ship | null, weather: SailingWeather): string | null {
    if (state === null || ship === null) { this.inStream = false; this.high = false; this.throttle = 0; return null; }
    const high = (weather.swell?.(state) ?? 0) >= GALE, taken = this.throttle > ship.waves.sail && state.throttle === ship.waves.sail && high && !this.high;
    const part = weather.streams?.(state)?.part ?? 0, entered = !this.inStream && part >= 500;
    this.high = high; this.throttle = state.throttle; this.inStream = this.inStream ? part > 0 : entered;
    if (taken) return 'The waves run too high for full sail. The crew takes it in';
    if (!entered || this.explained) return null;
    this.explained = true;
    return 'A wind stream. It carries every ship that sails with it';
  }
}
/** How to steer, told once on the first ship of a visit. On a phone nobody has keys. */
export const helmHint = (touch: boolean): string => touch ? 'Drag the tiller to steer, tap the sails' : 'W and S set the sails, A and D steer';
export const ANCHOR_REFUSALS: Readonly<Record<AnchorRefusal, string>> = {
  no_anchor: 'This boat has no anchor', busy: 'The anchor is still moving', too_deep: 'Too deep for the anchor here. Try closer to land',
  ferry: 'The ferry needs this water', harbour_mouth: 'Other ships need this way into the harbour',
};
