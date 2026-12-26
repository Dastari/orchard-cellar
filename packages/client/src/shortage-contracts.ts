import {
  contractMarker,
  fishActions,
  workAction,
  type WorkBoard,
} from '../../sim/src/living/shortage-contracts.js';

import { uiManyOf } from '@orchard/ui/game';
import { AUTHORITY_HZ } from '@orchard/sim';
import type { Offer, Reply } from '../../sim/src/living/shortage-contracts.js';

/** The time that is left for a job, in whole real minutes. */
export function minutesLeft(offer: Offer, tick: number): number {
  return Math.max(1, Math.ceil((offer.deadlineTick - tick) / (AUTHORITY_HZ * 60)));
}
export function within(minutes: number): string {
  if (minutes < 90) return minutes === 1 ? 'A minute' : minutes + ' minutes';
  return Math.round(minutes / 60) + ' hours';
}
/** A job in plain words: what it is about, and from where to where. */
export function jobWords(offer: Offer, name: (id: string) => string): { readonly title: string; readonly way: string } {
  const count = (item: string) => {
    const label = name(item), many = offer.freight ? uiManyOf(offer.quantity, label) : label;
    return `${offer.quantity} ${offer.freight ? many.charAt(0).toUpperCase() + many.slice(1) : label}`;
  };
  const goods = count(offer.item) + (offer.freight?.also ? ' + ' + count(offer.freight.also) : '');
  const to = name(offer.destination);
  if (offer.status === 'returning') return { title: goods, way: `Back to ${to}` };
  const way = offer.pickupSite ? `From ${name(offer.pickupSite)} to ${to}` : { delivery: 'Bring to ', gathering: 'Find it, and bring it to ', manufacturing: 'Make it for ', construction: 'Build it at ' }[offer.kind] + to;
  return { title: goods, way: offer.freight ? way + '. Take the Bell Lake ferry. Watch for danger in the woods.' : way };
}

export function readWorkNotice(notice: string, revision: number) {
  const split = notice.indexOf(contractMarker);
  const empty = { notice, offers: [] as Offer[] };
  if (split < 0) return empty;
  empty.notice = notice.slice(0, split);
  try {
    const data: WorkBoard = JSON.parse(notice.slice(split + contractMarker.length));
    if (
      !Array.isArray(data.offers) ||
      !data.offers.every(
        (o) =>
          o.revision === revision &&
          Array.isArray(o.actions) &&
          Number.isSafeInteger(o.budgetBronze) &&
          o.budgetBronze >= 0,
      )
    )
      return empty;
    return { ...empty, offers: data.offers };
  } catch {
    return empty;
  }
}

export function boardAction(offers: readonly Offer[], reply: Reply) {
  const offer = offers.find(
    (o) =>
      o.shortageId === reply.shortageId && o.revision === reply.revision && o.actions.includes(reply.action),
  );
  if (!offer) throw Error('Check the current offer');
  return offer.pickupSite && !offer.freight ? fishActions[reply.action] : workAction(reply);
}
