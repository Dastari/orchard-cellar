import { containsPoint, type UiPoint } from '../../geometry.js';
import { scrollUiElement, uiScrollThumb } from '../layout/scroll.js';
import { uiElementEnabled, type UiElement, type UiElementKey, type UiElementPointer, type UiElementWheel } from './element.js';
import type { UiFocus } from './focus.js';
import { uiTopModal, type UiPaintEntry } from './layers.js';
export type UiRootPointer = Omit<UiElementPointer, 'capture' | 'release'>;
export class UiInput {
  hovered: UiElement | null = null;
  private hoverPoint: UiPoint | null = null;
  private hoverKey: string | null = null;
  private hoverSince = 0;
  private captured = new Map<number, UiElement>();
  private cancelledTails = new Set<number>();
  private pointerOwners = new Map<number, UiElement>();
  private touchScrolls = new Map<number, { node: UiElement; start: UiPoint; y: number; offset: number; scrolling: boolean }>();
  private thumbDrag: { pointer: number; node: UiElement; axis: 'x' | 'y'; start: number; offset: number; travel: number } | null = null;
  constructor(private readonly entries: () => readonly UiPaintEntry[], readonly focus: UiFocus,
    private readonly invalidate: () => void) {}
  private allowed(node: UiElement): boolean {
    const entries = this.entries(), modal = uiTopModal(entries);
    return uiElementEnabled(node) && entries.some(entry => entry.element === node) && (!modal || node.isDescendantOf(modal));
  }
  hits(point: UiPoint): UiElement[] {
    const entries = this.entries(), modal = uiTopModal(entries), result: UiElement[] = [];
    for (let i = entries.length - 1; i >= 0; i--) {
      const node = entries[i]!.element;
      if (!uiElementEnabled(node) || (modal && !node.isDescendantOf(modal))) continue;
      if (containsPoint(node.rect, point) && containsPoint(node.clip, point)) result.push(node);
    }
    return result;
  }
  private singlePointerScope(node: UiElement | undefined): UiElement | null {
    for (let current = node; current; current = current.parent ?? undefined) if (current.props['singlePointer']) return current;
    return null;
  }
  private multiPointerScope(node: UiElement | undefined): UiElement | null {
    for (let current = node; current; current = current.parent ?? undefined) if (current.props['multiPointer']) return current;
    return null;
  }
  private multiPointerHit(point: UiPoint): UiElement | null {
    for (const node of this.hits(point)) {
      if (node.pointerMode !== 'capture') continue;
      return this.multiPointerScope(node);
    }
    return null;
  }
  /** Finger room in this root's units: a compact control answers a touch this wide around its middle. */
  touchReach = 44;
  private touchShift = new Map<number, UiPoint>();
  /** The nearest control whose finger room holds a touch that met no control itself. Only on a surface that takes
   * pointers anyway: the clear room of the HUD belongs to the world and to the surfaces under it. */
  private touchTarget(point: UiPoint): UiPoint | null {
    const hits = this.hits(point); if (!hits.length || hits.some(node => node.focusable)) return null;
    // A finger inside a scroll area only means what is in it: a swipe beside the tabs must scroll, not press a tab.
    const area = hits.find(node => node.style.overflow?.startsWith('scroll'));
    const entries = this.entries(), modal = uiTopModal(entries); if (!modal && !hits.some(node => node.pointerMode === 'capture')) return null;
    let best = Infinity, shift: UiPoint | null = null;
    for (const { element: node } of entries) {
      if (!node.focusable || !uiElementEnabled(node) || modal && !node.isDescendantOf(modal) || area && !node.isDescendantOf(area)) continue;
      const r = node.clip; if (r.width <= 0 || r.height <= 0 || r.width * r.height > this.touchReach * this.touchReach * 4) continue;
      const x = Math.max(r.x + 1, Math.min(r.x + r.width - 1, point.x)), y = Math.max(r.y + 1, Math.min(r.y + r.height - 1, point.y));
      const dx = Math.abs(point.x - x), dy = Math.abs(point.y - y);
      if (dx > Math.max(0, (this.touchReach - r.width) / 2) + 1 || dy > Math.max(0, (this.touchReach - r.height) / 2) + 1) continue;
      const far = dx * dx + dy * dy; if (far < best) { best = far; shift = { x: x - point.x, y: y - point.y }; }
    }
    return shift;
  }
  pointer(raw: UiRootPointer): boolean {
    let event = raw;
    if (raw.pointerType === 'touch') {
      if (raw.type === 'down') {
        const multi = this.multiPointerHit(raw.point);
        const shift = multi ? null : this.touchTarget(raw.point);
        if (shift) this.touchShift.set(raw.pointerId, shift); else this.touchShift.delete(raw.pointerId);
      }
      const shift = this.touchShift.get(raw.pointerId);
      if (shift) event = { ...raw, point: { x: raw.point.x + shift.x, y: raw.point.y + shift.y } };
      if (raw.type === 'up' || raw.type === 'cancel') this.touchShift.delete(raw.pointerId);
    }
    // A replaced/hidden nonmodal scope owns its old tails, never its replacement.
    for (const [pointerId, scope] of this.pointerOwners) if (!this.allowed(scope) || !scope.props['singlePointer']) {
      this.pointerOwners.delete(pointerId); this.cancelledTails.add(pointerId);
      const capture = this.captured.get(pointerId); this.captured.delete(pointerId);
      this.touchScrolls.delete(pointerId);
      if (this.thumbDrag?.pointer === pointerId) this.thumbDrag = null;
      capture?.hooks.onPointer?.({ ...event, pointerId, type: 'cancel', capture() {}, release() {} }, capture);
    }
    if (event.type === 'down') {
      // A fresh gesture may reuse an ID whose prior release was lost. Cancel
      // its previous capture before resolving the new hit's ownership scope.
      this.cancelledTails.delete(event.pointerId); this.pointerOwners.delete(event.pointerId);
      const previous = this.captured.get(event.pointerId); this.captured.delete(event.pointerId);
      this.touchScrolls.delete(event.pointerId);
      if (this.thumbDrag?.pointer === event.pointerId) this.thumbDrag = null;
      previous?.hooks.onPointer?.({ ...event, type: 'cancel', capture() {}, release() {} }, previous);
    } else if (this.cancelledTails.has(event.pointerId)) {
      if (event.type === 'up' || event.type === 'cancel') {
        this.cancelledTails.delete(event.pointerId); this.pointerOwners.delete(event.pointerId);
      }
      return true;
    }
    const modal = uiTopModal(this.entries());
    const captured = this.captured.get(event.pointerId) ?? this.touchScrolls.get(event.pointerId)?.node;
    const rawMulti = captured ? this.multiPointerScope(captured) : this.multiPointerHit(event.point);
    const parentSingle = rawMulti ? (modal?.props['singlePointer'] ? modal : this.singlePointerScope(rawMulti)) : null;
    const multi = rawMulti && (!parentSingle || ![...this.pointerOwners].some(([id, owner]) => owner === parentSingle && id !== event.pointerId)) ? rawMulti : null;
    const scope = multi ? null
      : modal?.props['singlePointer'] ? modal
        : captured ? this.singlePointerScope(captured)
          : this.pointerOwners.get(event.pointerId) ?? this.singlePointerScope(this.hits(event.point)[0]);
    if (scope) {
      // Nonmodal scopes arbitrate only their hits/captures. Independent UI and
      // fresh outside world gestures keep their own pointer ownership.
      if ((event.pointerType === 'touch' && event.isPrimary === false)
        || [...this.pointerOwners].some(([id, owner]) => owner === scope && id !== event.pointerId)) {
        if (event.type === 'down') this.cancelledTails.add(event.pointerId);
        return true;
      }
      if (event.type === 'down') this.pointerOwners.set(event.pointerId, scope);
    }
    if (event.type === 'up' || event.type === 'cancel') this.pointerOwners.delete(event.pointerId);
    let capture = this.captured.get(event.pointerId);
    if (capture && !this.allowed(capture)) {
      this.captured.delete(event.pointerId);
      if (this.thumbDrag?.pointer === event.pointerId) this.thumbDrag = null;
      capture.hooks.onPointer?.({ ...event, type: 'cancel', capture() {}, release() {} }, capture);
      capture = undefined;
      this.touchScrolls.delete(event.pointerId);
      // A replacement hit target never inherits the old owner's gesture.
      // Keep its remaining moves/release suppressed, but allow a fresh down.
      if (event.type !== 'down') {
        if (event.type !== 'up' && event.type !== 'cancel') this.cancelledTails.add(event.pointerId);
        return true;
      }
    }
    for (const { element } of this.entries()) element.hooks.onPointerObserved?.(event, element);
    if (event.type === 'down') this.touchScrolls.delete(event.pointerId);
    if (event.type === 'down') for (const { element } of this.entries()) if (element.hooks.onOutsidePointer && this.allowed(element) && !containsPoint(element.rect, event.point)) element.hooks.onOutsidePointer(element, event.point);
    const hits = this.hits(event.point);
    const touch = this.touchScrolls.get(event.pointerId);
    if (touch && event.type !== 'down') {
      if (event.type === 'cancel' || !this.allowed(touch.node)) {
        this.touchScrolls.delete(event.pointerId);
        if (touch.scrolling) { this.captured.delete(event.pointerId); return true; }
      } else if (event.type === 'move') {
        const dx = event.point.x - touch.start.x, dy = event.point.y - touch.start.y;
        if (!touch.scrolling && Math.abs(dx) > Math.abs(dy) && dx * dx + dy * dy >= 9) {
          this.touchScrolls.delete(event.pointerId);
        } else {
          if (!touch.scrolling && Math.abs(dy) >= 4) {
            touch.scrolling = true;
            if (capture) capture.hooks.onPointer?.({ ...event, type: 'cancel', capture() {}, release() {} }, capture);
            this.captured.delete(event.pointerId);
          }
          if (touch.scrolling) {
            scrollUiElement(touch.node, touch.node.scroll.x, touch.offset + touch.y - event.point.y);
          }
          return true;
        }
      } else if (event.type === 'up') {
        this.touchScrolls.delete(event.pointerId);
        if (touch.scrolling) { this.captured.delete(event.pointerId); return true; }
      }
    }
    if (event.type === 'down' && event.button === 2) for (const node of hits) if (node.hooks.onContextMenu?.({ ...event, capture() {}, release() {} }, node)) return true;
    if (event.type === 'move' || event.type === 'down') { this.hoverPoint = event.point; this.setHover(this.hoverAt(event.point, hits[0] ?? null)); }
    if (event.type === 'down') {
      this.focus.set(hits.find(node => node.focusable) ?? null, 'pointer');
      for (const node of hits) for (const axis of ['y', 'x'] as const) {
        const geometry = uiScrollThumb(node, axis);
        if (geometry && containsPoint(geometry.track, event.point)) {
          const vertical = axis === 'y', point = vertical ? event.point.y : event.point.x;
          const start = vertical ? geometry.thumb.y : geometry.thumb.x;
          const length = vertical ? geometry.thumb.height : geometry.thumb.width;
          if (point >= start && point < start + length) {
            this.thumbDrag = { pointer: event.pointerId, node, axis, start: point,
              offset: vertical ? node.scroll.y : node.scroll.x,
              travel: (vertical ? geometry.track.height : geometry.track.width) - length };
            this.captured.set(event.pointerId, node);
          } else scrollUiElement(node, node.scroll.x + (vertical ? 0 : Math.sign(point - start) * node.contentRect.width),
            node.scroll.y + (vertical ? Math.sign(point - start) * node.contentRect.height : 0));
          return true;
        }
      }
    }
    if (this.thumbDrag?.pointer === event.pointerId) {
      const drag = this.thumbDrag;
      const delta = (drag.axis === 'y' ? event.point.y : event.point.x) - drag.start;
      const max = drag.axis === 'y' ? drag.node.scroll.maxY : drag.node.scroll.maxX;
      const offset = drag.offset + delta * max / Math.max(1, drag.travel);
      scrollUiElement(drag.node, drag.axis === 'x' ? offset : drag.node.scroll.x, drag.axis === 'y' ? offset : drag.node.scroll.y);
      if (event.type === 'up' || event.type === 'cancel') { this.thumbDrag = null; this.captured.delete(event.pointerId); }
      return true;
    }
    if (event.type === 'down' && event.button === 0 && event.pointerType === 'touch' && event.isPrimary !== false && !multi) {
      // Production menu hosts opt in. Resolve vertical scrolling before a
      // captured slot receives movement and can dispatch a pickup command.
      const scroll = hits.find(node => node.scroll.maxY > 0
        && (node.style.overflow === 'scroll-y' || node.style.overflow === 'scroll')
        && (() => { for (let parent: UiElement | null = node; parent; parent = parent.parent) if (parent.props['touchScroll']) return true; return false; })());
      if (scroll) this.touchScrolls.set(event.pointerId, {
        node: scroll, start: event.point, y: event.point.y, offset: scroll.scroll.y, scrolling: false,
      });
    }
    let handled = false;
    for (const node of capture ? [capture] : hits) {
      handled = node.hooks.onPointer?.({ ...event, capture: () => { this.captured.set(event.pointerId, node); },
        release: () => { this.captured.delete(event.pointerId); } }, node) ?? false;
      if (handled || node.pointerMode === 'capture') { handled = true; break; }
    }
    if (event.type === 'up' || event.type === 'cancel') this.captured.delete(event.pointerId);
    return handled || uiTopModal(this.entries()) !== null;
  }
  wheel(event: UiElementWheel): boolean {
    for (const node of this.hits(event.point)) {
      if (node.hooks.onWheel?.(event, node)) return true;
      if (scrollUiElement(node, node.scroll.x + event.deltaX, node.scroll.y + event.deltaY)) return true;
    }
    return uiTopModal(this.entries()) !== null;
  }
  /** Whether a control or something that scrolls lies here, whichever way it can still go. A modal takes the whole screen. */
  panelAt(point: UiPoint): boolean {
    return uiTopModal(this.entries()) !== null || this.hits(point).some(node => node.pointerMode === 'capture' || node.hooks.onWheel !== undefined || node.scroll.maxX > 0 || node.scroll.maxY > 0);
  }
  key(event: UiElementKey): boolean {
    this.focus.update(this.entries());
    const current = this.focus.current;
    const ancestors: UiElement[] = []; for (let node = current; node; node = node.parent) ancestors.push(node);
    for (const node of ancestors.toReversed()) if (node.hooks.onKeyCapture?.(event, node)) return true;
    if (event.key === 'Tab') { this.focus.tab(event.shiftKey); return true; }
    for (const node of ancestors) if (node.hooks.onKey?.(event, node)) return true;
    if (event.key === 'Escape') {
      const entries = this.entries();
      for (let i = entries.length - 1; i >= 0; i--) {
        const node = entries[i]!.element;
        if (this.allowed(node) && node.hooks.onDismiss) { node.hooks.onDismiss(node); return true; }
      }
    }
    if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(event.key)
      && this.focus.move(event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1,
        event.key === 'Home' ? 'first' : event.key === 'End' ? 'last' : undefined)) return true;
    for (let node = current; node; node = node.parent) {
      const delta = event.key === 'PageDown' ? node.contentRect.height : event.key === 'PageUp' ? -node.contentRect.height
        : event.key === 'ArrowDown' ? 16 : event.key === 'ArrowUp' ? -16 : 0;
      if (delta && scrollUiElement(node, node.scroll.x, node.scroll.y + delta)) return true;
    }
    return uiTopModal(this.entries()) !== null;
  }
  text(text: string): boolean { const node = this.focus.current; return node && this.allowed(node) ? node.hooks.onText?.(text, node) ?? false : false; }
  private setHover(next: UiElement | null): void {
    if (next === this.hovered) return;
    const previous = this.hovered;
    let key: string | null = null;
    for (let node = next; node; node = node.parent) {
      if (!/^ui-\d+$/u.test(node.id) && node.id !== 'ui-root') {
        key = `${node.id}:${node.rect.x},${node.rect.y},${node.rect.width},${node.rect.height}`; break;
      }
    }
    if (key === null || key !== this.hoverKey) this.hoverSince = performance.now();
    this.hoverKey = key; this.hovered = next;
    for (let node = previous; node; node = node.parent) if (!next?.isDescendantOf(node)) node.hooks.onHover?.(false, node);
    for (let node = next; node; node = node.parent) if (!previous?.isDescendantOf(node)) node.hooks.onHover?.(true, node, this.hoverSince);
    this.invalidate();
  }
  /** Layout and retained-tree replacement can change the hit without a mouse move. */
  reconcileHover(): void { if (this.hoverPoint) this.setHover(this.hoverAt(this.hoverPoint, this.hits(this.hoverPoint)[0] ?? null)); }
  /** The hovered element: the topmost hit, unless a disabled element that opts in with `hoverWhenDisabled` (a locked
   * item slot, whose red corners and reason show on hover) is on top of it. Such an element still takes no input. */
  private hoverAt(point: UiPoint, hit: UiElement | null): UiElement | null {
    const entries = this.entries(), modal = uiTopModal(entries);
    for (let i = entries.length - 1; i >= 0; i--) {
      const node = entries[i]!.element;
      if (node === hit) return hit;
      if (!node.disabled || node.props['hoverWhenDisabled'] !== true || (modal && !node.isDescendantOf(modal))) continue;
      let shown = node.visible;
      for (let parent = node.parent; shown && parent; parent = parent.parent) shown = parent.visible && !parent.disabled;
      if (shown && containsPoint(node.rect, point) && containsPoint(node.clip, point)) return node;
    }
    return hit;
  }
  clearHover(): void { this.hoverPoint = null; this.setHover(null); }
  /** A hidden/replaced host must not retain a physical gesture across reconnect. */
  cancelPointers(): void {
    const captures = [...this.captured];
    for (const [pointerId] of captures) this.cancelledTails.add(pointerId);
    for (const pointerId of this.touchScrolls.keys()) this.cancelledTails.add(pointerId);
    for (const pointerId of this.pointerOwners.keys()) this.cancelledTails.add(pointerId);
    this.captured.clear(); this.touchScrolls.clear(); this.thumbDrag = null; this.pointerOwners.clear();
    for (const [pointerId, node] of captures) node.hooks.onPointer?.({ type: 'cancel', pointerId, button: 0,
      point: this.hoverPoint ?? { x: 0, y: 0 }, capture() {}, release() {} }, node);
  }
  dispose(): void { this.cancelPointers(); this.cancelledTails.clear(); this.clearHover(); }
}
