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
import { WINDOW_SAID_HEIGHT, WindowSaid } from './window-said.js';

export interface GameBoardRow {
  readonly id: string; readonly itemKind: string; readonly itemName: string; readonly quantity: number; readonly carried: number;
  /** Who takes it, and why. */
  readonly from: string; readonly reason: string;
  readonly totalBronze: bigint; readonly done: boolean;
}
export interface GameBoardGroup { readonly title: string; readonly left: string; readonly rows: readonly GameBoardRow[] }
export interface GameBoardModel { readonly title: string; readonly groups: readonly GameBoardGroup[] }
export interface GameBoardOptions {
  readonly artwork: Readonly<Record<string, LoadedAsset>>;
  readonly contentRegistry: () => ContentRegistry | undefined;
  /** Settles when the world has answered; the row waits until then. */
  readonly onBring: (row: GameBoardRow) => Promise<void>;
  readonly onClose: () => void;
}
const WIDE = 344, SIDE = 84;

/** The notice board of a village: one line for each order, with what it pays and a button to hand it over. */
export class GameVillageBoard {
  readonly root: UiRoot;
  private model: GameBoardModel | null = null;
  private shown = '';
  private bringing: string | null = null;
  private readonly list = uiScrollArea({ id: 'village-board:list', width: 'grow', height: 'fit', gap: 6, maxHeight: uiFixed(240) });
  private readonly said = new WindowSaid('village-board:said');
  private readonly window;
  private readonly stage: UiElement;
  constructor(art: UiKitArt, private readonly options: GameBoardOptions) {
    this.root = new UiRoot({ art, scale: 1, label: 'Notice board' });
    this.window = uiWindow({ id: 'village-board', title: 'Notice board', frame: 'notice', onClose: () => options.onClose(), layout: { direction: 'column' },
      children: [uiFlex({ direction: 'column', width: uiFixed(WIDE), maxWidth: { mode: 'percent', fraction: 1 } }, [this.list, this.said.element])] });
    this.window.focusable = true;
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
    if (model === null && this.model !== null) { this.root.input.cancelPointers(); this.root.focus.set(null); this.shown = ''; }
    this.model = model;
    this.window.setStyle({ visible: model !== null });
    if (model === null) return;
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
    const model = this.model!, now = JSON.stringify([model, this.bringing], (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value);
    if (now === this.shown) return;
    this.shown = now; this.window.setWindowTitle(model.title);
    const focused = this.root.focus.current?.id, scrolled = this.list.scroll.y;
    for (const child of [...this.list.children]) child.dispose();
    this.list.replaceChildren(model.groups.length === 0 ? [uiText('Nothing hangs here now. Look again in a moment.', { wrap: true, layout: { width: 'grow' } })]
      : model.groups.flatMap((group) => [
        uiFlex({ direction: 'row', width: 'grow', padding: { left: 2, right: 2 }, shrink: 0 }, [uiText(group.title, { role: 'header', layout: { grow: 1 } }), uiText(group.left, { role: 'caption' })]),
        ...group.rows.map((row) => this.row(row)),
      ]));
    this.root.arrange(); this.list.scroll.y = Math.min(scrolled, this.list.scroll.maxY);
    // A row that was just handed over has no button any more: the window keeps the keys.
    if (focused?.startsWith('village-board:bring:')) this.root.focus.set(this.root.entries().find(({ element }) => element.id === focused && !element.disabled)?.element ?? this.window);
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
    if (this.bringing !== null || this.model === null) return;
    this.bringing = row.id; this.show();
    const settled = () => { this.bringing = null; if (this.model !== null) this.show(); };
    void this.options.onBring(row).then(settled, settled);
  }
}
