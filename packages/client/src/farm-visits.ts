import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED } from '@orchard/sim/state';
import type { ContentRegistry } from '@orchard/sim/content/registry';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
import { farmVisitRules, farmWay, mayComeIn, nextFarmWay, visitNow, type FarmDoorState, type FarmWay } from '@orchard/sim/farm-visits';
import type { WorldInteraction } from './world-interactions.js';

/** Visitors of farms (wiki Roadmap/Opening a Farm): what stands on the sign, what one is offered before a farm, and the knocks a farmer hears. */

export interface FarmVisitRow { readonly id: string; readonly spaceId: number; readonly account: { toHexString(): string }; readonly name: string; readonly state: string; readonly untilTick: bigint }

/** The picture of a farm sign. */
export const farmSignLook = (home: FarmDoorState | undefined): 'base' | 'friends' | 'everybody' => {
  const way = home === undefined ? 'mine' : farmWay(home);
  return way === 'mine' ? 'base' : way;
};
/** What the farmer reads once the way has changed, and what is offered to change it to. */
export const FARM_WAY_WORDS: Readonly<Record<FarmWay, { readonly now: string; readonly offer: string }>> = {
  mine: { now: 'Only those who work here come in now', offer: 'Only my own people' },
  friends: { now: 'Friends are welcome now', offer: 'Friends are welcome' },
  everybody: { now: 'Everybody is welcome now', offer: 'Everybody is welcome' },
};

export interface FarmGateView {
  readonly registry: ContentRegistry; readonly home: FarmDoorState & { readonly spaceId: number };
  readonly role: string | null; readonly belongs: boolean; readonly tick: bigint; readonly visit: FarmVisitRow | undefined;
}
/** What E does on the plot of a farm, for whoever stands there. */
export function farmGateOffer(view: FarmGateView): { readonly prompt: string; readonly does: 'enter' | 'knock' | 'wait' } {
  if (mayComeIn(farmWay(view.home), view.role, view.belongs, view.visit, view.tick)) return { prompt: view.belongs && view.role !== 'guest' ? 'Enter the farm' : 'Visit the farm', does: 'enter' };
  if (farmVisitRules(view.registry)?.knocking !== true) return { prompt: 'The farm is closed', does: 'wait' };
  const now = visitNow(view.visit, view.tick);
  return now === 'asked' ? { prompt: 'You knocked. Somebody may come', does: 'wait' } : now === 'refused' ? { prompt: 'Not today', does: 'wait' } : { prompt: 'Knock', does: 'knock' };
}

export interface FarmDoorView {
  readonly registry: ContentRegistry; readonly spaceId: number; readonly player: { readonly x: number; readonly y: number }; readonly tick: bigint;
  /** The farm one stands on, its land, house or cellar; `own` for its owner. */
  readonly home: (FarmDoorState & { readonly spaceId: number; readonly ownerName: string }) | undefined; readonly own: boolean;
  readonly visits: Iterable<FarmVisitRow>;
  readonly placeables: Iterable<{ readonly id: bigint; readonly kind: string; readonly definitionId: string; readonly tileX: number; readonly tileY: number; readonly spaceId: number; readonly carriedBy?: unknown }>;
}
export const SIGN_REACH_FIXED = 26 * FIXED_UNITS_PER_PIXEL;
/** Those who stand before this farm and wait for an answer, the first first. */
export const knocksAt = (view: Pick<FarmDoorView, 'home' | 'visits' | 'tick'>): readonly FarmVisitRow[] => [...view.visits]
  .filter((visit) => visit.spaceId === view.home?.spaceId && visitNow(visit, view.tick) === 'asked').sort((one, two) => one.untilTick < two.untilTick ? -1 : 1);

export function farmVisitInteractions(view: FarmDoorView, actions: { readonly choose: (way: FarmWay, success: string) => void; readonly answer: (visit: FarmVisitRow) => void; readonly say: (message: string) => void }): WorldInteraction<never>[] {
  const offered: WorldInteraction<never>[] = [], { home, player } = view;
  if (home === undefined) return offered;
  const way = farmWay(home), next = nextFarmWay(way);
  if (view.spaceId === home.spaceId) for (const row of view.placeables) {
    if (row.spaceId !== view.spaceId || row.carriedBy !== undefined || placeableObjectDefinition(view.registry, row)?.components.farming?.visitSign !== true) continue;
    offered.push({ kind: 'farm-sign', stableId: `farm-sign:${row.id}`, x: (row.tileX + 0.5) * TILE_SIZE_FIXED, y: (row.tileY + 0.5) * TILE_SIZE_FIXED, reachFixed: SIGN_REACH_FIXED,
      prompt: view.own ? `[E] ${FARM_WAY_WORDS[next].offer}` : '[E] Read the sign',
      activate: view.own ? () => actions.choose(next, FARM_WAY_WORDS[next].now) : () => actions.say(`${home.ownerName}'s farm. ${FARM_WAY_WORDS[way].now}.`) });
  }
  // From anywhere on the farm, but only while nothing else in reach wants the key.
  const [first] = view.own ? knocksAt(view) : [];
  if (first !== undefined) offered.push({ kind: 'farm-knock', stableId: `farm-knock:${first.id}`, x: player.x, y: player.y, last: true, prompt: `[E] ${first.name} knocks`, activate: () => { actions.answer(first); } });
  return offered;
}

/** Tells of every knock once, and of the answer to one's own. */
export class FarmKnocks {
  #seen = new Map<string, string>();
  observe(visits: Iterable<FarmVisitRow>, ownAccount: string | null, tick: bigint): readonly { readonly words: string; readonly kind: 'info' | 'success' }[] {
    const news: { words: string; kind: 'info' | 'success' }[] = [], seen = new Map<string, string>();
    for (const visit of visits) {
      const now = visitNow(visit, tick), mine = visit.account.toHexString() === ownAccount;
      if (now === null) continue;
      seen.set(visit.id, now);
      if (this.#seen.get(visit.id) === now) continue;
      if (now === 'asked' && !mine) news.push({ words: `${visit.name} knocks at your farm`, kind: 'info' });
      else if (now === 'visit' && mine) news.push({ words: 'You may come in', kind: 'success' });
      else if (now === 'refused' && mine) news.push({ words: 'Not today', kind: 'info' });
    }
    this.#seen = seen;
    return news;
  }
}
