import type { UiPoint, UiRect } from '../../geometry.js';
import { drawOutlinedPixelText, drawPixelText, measurePixelText, type PixelTextFont } from '../../pixel-ui.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { uiButton } from './button.js';
import { uiFlex } from './layout.js';
import type { UiKitIconName } from './parts.js';
import { disc } from './unit-frame.js';
import { fill, uiPixelGrid } from './unit-frame-parts.js';
import { uiWindow, type UiWindowElement } from './window.js';

export interface UiFieldMapName { readonly text: string; readonly x: number; readonly y: number; readonly kind: 'region' | 'place' }
/** The big map. Everything on it is measured in tiles of the land. */
export interface UiFieldMapModel {
  readonly width: number; readonly height: number;
  /** One dot to a tile; see-through where nobody has been. */ readonly sheet: CanvasImageSource | null;
  /** The names, the largest land first. */ readonly names: readonly UiFieldMapName[];
  readonly player: UiPoint; /** How much of it is drawn, from 0 to 1. */ readonly charted: number;
}

/** Which part of the map is in sight, and how near. */
export class UiFieldMapView {
  zoom = 4;
  constructor(readonly width: number, readonly height: number, public x: number, public y: number) {}
  /** Logical pixels to a tile, when the glass is this large. */
  scale(w: number, h: number): number { return Math.min(w / this.width, h / this.height) * this.zoom; }
  move(dx: number, dy: number): void { this.x = Math.min(this.width, Math.max(0, this.x + dx)); this.y = Math.min(this.height, Math.max(0, this.y + dy)); }
  /** Nearer or farther; the point at this distance from the middle, in tiles, stays where it is. */
  magnify(factor: number, offsetX = 0, offsetY = 0): void {
    const before = this.zoom; this.zoom = Math.max(1, Math.min(64, before * factor));
    this.move(offsetX * (1 - before / this.zoom), offsetY * (1 - before / this.zoom));
  }
}

const DOT_CLEAR = 7, PLACE_SCALE = 2;
export interface UiFieldMapLabel { readonly text: string; readonly x: number; readonly y: number; readonly font: PixelTextFont }
/** Where the names stand, measured from the corner of the sheet. Large regions come first, and a name that would lie on another
 * one waits until one looks closer. A name on the player's own dot steps above or below it. `frame` is the part of the sheet one
 * sees: a name at its edge moves in, so that it is never cut, and `rose` is a corner of it that stays free. */
export function uiFieldMapLabels(names: readonly UiFieldMapName[], scale: number, player: UiPoint, measure: (text: string, font: PixelTextFont) => number = (text, font) => measurePixelText(text, 1, font), frame?: UiRect, rose?: UiRect): readonly UiFieldMapLabel[] {
  const taken: UiRect[] = rose ? [rose] : [], labels: UiFieldMapLabel[] = [];
  for (const { text, x, y, kind } of names) {
    if (kind === 'place' && scale < PLACE_SCALE) continue;
    const font: PixelTextFont = kind === 'place' ? 'bold' : 'title', width = measure(text, font) + 6, half = kind === 'place' ? 6 : 8; let middle = x * scale, line = y * scale;
    const inside = (at: number, room: number, from: number, size: number): number => Math.max(from + room, Math.min(from + size - room, at));
    if (frame) {
      if (width > frame.width || middle + width / 2 <= frame.x || middle - width / 2 >= frame.x + frame.width || line + half <= frame.y || line - half >= frame.y + frame.height) continue;
      middle = inside(middle, width / 2, frame.x, frame.width); line = inside(line, half, frame.y, frame.height);
    }
    const dotX = player.x * scale, dotY = player.y * scale, clear = half + DOT_CLEAR;
    if (Math.abs(middle - dotX) < width / 2 + DOT_CLEAR && Math.abs(line - dotY) < clear) line = line < dotY ? dotY - clear : dotY + clear;
    if (frame && line !== inside(line, half, frame.y, frame.height)) line = line < dotY ? dotY + clear : dotY - clear;
    const box = { x: middle - width / 2, y: line - half, width, height: half * 2 };
    if (taken.some((other) => box.x < other.x + other.width && other.x < box.x + box.width && box.y < other.y + other.height && other.y < box.y + box.height)) continue;
    taken.push(box); labels.push({ text, x: middle, y: line, font });
  }
  return labels;
}

const INK = '#4a2a22', PAPER = '#f0d8a0', FOLD = '#d9b87c', RIM = '#fbe9c0';
/** The rose of the winds, drawn in ink: long points to the four winds, short ones between them. */
const ROSE: readonly (readonly [number, number, string])[] = (() => {
  const dots: [number, number, string][] = [], reach = 15;
  for (let y = -reach; y < reach; y += .5) for (let x = -reach; x < reach; x += .5) {
    const px = x + .25, py = y + .25; let ink: string | null = null;
    for (const [size, turn] of [[9, Math.PI / 4], [14, 0]] as const) for (let wind = 0; wind < 4; wind++) {
      const at = turn + wind * Math.PI / 2, along = px * Math.sin(at) - py * Math.cos(at), across = px * Math.cos(at) + py * Math.sin(at);
      if (along >= 0 && Math.abs(across) <= (size - along) * .26 && along + Math.abs(across) * 2 >= 0) ink = turn === 0 && wind === 0 ? across < 0 ? '#d8482c' : '#a02c20' : across < 0 ? '#8a5a38' : INK;
    }
    const far = Math.hypot(px, py); if (ink === null && far > 10.5 && far <= 11) ink = '#a87a4c';
    if (far <= 1.5) ink = '#f6c25a'; if (ink !== null) dots.push([x, y, ink]);
  }
  return dots;
})();

export interface UiFieldMapOptions { readonly model: UiFieldMapModel; readonly onClose: () => void }
export interface UiFieldMapElement extends UiWindowElement {
  readonly view: UiFieldMapView;
  updateMap(model: UiFieldMapModel): void; arrangeMap(width: number, height: number, touch: boolean): void;
  /** True when the map has a use for the key. */ mapKey(key: string): boolean;
}

/** The field map laid open: the land one has seen on a folded sheet, with its names, one's own place and the winds. One drags it,
 * draws it nearer with the wheel, two fingers or the buttons, and moves it with the arrow keys. */
export function uiFieldMap(options: UiFieldMapOptions): UiFieldMapElement {
  let model = options.model, room = { width: 0, height: 0, touch: false };
  const view = new UiFieldMapView(model.width, model.height, model.player.x, model.player.y), fingers = new Map<number, UiPoint>();
  const scale = (): number => view.scale(map.rect.width, map.rect.height), again = (): void => { map.invalidateRoot?.(false); };
  const near = (factor: number, at?: UiPoint): void => {
    const { rect } = map, size = scale(); view.magnify(factor, at ? (at.x - rect.x - rect.width / 2) / size : 0, at ? (at.y - rect.y - rect.height / 2) / size : 0); again();
  };
  const spread = (): number => { const [a, b] = [...fingers.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  const map: UiElement = new UiElement({ id: 'field-map.sheet', kind: 'field-map', label: 'The land you have seen. Drag it or use the arrow keys.', pointerMode: 'capture', style: { width: 'grow', height: 'grow', grow: 1, shrink: 1, minHeight: uiFixed(40), overflow: 'clip' },
    onPointer(event) {
      if (event.type === 'down') { if (event.button !== 0) return true; fingers.set(event.pointerId, event.point); event.capture(); return true; }
      const last = fingers.get(event.pointerId); if (last === undefined) return false;
      if (event.type === 'move') {
        const before = spread(); fingers.set(event.pointerId, event.point); const now = spread(), size = scale(), share = Math.max(1, fingers.size);
        view.move((last.x - event.point.x) / size / share, (last.y - event.point.y) / size / share);
        if (before > 0 && now > 0) { const [a, b] = [...fingers.values()]; near(now / before, { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }); }
        again(); return true;
      }
      fingers.delete(event.pointerId); event.release(); return true;
    },
    onWheel(event) { near(event.deltaY < 0 ? 2 : .5, event.point); return true; },
    paint(element, { context, art }) {
      const r = element.rect; if (r.width <= 0 || r.height <= 0) return;
      uiPixelGrid(context); context.save(); context.beginPath(); context.rect(r.x, r.y, r.width, r.height); context.clip();
      fill(context, r.x, r.y, r.width, r.height, PAPER);
      const size = view.scale(r.width, r.height), snap = (value: number): number => Math.round(value * 2) / 2, left = snap(r.x + r.width / 2 - view.x * size), top = snap(r.y + r.height / 2 - view.y * size);
      const width = model.width * size, height = model.height * size;
      // The folds belong to the paper, so they move with it: a sheet of eight by six leaves.
      for (let leaf = 1; leaf < 8; leaf++) fill(context, snap(left + width * leaf / 8), Math.max(r.y, top), .5, Math.min(r.height, height), FOLD);
      for (let leaf = 1; leaf < 6; leaf++) fill(context, Math.max(r.x, left), snap(top + height * leaf / 6), Math.min(r.width, width), .5, FOLD);
      if (model.sheet !== null) { context.imageSmoothingEnabled = false; context.drawImage(model.sheet, left, top, width, height); }
      context.strokeStyle = '#ae754a'; context.lineWidth = 1; context.strokeRect(left, top, width, height);
      if (art && !art.missingArt) for (const label of uiFieldMapLabels(model.names, size, model.player, undefined, { x: r.x - left + 3, y: r.y - top + 3, width: r.width - 6, height: r.height - 6 }, { x: r.x - left + r.width - 42, y: r.y - top, width: 42, height: 48 })) {
        const x = snap(left + label.x - measurePixelText(label.text, 1, label.font) / 2), y = snap(top + label.y) - (label.font === 'title' ? 5 : 4);
        drawOutlinedPixelText(context, art.pixel, label.text, x, y, { font: label.font, color: '#412437', outlineColor: RIM });
      }
      const dotX = snap(left + model.player.x * size), dotY = snap(top + model.player.y * size);
      disc(context, dotX, dotY, 5, '#3a1410'); disc(context, dotX, dotY, 4, '#fff9ce'); disc(context, dotX, dotY, 2.5, '#c8372c');
      const roseX = r.x + r.width - 21, roseY = r.y + 27;
      disc(context, roseX, roseY, 18.5, PAPER); for (const [x, y, ink] of ROSE) fill(context, roseX + x, roseY + y, .5, .5, ink);
      if (art && !art.missingArt) drawOutlinedPixelText(context, art.pixel, 'N', roseX - measurePixelText('N', 1, 'bold') / 2, roseY - 23, { font: 'bold', color: '#7a2418', outlineColor: RIM });
      // The sheet lies in the frame: a dark edge, and a shadow under its upper side.
      fill(context, r.x, r.y, r.width, 1, INK); fill(context, r.x, r.y + r.height - 1, r.width, 1, INK); fill(context, r.x, r.y, 1, r.height, INK); fill(context, r.x + r.width - 1, r.y, 1, r.height, INK);
      fill(context, r.x + 1, r.y + 1, r.width - 2, 1, '#4a2a2255');
      context.restore();
    } });
  const button = (id: string, label: string, press: () => void, layout: UiStyle, icon?: UiKitIconName, words = label): UiElement =>
    uiButton({ id: `field-map.${id}`, label, ariaLabel: words, ...(icon ? { icon } : {}), onPress: press, layout: { padding: 0, shrink: 0, ...layout } });
  const me = (): void => { view.x = model.player.x; view.y = model.player.y; view.zoom = 4; again(); };
  const whole = (): void => { view.x = view.width / 2; view.y = view.height / 2; view.zoom = 1; again(); };
  const words = (): string => `${(100 * model.charted).toFixed(1)}% charted, you are at ${Math.floor(model.player.x)}, ${Math.floor(model.player.y)}`;
  const facts = new UiElement({ kind: 'field-map-facts', style: { grow: 1, shrink: 1, minWidth: uiFixed(0), height: uiFixed(20) }, paint(element, { context, art }) {
    if (!art || art.missingArt) return; const r = element.rect, ground = UI_GROUNDS.paper, right = r.x + r.width;
    const apart = narrow(), place = `You: ${Math.floor(model.player.x)}, ${Math.floor(model.player.y)}`, seen = `${(100 * model.charted).toFixed(1)}% charted`;
    drawPixelText(context, art.pixel, place, apart ? r.x : right - measurePixelText(place, 1, 'bold'), r.y + 1, { font: 'bold', color: ground.text });
    drawPixelText(context, art.pixel, seen, right - measurePixelText(seen), r.y + (apart ? 1 : 11), { color: ground.muted });
  } });
  const row = uiFlex({ direction: 'row', gap: 4, align: 'center', alignSelf: 'stretch', shrink: 0 });
  const body = uiFlex({ direction: 'column', gap: 6, shrink: 0 }, [map, row]), narrow = (): boolean => room.width < 300;
  const window = uiWindow({ id: 'field-map', title: 'Field map', frame: 'letter', onClose: options.onClose, children: [body] });
  const arrange = (): void => {
    const height = uiFixed(room.touch ? 28 : 20), square = { width: uiFixed(room.touch ? 30 : 24), height };
    const low = narrow(), wide = (width: number) => low ? 'grow' as const : uiFixed(width);
    for (const child of [...row.children]) if (child !== facts) child.dispose();
    // On a phone the words have a line of their own above the buttons.
    facts.setStyle({ height: uiFixed(low ? 10 : 20), grow: low ? 0 : 1, ...(low ? { alignSelf: 'stretch' } : {}) });
    body.replaceChildren([]);
    row.replaceChildren([button('out', '', () => near(.5), square, 'minus', 'Farther'), button('in', '', () => near(2), square, 'plus', 'Nearer'),
      button('whole', low ? 'All' : 'Whole map', whole, { width: wide(62), height }, undefined, 'Whole map'), button('me', low ? 'Me' : 'Where I am', me, { width: wide(64), height }, undefined, 'Where I am'), ...(low ? [] : [facts])]);
    body.replaceChildren(low ? [map, facts, row] : [map, row]);
    body.setStyle({ width: uiFixed(Math.max(120, room.width - 34 - 12)), height: uiFixed(Math.max(90, room.height - 42 - 10)) });
  };
  window.focusable = true; facts.label = words(); arrange();
  return Object.assign(window, {
    view,
    updateMap(next: UiFieldMapModel) {
      const { player } = model, same = next.sheet === model.sheet && next.names === model.names && next.charted === model.charted && next.player.x === player.x && next.player.y === player.y;
      model = next; if (same) return; facts.label = words(); again();
    },
    arrangeMap(width: number, height: number, touch: boolean) { if (width === room.width && height === room.height && touch === room.touch) return; room = { width, height, touch }; arrange(); },
    mapKey(key: string): boolean {
      const step = 24 / Math.max(.01, scale());
      switch (key) {
        case 'Home': me(); return true;
        case '+': case '=': near(2); return true;
        case '-': near(.5); return true;
        case 'ArrowLeft': view.move(-step, 0); break;
        case 'ArrowRight': view.move(step, 0); break;
        case 'ArrowUp': view.move(0, -step); break;
        case 'ArrowDown': view.move(0, step); break;
        default: return false;
      }
      again(); return true;
    },
  });
}
