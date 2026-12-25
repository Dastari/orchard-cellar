import { containsPoint, type UiPoint } from '../../../geometry.js';
import { uiButton, uiRoundFace } from '../button.js';
import type { UiKitIconName } from '../parts.js';
import { paintUiScrollbar } from '../scroll-art.js';
import { uiFixed, type UiStyle } from '../../layout/box.js';
import { scrollUiElement } from '../../layout/scroll.js';
import { UiElement, type UiElementWheel, type UiPaintContext } from '../../runtime/element.js';
import type { UiControlSize, UiTone } from '../../tokens.js';

/** Interactive pan/zoom hooks for an area that supports mouse/finger drag, two-finger pinch, wheel zoom and double-click reset. */
export interface SkillPanZoomHooks {
  readonly pointerDown: (pointerId: number, point: UiPoint, element: UiElement, onPlate: boolean) => 'pinch' | 'pan' | 'ignore';
  readonly beginDrag: (pointerId: number, start: UiPoint, element: UiElement) => boolean;
  readonly pointerMove: (pointerId: number, point: UiPoint, element: UiElement) => boolean;
  readonly pointerUp: (pointerId: number, point: UiPoint, element: UiElement, cancelled: boolean, onPlate: boolean) => void;
  readonly wheel: (event: UiElementWheel, element: UiElement) => boolean;
  readonly scroll?: (element: UiElement) => void;
}

/** The skill window places every part itself, as the drawings do, and shows a list of parts again whenever something changes. Parts are
 * matched by their key, so an element that is still there keeps its focus, its scroll and a finger that rests on it. Places are art px. */
interface PartBase {
  readonly key: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  readonly label?: string; readonly props?: Readonly<Record<string, unknown>>;
  readonly press?: () => void;
  /** What a press means right now. A press that began under another meaning does nothing. */ readonly means?: string;
}
export interface SkillPartState { readonly hovered: boolean; /** Focused by a key, so it shows. */ readonly focused: boolean; /** Focused at all. */ readonly current?: boolean; readonly pressed: boolean }
/** `drop` gets the place in the window's own pixels. */
export interface SkillCarry { readonly take: () => void; readonly drop: (point: UiPoint) => void; readonly cancel: () => void }
/** Painted by the window itself; the context stands in the part's corner, in logical pixels. */
export interface SpotPart extends PartBase { readonly kind: 'spot'; readonly paint?: (paint: UiPaintContext, state: SkillPartState) => void; readonly group?: string; readonly animated?: () => boolean; /** Dragging takes something out of the window. */ readonly carry?: SkillCarry }
export interface ButtonPart extends PartBase { readonly kind: 'button'; readonly text: string; readonly icon?: UiKitIconName; readonly tone?: UiTone; readonly size?: UiControlSize; readonly round?: boolean; readonly disabled?: boolean }
export type AreaPaint = (paint: UiPaintContext, state: SkillPartState, scroll: { readonly x: number; readonly y: number }) => void;
/** A part with parts of its own. `scroll` turns it into a window on a larger page. */
export interface AreaPart extends PartBase {
  readonly kind: 'area'; readonly parts: readonly SkillPart[]; readonly page?: { readonly w: number; readonly h: number }; readonly scroll?: 'x' | 'y' | 'both'; /** `thin`: a line that only shows the place, for a thumb. */ readonly bar?: 'rail' | 'thin' | 'none'; readonly barInk?: string;
  /** Paints behind the parts; `scroll` is how far the page has moved, in logical pixels. */
  readonly paint?: AreaPaint; readonly animated?: () => boolean; /** Paints on top of them. */ readonly over?: AreaPaint; /** Dragging moves the page in both directions. */ readonly pan?: boolean;
  /** Full pan, wheel zoom, two-finger pinch and double-click reset hooks. */ readonly panZoom?: SkillPanZoomHooks;
  /** Takes presses that miss its parts. */ readonly solid?: boolean; readonly modal?: boolean; readonly dismiss?: () => void;
}
/** An element of the kit that is made once. */
export interface WidgetPart extends PartBase { readonly kind: 'widget'; readonly make: () => UiElement }
export type SkillPart = SpotPart | ButtonPart | AreaPart | WidgetPart;

const at = (part: PartBase): UiStyle => ({ position: 'absolute', inset: { left: uiFixed(Math.round(part.x / 2)), top: uiFixed(Math.round(part.y / 2)) }, width: uiFixed(Math.max(0, Math.round(part.w / 2))), height: uiFixed(Math.max(0, Math.round(part.h / 2))) });
const samePlace = (a: PartBase, b: PartBase) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

interface Held { readonly element: UiElement; part: SkillPart; readonly state: { hovered: boolean; focused: boolean; current?: boolean; pressed: boolean }; readonly inner?: SkillStage; spacer?: UiElement }

export class SkillStage {
  private readonly held = new Map<string, Held>();
  constructor(readonly host: UiElement) {}
  element(key: string): UiElement | undefined { return this.held.get(key)?.element; }
  stage(key: string): SkillStage | undefined { return this.held.get(key)?.inner; }
  state(key: string): SkillPartState | undefined { return this.held.get(key)?.state; }
  /** The stages of the areas that stand on this one. */
  inner(): readonly SkillStage[] { return [...this.held.values()].flatMap(({ inner }) => inner ? [inner] : []); }
  /** A part of this stage or of an area in it. */
  find(key: string): UiElement | undefined { const own = this.element(key); if (own) return own; for (const { inner } of this.held.values()) { const found = inner?.find(key); if (found) return found; } return undefined; }
  /** The part that has the focus, in this stage or in an area of it. */
  focused(): UiElement | undefined { for (const { state, element, inner } of this.held.values()) { if (state.current && !inner) return element; const found = inner?.focused(); if (found) return found; } return undefined; }

  show(parts: readonly SkillPart[]): void {
    const keys = new Set(parts.map(part => part.key));
    for (const [key, held] of this.held) if (!keys.has(key) || parts.find(part => part.key === key)!.kind !== held.part.kind) { this.held.delete(key); held.element.dispose(); }
    const order: UiElement[] = [];
    for (const part of parts) {
      let held = this.held.get(part.key);
      if (held) this.renew(held, part); else { held = this.make(part); this.held.set(part.key, held); this.host.append(held.element); }
      order.push(held.element);
    }
    const others = this.host.children.filter(child => !order.includes(child)); this.host.reorderChildren([...others, ...order]);
  }
  private renew(held: Held, part: SkillPart): void {
    const before = held.part, { element } = held; held.part = part;
    if (!samePlace(before, part)) element.setStyle(at(part));
    if (before.props !== part.props || before.label !== part.label) element.setProps({ ...part.props, ...(part.label !== undefined && part.kind !== 'button' ? { label: part.label } : {}) }, false);
    if (part.kind === 'button' && before.kind === 'button') {
      if (before.text !== part.text || before.icon !== part.icon || before.tone !== part.tone) element.setProps({ label: part.text, icon: part.icon, tone: part.tone ?? 'primary' }, false);
      element.label = part.label ?? part.text; if (element.disabled !== (part.disabled === true)) element.setDisabled(part.disabled === true);
    }
    if (part.kind === 'area') { held.spacer?.setStyle({ width: uiFixed(Math.round((part.page?.w ?? part.w) / 2)), height: uiFixed(Math.round((part.page?.h ?? part.h) / 2)) }); held.inner!.show(part.parts); }
    if (part.kind === 'spot') element.focusable = part.press !== undefined;
    element.invalidateRoot?.(false);
  }
  /** Updates the page size of a scrollable area and the rects of its child spots in place without rebuilding. */
  syncLayout(areaKey: string, page: { readonly w: number; readonly h: number }, places: ReadonlyMap<string, { readonly x: number; readonly y: number; readonly w: number; readonly h: number }>): void {
    const held = this.held.get(areaKey);
    if (!held || held.part.kind !== 'area') return;
    held.spacer?.setStyle({ width: uiFixed(Math.round(page.w / 2)), height: uiFixed(Math.round(page.h / 2)) });
    const inner = held.inner;
    if (inner) for (const [key, box] of places) {
      const child = inner.held.get(key);
      if (!child) continue;
      if (child.part.x !== box.x || child.part.y !== box.y || child.part.w !== box.w || child.part.h !== box.h) {
        child.part = { ...child.part, ...box };
        child.element.setStyle(at(child.part));
      }
    }
    held.element.invalidateRoot?.(false);
  }
  private make(part: SkillPart): Held {
    if (part.kind === 'widget') { const element = part.make(); element.setStyle(at(part)); return { element, part, state: { hovered: false, focused: false, pressed: false } }; }
    if (part.kind === 'button') return this.makeButton(part);
    return part.kind === 'area' ? this.makeArea(part) : this.makeSpot(part);
  }
  private makeButton(part: ButtonPart): Held {
    let armed: string | undefined; const holder: { held?: Held } = {}, state: Held['state'] = { hovered: false, focused: false, pressed: false };
    const inner = uiButton({ id: part.key, label: part.text, ariaLabel: part.label ?? part.text, icon: part.icon, tone: part.tone ?? 'primary', size: part.size ?? 'sm', disabled: part.disabled === true, ...(part.round ? { face: uiRoundFace } : {}), layout: at(part),
      onPress: event => { const now = holder.held!.part; if ('key' in event ? (event as { readonly repeat?: boolean }).repeat === true : armed !== (now.means ?? '')) return; now.press?.(); } });
    const element = new UiElement({ ...inner.hooks, props: { ...inner.props, ...part.props },
      onFocus(focused, target, source) { state.current = focused; inner.hooks.onFocus?.(focused, target, source); },
      onPointer(event, target) { if (event.type === 'down') armed = holder.held!.part.means ?? ''; return inner.hooks.onPointer!(event, target); } });
    return holder.held = { element, part, state };
  }
  private hooks(held: () => Held) {
    let start: UiPoint | null = null, armed = '', pointerId: number | null = null;
    const again = () => held().element.invalidateRoot?.(false);
    const cancelArm = () => { if (start !== null) { start = null; pointerId = null; held().state.pressed = false; again(); } };
    let carried: SkillCarry | null = null;
    const carry = (event: Parameters<NonNullable<UiElement['hooks']['onPointer']>>[0], what: SkillCarry): boolean => {
      if (event.type === 'down') { if (event.button !== 0) return false; start = event.point; event.capture(); return true; }
      if (event.type === 'move') { if (start && !carried && Math.hypot(event.point.x - start.x, event.point.y - start.y) > 4) { carried = what; what.take(); } return start !== null; }
      if (event.type !== 'up' && event.type !== 'cancel' || !start) return false;
      const taken = carried; start = null; carried = null; event.release(); if (event.type === 'up') taken?.drop(event.point); else taken?.cancel(); return true;
    };
    return {
      onHover: (hovered: boolean) => { held().state.hovered = hovered; again(); },
      onFocus: (focused: boolean, _element: UiElement, source?: 'keyboard' | 'pointer') => { held().state.current = focused; held().state.focused = focused && source === 'keyboard'; again(); },
      onPointer: (event: Parameters<NonNullable<UiElement['hooks']['onPointer']>>[0], element: UiElement): boolean => {
        const { part, state } = held(); if (part.kind === 'spot' && part.carry) return carry(event, part.carry); if (!part.press) return false;
        const pz = this.panZoom;
        if (pz) {
          if (event.type === 'down' && event.button === 0) {
            event.capture();
            const mode = pz.hooks.pointerDown(event.pointerId, event.point, pz.area, true);
            if (mode === 'pinch') {
              this.cancelArmed();
              this.pinching = true;
              return true;
            }
            start = event.point; pointerId = event.pointerId; armed = part.means ?? ''; state.pressed = true;
            this.armedCancel.add(cancelArm); again(); return true;
          }
          if (event.type === 'move') {
            if (this.pinching || this.dragging) {
              pz.hooks.pointerMove(event.pointerId, event.point, pz.area);
              return true;
            }
            if (start && pointerId === event.pointerId && Math.hypot(event.point.x - start.x, event.point.y - start.y) > 4) {
              const origin = start;
              cancelArm();
              this.armedCancel.delete(cancelArm);
              if (pz.hooks.beginDrag(event.pointerId, origin, pz.area)) {
                this.dragging = true;
                pz.hooks.pointerMove(event.pointerId, event.point, pz.area);
              }
            }
            return true;
          }
          if (event.type === 'up' || event.type === 'cancel') {
            const wasArmed = start !== null && pointerId === event.pointerId && !this.dragging && !this.pinching;
            cancelArm();
            this.armedCancel.delete(cancelArm);
            pz.hooks.pointerUp(event.pointerId, event.point, pz.area, event.type === 'cancel', true);
            if (pz.activeCount() === 0) { this.dragging = false; this.pinching = false; }
            event.release(); again();
            if (event.type === 'up' && wasArmed && containsPoint(element.clip, event.point) && armed === (part.means ?? '')) part.press();
            return true;
          }
          return false;
        }
        if (event.type === 'down' && event.button === 0) { start = event.point; armed = part.means ?? ''; state.pressed = true; event.capture(); again(); return true; }
        if (event.type === 'move' && start) {
          // A drag that begins on a skill moves the land below it.
          const drag = this.drag; if (drag && Math.hypot(event.point.x - start.x, event.point.y - start.y) > 4 && drag.begin(start)) { state.pressed = false; start = null; this.dragging = true; }
          if (this.dragging) drag?.move(event.point); return true;
        }
        if (this.dragging) { if (event.type === 'move') this.drag?.move(event.point); else { this.dragging = false; event.release(); } again(); return true; }
        if (event.type === 'up' && start) { start = null; state.pressed = false; event.release(); again(); if (containsPoint(element.clip, event.point) && armed === (part.means ?? '')) part.press(); return true; }
        if (event.type === 'cancel') { start = null; state.pressed = false; event.release(); again(); return true; }
        return false;
      },
      onKey: (event: { readonly key: string; readonly repeat?: boolean }): boolean => {
        const { part } = held(); if (!part.press || event.key !== 'Enter' && event.key !== ' ') return false;
        if (!event.repeat) part.press(); return true;
      },
    };
  }
  /** Set on the stage of a page that can be dragged. */
  drag: { begin(point: UiPoint): boolean; move(point: UiPoint): void } | null = null;
  /** Set on the stage of a pan/zoom road area so plate gestures coordinate with pan and two-finger pinch. */
  panZoom: { readonly hooks: SkillPanZoomHooks; readonly area: UiElement; readonly activeCount: () => number } | null = null;
  private dragging = false;
  private pinching = false;
  private readonly armedCancel = new Set<() => void>();
  cancelArmed(): void { for (const fn of [...this.armedCancel]) fn(); this.armedCancel.clear(); }
  beginPinch(): void { this.cancelArmed(); this.pinching = true; }
  endPanZoom(): void { this.dragging = false; this.pinching = false; }
  private makeSpot(part: SpotPart): Held {
    const holder: { held?: Held } = {}, held = () => holder.held!, now = () => held().part as SpotPart;
    const element = new UiElement({ id: part.key, kind: 'skill-part', label: part.label, focusable: part.press !== undefined, pointerMode: part.press || part.carry ? 'capture' : 'passthrough', focusGroup: part.group, props: { ...part.props, ...(part.press ? { focusChrome: true } : {}) }, style: at(part),
      get animated() { return holder.held ? now().animated?.() === true : false; }, ...this.hooks(held),
      paint(target, paint) { const draw = now().paint; if (!draw || paint.art?.missingArt) return; paint.context.save(); paint.context.translate(target.rect.x, target.rect.y); draw(paint, held().state); paint.context.restore(); } });
    return holder.held = { element, part, state: { hovered: false, focused: false, pressed: false } };
  }
  private makeArea(part: AreaPart): Held {
    const holder: { held?: Held } = {}, held = () => holder.held!, now = () => held().part as AreaPart, scroll = part.scroll !== undefined;
    let from: { readonly point: UiPoint; readonly x: number; readonly y: number } | null = null;
    const areaPointers = new Set<number>();
    const drag = { begin(point: UiPoint): boolean { const { scroll: place } = element; if (place.maxX <= 0 && place.maxY <= 0) return false; from = { point, x: place.x, y: place.y }; return true; },
      move(point: UiPoint): void { if (from) scrollUiElement(element, from.x + from.point.x - point.x, from.y + from.point.y - point.y); } };
    // The parts stand on the page, so they move when it does: the kit scrolls only what takes part in the layout.
    const spacer = scroll ? new UiElement({ kind: 'skill-page', pointerMode: 'passthrough', style: { display: 'stack', width: uiFixed(Math.round((part.page?.w ?? part.w) / 2)), height: uiFixed(Math.round((part.page?.h ?? part.h) / 2)), shrink: 0 } }) : undefined;
    const element: UiElement = new UiElement({ id: part.key, kind: scroll ? 'scroll-area' : 'skill-area', label: part.label, pointerMode: part.pan || part.panZoom || part.modal || part.solid ? 'capture' : 'passthrough',
      props: { ...part.props, ...(part.panZoom ? { multiPointer: true } : {}), ...(part.bar === 'rail' ? { scrollbarWidth: 12 } : {}), ...(part.bar === 'rail' ? {} : { scrollbarVisible: false }) },
      style: { ...at(part), ...(part.modal ? { zLayer: 'modal' as const } : {}), display: 'stack', overflow: part.scroll === 'both' ? 'scroll' : part.scroll ? `scroll-${part.scroll}` : 'clip' }, children: spacer ? [spacer] : [],
      get animated() { return holder.held ? now().animated?.() === true : false; }, ...(part.dismiss ? { onDismiss: () => now().dismiss?.() } : {}),
      onScroll(target) { now().panZoom?.scroll?.(target); },
      onWheel(event, target) { return now().panZoom?.wheel(event, target) ?? false; },
      onPointer(event, target) {
        const pz = now().panZoom;
        if (pz) {
          if (event.type === 'down' && event.button === 0) {
            areaPointers.add(event.pointerId);
            const mode = pz.pointerDown(event.pointerId, event.point, target, false);
            if (mode === 'pinch') inner.beginPinch();
            event.capture(); return true;
          }
          if (event.type === 'move' && areaPointers.has(event.pointerId)) { pz.pointerMove(event.pointerId, event.point, target); return true; }
          if ((event.type === 'up' || event.type === 'cancel') && areaPointers.has(event.pointerId)) {
            areaPointers.delete(event.pointerId);
            pz.pointerUp(event.pointerId, event.point, target, event.type === 'cancel', false);
            if (inner.panZoom?.activeCount() === 0) inner.endPanZoom();
            event.release(); return true;
          }
          return false;
        }
        if (!now().pan) return false;
        if (event.type === 'down' && event.button === 0 && drag.begin(event.point)) { event.capture(); return true; }
        if (event.type === 'move' && from) { drag.move(event.point); return true; }
        if (from && (event.type === 'up' || event.type === 'cancel')) { from = null; event.release(); return true; } return false;
      },
      paint(target, paint) { const draw = now().paint; if (!draw || paint.art?.missingArt) return; paint.context.save(); paint.context.translate(target.rect.x, target.rect.y); draw(paint, held().state, target.scroll); paint.context.restore(); },
      paintOverlay(target, paint) {
        const over = now().over; if (over && !paint.art?.missingArt) { paint.context.save(); paint.context.translate(target.rect.x, target.rect.y); over(paint, held().state, target.scroll); paint.context.restore(); }
        if (now().bar === 'rail') paintUiScrollbar(target, paint.context, paint.art);
        else if (now().bar === 'thin' && target.scroll.maxY > 0) { const r = target.rect, length = r.height - 6, thumb = Math.max(15, Math.round(length * r.height / (r.height + target.scroll.maxY))); paint.context.fillStyle = now().barInk ?? '#c89a5a'; paint.context.fillRect(r.x + r.width - 1.5, r.y + 2 + Math.round((length - thumb) * target.scroll.y / target.scroll.maxY), 1.5, thumb); }
      } });
    const inner = new SkillStage(spacer ?? element);
    if (part.panZoom) {
      const tracked = new Set<number>();
      const wrap: SkillPanZoomHooks = {
        pointerDown(id, point, target, onPlate) { tracked.add(id); return now().panZoom!.pointerDown(id, point, target, onPlate); },
        beginDrag(id, start, target) { return now().panZoom!.beginDrag(id, start, target); },
        pointerMove(id, point, target) { return now().panZoom!.pointerMove(id, point, target); },
        pointerUp(id, point, target, cancelled, onPlate) { tracked.delete(id); now().panZoom!.pointerUp(id, point, target, cancelled, onPlate); },
        wheel(event, target) { return now().panZoom!.wheel(event, target); },
      };
      inner.panZoom = { hooks: wrap, area: element, activeCount: () => tracked.size + areaPointers.size };
    } else if (part.pan) inner.drag = drag;
    const made: Held = { element, part, state: { hovered: false, focused: false, pressed: false }, inner, ...(spacer ? { spacer } : {}) }; holder.held = made; inner.show(part.parts); return made;
  }
}
