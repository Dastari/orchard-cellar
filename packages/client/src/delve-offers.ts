import type { DelveRewardsUi } from '@orchard/ui/game';

type DelveOffer = NonNullable<Parameters<DelveRewardsUi['update']>[0]>['offers'][number];

/** The boons on offer as the window needs them. A world row also carries its 64-bit run id, which the
 * window's change check (JSON) cannot read: passing it on stopped the whole game after the first room. */
export function delveOffers(rows: Iterable<DelveOffer>): readonly DelveOffer[] {
  return [...rows].map(({ slot, upgradeId, rarity, magnitudePermille, cost }) => ({ slot, upgradeId, rarity, magnitudePermille, cost }))
    .sort((left, right) => left.slot - right.slot);
}
