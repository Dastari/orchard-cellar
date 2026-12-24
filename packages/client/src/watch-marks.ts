/** The marks over the heads of enemies and shy animals: a question while they wonder, a cry when they are sure.
 * One would see it in their faces. The world says what they do; this only remembers when it changed. */
export type WatchMark = 'ask' | 'alarm';
/** How long the cry stands over a head. */
export const ALARM_MARK_MS = 1_200;
/** What an enemy does that has noticed nobody. */
export const CALM_ACTIVITIES: ReadonlySet<string> = new Set(['watching', 'turning', 'strolling', 'suspicious']);
const WONDERS: ReadonlySet<string> = new Set(['suspicious', 'searching', 'alert']);
/** Moments that say nothing about whether it has noticed somebody. */
const SILENT: ReadonlySet<string> = new Set(['idle', 'dormant', 'defeated', 'returning']);

export interface Watcher { readonly id: bigint; readonly health: number; readonly wanderDirection: string }

export class WatchMarks {
  readonly #last = new Map<bigint, { readonly unaware: boolean; readonly alarmedAt: number }>();

  /** The marks of this frame. Whoever is not named any more is forgotten. */
  observe(watchers: Iterable<Watcher>, now: number): ReadonlyMap<bigint, WatchMark> {
    const marks = new Map<bigint, WatchMark>(), about = new Set<bigint>();
    for (const { id, health, wanderDirection: activity } of watchers) {
      about.add(id);
      const before = this.#last.get(id), unaware = CALM_ACTIVITIES.has(activity) || WONDERS.has(activity);
      if (health <= 0 || SILENT.has(activity)) { this.#last.delete(id); continue; }
      const alarmedAt = !unaware && before?.unaware === true ? now : before?.alarmedAt ?? Number.NEGATIVE_INFINITY;
      if (before === undefined || before.unaware !== unaware || before.alarmedAt !== alarmedAt) this.#last.set(id, { unaware, alarmedAt });
      if (WONDERS.has(activity)) marks.set(id, 'ask');
      else if (!unaware && now - alarmedAt < ALARM_MARK_MS) marks.set(id, 'alarm');
    }
    for (const id of this.#last.keys()) if (!about.has(id)) this.#last.delete(id);
    return marks;
  }
}
