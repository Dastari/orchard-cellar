import { GAME_NAME } from '@orchard/sim/game-name';
import type { UiRect } from './geometry.js';
import type { UiTextLinkTarget } from './design-system/rich-text.js';
import type { UiKitArt } from './kit/components/art.js';
import { uiGuideBookPage } from './kit/components/character-book.js';
import { uiHelpBook, type UiHelpBookElement, type UiHelpBookOptions } from './kit/components/help-book.js';
import { scrollUiElement } from './kit/layout/scroll.js';
import { uiFixed } from './kit/layout/box.js';
import { UiRoot } from './kit/runtime/root.js';
import { centreGameBook, gameBookSize } from './quest-log.js';
export { HELP_TOPICS } from './help-topics.js';

/** The game's guide: its own chaptered book, centred in the host's bounds. */
export class HelpBook {
  readonly root: UiRoot;
  private placed: UiRect | undefined;
  private touch = false;
  private page: { readonly width: number; readonly height: number } | undefined;
  private readonly view: UiHelpBookElement;

  constructor(art: UiKitArt, onClose: () => void, onLink?: (target: UiTextLinkTarget) => void, slotArt?: UiHelpBookOptions['slotArt'], names?: UiHelpBookOptions['names']) {
    this.root = new UiRoot({ art, scale: 1, label: `${GAME_NAME} guide` });
    this.view = uiHelpBook({ art, onClose, onLink, slotArt, names });
    this.root.mount(this.view);
  }

  get chapter(): string { return this.view.chapter; }
  get topic(): string { return this.view.topic; }
  reset(): void { this.view.reset(); }
  setBounds(frame: UiRect, viewportWidth: number, viewportHeight: number, touch = false): void {
    const previousFocus = this.root.focus.current;
    this.root.resize(viewportWidth, viewportHeight);
    const page = uiGuideBookPage(viewportWidth, viewportHeight);
    const resized = !this.page || this.page.width !== page.width || this.page.height !== page.height || this.touch !== touch;
    if (resized) {
      this.page = page; this.touch = touch; this.view.setBookPage(page, touch);
    }
    const placed = centreGameBook(frame, gameBookSize(page), viewportWidth, viewportHeight);
    if (!this.placed || this.placed.x !== placed.x || this.placed.y !== placed.y || this.placed.width !== placed.width || this.placed.height !== placed.height) {
      this.placed = placed;
      this.view.setStyle({ position: 'absolute', inset: { left: uiFixed(placed.x), top: uiFixed(placed.y) },
        width: uiFixed(placed.width), height: uiFixed(placed.height) });
    }
    this.root.arrange();
    // Rotation can shorten the left leaf while the current topic remains open.
    if (touch && resized) {
      const entries = this.root.entries();
      const list = entries.find(entry => entry.element.id === 'game.help.topics')?.element;
      const row = entries.find(entry => entry.element.id === 'game.help.topic.' + this.topic)?.element;
      if (list && row && row.clip.height < row.rect.height) {
        scrollUiElement(list, 0, list.scroll.y + row.rect.y - list.contentRect.y);
        this.root.arrange();
      }
    }
    if (previousFocus && !this.root.focus.current) {
      const replacement = this.root.entries().find(entry => entry.element.id === previousFocus.id && !entry.element.disabled)?.element;
      if (replacement) this.root.focus.set(replacement); else this.view.focusBook();
      this.root.arrange();
    }
  }

  focus(): void { this.view.setStyle({ visible: true }); this.view.focusBook(); this.root.arrange(); }
  draw(context: CanvasRenderingContext2D): void { this.root.drawInContext(context); }
  dispose(): void { this.root.dispose(); }
}
