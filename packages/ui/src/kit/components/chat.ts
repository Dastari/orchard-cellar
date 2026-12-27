import { drawPixelText, fitPixelText } from '../../pixel-ui.js';
import { containsPoint, type UiPoint, type UiRect } from '../../geometry.js';
import { paintUiSkin, type UiKitArt } from './art.js';
import { paintUiDarkFrame } from './feedback-game.js';
import { UiElement, type UiElementKey } from '../runtime/element.js';
import { CanvasTextEditor } from '../runtime/text-editor.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_ITEM_INKS, type UiTone } from '../tokens.js';
import { scrollUiElement } from '../layout/scroll.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiText, uiTextLines } from './text.js';
import { uiInput } from './input.js';
import { uiButton } from './button.js';
import { uiMenuRowFace } from './overlays.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { uiTooltip } from './tooltip.js';
import { uiList } from './collections.js';
import type { ChatCommandSuggestion } from '../../chat-command.js';
export const UI_CHAT_FADE_DELAY_MS = 8_000;
export const UI_CHAT_FADE_DURATION_MS = 4_000;
export function uiChatLineAlpha(age: number, expanded: boolean): number {
  return expanded || age <= UI_CHAT_FADE_DELAY_MS ? 1 : Math.max(0, 1 - (age - UI_CHAT_FADE_DELAY_MS) / UI_CHAT_FADE_DURATION_MS);
}
export function uiChatHistoryExpanded(touch: boolean, open: boolean, hovered: boolean): boolean { return open || !touch && hovered; }
export interface UiChatLine { readonly id: string; readonly text: string; readonly arrivedAt: number; readonly tone?: UiTone; readonly color?: string }
export interface UiChatModel {
  readonly open: boolean; readonly collapsed: boolean; readonly unread: boolean;
  readonly hovered: boolean; readonly touch: boolean; readonly blocked: boolean;
  readonly lines: readonly UiChatLine[]; readonly suggestions: readonly ChatCommandSuggestion[];
  readonly suggestionIndex: number;
}
export interface UiChatOptions {
  readonly model: UiChatModel; readonly editor?: CanvasTextEditor; readonly layout?: UiStyle;
  readonly onSubmit: (value: string) => void; readonly onChange: () => void;
  readonly onToggle: () => void; readonly onSuggestionIndex: (index: number) => void; readonly onComplete: (index: number) => void;
  readonly onMove: (delta: UiPoint) => void; readonly onMoveEnd: () => void;
  readonly onMoveCancel?: () => void; readonly onOpen?: () => void; readonly onDismiss?: () => void; readonly onHover?: (hovered: boolean) => void;
}
export interface UiChatElement extends UiElement {
  readonly editor: CanvasTextEditor; readonly history: UiElement; readonly input: UiElement; readonly toggle: UiElement;
  updateChat(model: UiChatModel): void;
  scrollToEnd(): void;
  scrollHistory(key: UiElementKey['key']): boolean;
  focusInput(): void;
}
/** Filters on the ghost chat glyph: lit (hover or keyboard focus) brightens it, pressed darkens it. */
export const UI_CHAT_GHOST_LIT = 'brightness(125%)', UI_CHAT_GHOST_PRESSED = 'brightness(80%)';
/** The ghost chat glyph: 16px, centred in its hit area; pressed also moves it down 1px. */
export function paintUiChatGhostGlyph(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, state: { readonly pressed?: boolean; readonly lit?: boolean }): void {
  context.save();
  if (state.pressed) context.filter = UI_CHAT_GHOST_PRESSED; else if (state.lit) context.filter = UI_CHAT_GHOST_LIT;
  paintUiSkin(context, art.skin.icon, 'hud.chat', { x: r.x + Math.floor((r.width - 16) / 2), y: r.y + Math.floor((r.height - 16) / 2) + (state.pressed ? 1 : 0), width: 16, height: 16 });
  context.restore();
}
/** Chat paints and hits one retained composition; hosts own transport and session preferences. */
export function uiChat(options: UiChatOptions): UiChatElement {
  let keyedLines: readonly UiChatLine[] | null = null;
  let model = options.model, lineKey = '', wrappedKey = '', suggestionsKey = '', followEnd = false;
  let historyNavigation = false, previousDraft = '', historyClickAllowed = false, revealSuggestion = true;
  const activateHistory = () => { options.onOpen?.(); historyNavigation = true; };
  const editor = options.editor ?? new CanvasTextEditor({ maxLength: 240 });
  const history = uiList<UiChatLine>({ id: 'chat.history', label: 'Chat history', items: [], key: line => line.id, rowHeight: uiFixed(10), rowPadding: 0, tone: 'primary',
    selectionChrome: false, onSelect: () => { if (historyClickAllowed) activateHistory(); }, onActivate: activateHistory,
    layout: { width: 'grow', height: 'grow', minHeight: uiFixed(0) },
    onArrange(element) {
      const width = Math.max(1, element.contentRect.width - 12), rows = Math.floor(element.contentRect.height / 10), key = `${width}:${rows}:${lineKey}`;
      if (key !== wrappedKey) {
        wrappedKey = key;
        const lines = model.lines.flatMap(line => uiTextLines(line.text, width, 'body', true)
          .map((text, index) => ({ ...line, id: `${line.id}.${index}`, text })));
        // The newest line stands at the bottom, however few there are.
        const blank = lines.length ? Array.from({ length: Math.max(0, rows - lines.length) }, (_, at): UiChatLine => ({ id: `blank.${at}`, text: '', arrivedAt: -Infinity })) : [];
        element.setProps({ items: [...blank, ...lines] });
      }
      if (followEnd) {
        followEnd = false;
        const height = (element.props['items'] as readonly UiChatLine[]).length * 10;
        element.scroll.maxY = Math.max(0, height - element.contentRect.height);
        scrollUiElement(element, 0, element.scroll.maxY);
      }
    },
    render(line) {
      const text = uiText(line.text, { outline: true, layout: { width: 'grow' } });
      return new UiElement({ ...text.hooks, id: `chat.message.${line.id}`, animated: true,
        paint(element, state) {
          const expanded = uiChatHistoryExpanded(model.touch, model.open, model.hovered), alpha = uiChatLineAlpha(state.now - line.arrivedAt, expanded);
          // A line that has faded away costs nothing: there are ever more of them.
          if (alpha <= 0) return;
          state.context.globalAlpha *= alpha;
          if (line.color && state.art) {
            drawPixelText(state.context, state.art.pixel, line.text, element.rect.x + 1, element.rect.y + 1, { color: '#251b18' });
            drawPixelText(state.context, state.art.pixel, line.text, element.rect.x, element.rect.y, { color: line.color });
          } else if (expanded && state.art) {
            // On the dark panel, lines read in the dark-frame body ink.
            drawPixelText(state.context, state.art.pixel, fitPixelText(line.text, element.rect.width), element.rect.x, element.rect.y, { color: UI_ITEM_INKS.body });
          } else text.hooks.paint?.(element, state);
        },
      }).setProps({tone:line.tone ?? 'neutral'});
    },
  });
  const panel = new UiElement({ kind: 'chat-history-panel', pointerMode: 'capture', props: { ground: 'glass', touchScroll: true, singlePointer: true },
    style: { width: 'grow', height: 'grow', minHeight: uiFixed(0), padding: 8 }, children: [history],
    onPointer(event) { if (event.type === 'down' && event.button === 0) { event.capture(); return true; } if (event.type === 'up' && event.button === 0) { activateHistory(); event.release(); } return true; },
    paint(element, { context, art, now }) {
      paintedAt = now;
      // While chat is open its one frame is drawn around everything by the shell.
      if (art && !model.open && uiChatHistoryExpanded(model.touch, model.open, model.hovered)) { context.save(); context.globalAlpha *= .88; paintUiDarkFrame(element, context, art); context.restore(); }
    },
  });
  // BUG-038: the history takes clicks only while chat is open or a recent line is still showing. Once every
  // line has faded the area lets world clicks through (a disabled subtree is skipped by hit testing). Hover is
  // observed on the shell, so pointing at the faded area still re-reveals the history (BUG-034), and the
  // shell scrolls a hover-revealed history with the wheel; a mouse click there reaches the world.
  let paintedAt = 0;
  const historyShown = () => model.open || model.lines.some(line => uiChatLineAlpha(paintedAt - line.arrivedAt, false) > 0);
  const syncHistoryInput = () => { const idle = !historyShown(); if (panel.disabled !== idle) panel.setDisabled(idle); };
  const baseInput = uiInput({ id: 'chat.input', label: 'Chat message or command', editor, placeholder: 'Say to General',
    onChange: () => { historyNavigation = false; options.onChange(); }, onSubmit: value => { if (!editor.snapshot().composing) options.onSubmit(value); }, layout: { width: 'grow', shrink: 0 } });
  const input = new UiElement({ ...baseInput.hooks, onPointer(event, element) {
    if (event.type === 'down') historyNavigation = false;
    return baseInput.hooks.onPointer?.(event, element) ?? false;
  } });
  const suggestions = uiScrollArea({ id: 'chat.suggestions', width: 'grow', gap: 2, height: 'fit', maxHeight: uiFixed(70), padding: { left: 4, right: 4 }, overflow: 'scroll-y', shrink: 0,
    onArrange(element) {
      if (!revealSuggestion) return;
      revealSuggestion = false;
      const y = model.suggestionIndex * 18;
      if (y < element.scroll.y) scrollUiElement(element, 0, y);
      else if (y + 16 > element.scroll.y + element.contentRect.height) scrollUiElement(element, 0, y + 16 - element.contentRect.height);
    },
  });
  suggestions.setProps({ singlePointer: true }); suggestions.pointerMode = 'capture';
  // A dark field with light words, and the send control at its end: part of the same glass, not a box below it.
  input.setProps({ darkField: true }, false); input.setStyle({ padding: { left: 6, right: 4, top: 4, bottom: 4 }, height: uiFixed(16), shrink: 1 });
  const send = uiButton({ id: 'chat.send', label: '', ariaLabel: 'Send', icon: 'right', size: 'sm', layout: { width: uiFixed(18), height: uiFixed(16), padding: 0, shrink: 0 },
    onPress: () => { if (!editor.snapshot().composing) options.onSubmit(editor.snapshot().value); } });
  const inputPanel = new UiElement({ kind: 'chat-editor-panel', props: { ground: 'glass', singlePointer: true },
    style: { display: 'flex', direction: 'row', gap: 4, align: 'center', padding: { left: 6, right: 6 }, width: 'grow', height: uiFixed(24), shrink: 0 }, children: [input, send],
    paint(element, { context, art }) {
      if (!art || panel.visible) return;
      context.save(); context.globalAlpha *= .92; paintUiDarkFrame(element, context, art); context.restore();
    },
  });
  // A ghost icon (owner request 2026-09-28): the speech glyph alone, with no plaque or frame, over a 28x24 hit area that
  // keeps the compact keyboard-inset layout. Hover and keyboard focus brighten the glyph, a press darkens it and nudges it
  // down 1px; no frame ever appears. A green pip marks unread messages.
  const base = uiButton({ id: 'chat.toggle', label: '', ariaLabel: 'Chat', tone: 'primary', layout: { width: uiFixed(28), height: uiFixed(24), padding: 0, shrink: 0 }, onPress: options.onToggle,
    face: (element, { context, art, hovered, focused, pressed }) => {
      const r = element.rect; paintUiChatGhostGlyph(context, art, r, { pressed, lit: hovered || focused });
      if (element.props['tone'] === 'success') { context.fillStyle = '#3f2832'; context.fillRect(r.x + r.width - 8, r.y + 2, 6, 6); context.fillStyle = '#63c74d'; context.fillRect(r.x + r.width - 7, r.y + 3, 4, 4); }
    } });
  let drag: { start: UiPoint; moved: boolean; pointerId: number } | undefined;
  const toggle = new UiElement({ ...base.hooks, props: { ...base.props, singlePointer: true }, style: base.style, children: [...base.children],
    onPointer(event, element) {
      if (event.type === 'down' && event.button === 0) drag = { start: event.point, moved: false, pointerId: event.pointerId };
      if (event.type === 'move' && drag?.pointerId === event.pointerId) {
        const delta = { x: event.point.x - drag.start.x, y: event.point.y - drag.start.y };
        drag.moved ||= Math.hypot(delta.x, delta.y) >= 4;
        if (drag.moved) { options.onMove(delta); return true; }
      }
      if ((event.type === 'up' || event.type === 'cancel') && drag?.pointerId === event.pointerId) {
        const moved = drag.moved; drag = undefined;
        if (moved) { base.hooks.onPointer?.({ ...event, type: 'cancel' }, element); if (event.type === 'up') options.onMoveEnd(); else options.onMoveCancel?.(); return true; }
      }
      return base.hooks.onPointer?.(event, element) ?? false;
    },
  });
  // Beside the icon, not below it, so the hint never covers the first line of an open chat log (owner request 2026-09-28).
  const toggleTip = uiTooltip(() => model.touch ? '' : 'Chat', toggle, undefined, { side: 'right' });
  // Log, command list and typing line are one sheet of glass while chat is open.
  const sheet = new UiElement({ kind: 'chat-sheet', props: { ground: 'glass' }, style: { display: 'flex', direction: 'column', gap: 0, width: 'grow', height: 'grow', minHeight: uiFixed(0) }, children: [panel, suggestions, inputPanel],
    paint(element, { context, art }) {
      if (!art || !model.open || model.collapsed || !panel.visible) return;
      context.save(); context.globalAlpha *= .92; paintUiDarkFrame(element, context, art); context.restore();
      const line = (suggestions.visible ? suggestions : inputPanel).rect;
      context.fillStyle = UI_GROUNDS.glass.line; context.fillRect(element.rect.x + 6, line.y, Math.max(0, element.rect.width - 12), 1);
    },
  });
  const baseShell = uiFlex({ id: 'game.chat', width: 'grow', height: 'grow', gap: 4, ...options.layout }, [
    uiFlex({ direction: 'row', width: 'grow', shrink: 0 }, [toggleTip]), sheet,
  ]);
  let hoverPoint: UiPoint | null = null;
  const hoveredControl = () => hoverPoint !== null && (containsPoint(toggle.rect, hoverPoint) || !model.collapsed && (panel.visible && containsPoint(panel.rect, hoverPoint) || model.open && (containsPoint(input.rect, hoverPoint) || model.suggestions.length > 0 && containsPoint(suggestions.rect, hoverPoint))));
  const shell = new UiElement({ ...baseShell.hooks, props: { touchScroll: true }, children: [...baseShell.children],
    onHover: hovered => options.onHover?.(hovered && hoveredControl()),
    onWheel(event) {
      if (!panel.disabled || !uiChatHistoryExpanded(model.touch, model.open, model.hovered) || !containsPoint(history.clip, event.point)) return false;
      return scrollUiElement(history, history.scroll.x, history.scroll.y + (event.deltaY || event.deltaX));
    },
    onPointerObserved(event) {
      hoverPoint = event.type === 'cancel' ? null : event.point; options.onHover?.(hoveredControl());
      if (event.type === 'down' && containsPoint(history.clip, event.point)) historyClickAllowed = event.button === 0;
    },
    onArrange(element) {
      syncHistoryInput();
      const compact = element.rect.height < 90;
      const historyVisible = !model.collapsed && (!model.open || !compact);
      if (panel.visible !== historyVisible) panel.setStyle({ visible: historyVisible });
      const inputHeight = compact ? 22 : 24;
      if (JSON.stringify(inputPanel.style.height) !== JSON.stringify(uiFixed(inputHeight))) inputPanel.setStyle({ height: uiFixed(inputHeight) });
      const budget = Math.max(16, Math.min(70, element.rect.height - (compact ? 54 : 90)));
      const limit = Math.max(16, Math.floor((budget + 2) / 18) * 18 - 2);
      if (JSON.stringify(suggestions.style.maxHeight) !== JSON.stringify(uiFixed(limit))) { revealSuggestion = true; suggestions.setStyle({ maxHeight: uiFixed(limit) }); }
    },
    onKeyCapture(event) {
      if (event.repeat && ['Enter', ' '].includes(event.key) && !editor.snapshot().focused) return true;
      if (event.key === 'Enter' && (event.repeat || editor.snapshot().composing)) return true;
      if (model.open && event.key === 'Escape') { if (!event.repeat) options.onDismiss?.(); return true; }
      if (model.open && historyNavigation && !editor.snapshot().value.startsWith('/') && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) { scrollHistory(event.key); return true; }
      if (model.open && ['PageUp', 'PageDown'].includes(event.key)) { scrollHistory(event.key); return true; }
      if (model.open && editor.snapshot().focused && !editor.snapshot().value.startsWith('/') && ['ArrowUp', 'ArrowDown'].includes(event.key)) return true;
      if (!model.open || !editor.snapshot().value.startsWith('/') || !['Tab','ArrowUp','ArrowDown'].includes(event.key)) return false;
      if (model.suggestions.length) {
        if (event.key === 'Tab') options.onComplete(model.suggestionIndex);
        else options.onSuggestionIndex((model.suggestionIndex + (event.key === 'ArrowUp' ? -1 : 1) + model.suggestions.length) % model.suggestions.length);
      }
      return true;
    },
  });
  const scrollToEnd = () => { followEnd = true; history.invalidate(); };
  const updateChat = (next: UiChatModel): void => {
    const atEnd = history.scroll.y >= history.scroll.maxY - 1;
    if (model.suggestionIndex !== next.suggestionIndex) revealSuggestion = true;
    model = next;
    history.setProps({ scrollbarVisible: uiChatHistoryExpanded(model.touch, model.open, model.hovered) }, false);
    syncHistoryInput();
    const draft = editor.snapshot().value; if (draft !== previousDraft) { previousDraft = draft; historyNavigation = false; }
    shell.setDisabled(model.blocked);
    toggle.setProps({ tone: model.unread ? 'success' : 'primary' });
    panel.setStyle({ visible: !model.collapsed }); input.setStyle({ visible: model.open && !model.collapsed }); inputPanel.setStyle({ visible: model.open && !model.collapsed });
    suggestions.setStyle({ visible: model.open && !model.collapsed && model.suggestions.length > 0 });
    const key = model.lines === keyedLines ? lineKey : model.lines.map(line => `${line.id}:${line.arrivedAt}:${line.tone}:${line.color}:${line.text}`).join('\u0000');
    keyedLines = model.lines;
    if (key !== lineKey) {
      lineKey = key;
      history.invalidate();
      if (atEnd) scrollToEnd();
    }
    const keySuggestions = JSON.stringify(model.suggestions);
    if (keySuggestions !== suggestionsKey) {
      suggestionsKey = keySuggestions; revealSuggestion = true;
      for (const child of [...suggestions.children]) child.dispose();
      suggestions.replaceChildren(model.suggestions.map((suggestion, index) => uiButton({ id: `chat.suggestion.${index}`, label: suggestion.label,
        size: 'sm', face: uiMenuRowFace, layout: { width: 'grow', shrink: 0 }, onPress: () => options.onComplete(index) })));
    }
    for (const [index, button] of suggestions.children.entries()) button.setProps({ selected: index === model.suggestionIndex }, false);
  };
  const scrollHistory = (key: string): boolean => {
    const next = key === 'Home' ? 0 : key === 'End' ? history.scroll.maxY : history.scroll.y
      + (key === 'PageUp' ? -history.contentRect.height : key === 'PageDown' ? history.contentRect.height : key === 'ArrowUp' ? -10 : key === 'ArrowDown' ? 10 : 0);
    return scrollUiElement(history, history.scroll.x, next);
  };
  updateChat(model);
  return Object.assign(shell, { editor, history, input, toggle, updateChat, scrollToEnd, scrollHistory,
    focusInput() { if (model.open && !model.blocked) input.requestFocus(); },
  });
}
export function uiChatContains(element: UiElement, point: UiPoint): boolean { return containsPoint(element.clip, point); }
