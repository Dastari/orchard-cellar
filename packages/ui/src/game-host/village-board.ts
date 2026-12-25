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
import { villageGiftRows, type GameBoardGifts } from './village-gifts.js';
import { villageParcelRows, type GameBoardParcels, type GameParcelChoice, type GameParcelStack } from './village-parcels.js';
import { WindowFocus } from './window-focus.js';
import { WINDOW_SAID_HEIGHT, WindowSaid } from './window-said.js';

export interface GameBoardRow {
  readonly id: string; readonly itemKind: string; readonly itemName: string; readonly quantity: number; readonly carried: number;
  /** Who takes it, and why. */
  readonly from: string; readonly reason: string;
  readonly totalBronze: bigint; readonly done: boolean;
}
export interface GameBoardGroup { readonly title: string; readonly left: string; readonly rows: readonly GameBoardRow[] }
export interface GameBoardModel { readonly title: string; readonly groups: readonly GameBoardGroup[]; /** The second page, for a village that wishes for something. */ readonly gifts?: GameBoardGifts; /** The page with the post. */ readonly parcels?: GameBoardParcels }
export interface GameBoardOptions {
  readonly artwork: Readonly<Record<string, LoadedAsset>>;
  readonly contentRegistry: () => ContentRegistry | undefined;
  /** Settles when the world has answered; the row waits until then. */
  readonly onBring: (row: GameBoardRow) => Promise<void>;
  /** Gives coins to the village; settles when the world has answered. */
  readonly onGive?: (bronze: bigint) => Promise<void>;
  /** Sends a stack to a friend, or takes a parcel; settles when the world has answered. */
  readonly onSend?: (friend: string, stack: GameParcelStack) => Promise<void>;
  readonly onTake?: (parcel: string) => Promise<void>;
  readonly onClose: () => void;
}
const WIDE = 344, SIDE = 84;
type Page = 'orders' | 'gifts' | 'parcels';
const pagesOf = (model: GameBoardModel): readonly (readonly [Page, string])[] => [['orders', 'Orders'],
  ...(model.gifts === undefined ? [] : [['gifts', 'For the village'] as const]), ...(model.parcels === undefined ? [] : [['parcels', `Parcels${readyParcels(model.parcels)}`] as const])];
function readyParcels({ incoming }: GameBoardParcels): string { const ready = incoming.filter((parcel) => parcel.ready).length; return ready === 0 ? '' : ` ${ready}`; }

/** The notice board of a village: one line for each order, with what it pays and a button to hand it over. */
export class GameVillageBoard {
  readonly root: UiRoot;
  private model: GameBoardModel | null = null;
  private shown = '';
  private bringing: string | null = null;
  private page: Page = 'orders';
  private choice: GameParcelChoice = { friend: null, stack: null };
  /** The sum that was pressed once and asks again. */
  private asked: bigint | null = null;
  private readonly pages = uiFlex({ id: 'village-board:pages', direction: 'row', gap: 4, width: 'grow', shrink: 0, padding: { bottom: 4 } });
  private readonly list = uiScrollArea({ id: 'village-board:list', width: 'grow', height: 'fit', gap: 6, maxHeight: uiFixed(240) });
  private readonly said = new WindowSaid('village-board:said');
  private readonly window;
  private readonly keys: WindowFocus;
  private readonly stage: UiElement;
  constructor(art: UiKitArt, private readonly options: GameBoardOptions) {
    this.root = new UiRoot({ art, scale: 1, label: 'Notice board' });
    this.window = uiWindow({ id: 'village-board', title: 'Notice board', frame: 'notice', onClose: () => options.onClose(), layout: { direction: 'column' },
      children: [uiFlex({ direction: 'column', width: uiFixed(WIDE), maxWidth: { mode: 'percent', fraction: 1 } }, [this.pages, this.list, this.said.element])] });
    this.window.focusable = true;
    this.keys = new WindowFocus(this.root, this.window, 'village-board:');
    this.window.setStyle({ visible: false, zLayer: 'modal' });
    this.stage = new UiElement({ id: 'village-board.stage', style: { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow' }, children: [this.window],
      onKeyCapture: (event) => {
        if (this.model === null) return false;
        if (event.key === 'Escape') { if (!event.repeat) options.onClose(); return true; }
        return event.repeat === true && (event.key === 'Enter' || event.key === ' ');
      } });
    this.root.mount(this.stage);
  }
  get open(): boolean { return this.model !== null; }
  /** `null` closes the window. `said` is what the game says now: the window lies over the place where it says it. */
  update(model: GameBoardModel | null, view: { readonly width: number; readonly height: number }, said: string | null = null): void {
    const opened = this.model === null && model !== null;
    if (model === null && this.model !== null) { this.root.input.cancelPointers(); this.root.focus.set(null); this.keys.forget(); this.shown = ''; this.page = 'orders'; this.asked = null; this.choice = { friend: null, stack: null }; }
    this.model = model;
    this.window.setStyle({ visible: model !== null });
    if (model === null) return;
    this.root.resize(view.width, view.height);
    this.window.setStyle({ maxWidth: uiFixed(Math.max(0, view.width - 8)), maxHeight: uiFixed(Math.max(0, view.height - 8)) });
    this.list.setStyle({ maxHeight: uiFixed(Math.max(48, Math.min(300, view.height - (pagesOf(model).length === 1 ? 64 : 88) - WINDOW_SAID_HEIGHT))) });
    const told = this.said.say(said);
    this.show(); if (told) this.root.arrange();
    if (opened) this.root.focus.set(this.window);
  }
  draw(context: CanvasRenderingContext2D): void { if (this.model !== null) this.root.drawInContext(context); }
  dispose(): void { this.model = null; this.root.dispose(); }

  private show(): void {
    const model = this.model!, now = JSON.stringify([model, this.bringing, this.page, this.choice, this.asked === null ? null : String(this.asked)], (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value);
    if (now === this.shown) return;
    this.shown = now; this.window.setWindowTitle(model.title);
    const focused = this.root.focus.current?.id, scrolled = this.list.scroll.y;
    for (const child of [...this.list.children]) child.dispose();
    this.showPages(model);
    // A stack that has gone is chosen no more.
    if (!model.parcels?.bag.some(({ id }) => id === this.choice.stack)) this.choice = { ...this.choice, stack: null };
    this.list.replaceChildren(model.gifts !== undefined && this.page === 'gifts' ? villageGiftRows(model.gifts, { asked: this.asked, waiting: this.bringing !== null }, (bronze) => this.give(bronze))
      : model.parcels !== undefined && this.page === 'parcels' ? villageParcelRows(model.parcels, this.choice, { artwork: this.options.artwork, contentRegistry: this.options.contentRegistry, waiting: this.bringing,
        choose: (choice) => { this.choice = { ...this.choice, ...choice }; this.show(); }, send: () => this.send(), take: (id) => this.wait(id, () => this.options.onTake?.(id)) })
      : model.groups.length === 0 ? [uiText('Nothing hangs here now. Look again in a moment.', { wrap: true, layout: { width: 'grow' } })]
      : model.groups.flatMap((group) => [
        uiFlex({ direction: 'row', width: 'grow', padding: { left: 2, right: 2 }, shrink: 0 }, [uiText(group.title, { role: 'header', layout: { grow: 1 } }), uiText(group.left, { role: 'caption' })]),
        ...group.rows.map((row) => this.row(row)),
      ]));
    this.root.arrange(); this.list.scroll.y = Math.min(scrolled, this.list.scroll.maxY);
    this.keys.keep(focused);
  }
  private showPages(model: GameBoardModel): void {
    for (const child of [...this.pages.children]) child.dispose();
    const pages = pagesOf(model);
    this.pages.setStyle({ visible: pages.length > 1 });
    this.pages.replaceChildren(pages.length === 1 ? [] : pages.map(([page, label]) => (
      uiButton({ id: `village-board:page:${page}`, size: 'sm', tone: this.page === page ? 'success' : 'neutral', label, layout: { width: 'grow' },
        onPress: () => { this.page = page; this.asked = null; this.list.scroll.y = 0; this.show(); } }))));
  }
  private send(): void {
    const { friend, stack: chosen } = this.choice, stack = this.model?.parcels?.bag.find(({ id }) => id === chosen);
    if (friend !== null && stack !== undefined) this.wait('send', () => this.options.onSend?.(friend, stack));
  }
  /** Shows that one thing is on its way to the world, until it has answered. */
  private wait(what: string, act: () => Promise<void> | undefined): void {
    if (this.bringing !== null || this.model === null) return;
    const done = act(); if (done === undefined) return;
    this.bringing = what; this.show();
    const settled = () => { this.bringing = null; if (this.model !== null) this.show(); };
    void done.then(settled, settled);
  }
  private give(bronze: bigint): void {
    if (this.bringing !== null) return;
    if (this.asked !== bronze) { this.asked = bronze; this.show(); return; }
    this.asked = null; this.wait('gift', () => this.options.onGive?.(bronze));
  }
  private row(row: GameBoardRow): UiElement {
    const ready = row.carried >= row.quantity, waiting = this.bringing === row.id;
    const last = row.done ? uiText('Brought', { role: 'caption', align: 'center', layout: { width: uiFixed(SIDE) } })
      : uiButton({ id: `village-board:bring:${row.id}`, size: 'sm', tone: ready ? 'success' : 'neutral', label: ready ? 'Hand over' : `${row.carried} of ${row.quantity}`,
        ariaLabel: ready ? `Hand over ${row.quantity} ${row.itemName}` : `${row.itemName}: you carry ${row.carried} of ${row.quantity}`,
        disabled: !ready || this.bringing !== null, loading: waiting, layout: { width: uiFixed(SIDE) }, onPress: () => this.bring(row) });
    return uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0, padding: { left: 2, right: 2 } }, [
      uiSlot({ label: row.itemName, stack: { itemKind: row.itemKind, quantity: row.quantity }, artwork: this.options.artwork, contentRegistry: this.options.contentRegistry }),
      uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [
        uiText(`${row.quantity} ${row.itemName}`, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }),
        uiText(`${row.from}: ${row.reason}`, { wrap: true, maxLines: 2, layout: { width: 'grow' } }),
      ]),
      uiFlex({ direction: 'column', gap: 2, align: 'center', shrink: 0, width: uiFixed(SIDE) }, [uiCurrency({ bronze: row.totalBronze }), last]),
    ]);
  }
  private bring(row: GameBoardRow): void {
    this.wait(row.id, () => this.options.onBring(row));
  }
}
