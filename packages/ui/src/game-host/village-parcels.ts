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
export interface GameBoardParcels {
  readonly incoming: readonly GameParcel[]; readonly sent: readonly GameParcel[];
  readonly friends: readonly { readonly id: string; readonly name: string }[];
  /** What somebody carries and may send, a whole stack at a time. */
  readonly bag: readonly GameParcelStack[];
  readonly postageBronze: bigint; readonly purseBronze: bigint; readonly travelMinutes: number;
  /** No more of the own parcels fit into the post. */
  readonly full: boolean;
}
export interface GameParcelChoice { readonly friend: string | null; readonly stack: string | null }
export interface GameParcelHands {
  readonly artwork: Readonly<Record<string, LoadedAsset>>; readonly contentRegistry: () => ContentRegistry | undefined;
  readonly waiting: string | null;
  readonly choose: (choice: Partial<GameParcelChoice>) => void; readonly send: () => void; readonly take: (id: string) => void;
}

const LAST = 84;

/** The page of the notice board with the post: what came, what is on its way, and something to send. */
export function villageParcelRows(parcels: GameBoardParcels, choice: GameParcelChoice, hands: GameParcelHands): readonly UiElement[] {
  const line = (children: readonly UiElement[]) => uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0, padding: { left: 2, right: 2 } }, children);
  const many = (gap: number, children: readonly UiElement[]) => uiFlex({ direction: 'row', wrap: true, gap, width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, children);
  const header = (text: string) => line([uiText(text, { role: 'header' })]);
  const words = (text: string) => uiFlex({ direction: 'column', width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, [uiText(text, { wrap: true, layout: { width: 'grow' } })]);
  const slot = (stack: GameParcelStack, press?: () => void) => uiSlot({ ...(press === undefined ? {} : { id: `village-board:stack:${stack.id}`, onPress: press, selected: choice.stack === stack.id }), label: `${stack.quantity} ${stack.itemName}`,
    stack: { itemKind: stack.itemKind, quantity: stack.quantity, ...(stack.durability > 0 ? { durability: stack.durability } : {}) }, artwork: hands.artwork, contentRegistry: hands.contentRegistry });
  const parcel = (label: string) => (row: GameParcel) => line([slot(row),
    uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [
      uiText(`${row.quantity} ${row.itemName}`, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }), uiText(row.caption, { overflow: 'ellipsis', layout: { width: 'grow' } })]),
    uiButton({ id: `village-board:take:${row.id}`, size: 'sm', tone: label === 'Take' && row.ready ? 'success' : 'neutral', label, ariaLabel: `${label}: ${row.quantity} ${row.itemName}`,
      disabled: !row.ready || hands.waiting !== null, loading: hands.waiting === row.id, layout: { width: uiFixed(LAST), shrink: 0 }, onPress: () => hands.take(row.id) })]);
  const friend = parcels.friends.find(({ id }) => id === choice.friend), stack = parcels.bag.find(({ id }) => id === choice.stack);
  return [
    ...(parcels.incoming.length === 0 ? [] : [header('For you'), ...parcels.incoming.map(parcel('Take'))]),
    ...(parcels.sent.length === 0 ? [] : [header('Sent by you'), ...parcels.sent.map(parcel('Take back'))]),
    header('Send something'),
    ...(parcels.friends.length === 0 ? [words('Parcels go to friends. Ask somebody to be your friend first.')]
      : parcels.full ? [words('No more of your parcels fit into the post. Wait until one is taken.')]
      : parcels.bag.length === 0 ? [words('You carry nothing that can be sent.')] : [
        many(4, parcels.friends.map(({ id, name }) => uiButton({ id: `village-board:friend:${id}`, size: 'sm', tone: choice.friend === id ? 'primary' : 'neutral', label: name, ariaLabel: `To ${name}`, layout: { shrink: 0 }, onPress: () => hands.choose({ friend: id }) }))),
        many(2, parcels.bag.map((row) => slot(row, () => hands.choose({ stack: row.id })))),
        line([
          uiText(friend === undefined ? 'Choose who gets it' : stack === undefined ? `Choose something for ${friend.name}` : `${stack.quantity} ${stack.itemName} to ${friend.name}`, { overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }),
          uiCurrency({ bronze: parcels.postageBronze }),
          uiButton({ id: 'village-board:send', size: 'sm', tone: 'success', label: 'Send', ariaLabel: 'Send the parcel', loading: hands.waiting === 'send', disabled: friend === undefined || stack === undefined || hands.waiting !== null || parcels.purseBronze < parcels.postageBronze,
            layout: { width: uiFixed(LAST), shrink: 0 }, onPress: () => hands.send() })]),
        words(`It is there in ${parcels.travelMinutes} minutes and waits as long as it has to. A whole stack goes at a time.`),
      ]),
  ];
}
