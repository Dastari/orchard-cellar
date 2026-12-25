import { containsPoint, type UiRect } from '../../geometry.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { paintUiSkin } from './art.js';
import { uiFrame } from './frame.js';
import { uiFlex } from './layout.js';
import { paintPointsMark } from './book/paint.js';
import { paintUiBookTab, uiBookTabClose } from './recipe-book.js';

export type UiBookMark = (context: CanvasRenderingContext2D, bounds: UiRect) => boolean;
/** A leaf's content. `single`: a phone held upright has one page instead of two leaves; the second leaf's content stands below the first. */
export interface UiBookPage { readonly width: number; readonly height: number; readonly single?: boolean }
export interface UiBookChapter {
  readonly id: string; readonly label: string;
  /** Skin icon key (for example `chapter.character`) shown on the chapter's page tab. */
  readonly icon: string;
  readonly hotkey?: string;
  /** Draws the tab's own mark, 18 by 18, in place of the icon. False: not yet, so the icon stands there. */
  readonly mark?: UiBookMark;
  /** A green number on the tab, while there is one: points that wait to be spent. */
  readonly points?: () => number;
  readonly left: () => UiElement; readonly right: () => UiElement;
}
export interface UiBookWindowOptions {
  readonly id?: string; readonly chapters: readonly UiBookChapter[]; readonly active: string;
  readonly onChapter: (id: string) => void; readonly onClose?: () => void;
  /** Width and height of one leaf's content area. */
  readonly page: UiBookPage;
  /** On a single page: how high the left leaf's content stands, for the height of the page. Half of it without this. */
  readonly first?: (height: number) => number;
  /** Widen hit areas while keeping the original tab sprites centred. */
  readonly tabWidth?: number;
  readonly layout?: UiStyle;
}

/** The room between the leaves, for the spine. */
export const UI_BOOK_GUTTER = 24;
/** The tabs above the cover. */
export const UI_BOOK_TAB_ROW = 24;
const SINGLE_TAB = 44, SINGLE_GAP = 12;
/** A book from edge to edge, its tabs included. */
export function uiBookWindowSize({ width, height, single }: UiBookPage): { readonly width: number; readonly height: number } {
  return { width: (single ? width : width * 2 + UI_BOOK_GUTTER) + 32, height: height + 32 + UI_BOOK_TAB_ROW };
}
/** An upright chapter tab on the book's top edge: raised when current, lifting on hover or focus. */
function chapterTab(chapter: UiBookChapter, active: () => boolean, onPress: () => void): UiElement {
  let pressed = false;
  const label = () => { const name = chapter.hotkey ? `${chapter.label} (${chapter.hotkey})` : chapter.label, points = chapter.points?.() ?? 0; return points > 0 ? `${name}, ${points} ${points === 1 ? 'point' : 'points'} to spend` : name; };
  return new UiElement({ id: `book.tab.${chapter.id}`, kind: 'tab', label: label(), onArrange(element) { element.label = label(); }, focusable: true, pointerMode: 'capture',
    props: { selected: active() }, style: { width: uiFixed(20), height: uiFixed(28), shrink: 0 },
    onPointer(event, element) {
      if (event.type === 'down' && event.button === 0) { pressed = true; event.capture(); return true; }
      if (event.type === 'up' && pressed) { pressed = false; event.release(); if (containsPoint(element.clip, event.point)) onPress(); return true; }
      if (event.type === 'cancel') { pressed = false; event.release(); return true; }
      return pressed;
    },
    onKey(event) { if (event.key === 'Enter' || event.key === ' ') { onPress(); return true; } return false; },
    paint(element, { context, art, hovered, focused }) {
      if (!art) return;
      // Tabs stand 20px above the cover (4px tucked beneath); resting tabs sit 4px lower, hover lifts them halfway.
      const r = element.rect, current = active(), height = current ? r.height : hovered || focused ? r.height - 2 : r.height - 4;
      const x = r.x + Math.floor((r.width - 20) / 2);
      paintUiBookTab(context, art.skin.book, current ? 'tab.cream_raised' : 'tab.peach', x, r.y + r.height, height);
      const top = r.y + r.height - height;
      if (chapter.mark?.(context, { x: x + 1, y: top + 1, width: 18, height: 18 }) !== true) paintUiSkin(context, art.skin.icon, chapter.icon, { x: x + 2, y: top + 2, width: 16, height: 16 });
      // On a tab as wide as a finger the number stands beside the picture.
      const points = chapter.points?.() ?? 0; if (points > 0) paintPointsMark(context, art, Math.min(r.x + r.width, x + 25), Math.max(r.y, top - 2), points);
    },
  });
}

/** A book-bound window: chapter tabs stand on the top edge, a close tab at the far right,
 * and each chapter fills the two leaves. Arrow keys on a tab move between chapters. */
export interface UiBookWindowElement extends UiElement {
  /** Resize both leaves in place (for example when the viewport changes), keeping every node and its focus. */
  setBookPage(page: UiBookPage): void;
}
export function uiBookWindow(options: UiBookWindowOptions): UiBookWindowElement {
  const chapter = options.chapters.find(entry => entry.id === options.active) ?? options.chapters[0]!;
  const tabs = options.chapters.map(entry => chapterTab(entry, () => entry.id === options.active, () => options.onChapter(entry.id)));
  // The book art's top edge sits 4px inside its frame, so tabs start 4px lower to tuck under it.
  const tabRow = uiFlex({ direction: 'row', gap: 2, position: 'absolute', inset: { left: 24, top: 0 } }, tabs);
  const close = options.onClose ? uiBookTabClose({ ...(options.id ? { id: `${options.id}.close` } : {}), label: 'Close book', onPress: options.onClose }) : null;
  close?.setStyle({ position: 'absolute', inset: { right: 24, top: 0 } });
  const page = (child: UiElement) => uiFlex({ direction: 'column', gap: 6, width: uiFixed(options.page.width), height: uiFixed(options.page.height), shrink: 0 }, [child]);
  const leaves = [page(chapter.left()), page(chapter.right())];
  const spread = uiFlex({ direction: 'row', gap: UI_BOOK_GUTTER, width: 'grow', height: 'grow' }, leaves);
  const outer = uiBookWindowSize(options.page);
  const book = uiFrame({ id: options.id, style: 'book', padding: 16, layout: { width: uiFixed(outer.width), height: uiFixed(outer.height - UI_BOOK_TAB_ROW) }, children: [spread] });
  book.setProps({ label: chapter.label });
  const window = new UiElement({ id: options.id ? `${options.id}.window` : undefined, kind: 'book-window', label: chapter.label, style: { display: 'stack', ...options.layout },
    // Tabs stand behind the cover so their feet tuck under its top edge.
    children: [tabRow, ...(close ? [close] : []), uiFlex({ direction: 'column', padding: { top: 24 } }, [book])],
    onKey(event) {
      const index = options.chapters.findIndex(entry => entry.id === options.active);
      if (event.key === 'ArrowRight' && event.ctrlKey) { options.onChapter(options.chapters[(index + 1) % options.chapters.length]!.id); return true; }
      if (event.key === 'ArrowLeft' && event.ctrlKey) { options.onChapter(options.chapters[(index + options.chapters.length - 1) % options.chapters.length]!.id); return true; }
      return false;
    },
  });
  const setBookPage = (page: UiBookPage) => {
    const single = page.single === true, size = uiBookWindowSize(page), tabWidth = single ? SINGLE_TAB : options.tabWidth ?? 20;
    const first = Math.min(page.height, options.first?.(page.height) ?? Math.round((page.height - SINGLE_GAP) / 2)), heights = single ? [first, Math.max(0, page.height - SINGLE_GAP - first)] : [page.height, page.height];
    leaves.forEach((leaf, index) => leaf.setStyle({ width: uiFixed(page.width), height: uiFixed(heights[index]!) }));
    spread.setStyle({ direction: single ? 'column' : 'row', gap: !single ? UI_BOOK_GUTTER : heights[1] ? SINGLE_GAP : 0 });
    book.setStyle({ width: uiFixed(size.width), height: uiFixed(size.height - UI_BOOK_TAB_ROW) }).setProps({ surface: single ? 'parchment' : 'book' }, false);
    // On one page the tabs are as wide as a finger, and their marks keep their distance to the edges.
    tabRow.setStyle({ gap: single ? 0 : 2, inset: { left: single ? 12 : 24, top: 0 } });
    for (const tab of tabs) tab.setStyle({ width: uiFixed(tabWidth) });
    close?.setStyle({ position: 'absolute', inset: { right: single ? 8 : 24, top: 0 }, width: uiFixed(tabWidth) });
  };
  setBookPage(options.page);
  return Object.assign(window, { setBookPage });
}
