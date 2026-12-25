import type { BoardPostFields } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { runtimeItemDefinition, runtimeItemPurchaseGrant } from './content/runtime.js';
import { GRIMOIRE_CHAPTER_TAG } from './grimoire.js';
import { UNIQUE_QUEST_ITEM_TAG } from './item-containers.js';

/** Parcels (wiki Systems/Parcels): a stack that somebody leaves at the notice board for a friend, who takes it there some
 * minutes later. Nothing gets lost: it waits as long as it has to, and until it is taken the sender may take it back. */
const MINUTE_MICROS = 60_000_000n;

const NEVER_SENT: readonly string[] = [UNIQUE_QUEST_ITEM_TAG, 'container.backpack', GRIMOIRE_CHAPTER_TAG, 'magic.marked_stone'];

/** What fits into a parcel: the same things that go from hand to hand in a trade. */
export function itemFitsParcel(registry: ContentRegistry, itemKind: string): boolean {
  const definition = runtimeItemDefinition(registry, itemKind);
  return definition !== null && runtimeItemPurchaseGrant(registry, itemKind) === null && !definition.tags.some((tag) => NEVER_SENT.includes(tag));
}

/** What sending costs and when it is there, or why it cannot be sent. */
export function planParcel(input: {
  readonly post: BoardPostFields; readonly friends: boolean; readonly waiting: number; readonly balanceBronze: bigint; readonly nowMicros: bigint;
}): { readonly ok: true; readonly nextBalanceBronze: bigint; readonly arrivesMicros: bigint } | { readonly ok: false; readonly code: string } {
  const { post, balanceBronze } = input, postage = BigInt(post.postageBronze);
  if (!input.friends) return { ok: false, code: 'parcel_only_to_friends' };
  if (input.waiting >= post.mostWaiting) return { ok: false, code: 'parcels_most_waiting' };
  if (balanceBronze < postage) return { ok: false, code: 'insufficient_funds' };
  return { ok: true, nextBalanceBronze: balanceBronze - postage, arrivesMicros: input.nowMicros + BigInt(post.travelMinutes) * MINUTE_MICROS };
}
