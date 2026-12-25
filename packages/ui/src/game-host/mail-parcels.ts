import type { ContentRegistry } from '@orchard/sim';
import type { LoadedAsset } from '../assets.js';
import { uiButton } from '../kit/components/button.js';
import { uiCurrency } from '../kit/components/currency.js';
import { uiSlot } from '../kit/components/inventory.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiFixed } from '../kit/layout/box.js';
import type { UiElement } from '../kit/runtime/element.js';

export interface GameParcelStack { readonly id: string; readonly itemKind: string; readonly itemName: string; readonly quantity: number; readonly durability: number }
/** A parcel in the post: who the other is and where it is now. */
export interface GameParcel extends GameParcelStack { readonly caption: string; readonly ready: boolean }
export interface GameMailParcels {
  readonly incoming: readonly GameParcel[]; readonly sent: readonly GameParcel[];
  readonly friends: readonly { readonly id: string; readonly name: string }[];
  /** Whether parcels are sent from here: at the post box of a place, not at the box of a home. */
  readonly sends: boolean;
  /** What somebody carries and may send, a whole stack at a time. */
  readonly bag: readonly GameParcelStack[];
  readonly postageBronze: bigint; readonly purseBronze: bigint; readonly travelMinutes: number; readonly express: GameMailExpress;
  /** No more of the own parcels fit into the post. */
  readonly full: boolean;
}
/** What the fast post costs on top, and how soon it is there. */
export interface GameMailExpress { readonly bronze: bigint; readonly minutes: number }
export interface GameParcelChoice { readonly friend: string | null; readonly stack: string | null; readonly express: boolean }
export interface GameParcelHands {
  readonly artwork: Readonly<Record<string, LoadedAsset>>; readonly contentRegistry: () => ContentRegistry | undefined;
  readonly waiting: string | null;
  readonly choose: (choice: Partial<GameParcelChoice>) => void; readonly send: () => void; readonly take: (id: string) => void;
}

const LAST = 84;

/** Ordinary or fast: two buttons, the chosen one green. */
export function mailSpeedButtons(id: string, minutes: number, express: GameMailExpress, fast: boolean, choose: (fast: boolean) => void): UiElement {
  const button = (name: string, label: string, mine: boolean) => uiButton({ id: `mail:${id}:${name}`, size: 'sm', tone: fast === mine ? 'success' : 'neutral', label, layout: { width: 'grow' }, onPress: () => choose(mine) });
  return uiFlex({ direction: 'row', gap: 4, width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, [button('slow', `Ordinary, ${mailMinutes(minutes)}`, false), button('fast', `Express, ${mailMinutes(express.minutes)}`, true)]);
}
export const mailMinutes = (minutes: number): string => `${minutes} minute${minutes === 1 ? '' : 's'}`;

/** The page of the mail with the parcels: what came, what is on its way, and something to send. */
export function mailParcelRows(parcels: GameMailParcels, choice: GameParcelChoice, hands: GameParcelHands): readonly UiElement[] {
  const line = (children: readonly UiElement[]) => uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0, padding: { left: 2, right: 2 } }, children);
  const many = (gap: 2 | 4, children: readonly UiElement[]) => uiFlex({ direction: 'row', wrap: true, gap, width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, children);
  const header = (text: string) => line([uiText(text, { role: 'header' })]);
  const words = (text: string) => uiFlex({ direction: 'column', width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, [uiText(text, { wrap: true, layout: { width: 'grow' } })]);
  const slot = (stack: GameParcelStack, press?: () => void) => uiSlot({ ...(press === undefined ? {} : { id: `mail:stack:${stack.id}`, onPress: press, selected: choice.stack === stack.id }), label: `${stack.quantity} ${stack.itemName}`,
    stack: { itemKind: stack.itemKind, quantity: stack.quantity, ...(stack.durability > 0 ? { durability: stack.durability } : {}) }, artwork: hands.artwork, contentRegistry: hands.contentRegistry });
  const parcel = (label: string) => (row: GameParcel) => line([slot(row),
    uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [
      uiText(`${row.quantity} ${row.itemName}`, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }), uiText(row.caption, { overflow: 'ellipsis', layout: { width: 'grow' } })]),
    uiButton({ id: `mail:take:${row.id}`, size: 'sm', tone: label === 'Take' && row.ready ? 'success' : 'neutral', label, ariaLabel: `${label}: ${row.quantity} ${row.itemName}`,
      disabled: !row.ready || hands.waiting !== null, loading: hands.waiting === row.id, layout: { width: uiFixed(LAST), shrink: 0 }, onPress: () => hands.take(row.id) })]);
  const price = parcels.postageBronze + (choice.express ? parcels.express.bronze : 0n), friend = parcels.friends.find(({ id }) => id === choice.friend), stack = parcels.bag.find(({ id }) => id === choice.stack);
  return [
    ...(parcels.incoming.length === 0 ? [] : [header('For you'), ...parcels.incoming.map(parcel('Take'))]),
    ...(parcels.sent.length === 0 ? [] : [header('Sent by you'), ...parcels.sent.map(parcel('Take back'))]),
    header('Send something'),
    ...(!parcels.sends ? [words('Parcels go out from a post box: on the village square and at the landings.')]
      : parcels.friends.length === 0 ? [words('Parcels go to friends. Ask somebody to be your friend first.')]
      : parcels.full ? [words('No more of your parcels fit into the post. Wait until one is taken.')]
      : parcels.bag.length === 0 ? [words('You carry nothing that can be sent.')] : [
        many(4, parcels.friends.map(({ id, name }) => uiButton({ id: `mail:friend:${id}`, size: 'sm', tone: choice.friend === id ? 'success' : 'neutral', label: name, ariaLabel: `To ${name}`, layout: { shrink: 0 }, onPress: () => hands.choose({ friend: id }) }))),
        many(2, parcels.bag.map((row) => slot(row, () => hands.choose({ stack: row.id })))),
        mailSpeedButtons('parcel', parcels.travelMinutes, parcels.express, choice.express, (express) => hands.choose({ express })),
        line([
          uiText(friend === undefined ? 'Choose who gets it' : stack === undefined ? `Choose something for ${friend.name}` : `${stack.quantity} ${stack.itemName} to ${friend.name}`, { overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }),
          uiCurrency({ bronze: price }),
          uiButton({ id: 'mail:send', size: 'sm', tone: 'success', label: 'Send', ariaLabel: 'Send the parcel', loading: hands.waiting === 'send', disabled: friend === undefined || stack === undefined || hands.waiting !== null || parcels.purseBronze < price,
            layout: { width: uiFixed(LAST), shrink: 0 }, onPress: () => hands.send() })]),
        words('It waits at the other end as long as it has to. A whole stack goes at a time.'),
      ]),
  ];
}
