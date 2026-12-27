import { noiseWaves, TILE_SIZE_FIXED, type NoiseWaves } from '@orchard/sim';

/** The marks over the heads of enemies: a question while they wonder, a cry when they are sure.
 * Animals get none. They lift their heads and turn to you, and a golden question mark over a frog reads as a quest.
 * One would see it in their faces. The world says what they do; this only remembers when it changed. */
export type WatchMark = 'ask' | 'alarm';
/** How long the cry stands over a head. */
export const ALARM_MARK_MS = 1_200;
/** What an enemy does that has noticed nobody. */
export const CALM_ACTIVITIES: ReadonlySet<string> = new Set(['watching', 'turning', 'strolling', 'suspicious']);
const WONDERS: ReadonlySet<string> = new Set(['suspicious', 'searching']);
/** Moments that say nothing about whether it has noticed somebody. */
const SILENT: ReadonlySet<string> = new Set(['idle', 'dormant', 'defeated', 'returning', 'asleep']);

export interface Watcher { readonly id: bigint; readonly health: number; readonly wanderDirection: string }

/** Who can get a mark at all: those that come for you, not the animals that run away. */
export function markedWatchers<T extends { readonly id: bigint }>(
  npcs: Iterable<T>, enemies: { get(id: bigint): unknown } | undefined,
): T[] {
  return enemies === undefined ? [] : [...npcs].filter((npc) => enemies.get(npc.id) !== undefined);
}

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

/** How long a call can be read. */
export const CALL_MS = 2_000;
interface Calls { readonly wonders: readonly string[]; readonly sure: readonly string[]; readonly calms: readonly string[] }
/** The words over a head: a call when a mood changes, so that nobody who plays without sound misses it. When several change
 * at once, one of them calls; the marks stand over all of them. */
export class WatchCalls {
  readonly #moods = new Map<bigint, { readonly mood: 'calm' | WatchMark; readonly said?: { readonly text: string; readonly until: number }; readonly count: number }>();
  #quietUntil = -Infinity;

  observe(watchers: Iterable<Watcher & { readonly x: number; readonly y: number }>, marks: ReadonlyMap<bigint, WatchMark>, callsOf: (id: bigint) => Calls | undefined, now: number): readonly { readonly id: bigint; readonly text: string; readonly x: number; readonly y: number }[] {
    const said: { id: bigint; text: string; x: number; y: number }[] = [], about = new Set<bigint>();
    for (const watcher of watchers) {
      const { id, health, wanderDirection } = watcher;
      if (health <= 0) continue;
      about.add(id);
      // The cry stands for a moment only; who fights on is still sure.
      const calm = CALM_ACTIVITIES.has(wanderDirection) && wanderDirection !== 'suspicious' || SILENT.has(wanderDirection);
      const mood = marks.get(id) ?? (calm ? 'calm' : 'alarm'), before = this.#moods.get(id);
      let entry = before ?? { mood, count: Number(id % 7n) };
      if (before !== undefined && before.mood !== mood) {
        const calls = callsOf(id), words = calls === undefined ? undefined : mood === 'ask' ? calls.wonders : mood === 'alarm' ? calls.sure : before.mood === 'ask' ? calls.calms : undefined;
        const heard = words !== undefined && (now >= this.#quietUntil || before.said !== undefined && now < before.said.until);
        if (heard) this.#quietUntil = now + CALL_MS;
        entry = { mood, count: before.count + 1, ...(!heard ? {} : { said: { text: words[before.count % words.length]!, until: now + CALL_MS } }) };
      }
      this.#moods.set(id, entry);
      if (entry.said !== undefined && now < entry.said.until) said.push({ id, text: entry.said.text, x: watcher.x, y: watcher.y });
    }
    for (const id of this.#moods.keys()) if (!about.has(id)) this.#moods.delete(id);
    return said;
  }
}

const EYES = ['Plain to see', 'Harder to see', 'Well hidden', 'Hardly to be seen'] as const;
/** The sign over one's own head for whoever carries the dark lens: an eye for how hidden, waves for how loud. It shows while walking low, and by itself for a moment after a loud deed. */
export function ownSign(own: { readonly low: boolean; readonly shroud: number }, noise: { readonly reach: number; readonly loud: boolean }, hasGlass: () => boolean): { readonly icon: string; readonly label: string; readonly waves: NoiseWaves } | null {
  if (!own.low && !noise.loud || !hasGlass()) return null;
  // Round the actual hearing radius outwards, including the last fixed unit.
  const step = Math.max(0, Math.min(3, Math.trunc(own.shroud))), tiles = Math.ceil(10 * noise.reach / TILE_SIZE_FIXED) / 10;
  return { icon: `watch_eye_${step}`, waves: noiseWaves(noise.reach), label: `${EYES[step]!}, ${noise.reach <= 0 ? 'not to be heard' : `heard ${tiles} ${tiles === 1 ? 'tile' : 'tiles'} away`}` };
}
