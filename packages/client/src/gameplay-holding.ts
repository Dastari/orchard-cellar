import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import type { HoldState } from '@orchard/ui/wardrobe';

/**
 * When a thing is in the hand and when it is on the back (wiki: Roadmap/How People Hold Things). It comes out for a use or an
 * aim and goes back four seconds after the last one. Nothing asks the world for this: the action of a player and the arrows
 * in the air are public, so everybody works out the same for everybody.
 */
export const READY_TICKS = 4 * AUTHORITY_HZ;
/** The hand is over the shoulder this long: on the way out, within the first moment of the use itself, and on the way back. */
const TAKE_TICKS = .1 * AUTHORITY_HZ, PUT_TICKS = .16 * AUTHORITY_HZ;
/** A bow that nobody has seen shot is taken as drawn no longer than this. */
const LONGEST_DRAW_TICKS = 30 * AUTHORITY_HZ;
/** Somebody comes into view: an older draw than this is over. */
const FRESH_TICKS = AUTHORITY_HZ;
const USE = /^(swing_|blow_|water$|fish_|ranged_weapon$)/;
export function isUse(actionKind: string): boolean { return USE.test(actionKind); }

export interface HoldingInput {
  readonly kind: string;
  readonly actionKind: string;
  readonly startedTick: bigint;
  /** The action can still be seen; for the player themselves also their bow that is being drawn. */
  readonly acting: boolean;
  readonly casting: boolean;
  readonly tick: number;
}
interface Memory { kind: string; /** Last tick of use. */ used: number; /** When it was taken out. */ taken: number; stamp: bigint; seen: number }

/** One entry for every player that is drawn. */
export class HoldingMemory {
  readonly #players = new Map<string, Memory>();
  readonly #shots = new Map<string, bigint>();
  /** Start of the draw that somebody is in. */
  readonly #draws = new Map<string, bigint>();

  /** Arrows of this moment: their owners have shot. A row can vanish before its shot is drawn, so the last one is kept. */
  observeShots(projectiles: Iterable<{ readonly owner: { toHexString(): string }; readonly spawnedTick: bigint }>): void {
    for (const { owner, spawnedTick } of projectiles) { const id = owner.toHexString(); if (spawnedTick > (this.#shots.get(id) ?? -1n)) this.#shots.set(id, spawnedTick); }
  }
  /** Whether another player still draws the bow. The world marks the draw and the shot with the same action; only a shot has an arrow.
   * An arrow can be missed, but a new start straight after a draw is always the shot: whoever gives up a draw has no action in between. */
  drawing(id: string, actionKind: string, startedTick: bigint, tick: number): boolean {
    if (actionKind !== 'ranged_weapon') { this.#draws.delete(id); return false; }
    const draw = this.#draws.get(id); if (draw !== undefined && draw < startedTick) { this.#draws.delete(id); this.#shots.set(id, startedTick); }
    if ((this.#shots.get(id) ?? -1n) >= startedTick - 1n) return false;
    const age = tick - Number(startedTick), known = this.#players.get(id);
    const drawing = age < (known !== undefined && (known.stamp === startedTick || known.seen >= tick - FRESH_TICKS) ? LONGEST_DRAW_TICKS : FRESH_TICKS);
    if (drawing) this.#draws.set(id, startedTick); return drawing;
  }
  /** In the hand at the last look. Who holds a bow ready looks where they aim, everybody else where they walk. */
  out(id: string, kind: string, tick: number): boolean { const memory = this.#players.get(id); return memory !== undefined && memory.kind === kind && tick - memory.used <= READY_TICKS; }
  update(id: string, { kind, actionKind, startedTick, acting, casting, tick }: HoldingInput): HoldState {
    let memory = this.#players.get(id); const using = casting || acting && isUse(actionKind);
    // Who comes into view may have worked a moment ago; who changes the thing in hand has not used the new one yet.
    if (memory === undefined) this.#players.set(id, memory = { kind, used: isUse(actionKind) ? Number(startedTick) : -Infinity, taken: -Infinity, stamp: startedTick, seen: tick });
    else if (memory.kind !== kind) { memory.kind = kind; memory.used = -Infinity; }
    memory.stamp = startedTick; memory.seen = tick;
    if (using) { if (tick - memory.used > READY_TICKS) memory.taken = tick; memory.used = Math.max(memory.used, tick); return tick - memory.taken < TAKE_TICKS ? 'reach' : 'ready'; }
    const since = tick - memory.used; return since <= READY_TICKS ? 'ready' : since <= READY_TICKS + PUT_TICKS ? 'reach' : 'rest';
  }
  forget(id: string): void { this.#players.delete(id); this.#shots.delete(id); this.#draws.delete(id); }
}
