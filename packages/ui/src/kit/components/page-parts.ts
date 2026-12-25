import { insetRect } from '../../geometry.js';
import { drawPixelText, measurePixelText } from '../../pixel-ui.js';
import { uiPaddingInsets } from '../layout/box.js';
import { measureUiElement } from '../layout/measure.js';
import { UiElement } from '../runtime/element.js';
import { uiPageRow } from './character-book.js';
import { uiScrollArea } from './layout.js';
import { paintUiHeadingRule } from './parts.js';
import { uiTextLines } from './text.js';

/** Parts of the pages of the guide and of the settings. */
const INK = '#3f2832', MUTED = '#7a4632', HEADING_LINE = 14;

/** Gutter kept free for the 16px wooden rail (drawn 1px inside the edge) when a page overflows. */
const PAGE_RAIL = 16;

/** A scrolling page region with the wooden rail. The rail's gutter is reserved only when the
 * content overflows, so short pages keep the full leaf width like the approved spreads. */
export function uiPageScroll(options: { readonly id?: string; readonly label?: string }, content: UiElement): UiElement {
  const area = uiScrollArea({ id: options.id, label: options.label, scrollStyle: 'wood', padding: 0, width: 'grow', height: 'grow',
    onArrange(element) {
      // Measuring at the full width is enough: a narrower column only wraps taller, so the choice is stable.
      const overflow = measureUiElement(content, { width: element.rect.width, height: element.rect.height }).preferred.height > element.rect.height;
      const right = overflow ? PAGE_RAIL : 0;
      if (uiPaddingInsets(element.style.padding).right === right) return;
      element.setStyle({ padding: { right } });
      element.contentRect = insetRect(element.rect, uiPaddingInsets(element.style.padding));
    } }, [content]);
  return area.setProps({ scrollbarWidth: PAGE_RAIL }, false);
}

/** A page row whose highlight follows live selection, so selecting never recreates (and unfocuses) rows. */
export function uiSelectablePageRow(options: Omit<Parameters<typeof uiPageRow>[0], 'selected'> & { readonly selected: () => boolean; readonly onFocus?: (focused: boolean) => void }): UiElement {
  const { onFocus, ...row } = options, element = uiPageRow(row);
  if (onFocus) Object.assign(element.hooks, { onFocus: (focused: boolean) => onFocus(focused) });
  return element;
}

/** `uiPageHeading` for authored titles of any length: a title wider than the leaf wraps onto further
 * centred lines in the reading font instead of being clipped at the page edges. */
export function uiWrappedPageHeading(title: string, caption?: string): UiElement {
  const lines = (width: number) => uiTextLines(title, Math.max(0, width - 4), 'special-heading');
  const height = (count: number) => (count - 1) * HEADING_LINE + (caption ? 30 : 20);
  return new UiElement({ kind: 'page-heading', label: title, style: { shrink: 0, alignSelf: 'stretch' },
    measure: (_element, available) => ({ min: { width: 0, height: height(1) }, preferred: { width: available.width, height: height(lines(available.width).length) } }),
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect, rows = lines(r.width);
      rows.forEach((line, index) => { const width = measurePixelText(line, 1, art.pixel.headerFont); drawPixelText(context, art.pixel, line, r.x + Math.floor((r.width - width) / 2), r.y + index * HEADING_LINE, { font: 'header', color: INK }); });
      if (caption) { const w = measurePixelText(caption, 1, art.pixel.font); drawPixelText(context, art.pixel, caption, r.x + Math.floor((r.width - w) / 2), r.y + (rows.length - 1) * HEADING_LINE + 17, { color: MUTED }); }
      paintUiHeadingRule(context, r.x + 8, r.y + r.height - 3, r.width - 16);
    } });
}
