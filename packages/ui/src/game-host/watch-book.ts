import { uiButton } from '../kit/components/button.js';
import { dialogueTimeLine, updateDialogueTime, type UiDialogueTime } from '../kit/components/dialogue.js';
import { uiFlex, uiScrollArea } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow, uiWindowDivider } from '../kit/components/window.js';
import { scrollUiElement } from '../kit/layout/scroll.js';
import { uiFixed } from '../kit/layout/box.js';
import { UI_GROUNDS } from '../kit/skin/grounds.js';

export interface WatchBook {
  readonly entries: readonly { readonly heading: string; readonly deed: string; readonly returned?: string; readonly price: string }[];
  readonly total: string;
}

/** The same deadline as the question stays visible above the entries while they scroll. */
export function watchBook(book: WatchBook, back: () => void, touch: boolean) {
  const clock = dialogueTimeLine();
  const entries = uiScrollArea({ id: 'watch.entries', width: 'grow', height: 'grow', gap: touch ? 4 : 8 });
  const text = (body: string, bold = false) => uiText(body, { role: bold ? 'label' : 'body', overflow: 'wrap', layout: { alignSelf: 'stretch', shrink: 0 } });
  const sum = uiText(book.total, { align: 'right', role: 'label', overflow: 'wrap', layout: { alignSelf: 'stretch' } });
  const body = uiFlex({ direction: 'column', gap: 4, width: 'grow' }, [
    clock, entries, uiWindowDivider(), sum, uiButton({ id: 'watch.back', label: 'Back to the guard', size: touch ? 'md' : 'sm', onPress: back }),
  ]);
  const frame = uiWindow({ id: 'watch.book', title: 'The Watch Book', frame: 'letter', onClose: back,
    layout: { direction: 'column', width: uiFixed(390) }, children: [body] });
  let key = '';
  const update = (next: WatchBook, height: number, time?: UiDialogueTime) => {
    // Keep the time and the sum outside the scrolling portion on short screens too.
    body.setStyle({ height: uiFixed(Math.max(100, Math.min(288, height - 60))) });
    const changed = JSON.stringify(next);
    if (key !== changed) {
      key = changed;
      for (const child of [...entries.children]) child.dispose();
      for (const row of next.entries) {
        const price = uiText(row.price, { align: 'right', overflow: 'wrap', layout: { width: uiFixed(164), maxWidth: { mode: 'percent', fraction: .46 } } });
        price.setProps({ ink: UI_GROUNDS.paper.muted });
        const deed = uiFlex({ direction: 'row', align: 'start', gap: 4, alignSelf: 'stretch', shrink: 0 }, [
          uiText(row.deed, { overflow: 'wrap', layout: { width: 'grow' } }), price,
        ]);
        entries.append(uiFlex({ direction: 'column', alignSelf: 'stretch', gap: 2, shrink: 0 }, [
          text(row.heading, true), deed, ...(row.returned ? [text(row.returned)] : []),
        ]));
      }
      sum.setProps({ text: next.total });
    }
    updateDialogueTime(clock, time);
  };
  const keyScroll = (key: string): boolean => {
    const { y, maxY } = entries.scroll, page = Math.max(24, entries.contentRect.height - 12);
    const next: Record<string, number> = { ArrowUp: y - 24, ArrowDown: y + 24, PageUp: y - page, PageDown: y + page, Home: 0, End: maxY };
    if (!Object.hasOwn(next, key)) return false;
    scrollUiElement(entries, 0, next[key]!);
    return true;
  };
  return { frame, update, keyScroll };
}
