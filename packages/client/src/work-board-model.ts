import { TILE_SIZE_FIXED, tileTargetWithinFixedReach, fillNames, type ContentRegistry } from '@orchard/sim';
import type { UiWorkAction, UiWorkBoardModel, UiWorkCart, UiWorkJob, UiWorkPlace, UiWorkSupper } from '@orchard/ui/game';
import { dishLabel, innServiceMarker, type InnDish, type InnServiceProjection } from '../../sim/src/living/inn-service.js';
import type { Offer } from '../../sim/src/living/shortage-contracts.js';
import { seatActionForViewer } from './inn-service.js';
import { jobWords, minutesLeft, within } from './shortage-contracts.js';
import { dishNote, mealNote, supperHeadline, supperLines, supperVoices } from './supper-words.js';

/** What a press on the board means: an order for the town (`town`), a step of a shipment (`cart`), or saying no to a job, which
 * only this player's own board remembers (`aside`). */
export type WorkOrder = { readonly kind: 'town'; readonly action: string } | { readonly kind: 'cart'; readonly action: string } | { readonly kind: 'aside'; readonly job: string } | { readonly kind: 'job'; readonly job: string; readonly action: Offer['actions'][number] };
export interface WorkShipment { readonly lotId: string; readonly status: string; readonly destination: string; readonly atQuay?: boolean }
export type WorkRegistry = Pick<ContentRegistry, 'npcs' | 'items' | 'definitions'>;

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** Places go by the names people use; nobody reads numbers off a map. */
export function placeName(registry: WorkRegistry, id: string): string | undefined {
  const named = (text: string) => fillNames(text, registry.definitions);
  return { landing: 'the ferry landing', kitchen: named('{first:npc:willow_cook}’s kitchen'), farm: named('{first:npc:willow_resident_farmer}’s farm'), willowharbour: 'Willowharbour' }[id];
}
export function workName(registry: WorkRegistry, id: string): string {
  return registry.npcs.get(id)?.displayName ?? registry.items.get(`item:${id}`)?.displayName ?? placeName(registry, id) ?? id.replaceAll('_', ' ');
}
const JOB_ACTIONS: Readonly<Record<Offer['actions'][number], UiWorkAction>> = { accept: { id: 'accept', label: 'Take it', tone: 'success' }, pickup: { id: 'pickup', label: 'Collect it', tone: 'success' }, complete: { id: 'complete', label: 'Hand it over', tone: 'success' },
  cancel: { id: 'cancel', label: 'Give it up', tone: 'danger' }, return: { id: 'return', label: 'Give it back', tone: 'success' } };

export function workJob(offer: Offer, registry: WorkRegistry, tick: number, aside: boolean,
  position?: { x: number; y: number; spaceId: number }): UiWorkJob {
  const target = offer.freight?.next;
  const inReach = !target || (position?.spaceId === 0 && tileTargetWithinFixedReach(position.x, position.y, target, 2 * TILE_SIZE_FIXED));
  const actions = inReach ? offer.actions : offer.actions.filter(a => a !== 'pickup' && a !== 'complete');
  const name = (id: string) => workName(registry, id), words = jobWords(offer, name), can = (action: Offer['actions'][number]) => offer.actions.includes(action);
  const next = offer.status === 'returning' ? `Take it back to ${name(offer.destination)}. There is no pay for it.` : offer.status !== 'yours' ? undefined
    : can('pickup') && offer.pickupSite ? `Next: collect it at ${name(offer.pickupSite)}.` : can('complete') ? `Next: hand it over at ${name(offer.destination)}.` : undefined;
  const press = (action: UiWorkAction): UiWorkAction => ({ ...action, id: JSON.stringify({ kind: 'job', job: offer.shortageId, action: action.id }) });
  const no = (label: string): UiWorkAction => ({ id: JSON.stringify({ kind: 'aside', job: offer.shortageId }), label, tone: 'neutral' });
  return { id: offer.shortageId, itemKind: offer.item, title: words.title, way: words.way, asks: `For ${name(offer.issuer)}`, bronze: offer.budgetBronze, status: offer.status,
    ...(offer.status === 'returning' ? {} : { time: offer.freight && offer.status === 'open'
      ? `${offer.freight.deliveryMinutes} minutes from taking the job` : `${within(minutesLeft(offer, tick))} left` }), ...(next ? { next } : {}),
    ...(offer.freight && offer.status === 'yours' ? { extra: 'When time runs out the load goes back unpaid.' } : {}),
    ...(offer.unlock && offer.status !== 'returning' ? { extra: `You can also learn the ${name(offer.unlock.id)} ${offer.unlock.kind}.` } : {}),
    ...(aside ? { aside: true, actions: [no('Look again')] } : { actions: [...actions.map(action => press(JOB_ACTIONS[action])), ...(can('accept') ? [no('Not for me')] : [])] }) };
}

const town = (label: string, action: string, tone?: UiWorkAction['tone'], short?: string): UiWorkAction => ({ id: JSON.stringify({ kind: 'town', action }), label, ...(short ? { short } : {}), ...(tone ? { tone } : {}) });
/** The work nobody asks for by name, by the place it is done at. */
export function workPlaces(registry: WorkRegistry, here: (site: 'kitchen' | 'landing' | 'farm') => boolean): readonly UiWorkPlace[] {
  const place = (id: 'kitchen' | 'landing' | 'farm', actions: readonly UiWorkAction[]): UiWorkPlace => ({ id, name: sentence(placeName(registry, id)!), here: here(id), actions });
  return [
    place('kitchen', [town('Take the fish job', 'accept'), town('Hand over 3 fish', 'receipt'), town('Serve supper', 'serve'), town('Give 1 orchard tea', 'stock/tea'), town('Take the lunch job', 'lunch/accept'), town('Hand over lunch', 'lunch/receipt'), town('Serve lunch', 'lunch/serve')]),
    place('landing', [town('Collect 3 fish', 'dispatch'), town('Give the fish back', 'return'), town('Give 3 raw fish', 'stock'), { ...town('Sell 1 apple', 'sell/apple'), bronze: 1 }, { ...town('Sell 1 pear', 'sell/pear'), bronze: 1 }]),
    place('farm', [town('Plant 2 carrot and 1 potato seed', 'plant', undefined, 'Plant 3 seeds'), town('Harvest and seal', 'harvest'), town('Open the barrel', 'open'), town('Make lunch', 'cook'), town('Fill up the inn', 'restock'), town('Collect lunch', 'lunch/dispatch'), town('Give the lunch back', 'lunch/return')]),
    { id: 'anywhere', name: 'Give up work', here: true, actions: [town('Give up the fish job', 'refuse', 'danger', 'No fish job'), town('Give up the lunch job', 'lunch/refuse', 'danger', 'No lunch job')] },
  ];
}

/** Goods sent by cart and boat, a step at a time. `null` where there is nothing to say. */
export function workCart(shipment: WorkShipment | null, stable: boolean): UiWorkCart | null {
  const under = shipment !== null && !['collected', 'recovered'].includes(shipment.status);
  if (!stable && !under) return null;
  const step = (label: string, action: string, tone?: UiWorkAction['tone']): UiWorkAction => ({ id: JSON.stringify({ kind: 'cart', action }), label, ...(tone ? { tone } : {}) });
  if (!under) return { text: 'Send two apples by cart and boat. Stand close to Bramble and choose the harbour.', actions: [step('Bell Lake', 'orchard'), step('Cinderwake', 'cinderwake')] };
  const port = shipment.destination === 'orchard' ? 'the north coast of Bell Lake' : 'Cinderwake';
  switch (shipment.status) {
    case 'cart_in_transit': return { text: 'Bramble is pulling your apples to the pier.', actions: [step('Back to the stable', 'cancel', 'danger')] };
    case 'returning_by_cart': return { text: 'Bramble is bringing your apples back to the stable.', actions: [] };
    case 'staged_at_quay': return { text: 'Bring your boat to the pier of Willowharbour.', actions: [step('Load two apples', 'load', 'success'), step('Call it off', 'cancel', 'danger')] };
    case 'aboard_ship': return { text: `Two apples are aboard. Sail to ${port}.`, actions: [step('Unload', 'unload', 'success')] };
    case 'cancelled': case 'delivered': return { text: `Your apples wait at ${shipment.status === 'delivered' ? port : shipment.atQuay ? 'the pier of Willowharbour' : 'the stable'}.`, actions: [step('Collect the apples', 'collect', 'success')] };
    default: return { text: 'Your apples are on their way.', actions: [] };
  }
}

const PHASES: Readonly<Record<InnServiceProjection['seats'][number]['phase'], string>> = { booked: 'Booked', seated: 'Waits for food', served: 'Has food', eating: 'Eats', paid: 'Has paid', dirty: 'To be cleared', cleared: 'Free', turned_away: 'Went home hungry' };
const MOODS: Readonly<Record<InnServiceProjection['nellMood'], string>> = { content: 'content', busy: 'busy', strained: 'in a hurry', worried: 'worried' };
export function workSupper(now: InnServiceProjection, speaker?: string): UiWorkSupper {
  const cook = now.dialogue.find(line => line.speakerId === 'npc:willow_cook')?.speakerName ?? 'Kitchen';
  return { headline: supperHeadline(now), lines: supperLines(now),
    good: now.delivery.status === 'missed' || now.delivery.status === 'late' ? 'needs' : 'working', served: `${now.counts.mealsServed} of ${now.targetBookings} served`, mood: `${cook}: ${MOODS[now.nellMood]}`,
    dishes: now.menu.dishes.map(dish => ({ name: dish.label, note: dishNote(dish.dish, dish.available, now), bronze: dish.priceBronze, sprite: dish.sprite, out: dish.status === 'sold_out' })),
    seats: now.seats.map(seat => { const [, table, place] = /^table-(\w+)-seat-(\w+)$/u.exec(seat.seatId) ?? [], action = seatActionForViewer(seat, now);
      return { id: seat.seatId, name: table && place ? `Table ${table}, seat ${place}` : sentence(seat.seatId.replaceAll('-', ' ')), state: seat.phase === 'booked' && !seat.guestLabel ? PHASES.cleared : PHASES[seat.phase],
        guest: seat.guestLabel ? `${seat.guestLabel}${seat.dish ? `, ${dishLabel(seat.dish as InnDish)}` : ''}` : seat.turnedAwayReason ? 'A guest' : 'Nobody yet',
        ...(seat.phase === 'eating' ? { eaten: seat.eatProgress } : {}), ...(seat.provenanceSummary ? { note: mealNote(seat.provenanceSummary) } : {}), ...(action ? { action: town(action.label, action.action, 'success') } : {}) }; }),
    voices: supperVoices(now, speaker) };
}

const NEWS: Readonly<Record<string, string>> = { 'Fire lit. Check after two minutes.': 'The fire is lit. Look again after two minutes.', 'Serve supper to reopen orders.': 'Supper stands ready. Serve it, then there is new work.', 'Insufficient funds': 'The inn cannot pay for fish just now.', 'Landing needs fish': 'The ferry landing needs fish.',
  'Lunch needed': 'The inn needs lunch.', 'Crops planted · allow 15 min': 'The farm has planted. It takes 15 minutes.', 'Barrel sealed · allow 30 min': 'The barrel is sealed. It takes 30 minutes.' };
const LUNCH: Readonly<Record<string, string>> = { queued: 'soon', offered: 'to be had', assigned: 'to be collected', carrying: 'on its way', returning: 'goes back' };
/** The lines the world writes under its orders, as names with numbers and sentences: no ticks, no numbers of orders. */
export function townStores(notice: string, registry: WorkRegistry): Required<Pick<UiWorkBoardModel, 'stores' | 'news'>> {
  const stores: { name: string; value: string }[] = [], news: string[] = [], name = (id: string) => workName(registry, id);
  const bin = (id: string) => ({ 'farm:lunch': 'Lunches at the farm', 'inn:pantry': 'Lunches at the inn' })[id] ?? sentence(name(id));
  for (const line of notice.split(innServiceMarker, 1)[0]!.split('\n')) {
    let match = /^Landing (\d+)\/(\d+) raw fish · kitchen (\d+) raw · (\d+) cooked · (\d+) served · (\d+) bronze$/u.exec(line);
    if (match) { stores.push({ name: 'Raw fish at the ferry landing', value: `${match[1]} of ${match[2]}` }, { name: 'Raw fish in the kitchen', value: match[3]! }, { name: 'Cooked fish', value: match[4]! }, { name: 'Suppers served', value: match[5]! }, { name: 'Money of the inn', value: `${match[6]} bronze` }); continue; }
    match = /^Orchard tea (\d+)\/(\d+) · ([^·]*)/u.exec(line);
    if (match) { stores.push({ name: 'Orchard tea', value: `${match[1]} of ${match[2]}` }); const [, cups] = /^(\d+) brewing/u.exec(match[3]!) ?? []; news.push(`Tea: ${cups ? `${cups} cups are brewing` : match[3]!.trim().toLowerCase()}.`);
      const [, apples, pears] = /apples (\d+) · pears (\d+)/u.exec(line) ?? []; if (apples) stores.push({ name: 'Fruit of the merchant', value: `${apples} apples, ${pears} pears` }); continue; }
    match = /^Farm lunch · (\d+) bronze · (.*)$/u.exec(line);
    if (match) { const phase = Object.keys(LUNCH).find(key => match![2]!.split(' ').includes(key)); if (phase) stores.push({ name: 'Lunch for the inn', value: `${match[1]} bronze, ${match[2]!.includes('(yours)') ? 'your job, ' : match[2]!.includes('(taken)') ? 'taken, ' : ''}${LUNCH[phase]}` }); continue; }
    if (/^\S+ \d+\/\d+( · \S+ \d+\/\d+)*$/u.test(line)) { for (const part of line.split(' · ')) { const [, id, have, room] = /^(\S+) (\d+)\/(\d+)$/u.exec(part)!; stores.push({ name: bin(id!), value: `${have} of ${room}` }); } continue; }
    match = /^Last receipt \S+ · (\d+) (\S+) · (\d+) bronze (.*)$/u.exec(line);
    if (match) { news.push(`Last delivery: ${match[1]} ${name(match[2]!)}, ${match[3]} bronze ${match[4]}.`); continue; }
    if (line.startsWith('Care · ')) { for (const part of line.slice(7).split(' · ')) { const cut = part.lastIndexOf(' '); stores.push({ name: bin(part.slice(0, cut)), value: part.slice(cut + 1) }); } continue; }
    // Orders stand on the board itself; what carries a tick or the number of an order is for the world, not for people.
    if (line === '' || /\btick \d|\/\d+ (queued|offered|assigned|carrying|returning)\b|\bno order\b| supper · /u.test(line)) continue;
    let rest = line; for (const [said, plain] of Object.entries(NEWS)) if (rest.includes(said)) { news.push(plain); rest = rest.replace(said, ''); }
    const money = /(?:^|· )(\d+) bronze$/u.exec(rest); if (money) { stores.push({ name: 'Money of the farm', value: `${money[1]} bronze` }); rest = rest.replace(money[0], ''); }
    rest = rest.split(' · ').map(part => part.trim()).filter(Boolean).join(', '); if (rest) news.push(`${sentence(rest.replaceAll('_', ' '))}${/[.!?]$/u.test(rest) ? '' : '.'}`);
  }
  return { stores, news };
}
