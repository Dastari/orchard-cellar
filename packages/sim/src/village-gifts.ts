import type { BoardGiftFields, VillageBoardContentDefinition } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { villageBoards } from './village-board.js';

/** Gifts to a village (wiki Systems/Village Board): everybody pays together for one thing after the other, and it then
 * stands in the village for all. A gift brings nothing back but thanks: a title, by all an account has ever given. */
export interface VillageWorkState { readonly id: string; readonly givenBronze: bigint; readonly doneMicros: bigint | undefined }

export const villageWorkKey = (board: VillageBoardContentDefinition, gift: Pick<BoardGiftFields, 'id'>): string => `${board.id.slice('balance:'.length)}/${gift.id}`;

export function villageWorkByKey(registry: ContentRegistry, key: string): { readonly board: VillageBoardContentDefinition; readonly gift: BoardGiftFields } | null {
  for (const board of villageBoards(registry)) for (const gift of board.fields.gifts) if (villageWorkKey(board, gift) === key) return { board, gift };
  return null;
}

/** How many titles somebody has who gave this much: zero for none, else the place in the list of titles, counted from one. */
export function villageRank(board: VillageBoardContentDefinition, totalBronze: bigint): number {
  return board.fields.thanks.filter(({ givenBronze }) => totalBronze >= BigInt(givenBronze)).length;
}

/** The first wish that is not paid yet, in the order of the content; null when all of them stand. */
export function openVillageWork(board: VillageBoardContentDefinition, works: readonly VillageWorkState[]): BoardGiftFields | null {
  return board.fields.gifts.find((gift) => works.find(({ id }) => id === villageWorkKey(board, gift))?.doneMicros === undefined) ?? null;
}

/** What a gift does. What is more than the wish needs goes on to the next one, and after the last into the purse of the village: no coin is refused, none comes back. */
export function planVillageGift(input: {
  readonly board: VillageBoardContentDefinition; readonly works: readonly VillageWorkState[]; readonly nowMicros: bigint;
  readonly amountBronze: bigint; readonly balanceBronze: bigint; readonly givenBefore: bigint;
}): { readonly ok: true; readonly works: readonly VillageWorkState[]; readonly nextBalanceBronze: bigint; readonly totalBronze: bigint; readonly rank: number } | { readonly ok: false; readonly code: string } {
  const { board, nowMicros, amountBronze, balanceBronze } = input;
  if (amountBronze < BigInt(board.fields.leastGiftBronze)) return { ok: false, code: 'gift_too_small' };
  if (amountBronze > balanceBronze) return { ok: false, code: 'insufficient_funds' };
  const works: VillageWorkState[] = [];
  let left = amountBronze;
  for (const gift of board.fields.gifts) {
    if (left === 0n) break;
    const id = villageWorkKey(board, gift), old = input.works.find((work) => work.id === id), given = old?.givenBronze ?? 0n, cost = BigInt(gift.costBronze);
    if (old?.doneMicros !== undefined) continue;
    // A wish that became cheaper than what lies in it already takes nothing more.
    const part = given >= cost ? 0n : left < cost - given ? left : cost - given;
    left -= part;
    works.push({ id, givenBronze: given + part, doneMicros: given + part >= cost ? nowMicros : undefined });
  }
  const totalBronze = input.givenBefore + amountBronze;
  return { ok: true, works, nextBalanceBronze: balanceBronze - amountBronze, totalBronze, rank: villageRank(board, totalBronze) };
}
