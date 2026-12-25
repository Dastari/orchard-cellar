import type { ContentRegistry } from '@orchard/sim';
import type { LoadedAsset } from '../assets.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiScrollArea } from '../kit/components/containers.js';
import { uiSlot } from '../kit/components/inventory.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';

export interface GameFishBookRow {
  readonly itemKind: string; readonly name: string;
  /** When it bites, as the notebook has it in print. */
  readonly when: string;
  /** The heaviest one so far and how many, or nothing for a fish not caught yet. */
  readonly caught: { readonly heaviest: string; readonly count: number } | null;
  /** The heaviest one of everybody and whose it was, in one line. */
  readonly best: string | null;
  /** It bites at this very moment. */
  readonly now: boolean;
}
export interface GameFishBookOptions { readonly artwork: Readonly<Record<string, LoadedAsset>>; readonly contentRegistry: () => ContentRegistry | undefined; readonly onClose: () => void }

/** The Angler's Notebook: one line for each fish, when it bites and the heaviest one that was caught. */
export class GameFishBook {
  readonly root: UiRoot;
  private rows: readonly GameFishBookRow[] | null = null;
  private shown = '';
  private readonly foot = uiFlex({ direction: 'row', width: 'grow', shrink: 0, padding: { top: 4, left: 2, right: 2 } });
  private readonly list = uiScrollArea({ id: 'fish-book:list', width: 'grow', height: 'fit', gap: 6, maxHeight: uiFixed(240) });
  private readonly window;
  constructor(art: UiKitArt, private readonly options: GameFishBookOptions) {
    this.root = new UiRoot({ art, scale: 1, label: "Angler's Notebook" });
    this.window = uiWindow({ id: 'fish-book', title: "Angler's Notebook", onClose: () => options.onClose(), layout: { direction: 'column' },
      children: [uiFlex({ direction: 'column', width: uiFixed(320), maxWidth: { mode: 'percent', fraction: 1 } }, [this.list, this.foot])] });
    this.window.focusable = true;
    this.window.setStyle({ visible: false, zLayer: 'modal' });
    this.root.mount(new UiElement({ id: 'fish-book.stage', style: { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow' }, children: [this.window],
      onKeyCapture: (event) => {
        if (this.rows === null || event.key !== 'Escape') return false;
        if (!event.repeat) options.onClose(); return true;
      } }));
  }
  get open(): boolean { return this.rows !== null; }
  /** `null` closes the notebook. */
  update(rows: readonly GameFishBookRow[] | null, view: { readonly width: number; readonly height: number }): void {
    const opened = this.rows === null && rows !== null;
    if (rows === null && this.rows !== null) { this.root.input.cancelPointers(); this.root.focus.set(null); this.shown = ''; this.list.scroll.y = 0; }
    this.rows = rows;
    this.window.setStyle({ visible: rows !== null });
    if (rows === null) return;
    this.root.resize(view.width, view.height);
    this.window.setStyle({ maxWidth: uiFixed(Math.max(0, view.width - 8)), maxHeight: uiFixed(Math.max(0, view.height - 8)) });
    this.list.setStyle({ maxHeight: uiFixed(Math.max(48, Math.min(300, view.height - 84))) });
    const now = JSON.stringify(rows);
    if (now !== this.shown) {
      this.shown = now;
      for (const child of [...this.list.children, ...this.foot.children]) child.dispose();
      this.list.replaceChildren(rows.map((row) => this.row(row)));
      this.foot.replaceChildren([uiText(`${rows.filter(({ caught }) => caught !== null).length} of ${rows.length} kinds caught`, { layout: { width: 'grow' } })]);
    }
    this.root.arrange(); if (opened) this.root.focus.set(this.window);
  }
  draw(context: CanvasRenderingContext2D): void { if (this.rows !== null) this.root.drawInContext(context); }
  dispose(): void { this.rows = null; this.root.dispose(); }

  private row({ itemKind, name, when, caught, best, now }: GameFishBookRow): UiElement {
    return uiFlex({ id: `fish-book:fish:${itemKind}`, direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0, padding: { left: 2, right: 2 } }, [
      uiSlot({ label: name, stack: { itemKind, quantity: 1 }, artwork: this.options.artwork, contentRegistry: this.options.contentRegistry }),
      uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [
        uiText(name, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }), uiText(now ? `${when}. It bites now` : when, { wrap: true, maxLines: 2, layout: { width: 'grow' } }),
        ...(best === null ? [] : [uiText(best, { overflow: 'ellipsis', layout: { width: 'grow' } })])]),
      uiFlex({ direction: 'column', gap: 2, align: 'end', shrink: 0, width: uiFixed(84) }, caught === null ? [uiText('Not caught yet')] : [uiText(caught.heaviest, { role: 'header' }), uiText(`${caught.count} caught`)]),
    ]);
  }
}
