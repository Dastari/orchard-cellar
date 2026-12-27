import { containsPoint } from '../../geometry.js';
import type { UiRichTextLayout } from '../../design-system/rich-text.js';
import { drawPixelText, drawOutlinedPixelText, fitPixelText, measurePixelText, pixelTextAdvance, wrapPixelText } from '../../pixel-ui.js';
import { parseUiRichText, layoutUiRichText, drawUiRichText, type UiTextLinkTarget } from '../../design-system/rich-text.js';
import { UiElement } from '../runtime/element.js';
import type { UiStyle } from '../layout/box.js';
import { UI_TEXT_METRICS, type UiTextRole } from '../tokens.js';
import { UI_TONE_FACES } from '../skin/contrast.js';
import { uiElementTone, uiElementTextContrast } from './art.js';
export interface UiTextOptions {
  readonly id?: string; readonly role?: UiTextRole; readonly layout?: UiStyle;
  readonly overflow?: 'wrap' | 'ellipsis' | 'clip'; readonly outline?: boolean; readonly wrap?: boolean; readonly maxLines?: number; readonly align?: 'left' | 'center' | 'right';
  /** Wrapped text that needs more than `maxLines` ends its last shown line with '...' instead of stopping silently. */
  readonly lastLineEllipsis?: boolean;
}
/** The lines a text takes in `width`. Widths come from the letters themselves, so a line of narrow ones holds more. */
export function uiTextLines(value: string, width: number, role: UiTextRole, wrap = true, maxLines = Infinity, lastLineEllipsis = false): string[] {
  const { font } = UI_TEXT_METRICS[role];
  if (width < measurePixelText('.', 1, font)) return [''];
  if (!wrap) return value.split('\n').map(line => fitPixelText(line, width, 1, font)).slice(0, maxLines);
  const lines = wrapPixelText(value, width, 1, font);
  if (!lastLineEllipsis || lines.length <= maxLines || maxLines < 1) return lines.slice(0, maxLines);
  // Keep whole words on the last line and mark the cut; only a single over-long word is split.
  const kept = lines.slice(0, maxLines), room = Math.max(0, width - pixelTextAdvance('...', 1, font));
  const head = wrapPixelText(kept[maxLines - 1]!, room, 1, font)[0] ?? '';
  kept[maxLines - 1] = `${head.trimEnd()}...`;
  return kept;
}
export function uiText(value: string, options: UiTextOptions = {}): UiElement {
  const role = options.role ?? 'body', metrics = UI_TEXT_METRICS[role];
  const linesFor = (text: string, width: number) => options.overflow === 'clip' ? text.split('\n').slice(0, options.maxLines)
    : uiTextLines(text, width, role, options.overflow ? options.overflow === 'wrap' : options.wrap, options.maxLines, options.lastLineEllipsis);
  return new UiElement({ id: options.id, kind: 'text', label: value, props: { text: value, role }, style: { shrink: 0, ...options.layout },
    measure(element, available) {
      const text = String(element.props['text']);
      const natural = Math.max(0, ...text.split('\n').map(line => measurePixelText(line, 1, metrics.font)));
      const width = Math.min(available.width, natural);
      const height = linesFor(text, width).length * metrics.lineHeight;
      return { min: { width: 0, height: metrics.lineHeight }, preferred: { width, height } };
    },
    paint(element, { context, art }) {
      if (!art) return;
      const r = element.rect, lines = linesFor(String(element.props['text']), r.width);
      // An explicit ink is reserved for fixed dark surfaces such as tooltips; everything else follows its tone.
      const color = typeof element.props['ink'] === 'string' ? element.props['ink'] : uiElementTextContrast(element).color;
      lines.forEach((line, index) => {
        const width = measurePixelText(line, 1, metrics.font);
        const x = r.x + (options.align === 'center' ? Math.floor((r.width - width) / 2) : options.align === 'right' ? r.width - width : 0);
        (options.outline ? drawOutlinedPixelText : drawPixelText)(context, art.pixel, line, x, r.y + index * metrics.lineHeight,
          { font: metrics.font, color, outlineColor: typeof element.props['outlineInk'] === 'string' ? element.props['outlineInk'] : UI_TONE_FACES[uiElementTone(element)].frame.face });
      });
    },
  });
}
export function uiRichText(value: string, options: UiTextOptions & { readonly linkPadding?: number; readonly onLink?: (target: UiTextLinkTarget) => void } = {}): UiElement {
  const metrics = UI_TEXT_METRICS[options.role ?? 'body'];
  const runs = parseUiRichText(value).map(run => ({ ...run, font: metrics.font })), links = runs.flatMap(run => run.link ? [run.link] : []);
  let selected = 0; let painted: UiRichTextLayout | undefined;
  const plain = uiText(runs.map(run => run.text).join(''), options);
  return new UiElement({ id: options.id, kind: 'rich-text', label: plain.label, style: options.layout,
    focusable: links.length > 0, pointerMode: links.length ? 'capture' : 'passthrough', measure: plain.hooks.measure,
    props: plain.props,
    paint(element, { context, art }) {
      if (!art) return;
      const color = typeof element.props['ink'] === 'string' ? element.props['ink'] : uiElementTextContrast(element).color;
      const layout = layoutUiRichText(art.pixel, runs, element.rect, { color, linkColor: color, lineHeight: metrics.lineHeight, maxLines: options.maxLines });
      // Measure the full line once per layout so words never jump as speech is revealed.
      let remaining = element.props['visibleGlyphs'];
      if (typeof remaining === 'number') {
        const fragments = [];
        for (const part of layout.fragments) {
          if (remaining <= 0) break;
          if (/^\s+$/u.test(part.text)) continue;
          const glyphs = Array.from(part.text);
          fragments.push({ ...part, text: glyphs.slice(0, remaining).join(''), link: undefined });
          remaining -= glyphs.length;
        }
        painted = undefined;
        drawUiRichText(context, art.pixel, { ...layout, fragments });
        return;
      }
      painted = layout; drawUiRichText(context, art.pixel, layout);
    },
    onPointer(event) {
      if (event.type !== 'up') return false;
      const padding = options.linkPadding ?? 0;
      const fragment = painted?.fragments.find(part => part.link && containsPoint(part.rect, event.point))
        ?? painted?.fragments.find(({ rect, link }) => link && padding > 0 && containsPoint({
          x: rect.x - padding, y: rect.y - padding, width: rect.width + 2 * padding, height: rect.height + 2 * padding,
        }, event.point));
      if (!fragment?.link) return false; options.onLink?.(fragment.link); return true;
    },
    onKey(event) {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { selected = (selected + (event.key === 'ArrowRight' ? 1 : links.length - 1)) % links.length; return true; }
      if (event.key === 'Enter' && links[selected]) { options.onLink?.(links[selected]!); return true; }
      return false;
    },
  });
}
