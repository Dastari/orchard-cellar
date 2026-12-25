import type { ContentRegistry } from '@orchard/sim';
import type { LoadedAsset } from '../assets.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { uiCurrency } from '../kit/components/currency.js';
import { uiSlot } from '../kit/components/inventory.js';
import { uiFlex, uiScrollArea } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { WindowFocus } from './window-focus.js';
import { WINDOW_SAID_HEIGHT, WindowSaid } from './window-said.js';

export interface GameMarketStack { readonly id: string; readonly itemKind: string; readonly itemName: string; readonly quantity: number; readonly durability: number; readonly label?: string | undefined }
/** Goods with a price for one piece. */
export interface GameMarketGood extends GameMarketStack { readonly priceBronze: bigint }
export interface GameMarketModel {
  /** Which stall it is and what shows on it: a new one opens the window at the top again. */
  readonly key: string; readonly title: string; readonly lines: readonly string[];
  /** Whose goods lie there: one's own can be taken back, those of others are bought. */
  readonly own: boolean; readonly goods: readonly GameMarketGood[];
  /** Own goods that lie on no stall. */
  readonly waiting: readonly GameMarketGood[];
  /** What renting or staying longer costs, for as many days as can be paid. */
  readonly rent: readonly { readonly days: number; readonly bronze: bigint }[];
  /** What somebody carries and may lay out, with the price a shop would pay for one; nothing for whoever rents no stall. */
  readonly bag: readonly GameMarketGood[] | null;
  readonly full: boolean; readonly mostPriceBronze: bigint; readonly purseBronze: bigint;
}
export interface GameMarketOptions {
  readonly artwork: Readonly<Record<string, LoadedAsset>>; readonly contentRegistry: () => ContentRegistry | undefined;
  /** Each settles when the world has answered; nothing else can be pressed until then. */
  readonly onRent: (days: number) => Promise<void>;
  readonly onLayOut: (stack: GameMarketStack, priceBronze: bigint) => Promise<void>;
  readonly onTakeBack: (good: GameMarketGood) => Promise<void>;
  readonly onBuy: (good: GameMarketGood, quantity: number) => Promise<void>;
  readonly onClose: () => void;
}
const WIDE = 344, LAST = 84, ID = 'market';
const STEPS = [-1_000n, -100n, -10n, -1n, 1n, 10n, 100n, 1_000n];

/** A stall of the market: what lies on it and what it costs, and for whoever rents it, laying out goods at their own price. */
export class GameMarketStall {
  readonly root: UiRoot;
  private model: GameMarketModel | null = null;
  private shown = '';
  private waiting: string | null = null;
  private chosen: { readonly id: string; readonly priceBronze: bigint } | null = null;
  private readonly list = uiScrollArea({ id: `${ID}:list`, width: 'grow', height: 'fit', gap: 6, maxHeight: uiFixed(240) });
  private readonly said = new WindowSaid(`${ID}:said`);
  private readonly window;
  private readonly keys: WindowFocus;
  constructor(art: UiKitArt, private readonly options: GameMarketOptions) {
    this.root = new UiRoot({ art, scale: 1, label: 'Market stall' });
    this.window = uiWindow({ id: ID, title: 'Market stall', frame: 'crate', onClose: () => options.onClose(), layout: { direction: 'column' },
      children: [uiFlex({ direction: 'column', width: uiFixed(WIDE), maxWidth: { mode: 'percent', fraction: 1 } }, [this.list, this.said.element])] });
    this.window.focusable = true;
    this.keys = new WindowFocus(this.root, this.window, `${ID}:`);
    this.window.setStyle({ visible: false, zLayer: 'modal' });
    this.root.mount(new UiElement({ id: `${ID}.stage`, style: { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow' }, children: [this.window],
      onKeyCapture: (event) => {
        if (this.model === null) return false;
        if (event.key === 'Escape') { if (!event.repeat) options.onClose(); return true; }
        return event.repeat === true && (event.key === 'Enter' || event.key === ' ');
      } }));
  }
  get open(): boolean { return this.model !== null; }
  /** `null` closes the window. `said` is what the game says now: the window lies over the place where it says it. */
  update(model: GameMarketModel | null, view: { readonly width: number; readonly height: number }, said: string | null = null): void {
    const opened = model !== null && this.model?.key !== model.key;
    if (model === null && this.model !== null) { this.root.input.cancelPointers(); this.root.focus.set(null); this.keys.forget(); this.shown = ''; this.chosen = null; }
    this.model = model;
    this.window.setStyle({ visible: model !== null });
    if (model === null) return;
    if (opened) { this.chosen = null; this.list.scroll.y = 0; }
    this.root.resize(view.width, view.height);
    this.window.setStyle({ maxWidth: uiFixed(Math.max(0, view.width - 8)), maxHeight: uiFixed(Math.max(0, view.height - 8)) });
    this.list.setStyle({ maxHeight: uiFixed(Math.max(48, Math.min(300, view.height - 64 - WINDOW_SAID_HEIGHT))) });
    const told = this.said.say(said);
    this.show(); if (told) this.root.arrange();
    if (opened) this.root.focus.set(this.window);
  }
  draw(context: CanvasRenderingContext2D): void { if (this.model !== null) this.root.drawInContext(context); }
  dispose(): void { this.model = null; this.root.dispose(); }

  private show(): void {
    const model = this.model!;
    // A stack that has gone is chosen no more.
    if (this.chosen !== null && !model.bag?.some(({ id }) => id === this.chosen!.id)) this.chosen = null;
    const now = JSON.stringify([model, this.waiting, this.chosen], (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value);
    if (now === this.shown) return;
    this.shown = now; this.window.setWindowTitle(model.title);
    const focused = this.root.focus.current?.id, scrolled = this.list.scroll.y;
    for (const child of [...this.list.children]) child.dispose();
    this.list.replaceChildren(this.rows(model));
    this.root.arrange(); this.list.scroll.y = Math.min(scrolled, this.list.scroll.maxY);
    this.keys.keep(focused);
  }
  private rows(model: GameMarketModel): UiElement[] {
    const line = (children: readonly UiElement[]) => uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0, padding: { left: 2, right: 2 } }, children);
    const words = (text: string) => uiFlex({ direction: 'column', width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, [uiText(text, { wrap: true, layout: { width: 'grow' } })]);
    const header = (text: string) => line([uiText(text, { role: 'header' })]), busy = this.waiting !== null;
    const slot = (stack: GameMarketStack, press?: () => void) => uiSlot({ ...(press === undefined ? {} : { id: `${ID}:stack:${stack.id}`, onPress: press, selected: this.chosen?.id === stack.id }), label: `${stack.quantity} ${stack.itemName}`,
      stack: { itemKind: stack.itemKind, quantity: stack.quantity, ...(stack.durability > 0 ? { durability: stack.durability } : {}), ...(stack.label === undefined ? {} : { label: stack.label }) }, artwork: this.options.artwork, contentRegistry: this.options.contentRegistry });
    const good = (row: GameMarketGood, back: boolean) => {
      const some = (quantity: number, label: string) => { const id = `buy:${row.id}:${quantity}`; return uiButton({ id: `${ID}:${id}`, size: 'sm', tone: 'success', label, ariaLabel: `Buy ${quantity} ${row.itemName}`,
        disabled: busy || model.purseBronze < row.priceBronze * BigInt(quantity), loading: this.waiting === id, layout: { width: 'grow' }, onPress: () => this.wait(id, () => this.options.onBuy(row, quantity)) }); };
      const id = `take:${row.id}`;
      return line([slot(row), uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [
        uiText(row.itemName, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }), uiFlex({ direction: 'row', gap: 4, align: 'center' }, [uiCurrency({ bronze: row.priceBronze }), uiText('each', { role: 'caption' })])]),
      uiFlex({ direction: 'row', gap: 4, width: uiFixed(LAST), shrink: 0 }, back
        ? [uiButton({ id: `${ID}:${id}`, size: 'sm', tone: 'neutral', label: 'Take back', ariaLabel: `Take back ${row.quantity} ${row.itemName}`, disabled: busy, loading: this.waiting === id, layout: { width: 'grow' }, onPress: () => this.wait(id, () => this.options.onTakeBack(row)) })]
        : row.quantity === 1 ? [some(1, 'Buy')] : [some(1, 'Buy 1'), some(row.quantity, 'All')])]);
    };
    return [
      ...model.lines.map(words),
      ...model.goods.map((row) => good(row, model.own)),
      ...(model.waiting.length === 0 ? [] : [header('Your goods wait here'), ...model.waiting.map((row) => good(row, true))]),
      ...(model.bag === null ? [] : [header('Lay something out'), ...this.layRows(model, model.bag, { line, words, slot, busy })]),
      ...(model.rent.length === 0 ? [] : [header(model.own ? 'Stay longer' : 'Rent this stall'), line(model.rent.map(({ days, bronze }) => {
        const id = `rent:${days}`;
        return uiFlex({ direction: 'column', gap: 2, align: 'center', width: 'grow' }, [uiButton({ id: `${ID}:${id}`, size: 'sm', tone: model.own ? 'neutral' : 'success', label: days === 1 ? '1 day' : `${days} days`, ariaLabel: `${model.own ? 'Stay' : 'Rent'} for ${days} real days`,
          disabled: busy || model.purseBronze < bronze, loading: this.waiting === id, layout: { width: 'grow' }, onPress: () => this.wait(id, () => this.options.onRent(days)) }), uiCurrency({ bronze })]);
      }))]),
    ];
  }
  /** Something out of the bag, and what one piece of it costs. The price begins at what a shop would pay. */
  private layRows(model: GameMarketModel, bag: readonly GameMarketGood[], { line, words, slot, busy }: { readonly line: (children: readonly UiElement[]) => UiElement; readonly words: (text: string) => UiElement; readonly slot: (stack: GameMarketStack, press?: () => void) => UiElement; readonly busy: boolean }): readonly UiElement[] {
    if (model.full) return [words('No more fits on the stall. Take something back, or wait until it is sold.')];
    if (bag.length === 0) return [words('You carry nothing that can be sold here.')];
    const { chosen } = this, stack = bag.find(({ id }) => id === chosen?.id), most = model.mostPriceBronze, within = (bronze: bigint) => bronze < 1n ? 1n : bronze > most ? most : bronze;
    return [
      uiFlex({ direction: 'row', wrap: true, gap: 2, width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, bag.map((row) => slot(row, () => { this.chosen = { id: row.id, priceBronze: within(row.priceBronze) }; this.show(); }))),
      ...(chosen === null || stack === undefined ? [words('Choose something from your bag. A whole stack goes at a time.')] : [
        line([uiText('For one piece', { layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }), uiCurrency({ bronze: chosen.priceBronze })]),
        uiFlex({ direction: 'row', gap: 2, width: 'grow', shrink: 0, padding: { left: 2, right: 2 } }, STEPS.map((step) => uiButton({ id: `${ID}:price:${step}`, size: 'sm', tone: 'neutral', label: step > 0n ? `+${step}` : String(step), ariaLabel: `${step > 0n ? `${step} bronze more` : `${-step} bronze less`}`,
          disabled: within(chosen.priceBronze + step) === chosen.priceBronze, layout: { width: 'grow' }, onPress: () => { this.chosen = { ...chosen, priceBronze: within(chosen.priceBronze + step) }; this.show(); } }))),
        line([uiText(stack.quantity === 1 ? 'Once it is sold' : `All ${stack.quantity} sold`, { overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }), uiCurrency({ bronze: chosen.priceBronze * BigInt(stack.quantity) }),
          uiButton({ id: `${ID}:lay`, size: 'sm', tone: 'success', label: 'Lay out', ariaLabel: `Lay out ${stack.quantity} ${stack.itemName}`, disabled: busy, loading: this.waiting === 'lay', layout: { width: uiFixed(LAST), shrink: 0 },
            onPress: () => this.wait('lay', () => this.options.onLayOut(stack, chosen.priceBronze)) })]),
      ]),
    ];
  }
  /** Shows that one thing is on its way to the world, until it has answered. */
  private wait(what: string, act: () => Promise<void>): void {
    if (this.waiting !== null || this.model === null) return;
    this.waiting = what; const done = act(); this.show();
    const settled = () => { this.waiting = null; if (this.model !== null) this.show(); };
    void done.then(settled, settled);
  }
}
