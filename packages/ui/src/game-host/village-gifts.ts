import { uiButton } from '../kit/components/button.js';
import { uiCurrency } from '../kit/components/currency.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiMeter } from '../kit/components/meter.js';
import { uiText } from '../kit/components/text.js';
import { uiFixed } from '../kit/layout/box.js';
import type { UiElement } from '../kit/runtime/element.js';

export interface GameBoardGifts {
  /** What everybody pays for now; null when all wishes stand. */
  readonly wish: { readonly name: string; readonly reason: string; readonly givenBronze: bigint; readonly costBronze: bigint } | null;
  readonly purseBronze: bigint;
  /** What can be given with one press. */
  readonly amounts: readonly { readonly bronze: bigint; readonly label: string }[];
  readonly you: { readonly totalBronze: bigint; readonly title: string | null; readonly next: { readonly title: string; readonly givenBronze: bigint } | null };
  readonly done: readonly string[];
  readonly thanks: readonly { readonly name: string; readonly title: string }[];
}

export const giftButtonId = (bronze: bigint): string => `village-board:give:${bronze}`;

/** The second page of the notice board: what the village wishes for, a few sums to give, and who is thanked. */
export function villageGiftRows(gifts: GameBoardGifts, state: { readonly asked: bigint | null; readonly waiting: boolean }, press: (bronze: bigint) => void): readonly UiElement[] {
  const line = (children: readonly UiElement[]) => uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0, padding: { left: 2, right: 2 } }, children);
  const words = (text: string) => uiFlex({ direction: 'column', width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, [uiText(text, { wrap: true, layout: { width: 'grow' } })]);
  const { wish, you } = gifts;
  return [
    ...(wish === null ? [line([uiText('Every wish is paid', { role: 'header', layout: { grow: 1 } })]), words('The village thanks you. What you give now goes into its purse.')] : [
      line([uiText(wish.name, { role: 'header', overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }), uiCurrency({ bronze: wish.costBronze })]), words(wish.reason),
      line([uiMeter({ id: 'village-board:wish', label: `${wish.name}, paid so far`, value: Number(wish.givenBronze) / Number(wish.costBronze), layout: { width: 'grow' } })]),
      line([uiText(wish.givenBronze === 0n ? 'Nobody has given yet' : 'Everybody has given', { layout: { grow: 1 } }), ...(wish.givenBronze === 0n ? [] : [uiCurrency({ bronze: wish.givenBronze })])]),
    ]),
    line(gifts.amounts.map(({ bronze, label }) => {
      const asks = state.asked === bronze;
      return uiButton({ id: giftButtonId(bronze), size: 'sm', tone: asks ? 'success' : 'neutral', label: asks ? 'Sure?' : label, ariaLabel: `${asks ? 'Sure? ' : ''}Give ${label} to the village`,
        disabled: state.waiting || gifts.purseBronze < bronze, layout: { width: 'grow' }, onPress: () => press(bronze) });
    })),
    line([uiText(you.title === null ? 'You have given' : `${you.title}. You have given`, { overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }), uiCurrency({ bronze: you.totalBronze })]),
    ...(you.next === null ? [] : [line([uiText(`${you.next.title} from`, { overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }), uiCurrency({ bronze: you.next.givenBronze })])]),
    ...(gifts.done.length === 0 ? [] : [line([uiText('Stands in the village', { role: 'header' })]), words(gifts.done.join(', '))]),
    ...(gifts.thanks.length === 0 ? [] : [line([uiText('The village thanks', { role: 'header' })]),
      ...gifts.thanks.map(({ name, title }) => line([uiText(name, { overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }), uiText(title, { role: 'caption' })]))]),
  ];
}
