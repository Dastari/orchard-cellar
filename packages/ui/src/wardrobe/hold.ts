import type { WardrobeArt } from './art.js';
import { blowSheets, lookSheets } from './layers.js';
import type { WardrobeLook } from './look.js';

/** Head-and-shoulders subset used for small portraits so they never wait on a tool, quiver or shield. */
export function bustLook(look: WardrobeLook): WardrobeLook {
  return { ...look, held: undefined, quiver: undefined, worn: { ...look.worn, shield: undefined } };
}

/**
 * True when every 1x sheet this look needs is loaded in `art`.
 * Checks every sheet without short-circuiting so all missing sheets start loading in parallel
 * and loaded sheets stay hot in the cache.
 */
export function lookReady(look: WardrobeLook, art: WardrobeArt): boolean {
  const { wardrobe } = art;
  if (wardrobe === undefined) { void art.load().catch(() => undefined); return false; }
  const sheets = lookSheets(look, wardrobe);
  let ready = true;
  for (const sheet of sheets) if (!art.has(sheet)) ready = false;
  return ready;
}

/**
 * Warms 1x sheets for a look that may be chosen next (for example one arrow away in the book).
 * Skips work when the index has not arrived yet or when the sheet cache is near its budget.
 */
export function prefetchLook(look: WardrobeLook, art: WardrobeArt): void {
  const { wardrobe } = art;
  if (wardrobe === undefined || art.bytes >= art.budget * 0.75) return;
  for (const sheet of lookSheets(look, wardrobe)) void art.request(sheet, 1);
}

/** Fetches the blows of the weapon in the hand before the first one is struck: until then nobody needs them. */
export function prefetchBlows(look: WardrobeLook, art: WardrobeArt): void {
  const { wardrobe } = art;
  if (look.held === undefined || wardrobe === undefined || art.bytes >= art.budget * 0.75) return;
  const sheets = blowSheets(look, wardrobe); for (const sheet of sheets) void art.request(sheet, 1);
  // The fine pictures too, where the memory has room, or the first blow would be drawn coarse for a moment.
  if (sheets.length > 0) art.redrawn(sheets);
}

/**
 * Remembers the last complete wardrobe look per subject key so a figure keeps its old look
 * while a new look's sheets load, then switches cleanly in one frame.
 */
export class LookHold {
  readonly #shown = new Map<string, WardrobeLook>();
  /** For whom the blows were fetched last, and with what in the hand. */
  readonly #armed = new Map<string, string>();
  constructor(readonly art: WardrobeArt, readonly limit = 128) {}

  get size(): number { return this.#shown.size; }

  /** Last complete look remembered for `key`, if any. */
  peek(key: string): WardrobeLook | undefined { return this.#shown.get(key); }

  /**
   * Returns `wanted` once every sheet it needs is loaded. While any sheet of `wanted` is still
   * loading, starts fetching all missing sheets and returns the last complete look for `key`
   * (or an optional `seed` look if complete), falling back to `wanted` only when no complete look exists yet.
   */
  resolve(key: string, wanted: WardrobeLook, seed?: () => WardrobeLook | undefined): WardrobeLook {
    if (lookReady(wanted, this.art)) {
      this.#remember(key, wanted);
      return wanted;
    }
    const previous = this.#shown.get(key);
    if (previous !== undefined && lookReady(previous, this.art)) {
      this.#remember(key, previous);
      return previous;
    }
    const seeded = seed?.();
    if (seeded !== undefined && lookReady(seeded, this.art)) {
      this.#remember(key, seeded);
      return seeded;
    }
    return wanted;
  }

  forget(key: string): void { this.#shown.delete(key); this.#armed.delete(key); }
  clear(): void { this.#shown.clear(); this.#armed.clear(); }

  #remember(key: string, look: WardrobeLook): void {
    // Looks are made anew for every frame, so what counts is what is worn and held.
    const armed = look.held?.design === undefined ? '' : [look.held.design, ...Object.values(look.worn ?? {}).map(({ piece }) => piece)].join(); if (this.#armed.get(key) !== armed) { this.#armed.set(key, armed); prefetchBlows(look, this.art); }
    this.#shown.delete(key);
    this.#shown.set(key, look);
    if (this.#shown.size > this.limit) this.forget(this.#shown.keys().next().value!);
  }
}
