import { pixelTextKey, setPixelTextDensity, withPixelTextZoom } from '../../pixel-ui.js';
import { paintUiSkin } from '../components/art.js';
import { onArtDetailReady } from '../../art-density.js';
import { onSmoothLetters } from '../../smooth-letters-setting.js';
import { beginWholePixels, endWholePixels } from '../../device-pixels.js';
import { UiTextBridge } from './text-bridge.js';
import type { UiKitArt } from '../components/art.js';
import type { UiPoint, UiRect } from '../../geometry.js';
import { uiIntersectRect } from '../layout/box.js';
import { arrangeUiElement, type UiArrangeStats } from '../layout/arrange.js';
import type { UiLayer, UiScale } from '../tokens.js';
import { UiAnimations, type UiAnimation } from './animation.js';
import { UiElement, type UiElementKey, type UiElementWheel, type UiElementHooks, type UiPaintSpill } from './element.js';
import { UiFocus } from './focus.js';
import { UiInput, type UiRootPointer } from './input.js';
import { uiPaintEntries, type UiPaintEntry } from './layers.js';
export interface UiRootOptions { readonly onInvalidate?: () => void; readonly art?: UiKitArt; readonly scale?: UiScale; readonly dpr?: number; readonly label?: string; readonly reducedMotion?: boolean }
/** Moves the painting of a gliding element, and all it holds, to the exact screen pixel it was placed on. */
function glideInto(context: CanvasRenderingContext2D, element: UiElement): void {
  let owner: UiElement | null = element;
  while (owner && !owner.glide) owner = owner.parent;
  if (!owner?.glide) return;
  const { a, d, e, f } = context.getTransform(), { rect, glide } = owner;
  // The nudge settles exact halves on one side, so float noise cannot make a still label tremble.
  const onScreen = (value: number, scale: number, offset: number) => (Math.round(value * scale + offset + 1e-4) - offset) / scale;
  context.translate(onScreen(rect.x + glide.x, a, e) - rect.x, onScreen(rect.y + glide.y, d, f) - rect.y);
}

/** The clip of an element with the room it may paint in outside its box, on every side that nothing cuts off. */
function spilled({ rect, clip }: UiElement, spill: UiPaintSpill): UiRect {
  const left = clip.x === rect.x ? spill.left : 0, top = clip.y === rect.y ? spill.top : 0;
  const right = clip.x + clip.width === rect.x + rect.width ? spill.right : 0, bottom = clip.y + clip.height === rect.y + rect.height ? spill.bottom : 0;
  return { x: clip.x - left, y: clip.y - top, width: clip.width + left + right, height: clip.height + top + bottom };
}

export class UiRoot {
  readonly tree = new UiElement({ id: 'ui-root', kind: 'root', style: { display: 'stack', width: 'grow', height: 'grow' } });
  readonly animations = new UiAnimations();
  readonly focus = new UiFocus(() => this.invalidate());
  readonly input = new UiInput(() => this.entries(), this.focus, () => this.invalidate());
  art?: UiKitArt; scale: UiScale; dpr: number; reducedMotion: boolean;
  viewport: UiRect = { x: 0, y: 0, width: 0, height: 0 };
  private paintList: UiPaintEntry[] = [];
  private paintPhases = new Map<UiElement, number | boolean>();
  private structureDirty = true; private dirty = true;
  private textKey = pixelTextKey();
  /** How many host pixels one of this root's pixels takes. A phone at interface scale 1 shows machine windows twice as
   * large. Points and sizes a host passes in stay in host pixels; rects of elements are in the root's own. */
  private zoomed = 1;
  private canvas: HTMLCanvasElement | null = null;
  private canvasSizedExternally = false;
  private frame: number | null = null;
  private cleanup: (() => void) | null = null;
  private cssWidth = 0; private cssHeight = 0;
  private label: string; private readonly notify?: () => void;
  private readonly stopDetail: () => void;
  private readonly stopSmooth: () => void;
  disposed = false;
  constructor(options: UiRootOptions = {}) {
    this.notify = options.onInvalidate; this.art = options.art; this.scale = options.scale ?? 2; this.dpr = options.dpr ?? 1;
    this.reducedMotion = options.reducedMotion ?? false; this.label = options.label ?? 'Orchard UI';
    this.tree.connect(structure => this.invalidate(structure));
    this.stopDetail = onArtDetailReady(() => this.invalidate());
    this.stopSmooth = onSmoothLetters(() => this.invalidate());
  }
  animate(id: string, animation: UiAnimation): void { this.animations.add(id, animation); this.invalidate(); }
  mount(element: UiElement): UiElement { this.tree.append(element); return element; }
  unmount(element: UiElement): void { this.tree.remove(element); }
  resize(width: number, height: number, dpr = this.dpr): void {
    if (this.canvas) this.canvasSizedExternally = true;
    this.applyResize(width, height, dpr);
  }
  private applyResize(width: number, height: number, dpr = this.dpr): void {
    if (![width, height, dpr].every(Number.isFinite) || dpr <= 0) throw new Error('Invalid UI viewport');
    if (this.cssWidth === width && this.cssHeight === height && this.dpr === dpr
      && this.viewport.width === Math.floor(width / this.scale / this.zoomed) && this.viewport.height === Math.floor(height / this.scale / this.zoomed)
      && (!this.canvas || this.canvas.width === Math.round(width * dpr) && this.canvas.height === Math.round(height * dpr))) {
      this.snapCanvasStyle();
      return;
    }
    this.cssWidth = Math.max(0, width); this.cssHeight = Math.max(0, height); this.dpr = dpr;
    this.input.touchReach = Math.round(44 / this.scale / this.zoomed);
    this.viewport = { x: 0, y: 0, width: Math.floor(this.cssWidth / this.scale / this.zoomed), height: Math.floor(this.cssHeight / this.scale / this.zoomed) };
    if (this.canvas) {
      this.canvas.width = Math.round(this.cssWidth * dpr); this.canvas.height = Math.round(this.cssHeight * dpr);
      this.snapCanvasStyle();
    }
    this.tree.invalidate();
  }
  private snapCanvasStyle(): void {
    if (!this.canvas || this.canvas.width <= 0 || this.canvas.height <= 0) return;
    // Shown at exactly its own pixels: a size in between would make the browser stretch the picture.
    this.canvas.style.width = `${this.canvas.width / this.dpr}px`;
    this.canvas.style.height = `${this.canvas.height / this.dpr}px`;
  }
  setScale(scale: UiScale): void {
    if (!(scale > 0 && Number.isFinite(scale))) throw new Error('UI scale must be a positive number');
    if (scale !== this.scale) { this.scale = scale; this.applyResize(this.cssWidth, this.cssHeight); }
  }
  get zoom(): number { return this.zoomed; }
  setZoom(zoom: 1 | 2): void {
    if (zoom === this.zoomed) return;
    this.zoomed = zoom; this.applyResize(this.cssWidth, this.cssHeight); this.tree.invalidate();
  }
  invalidate(structure = false): void {
    if (this.disposed) return;
    this.dirty = true; this.structureDirty ||= structure; this.notify?.(); this.schedule();
  }
  /** True when the last painted pixels are stale because of an invalidation, text-density change, animation, or discrete phase change (e.g. caret blink). */
  needsPaint(now = performance.now()): boolean {
    if (this.dirty || this.structureDirty || this.textKey !== pixelTextKey() || this.animations.active) return true;
    for (const { element } of this.entries()) {
      const { hooks, clip } = element;
      if (!hooks.animated || (this.reducedMotion && !hooks.updatesWhenReduced) || clip.width <= 0 || clip.height <= 0) continue;
      if (!hooks.paintPhase) return true;
      if (this.paintPhases.get(element) !== hooks.paintPhase(now, this.reducedMotion)) return true;
    }
    return false;
  }
  entries(): readonly UiPaintEntry[] {
    if (this.structureDirty) { this.paintList = uiPaintEntries(this.tree); this.structureDirty = false; }
    return this.paintList;
  }
  arrange(): UiArrangeStats { return withPixelTextZoom(this.zoomed, () => this.arrangeNow()); }
  private arrangeNow(): UiArrangeStats {
    if (this.textKey !== pixelTextKey()) {
      this.textKey = pixelTextKey();
      const again = (element: UiElement): void => { element.measureDirty = true; element.layoutDirty = true; element.descendantsDirty = true; element.children.forEach(again); };
      again(this.tree);
    }
    if (this.tree.props['art'] !== this.art) this.tree.setProps({ art: this.art }, false);
    const stats = arrangeUiElement(this.tree, this.viewport, this.viewport, this.viewport);
    this.focus.update(this.entries()); this.input.reconcileHover(); this.textBridge?.sync(); return stats;
  }
  draw(context: CanvasRenderingContext2D, now = performance.now(), clear = true, view?: { readonly scale: number; readonly x: number; readonly y: number; readonly clip?: UiRect }): void {
    // A root drawn through here owns its canvas. Hosts that draw several roots into one HUD layer say its size themselves.
    setPixelTextDensity(view?.scale ?? this.scale, this.dpr);
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (clear) context.clearRect(0, 0, Math.round(this.cssWidth * this.dpr), Math.round(this.cssHeight * this.dpr));
    context.setTransform((view?.scale ?? this.scale) * this.dpr, 0, 0, (view?.scale ?? this.scale) * this.dpr, (view?.x ?? 0) * this.dpr, (view?.y ?? 0) * this.dpr);
    try { this.drawInContext(context, now, view?.clip); } finally { context.restore(); }
  }
  /** Paint into a host-owned HUD layer, preserving its transform and pixels.
   * Input coordinates and resize dimensions remain logical kit coordinates. */
  drawInContext(context: CanvasRenderingContext2D, now = performance.now(), viewportClip?: UiRect, layers?: readonly UiLayer[]): void {
    const zoom = this.zoomed; if (zoom === 1) { this.paint(context, now, viewportClip, layers); return; }
    context.save(); context.scale(zoom, zoom);
    try { withPixelTextZoom(zoom, () => this.paint(context, now, viewportClip && { x: viewportClip.x / zoom, y: viewportClip.y / zoom, width: viewportClip.width / zoom, height: viewportClip.height / zoom }, layers)); } finally { context.restore(); }
  }
  private paint(context: CanvasRenderingContext2D, now: number, viewportClip?: UiRect, layers?: readonly UiLayer[]): void {
    this.arrange();
    if (layers === undefined) this.paintPhases.clear();
    context.save();
    context.imageSmoothingEnabled = false;
    beginWholePixels(context);
    try {
      const paint = (element: UiElement, hook: UiElementHooks['paint']) => {
        if (!hook || element.clip.width <= 0 || element.clip.height <= 0) return;
        const own = element.hooks.paintSpill ? spilled(element, element.hooks.paintSpill(element)) : element.clip, clip = viewportClip ? uiIntersectRect(own, viewportClip) : own;
        if (clip.width <= 0 || clip.height <= 0) return;
        context.save(); glideInto(context, element);
        context.beginPath(); context.rect(clip.x, clip.y, clip.width, clip.height); context.clip();
        // `focused` is focus-visible: pointer and automatic focus don't light a control's focus look (BUG-064).
        try { hook(element, { art: this.art, context, now, focused: this.focus.current === element && this.focus.inputSource === 'keyboard',
          hovered: this.input.hovered?.isDescendantOf(element) ?? false, reducedMotion: this.reducedMotion }); }
        finally { context.restore(); }
      };
      // Scroll chrome follows its content within its layer, below floating windows.
      let layer: UiPaintEntry['layer'] | undefined;
      const overlays: UiElement[] = [];
      const flush = (count = overlays.length) => {
        for (let i = 0; i < count; i++) {
          const node = overlays.pop()!; paint(node, node.hooks.paintOverlay);
          const ring = uiFocusRingTarget(node);
          if (this.focus.current === node && this.focus.inputSource === 'keyboard' && !node.props['focusChrome']) paint(ring, (element, { context }) => {
            if (this.art && !this.art.missingArt) paintUiSkin(context, this.art.skin.button, 'outline.md.chamfered.idle.white', element.rect);
          });
        }
      };
      for (const entry of this.entries()) {
        if (layers && !layers.includes(entry.layer)) continue;
        if (entry.layer !== layer) { flush(); layer = entry.layer; }
        while (overlays.length && !entry.element.isDescendantOf(overlays.at(-1)!)) flush(1);
        paint(entry.element, entry.element.hooks.paint);
        if (layers === undefined && entry.element.hooks.animated && entry.element.hooks.paintPhase
          && (!this.reducedMotion || entry.element.hooks.updatesWhenReduced)
          && entry.element.clip.width > 0 && entry.element.clip.height > 0) {
          this.paintPhases.set(entry.element, entry.element.hooks.paintPhase(now, this.reducedMotion));
        }
        if (entry.element.hooks.paintOverlay || this.focus.current === entry.element) overlays.push(entry.element);
      }
      flush();
    } finally { endWholePixels(context); context.restore(); }
    this.dirty = false;
    if (this.canvas) this.canvas.setAttribute('aria-label', `${this.label}${this.focus.current ? `: ${this.focus.current.label || this.focus.current.id}` : ''}`);
  }
  private own(point: UiPoint): UiPoint { return this.zoomed === 1 ? point : { x: point.x / this.zoomed, y: point.y / this.zoomed }; }
  pointer(event: UiRootPointer): boolean { this.arrange(); return this.input.pointer(this.zoomed === 1 ? event : { ...event, point: this.own(event.point) }); }
  wheel(event: UiElementWheel): boolean { this.arrange(); return this.input.wheel(this.zoomed === 1 ? event : { ...event, point: this.own(event.point) }); }
  panelAt(point: UiPoint): boolean { this.arrange(); return this.input.panelAt(this.zoomed === 1 ? point : this.own(point)); }
  key(event: UiElementKey): boolean { this.arrange(); return this.input.key(event); }
  text(text: string): boolean { return this.input.text(text); }
  clientPoint(x: number, y: number): UiPoint {
    const bounds = this.canvas?.getBoundingClientRect();
    return bounds ? { x: (x - bounds.left) * this.cssWidth / Math.max(1, bounds.width) / this.scale,
      y: (y - bounds.top) * this.cssHeight / Math.max(1, bounds.height) / this.scale } : { x: x / this.scale, y: y / this.scale };
  }
  bindCanvas(canvas: HTMLCanvasElement): () => void {
    this.cleanup?.(); this.canvas = canvas; this.canvasSizedExternally = false;
    canvas.tabIndex = 0; canvas.setAttribute('role', 'application'); canvas.setAttribute('aria-label', this.label);
    this.textBridge = new UiTextBridge(canvas, () => this.focus.current, event => this.key(event), element => { const bounds = canvas.getBoundingClientRect(); return { x: bounds.x + element.rect.x * this.scale, y: bounds.y + element.rect.y * this.scale, width: element.rect.width * this.scale, height: element.rect.height * this.scale }; }, () => this.invalidate());
    const oldTouch = canvas.style.touchAction, oldWidth = canvas.style.width ?? '', oldHeight = canvas.style.height ?? '';
    canvas.style.touchAction = 'none';
    const abort = new AbortController(), signal = abort.signal;
    const pointer = (type: UiRootPointer['type']) => (event: PointerEvent) => {
      if (type === 'down') { canvas.focus(); canvas.setPointerCapture(event.pointerId); }
      if (this.pointer({ type, point: this.clientPoint(event.clientX, event.clientY), pointerId: event.pointerId,
        button: event.button, pointerType: event.pointerType, isPrimary: event.isPrimary,
        shiftKey: event.shiftKey, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey })) event.preventDefault();
      if ((type === 'up' || type === 'cancel') && canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    canvas.addEventListener('pointerdown', pointer('down'), { signal });
    canvas.addEventListener('pointermove', pointer('move'), { signal });
    canvas.addEventListener('pointerup', pointer('up'), { signal });
    canvas.addEventListener('pointercancel', pointer('cancel'), { signal });
    canvas.addEventListener('pointerleave', () => this.input.clearHover(), { signal });
    canvas.addEventListener('contextmenu', event => event.preventDefault(), { signal });
    canvas.addEventListener('keydown', event => { if (this.key(event)) event.preventDefault(); }, { signal });
    canvas.addEventListener('wheel', event => {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.cssHeight : 1;
      if (this.wheel({ point: this.clientPoint(event.clientX, event.clientY), deltaX: event.deltaX * unit / this.scale,
        deltaY: event.deltaY * unit / this.scale })) event.preventDefault();
    }, { passive: false, signal });
    for (const type of ['start', 'update', 'end'] as const) canvas.addEventListener(`composition${type}`, event => {
      const node = this.focus.current;
      node?.hooks.onComposition?.(type, (event as CompositionEvent).data, node);
      this.invalidate();
    }, { signal });
    canvas.addEventListener('beforeinput', event => {
      const node = this.focus.current;
      if (node?.hooks.onBeforeInput?.(event, node) || (event.inputType === 'insertText' && event.data && this.text(event.data))) event.preventDefault();
    }, { signal });
    for (const type of ['copy', 'cut', 'paste'] as const) canvas.addEventListener(type, event => {
      const node = this.focus.current;
      const result = node?.hooks.onClipboard?.(type, event.clipboardData?.getData('text/plain') ?? '', node);
      if (result !== undefined && result !== null) {
        if (type !== 'paste') event.clipboardData?.setData('text/plain', result);
        event.preventDefault(); this.invalidate();
      }
    }, { signal });
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const motion = () => { this.reducedMotion = media.matches; this.invalidate(); };
    media.addEventListener('change', motion, { signal }); motion();
    const visibility = () => {
      if (document.hidden) { if (this.frame !== null) cancelAnimationFrame(this.frame); this.frame = null; this.animations.resetClock(); }
      else this.invalidate();
    };
    document.addEventListener('visibilitychange', visibility, { signal });
    let measuring = false;
    const measure = () => {
      if (measuring || this.canvasSizedExternally || this.canvas !== canvas) return;
      measuring = true;
      try {
        // Restore CSS-driven sizing before measuring so our previous pixel-snapped inline dimensions do not pin the canvas (BUG-179).
        canvas.style.width = oldWidth;
        canvas.style.height = oldHeight;
        const bounds = canvas.getBoundingClientRect();
        this.applyResize(bounds.width, bounds.height, window.devicePixelRatio || 1);
      } finally {
        measuring = false;
      }
    };
    const observer = new ResizeObserver(() => measure());
    observer.observe(canvas);
    if (canvas.parentElement) observer.observe(canvas.parentElement);
    window.addEventListener('resize', measure, { signal });
    window.visualViewport?.addEventListener('resize', measure, { signal });
    measure();
    let attached = true;
    const cleanup = () => {
      if (!attached) return;
      attached = false;
      abort.abort(); this.textBridge?.dispose(); this.textBridge = undefined; observer.disconnect(); if (this.frame !== null) cancelAnimationFrame(this.frame);
      this.frame = null; this.canvas = null; this.canvasSizedExternally = false;
      canvas.style.touchAction = oldTouch; canvas.style.width = oldWidth; canvas.style.height = oldHeight;
      this.input.dispose(); this.cleanup = null;
    };
    this.cleanup = cleanup;
    return cleanup;
  }
  private textBridge?: UiTextBridge;
  private schedule(): void {
    if (!this.canvas || this.frame !== null || this.disposed || document.hidden) return;
    this.frame = requestAnimationFrame(now => {
      this.frame = null;
      const animated = this.animations.active || this.entries().some(({ element }) => element.hooks.animated && (!this.reducedMotion || element.hooks.updatesWhenReduced) && element.clip.width > 0 && element.clip.height > 0);
      this.animations.tick(now, true, this.reducedMotion);
      const context = this.canvas?.getContext('2d');
      if (context && this.needsPaint(now)) this.draw(context, now);
      if (animated) this.schedule();
    });
  }
  dispose(): void {
    if (this.disposed) return;
    this.cleanup?.(); this.stopDetail(); this.stopSmooth(); this.disposed = true; this.tree.dispose(); this.animations.dispose(); this.input.dispose(); this.focus.dispose(); this.paintList = []; this.paintPhases.clear();
  }
}

/** The element the keyboard focus ring is drawn around: a text field's whole chrome (glyph, text and clear button),
 * not its inner editor, so the ring lines up with the field (BUG-064). */
export function uiFocusRingTarget(node: UiElement): UiElement {
  return node.parent?.kind === 'input-field' ? node.parent : node;
}
