import type { UiRect } from '../../geometry.js';
import type { UiElement } from './element.js';
import { CanvasTextEditor } from './text-editor.js';
/** Invisible native editing target provides browser IME and clipboard events.
 * All visual editing remains in the canvas control and its shared editor model. */
export class UiTextBridge {
  private static readonly blocked = new WeakSet<HTMLCanvasElement>();
  private static readonly bridges = new WeakMap<HTMLCanvasElement, Set<UiTextBridge>>();
  /** A blocking surface without text controls owns keyboard input until dismissed. */
  static setCanvasBlocked(canvas: HTMLCanvasElement, blocked: boolean): void {
    if (this.blocked.has(canvas) === blocked) return;
    if (blocked) this.blocked.add(canvas); else this.blocked.delete(canvas);
    for (const bridge of this.bridges.get(canvas) ?? []) bridge.sync();
  }
  static isCanvasBlocked(canvas: HTMLCanvasElement): boolean { return this.blocked.has(canvas); }
  readonly input: HTMLTextAreaElement;
  private abort = new AbortController(); private active: UiElement | null = null; private composing = false;
  private lastLeft = ''; private lastTop = ''; private lastLabel = ''; private lastReadOnly: boolean | null = null; private lastInputMode = '';
  constructor(private readonly canvas: HTMLCanvasElement, private readonly target: () => UiElement | null,
    private readonly key: (event: KeyboardEvent) => boolean, private readonly rect: (element: UiElement) => UiRect,
    private readonly invalidate: () => void) {
    const bridges = UiTextBridge.bridges.get(canvas) ?? new Set<UiTextBridge>();
    bridges.add(this); UiTextBridge.bridges.set(canvas, bridges);
    this.input = document.createElement('textarea'); this.input.dataset['uiKitInput'] = 'true';
    Object.assign(this.input.style, { position: 'fixed', opacity: '0', width: '1px', height: '1px', padding: '0', border: '0', pointerEvents: 'none' });
    this.input.tabIndex = -1; this.input.spellcheck = false; document.body.append(this.input);
    const signal = this.abort.signal;
    this.input.addEventListener('keydown', event => {
      // Native editing owns key presses, including IME and clipboard
      // shortcuts that intentionally bypass the canvas key handler.
      event.stopPropagation();
      if (UiTextBridge.blocked.has(this.canvas)) { event.preventDefault(); return; }
      const clipboard = (event.ctrlKey || event.metaKey) && ['c', 'x', 'v'].includes(event.key.toLowerCase());
      if (!event.isComposing && !clipboard && this.key(event)) event.preventDefault(); this.sync();
    }, { signal });
    // Key releases still bubble: a world key held before editor focus must be
    // released by the game's existing window-level held-input cleanup.
    this.input.addEventListener('beforeinput', event => {
      event.stopPropagation();
      const node = this.current(); if (node?.hooks.onBeforeInput?.(event, node)) { event.preventDefault(); this.invalidate(); this.sync(); }
    }, { signal });
    for (const type of ['start', 'update', 'end'] as const) this.input.addEventListener(`composition${type}`, event => {
      event.stopPropagation();
      this.composing = type !== 'end'; const node = this.current(); node?.hooks.onComposition?.(type, (event as CompositionEvent).data, node); this.invalidate(); this.sync();
    }, { signal });
    for (const type of ['copy', 'cut', 'paste'] as const) this.input.addEventListener(type, event => {
      event.stopPropagation();
      const node = this.current(), result = node?.hooks.onClipboard?.(type, event.clipboardData?.getData('text/plain') ?? '', node);
      if (result !== undefined && result !== null) { if (type !== 'paste') event.clipboardData?.setData('text/plain', result); event.preventDefault(); this.invalidate(); this.sync(); }
    }, { signal });
  }
  private current(): UiElement | null { return UiTextBridge.blocked.has(this.canvas) ? null : this.target(); }
  sync(): void {
    const node = this.current(), editor = node?.props['editor'];
    if (!node || !(editor instanceof CanvasTextEditor) || node.disabled || !node.visible) {
      if (this.lastInputMode !== 'text') { this.input.inputMode = 'text'; this.lastInputMode = 'text'; }
      if (document.activeElement === this.input) {
        this.canvas.focus({ preventScroll: true });
        // A canvas without a tabindex can't take focus: release the editor anyway, or it keeps every key (BUG-064).
        if (document.activeElement === this.input) this.input.blur();
      }
      this.active = null; return;
    }
    const state = editor.snapshot(), bounds = this.rect(node);
    const left = `${Math.max(0, bounds.x)}px`, top = `${Math.max(0, bounds.y)}px`;
    if (left !== this.lastLeft) { this.input.style.left = left; this.lastLeft = left; }
    if (top !== this.lastTop) { this.input.style.top = top; this.lastTop = top; }
    if (node.label !== this.lastLabel) { this.input.setAttribute('aria-label', node.label); this.lastLabel = node.label; }
    const readOnly = node.props['editable'] === false;
    if (readOnly !== this.lastReadOnly) { this.input.readOnly = readOnly; this.lastReadOnly = readOnly; }
    const inputMode = String(node.props['inputMode'] ?? 'text');
    if (inputMode !== this.lastInputMode) { this.input.inputMode = inputMode; this.lastInputMode = inputMode; }
    if (!this.composing) {
      if (this.input.value !== state.value) this.input.value = state.value;
      const direction = state.anchor > state.focus ? 'backward' : 'forward';
      if (this.input.selectionStart !== state.caretStart || this.input.selectionEnd !== state.caretEnd || this.input.selectionDirection !== direction) {
        this.input.setSelectionRange(state.caretStart, state.caretEnd, direction);
      }
    }
    if (this.active !== node || document.activeElement === this.canvas) { this.active = node; this.input.focus({ preventScroll: true }); }
  }
  dispose(): void { UiTextBridge.bridges.get(this.canvas)?.delete(this); this.abort.abort(); this.input.remove(); this.active = null; }
}
