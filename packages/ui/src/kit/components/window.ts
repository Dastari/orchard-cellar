import { drawArt } from '../../art-density.js';
import { containsPoint, type UiRect } from '../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { selectAtlasFrame } from '../../sprite.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import type { UiLoadedSkinFamily } from '../skin/load.js';
import { UI_FRAME_SPECS, type UiFrameStyle } from '../skin/frame-styles.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { paintUiMissingArt, paintUiSkin, uiElementGround, uiSkinFrame, type UiKitArt } from './art.js';
import { uiFlex } from './layout.js';
import { paintLookDisc, paintLookPlate } from './look-buttons.js';
import { CREAM } from './look-pen.js';
import { paintLookSlotFace } from './slot-look.js';
import { paintUiKitIcon } from './parts.js';
import { paintUiScrollbar } from './scroll-art.js';

/** Game window chrome: the frame says what the window is for (`UI_FRAME_SPECS`), its title stands centred on the top
 * edge and a close control in the frame's own material sits in the top-right corner. Text and symbols inside take the
 * inks of the frame's ground. Windows size to their content. */
export interface UiWindowOptions {
  readonly id?: string; readonly title: string;
  readonly onClose?: () => void; readonly closeLabel?: string;
  /** A host-built close control (usually uiWindowClose with its own guards) placed where the plaque goes. */
  readonly closeControl?: UiElement;
  /** Body layout; windows default to a column that fits its children. */
  readonly layout?: UiStyle; readonly children?: readonly UiElement[];
  /** Content below a carved divider, such as the hotbar row. */
  /** Below the footer, for what may wait until somebody scrolls. */ readonly tail?: UiElement; readonly footer?: UiElement;
  /** Visual accent for station windows. */
  readonly accent?: UiWindowAccent;
  /** The frame for the job: `window` (default) for bags, settings and shops, `workshop` for machines, `hearth` for fire
   * and food, `cellar`, `crate` for stores, `book`, `notice`, `letter`, `glass` over the world, `pane` for the tools of the editor, `arcane` for magic. */
  readonly frame?: UiFrameStyle;
  /** Content that places itself from the window's own edge (machine windows): no padding, no divider. */
  readonly flush?: boolean;
}
export type UiWindowAccent = 'none' | 'ember' | 'hearth' | 'orchard' | 'cellar' | 'brine' | 'forge';
/** Transparent space above the wood that the ribbon and close button overhang. */
export const UI_WINDOW_OVERHANG = 6;
const RIBBON_TAILS = 54;
/** The frame style a title or close control belongs to; its window sets it. */
const styleOf = (element: UiElement): UiFrameStyle => typeof element.props['frameStyle'] === 'string' ? element.props['frameStyle'] as UiFrameStyle : 'window';

/** Glass has no plate for its title: the words stand on a line across the window. */
const FLAT_TITLES: ReadonlySet<UiFrameStyle> = new Set(['glass', 'pane']);
export function uiWindowRibbon(title: string, options: { readonly id?: string; readonly frame?: UiFrameStyle } = {}): UiElement {
  const style = options.frame ?? 'window', { title: spec, ground: made } = UI_FRAME_SPECS[style], glass = FLAT_TITLES.has(style);
  const room = (width: number) => Math.max(0, width - (style === 'window' ? RIBBON_TAILS - 6 : glass ? 24 : spec.pad * 2 - 6));
  return new UiElement({ id: options.id, kind: 'window-ribbon', label: title, props: { text: title, frameStyle: style },
    style: { height: uiFixed(spec.height), ...(glass ? { width: 'grow' as const } : {}), shrink: 0 },
    measure(element) {
      const width = Math.max(spec.min, measurePixelText(String(element.props['text']), 1, glass ? 'bold' : 'title') + (glass ? 24 : spec.pad * 2));
      return { min: { width: Math.min(width, Math.max(24, spec.min)), height: spec.height }, preferred: { width, height: spec.height } };
    },
    paint(element, { context, art }) {
      if (!art) return;
      const r = element.rect; if (art.missingArt) { paintUiMissingArt(context, r, art); return; }
      const font = glass ? 'bold' : 'title', text = fitPixelText(String(element.props['text']), room(r.width), 1, font);
      if (glass) {
        const ground = UI_GROUNDS[made]; context.fillStyle = ground.line; context.fillRect(r.x, r.y + spec.height - 1, r.width, 1);
        drawPixelText(context, art.pixel, text, r.x + 3, r.y + spec.text, { font, color: ground.accent }); return;
      }
      if (style === 'window' || !art.skin.kit[`title.${style}`]) paintRibbon(context, art.skin.feedback, r);
      else paintUiSkin(context, art.skin.kit, `title.${style}`, r);
      drawPixelText(context, art.pixel, text, r.x + Math.floor((r.width - measurePixelText(text, 1, font)) / 2), r.y + spec.text, { font, color: spec.ink });
    },
  });
}
/** Paints a frame and its face into a rect that includes the title's overhang. `cold` is a hearth whose fire is out. */
export function paintUiFrameStyle(context: CanvasRenderingContext2D, art: UiKitArt, style: UiFrameStyle, r: UiRect, cold = false): void {
  const { head } = UI_FRAME_SPECS[style], body = { x: r.x, y: r.y + head, width: r.width, height: Math.max(0, r.height - head) };
  if (art.missingArt) { paintUiMissingArt(context, body, art); return; }
  const key = `frame.${style}${cold && style === 'hearth' ? '.cold' : ''}`;
  if (style === 'pane') { paintLookPlate(context, body, {}); return; }
  if (style === 'glass') { paintUiSkin(context, art.skin.frame, 'tooltip_dark.neutral', body); return; }
  if (style !== 'window' && art.skin.kit[key]) { paintUiSkin(context, art.skin.kit, key, body); return; }
  paintUiSkin(context, art.skin.frame, 'wood', body);
  paintUiSkin(context, art.skin.frame, 'parchment', { x: body.x + 10, y: body.y + 13, width: Math.max(0, body.width - 20), height: Math.max(0, body.height - 23) });
}

/** The banner's curved crest repeats one clean centre column, as the legacy ribbon did. */
function paintRibbon(context: CanvasRenderingContext2D, family: UiLoadedSkinFamily, r: UiRect): void {
  const entry = family['banner.base.0']; const source = entry && uiSkinFrame(entry);
  if (!entry || !source) return;
  const left = Math.floor(source.width / 2), right = source.width - left - 1, middle = Math.max(0, r.width - left - right);
  const image = entry.asset.image;
  drawArt(context, image, source.x, source.y, left, source.height, r.x, r.y, left, source.height);
  if (middle > 0) drawArt(context, image, source.x + left, source.y, 1, source.height, r.x + left, r.y, middle, source.height);
  drawArt(context, image, source.x + left + 1, source.y, right, source.height, r.x + left + middle, r.y, right, source.height);
}

/** Station emblem: the machine's own art on the glass of a slot, used inside the station header. */
export function uiWindowEmblem(child: UiElement): UiElement {
  return new UiElement({ kind: 'window-emblem', style: { width: uiFixed(28), height: uiFixed(31), display: 'stack', padding: { left: 2, right: 2, top: 4, bottom: 6 }, shrink: 0 },
    children: [child.setStyle({ width: 'grow', height: 'grow' })],
    paint(element, { context, art }) {
      if (!art || art.missingArt) return;
      paintLookSlotFace(context, element.rect, { quality: 'common', hasItem: false, calm: uiElementGround(element)?.dark === false });
    },
  });
}

/** The frames of bags, chests, machines, casks and fires: what they show stands in slots. */
const SLOT_FRAMES: ReadonlySet<UiFrameStyle> = new Set(['window', 'crate', 'workshop', 'cellar', 'hearth']);
/** Close plaque in the frame's own material: it lights its cross on hover and sinks when pressed. The hit area extends
 * past the plaque for touch. A window sets the frame style and the place when it takes the control. */
export function uiWindowClose(options: { readonly label?: string; readonly onPress: () => void; readonly id?: string }): UiElement {
  let pressed = false;
  return new UiElement({ id: options.id, kind: 'button', label: options.label ?? 'Close', focusable: true, pointerMode: 'capture',
    props: { tone: 'primary', buttonSurface: true },
    style: { width: uiFixed(24), height: uiFixed(24), shrink: 0 },
    onPointer(event, element) {
      if (event.type === 'down' && event.button === 0) { pressed = true; event.capture(); element.invalidateRoot?.(false); return true; }
      if (event.type === 'up' && pressed) { pressed = false; event.release(); element.invalidateRoot?.(false);
        if (containsPoint(element.clip, event.point)) options.onPress(); return true; }
      if (event.type === 'cancel') { pressed = false; event.release(); return true; }
      return pressed;
    },
    onKey(event) { if (event.key === 'Enter' || event.key === ' ') { options.onPress(); return true; } return false; },
    paint(element, { context, art, hovered, focused }) {
      if (!art || art.missingArt) return;
      const r = element.rect, style = styleOf(element), look = pressed ? 'pressed' : hovered || focused ? 'hover' : 'idle';
      if (style === 'pane') { paintUiKitIcon(context, art, 'cross', r.x + r.width - 14, r.y + 6 + Number(pressed), hovered || focused ? '#ffe9a8' : CREAM); return; }
      if (SLOT_FRAMES.has(style)) {
        // Where a window holds slots its close control is one of their family: the same ring and glass as the sort button.
        const box = { x: r.x + Number(element.props['plaqueX'] ?? 4), y: r.y + Number(element.props['plaqueY'] ?? 3), width: 16, height: 18 };
        paintLookDisc(context, box, { foot: 2, pressed, hover: hovered || focused }); paintUiKitIcon(context, art, 'cross', box.x + 3, box.y + 3 + Number(pressed), CREAM);
        return;
      }
      const kit = art.skin.kit[`close.${style}.idle`] !== undefined;
      const plaque = kit ? { x: r.x + Number(element.props['plaqueX'] ?? 4), y: r.y + Number(element.props['plaqueY'] ?? 3), width: 16, height: 18 }
        : { x: r.x + r.width - 16, y: r.y + 3, width: 14, height: 15 };
      if (kit) paintUiSkin(context, art.skin.kit, `close.${style}.${look}`, plaque); else paintUiSkin(context, art.skin.icon, `close_wood.${look}`, plaque);
      if (focused) { context.fillStyle = '#fff6e0'; context.fillRect(plaque.x + 2, plaque.y + plaque.height + 1, plaque.width - 4, 1); }
    },
  });
}

export interface UiWindowElement extends UiElement {
  /** Retitle the ribbon in place (for example when the speaker changes); it regrows to fit. */
  setWindowTitle(title: string): void;
}
/** Puts a close control where its frame has it, with the finger area around the plaque. */
export function placeUiWindowClose(close: UiElement, style: UiFrameStyle): void {
  const spec = UI_FRAME_SPECS[style].close, plaque = style === 'window' ? 14 : 16;
  const right = Math.max(0, spec.right - plaque - 4), top = Math.max(0, spec.top - 3);
  close.setProps({ frameStyle: style, plaqueX: 24 - (spec.right - right), plaqueY: spec.top - top }, false);
  close.setStyle({ position: 'absolute', inset: { right: right ? uiFixed(right) : 0, top: top ? uiFixed(top) : 0 } });
}
export function uiWindow(options: UiWindowOptions): UiWindowElement {
  const style = options.frame ?? 'window', spec = UI_FRAME_SPECS[style];
  const ribbon = uiWindowRibbon(options.title, { id: options.id ? `${options.id}.title` : undefined, frame: style });
  // Titles always centre on the top board; the ribbon grows with its label.
  const side = FLAT_TITLES.has(style) ? 4 : 24;
  const header = uiFlex({ direction: 'row', align: 'center', justify: 'center', height: uiFixed(Math.max(spec.title.height, style === 'window' ? 24 : 0)),
    position: 'absolute', inset: { left: side, right: side, top: 0 } }, [ribbon]);
  const close = options.closeControl ?? (options.onClose ? uiWindowClose({ id: options.id ? `${options.id}.close` : undefined, label: options.closeLabel ?? `Close ${options.title}`, onPress: options.onClose }) : null);
  if (close) placeUiWindowClose(close, style);
  const body = uiFlex({ direction: 'column', gap: 8, ...options.layout }, options.children ?? []);
  // The divider spans the window; the hotbar row centres beneath it.
  const footer = options.footer ? uiFlex({ direction: 'column', gap: 4, shrink: 0, align: 'center' }, [uiWindowDivider(), options.footer]) : null;
  // Windows fit their content but never exceed the viewport: a taller body scrolls inside the chrome.
  // Paint the shared wood scroll rail only when the window actually overflows vertically.
  const content = new UiElement({
    kind: 'flex',
    props: { touchScroll: true, scrollbarWidth: 10 },
    style: { display: 'flex', direction: 'column', gap: 8, padding: options.flush ? 0 : spec.padding, overflow: 'scroll-y', maxHeight: { mode: 'percent', fraction: 1 } },
    children: [body, ...(footer ? [footer] : []), ...(options.tail ? [options.tail] : [])],
    paintOverlay(element, { context, art }) {
      if (element.scroll.maxY > 0) paintUiScrollbar(element, context, art);
    },
  });
  // Scrolled content passes under the frame's top and bottom, never over them.
  const cover = new UiElement({ kind: 'window-cover', style: { position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 } },
    paint(element, { context, art }) {
      if (!art || art.missingArt || content.scroll.maxY <= 0) return;
      const r = element.rect, top = spec.head + spec.inset.top;
      for (const band of [{ y: r.y, height: top }, { y: r.y + r.height - spec.inset.bottom, height: spec.inset.bottom }]) {
        context.save(); context.beginPath(); context.rect(r.x, band.y, r.width, band.height); context.clip();
        paintUiFrameStyle(context, art, style, r, window.props['cold'] === true); context.restore();
      }
    } });
  const window: UiElement = new UiElement({ id: options.id, kind: 'window', label: options.title, props: { tone: 'primary', ground: spec.ground, frameStyle: style, accent: options.accent ?? 'none' },
    style: { display: 'stack', overflow: 'clip', alignSelf: 'center', maxHeight: { mode: 'percent', fraction: 1 }, maxWidth: { mode: 'percent', fraction: 1 } },
    // Reading order: title, body, footer, then the close button last in tab order.
    children: [content, cover, header, ...(close ? [close] : [])],
    paint(element, { context, art }) { if (art) paintUiFrameStyle(context, art, style, element.rect, element.props['cold'] === true); },
  });
  const setWindowTitle = (title: string) => { if (ribbon.props['text'] === title) return; ribbon.setProps({ text: title }); ribbon.label = title; window.label = title; };
  return Object.assign(window, { setWindowTitle });
}

/** One authored 16px glyph from the skin icon family. */
export function uiGlyph(key: string, options: { readonly label?: string } = {}): UiElement {
  return new UiElement({ kind: 'glyph', label: options.label ?? key, style: { width: uiFixed(16), height: uiFixed(16), shrink: 0 },
    paint(element, { context, art }) { if (art && !art.missingArt) paintUiSkin(context, art.skin.icon, key, element.rect); } });
}

/** Compact glyph button: the peach square face, or bare ink for inline field controls. */
export function uiGlyphButton(options: { readonly glyph: string; readonly label: string; readonly onPress: () => void; readonly chrome?: 'square' | 'none'; readonly id?: string; readonly disabled?: boolean; readonly hideWhenDisabled?: boolean }): UiElement {
  let pressed = false;
  const chrome = options.chrome ?? 'square';
  return new UiElement({ id: options.id, kind: 'button', label: options.label, focusable: true, disabled: options.disabled, pointerMode: 'capture',
    props: { tone: 'primary', buttonSurface: chrome !== 'none' },
    style: { width: uiFixed(chrome === 'none' ? 16 : 24), height: uiFixed(chrome === 'none' ? 16 : 24), shrink: 0 },
    onPointer(event, element) {
      if (element.disabled) return false;
      if (event.type === 'down' && event.button === 0) { pressed = true; event.capture(); element.invalidateRoot?.(false); return true; }
      if (event.type === 'up' && pressed) { pressed = false; event.release(); element.invalidateRoot?.(false); if (containsPoint(element.clip, event.point)) options.onPress(); return true; }
      if (event.type === 'cancel') { pressed = false; event.release(); return true; }
      return pressed;
    },
    onKey(event, element) { if (!element.disabled && (event.key === 'Enter' || event.key === ' ')) { options.onPress(); return true; } return false; },
    paint(element, { context, art, hovered, focused }) {
      if (!art || art.missingArt || (element.disabled && options.hideWhenDisabled)) return;
      const r = element.rect, state = element.disabled ? 'disabled' : pressed ? 'pressed' : 'idle';
      const face = chrome === 'none' ? r : {
        x: r.x + Math.floor((r.width - 16) / 2), y: r.y + Math.floor((r.height - 16) / 2),
        width: 16, height: 16,
      };
      context.save(); if (element.disabled) context.globalAlpha *= .5;
      if (chrome !== 'none') paintUiSkin(context, art.skin.button, `primary.sm.square.${state}`, face);
      paintUiSkin(context, art.skin.icon, options.glyph, { ...face, y: face.y + (pressed ? 1 : 0) });
      if ((hovered || focused) && !element.disabled) {
        if (chrome !== 'none') paintUiSkin(context, art.skin.button, `outline.sm.square.${state}.${focused ? 'white' : 'gold'}`, face);
        else { context.fillStyle = focused ? '#fff6e0' : '#feae34'; context.fillRect(face.x + 3, face.y + face.height - 1, face.width - 6, 1); }
      }
      context.restore();
    },
  });
}

/** Carved line separating a window's working area from its hotbar or actions. */
export function uiWindowDivider(): UiElement {
  // No intrinsic width: the divider stretches across its column without widening a fitted window.
  return new UiElement({ kind: 'window-divider', style: { height: uiFixed(3), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context }) {
      const r = element.rect, ground = uiElementGround(element) ?? UI_GROUNDS.paper;
      context.fillStyle = ground.line; context.fillRect(r.x, r.y, r.width, 1);
      context.fillStyle = ground.lineLight; context.fillRect(r.x, r.y + 1, r.width, 1);
    },
  });
}

/** Authored corner selector hugging a rect: confirm (green), neutral (white) or deny (red). */
export function paintUiSelector(context: CanvasRenderingContext2D, family: UiLoadedSkinFamily, kind: 'confirm' | 'neutral' | 'deny', r: UiRect, animate = 0): void {
  const entry = family[`selector_${kind}.idle.0`]; if (!entry) return;
  const frame = selectAtlasFrame(entry.asset.metadata, entry.entry.group, entry.entry.index); if (!frame) return;
  // Opaque bounds of the 48px cell are 11..36 × 10..37; each corner is a 10px bracket.
  const bx = frame.x + 11, by = frame.y + 10, bw = 26, bh = 28, c = 10, out = 2 + animate;
  const corners = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;
  for (const [cx, cy] of corners) {
    const sx = bx + cx * (bw - c), sy = by + cy * (bh - c);
    const dx = cx ? r.x + r.width + out - c : r.x - out, dy = cy ? r.y + r.height + out - c : r.y - out;
    drawArt(context, entry.asset.image, sx, sy, c, c, dx, dy, c, c);
  }
}
