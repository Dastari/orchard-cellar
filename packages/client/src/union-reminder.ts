import type { ContentRegistry } from '@orchard/sim';
import { DUES_DAY_MICROS, farmersUnion, unionRecord, unionState, type UnionMember, type UnionState } from '@orchard/sim/farmers-union';

/** Tells a member of the farmers' union once that the dues run out, are late, or that the membership has begun to rest. */
export class UnionReminder {
  #told: UnionState | undefined;
  #scope: string | null = null;
  /** `scope` names the character and the connection: another one hears it anew. */
  observe(registry: Pick<ContentRegistry, 'balances'>, scope: string | null, guilds: Iterable<UnionMember>, nowMicros: bigint): string | null {
    if (scope !== this.#scope) { this.#scope = scope; this.#told = undefined; }
    const rules = farmersUnion(registry);
    if (scope === null || rules === null) return null;
    const record = unionRecord(rules, guilds), state = unionState(rules, record, nowMicros), before = this.#told;
    if (state === before) return null;
    this.#told = state;
    if (state === 'soon') {
      const days = Number((record!.paidUntilMicros! - nowMicros + DUES_DAY_MICROS - 1n) / DUES_DAY_MICROS);
      return `Your union dues run out in ${days === 1 ? '1 day' : `${days} days`}. Any union shop takes them`;
    }
    if (state === 'late') return 'Your union dues are late. Any union shop takes them';
    // Somebody who has let it rest is not told so at every start.
    return state === 'rests' && before !== undefined && before !== 'none' ? 'Your union membership rests. Pay again whenever you like' : null;
  }
}
