import { containsPoint, type UiRect } from '../../geometry.js';
import { fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import type { UiKitArt } from './art.js';
import { forecastParts, paintForecastSign, type UiForecast } from './forecast-line.js';
import { paintPrivateMark, PRIVATE_INK, PRIVATE_PALM, type UiPrivateKind } from './private-sign.js';
import { uiTooltip } from './tooltip.js';
import { disc, KeptPicture, ring } from './unit-frame.js';
import { clipDisc, fill, paintUiUnitWords, uiPixelGrid } from './unit-frame-parts.js';
import { uiViewport } from './viewport.js';
import { uiMixInk } from '../skin/grounds.js';

/** The round map in the ring of the medallion frames. Its glass is as round as the player's sight. What it can do comes
 * from what the player carries: a compass points to what the player follows, a field map gives memory, zoom and the
 * large map, a worn watch (or a clock in the room) gives the time and the date. The moon shows for everyone. */
export type UiRoundMapSize = 'full' | 'small' | 'closed';
export type UiRoundMapSign = 'quest' | 'home' | 'door' | 'treasure';
/** Something the compass points at. `x` and `y` are tiles from the player, east and south. */
export interface UiRoundMapMark { readonly sign: UiRoundMapSign; readonly x: number; readonly y: number }
export interface UiRoundMapModel {
  /** Empty where the land has no name. */ readonly zone: string; /** A warning about the place, in a word. */ readonly warning?: string;
  /** One is in a private place: its mark and the word for it stand under the name as long as one is there. */ readonly inPrivate?: UiPrivateKind;
  readonly moon: boolean; readonly watch?: { readonly time: string; /** Season and day. */ readonly date: string }; readonly online?: number;
  /** Tomorrow's weather, while a weather glass is in the room. */ readonly forecast?: UiForecast;
  readonly compass: boolean; readonly fieldMap: boolean; readonly marks?: readonly UiRoundMapMark[];
  /** Logical pixels to a tile. */ readonly tile: number; readonly zoomIn: boolean; readonly zoomOut: boolean;
}
interface Shape { readonly width: number; readonly radius: number; readonly hole: number }
const TOP = 6, SHAPES: Readonly<Record<Exclude<UiRoundMapSize, 'closed'>, Shape>> = { full: { width: 126, radius: 52, hole: 48 }, small: { width: 92, radius: 35.5, hole: 32 } };
export const UI_ROUND_MAP_CLOSED = 26;
const LINE = 11, GAP = 9, NAME_REACH = 6;
/** A long name makes the map wider, to the left; the glass stays where it is. */
const NAME_MOST = 150;

interface Piece { readonly words: string; readonly ink: string; readonly people?: boolean; /** The width of all of it, where it is more than words. */ readonly wide?: number; readonly forecast?: UiForecast; readonly mark?: UiPrivateKind }
/** The mark of a private place and the space after it. */
const MARK = PRIVATE_PALM.width + 3;
const CREAM = '#ffe8c4', WARNING = '#ffd35c';
/** What stands under the name. The small map breaks the line of the watch and the people. */
function linesOf(model: UiRoundMapModel, full: boolean): readonly (readonly Piece[])[] {
  const warning: Piece[] = model.warning ? [{ words: model.warning, ink: WARNING }] : [];
  const inPrivate: Piece[] = model.inPrivate ? [{ words: 'Private', ink: PRIVATE_INK[model.inPrivate], mark: model.inPrivate }] : [];
  const watch: Piece[] = model.watch ? [{ words: model.watch.time, ink: CREAM }, { words: model.watch.date, ink: CREAM }] : [];
  const people: Piece[] = model.online === undefined ? [] : [{ words: String(model.online), ink: CREAM, people: true }];
  const room = SHAPES[full ? 'full' : 'small'].width, forecast: Piece[] = model.forecast ? [{ words: '', ink: CREAM, forecast: model.forecast, wide: forecastParts(model.forecast, room, measurePixelText).width }] : [];
  return [inPrivate, warning, ...(full ? [[...watch, ...people], forecast] : [watch, forecast, people])].filter(line => line.length > 0);
}
/** The rows the name takes: none where the land has no name. */
const nameRows = (model: UiRoundMapModel): number => model.zone ? 1 : 0;
const pieceWidth = (piece: Piece): number => piece.wide ?? measurePixelText(piece.words) + (piece.people ? 9 : piece.mark ? MARK : 0);
const lineWidth = (line: readonly Piece[]): number => line.reduce((sum, piece) => sum + pieceWidth(piece) + GAP, -GAP);
/** The name stands under the middle of the glass, or ends with the map when it is longer. */
const nameLeft = (r: UiRect, cx: number, wide: number): number => Math.min(cx - wide / 2, r.x + r.width - wide);
const nameWidth = (name: string, room: number): number => { const bold = measurePixelText(name, 1, 'bold'); return bold <= room ? bold : measurePixelText(fitPixelText(name, room, 1, 'body')); };

export function uiRoundMapSize(size: UiRoundMapSize, model: UiRoundMapModel): { readonly width: number; readonly height: number } {
  if (size === 'closed') return { width: UI_ROUND_MAP_CLOSED + (model.zone ? NAME_REACH + measurePixelText(model.zone, 1, 'bold') + 2 : 0) + (model.inPrivate ? MARK + 2 : 0), height: UI_ROUND_MAP_CLOSED };
  const { width, radius } = SHAPES[size]; return { width: Math.max(width, Math.min(NAME_MOST, measurePixelText(model.zone, 1, 'bold') + 2)), height: Math.ceil(TOP + radius * 2 + 3 + LINE * (nameRows(model) + linesOf(model, size === 'full').length)) };
}
export interface UiRoundMapPlaces {
  readonly cx: number; readonly cy: number; readonly radius: number; readonly hole: number; readonly glass: UiRect; readonly name: UiRect | null;
  readonly moon: UiRect; readonly open: UiRect | null; readonly out: UiRect | null; readonly in: UiRect | null; readonly people: UiRect | null;
}
/** Where everything sits round the glass, by the hours of a clock: moon at ten, large map at two, zoom at eight and four. */
export function uiRoundMapPlaces(size: Exclude<UiRoundMapSize, 'closed'>, r: UiRect, model: UiRoundMapModel): UiRoundMapPlaces {
  const { width, radius, hole } = SHAPES[size], cx = r.x + r.width - width / 2, cy = r.y + TOP + radius, full = size === 'full', foot = cy + radius + 3;
  const at = (x: number, y: number, side: number): UiRect => ({ x: cx + Math.round(x * radius) - side / 2, y: cy + Math.round(y * radius) - side / 2, width: side, height: side });
  const lines = linesOf(model, full), row = lines.findIndex(line => line.some(piece => piece.people)), line = lines[row], wide = nameWidth(model.zone, r.width), map = model.fieldMap;
  const people = line ? Math.round(cx + lineWidth(line) / 2) - pieceWidth(line.at(-1)!) : 0;
  return { cx, cy, radius, hole, glass: { x: cx - hole, y: cy - hole, width: hole * 2, height: hole * 2 }, name: model.zone ? { x: Math.floor(nameLeft(r, cx, wide)) - 2, y: foot - 1, width: Math.ceil(wide) + 4, height: LINE + 1 } : null,
    moon: at(-.87, -.52, full ? 24 : 18), open: map ? at(.87, -.52, full ? 22 : 18) : null, out: map && full ? at(-.94, .36, 17) : null, in: map && full ? at(.94, .36, 17) : null,
    people: line ? { x: people - 3, y: foot + LINE * (row + nameRows(model)) - 2, width: pieceWidth(line.at(-1)!) + 6, height: LINE + 2 } : null };
}

const INK = '#120810', RIM = '#9a6434', LIGHT = '#f0bd70', FACE = '#2a191c';
const SIGNS: Readonly<Record<UiRoundMapSign, { readonly rim: readonly [string, string]; readonly rows: readonly string[]; readonly inks: Readonly<Record<string, string>> }>> = {
  quest: { rim: ['#ffe27a', '#d08a22'], rows: ['..aaa.', '..aab.', '..aab.', '..aab.', '..aab.', '...b..', '......', '..aab.', '..aab.'], inks: { a: '#ffe27a', b: '#e0982a' } },
  home: { rim: ['#ffb088', '#b85038'], rows: ['....a.....', '...aaa....', '..aaaaa...', '.aaaaaab..', 'aaaaaaabb.', '.cccccd...', '.cckccd...', '.cckccd...', '.cckccd...'], inks: { a: '#f08058', b: '#b04434', c: '#ffe8c4', d: '#d0a880', k: '#4a2418' } },
  treasure: { rim: ['#f0a090', '#a63d3c'], rows: ['aa....aa', 'aab..aab', '.aabaab.', '..aaab..', '..baaa..', '.aabaab.', 'aab..aab', 'ab....ab'], inks: { a: '#f07060', b: '#a63d3c' } },
  door: { rim: ['#e0c4ff', '#8a60c8'], rows: ['..aaaa..', '.accccb.', '.ackkcb.', '.ackkcb.', '.ackkcb.', '.ackkcb.', '.ackkcb.', '.ackkcb.'], inks: { a: '#e0c4ff', b: '#8a60c8', c: '#c49bff', k: '#1c1026' } },
};
const PEOPLE = { rows: ['...oooo..oooo...', '..oaaabooccddo..', '..oaaabooccddo..', '..oaabboocdddo..', '...oooo..oooo...', '..oaaaaboccddo..', '.oaaaaaabocdddo.', '.oaaaaaabocdddo.', '.oaaaabbbocdddo.', '.oooooooooooooo.'], inks: { o: '#1a0c14', a: '#fff0cf', b: '#d8b080', c: '#b88a60', d: '#8a6040' } as Readonly<Record<string, string>> };
/** The button of the large map: a folded sheet. It is a sign, not an item, so it is drawn here. */
const SHEET = { rows: ['.oooooo............oooooo.', 'ohhhhhhoo........oohhhhhho', 'opppppphhoooooooohhppppppo', 'oppppppppppppppppppppppppo', 'opppgggggqqqqqqqqprppprppo', 'oppgggggggqqqqqqqpprprpppo', 'opgggggggggqqqqqqppprppppo', 'opgggggggggqqqqqqpprprpppo', 'oppdddddddqqqqqqttrppprppo', 'opppdddddqqqqqttqppppppppo', 'oppppppppqqqqqqqqppppppppo', 'oppppppppqqqttqqqppppppppo', 'oppppppppqqqqqqqqpbbbbbppo', 'oppppppppqttqqqqqbbbbbbbpo', 'opppttppttqqqqqqbbbbbbbbbo', 'opppppttpqqqqqqqbbbbbbbbbo', 'oppppppppqqqqqqqqcccccccpo', 'oppppppppqqqqqqqqpcccccppo', '.ooooooppqqqqqqqqppoooooo.', '.......ooqqqqqqqqoo.......', '.........oooooooo.........'],
  inks: { o: '#1a0c14', p: '#f0d8a0', q: '#d8b070', h: '#fff0cf', g: '#5aa848', d: '#3c7c3c', b: '#4c9ce0', c: '#3478b8', r: '#d04830', t: '#8a5a30' } as Readonly<Record<string, string>> };
/** A small drawing in half pixels, one letter to a dot. */
function paintDots(context: CanvasRenderingContext2D, rows: readonly string[], inks: Readonly<Record<string, string>>, left: number, top: number): void {
  rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const ink = inks[row[i]!]; if (ink) fill(context, left + i * .5, top + j * .5, .5, .5, ink); } });
}
/** A kite in half pixels: its nose looks along `turn`, in radians clockwise from north. */
function paintArrow(context: CanvasRenderingContext2D, cx: number, cy: number, turn: number, [light, shade]: readonly [string, string]): void {
  const size = 4.5, reach = size + 2, sin = Math.sin(turn), cos = Math.cos(turn);
  // Along the nose (up) and across it.
  const inside = (x: number, y: number, grow: number): boolean => { const across = Math.abs(x * cos + y * sin), up = x * sin - y * cos; return up <= size + grow && up >= -size * .8 - grow && across <= (size - up) * .48 + grow * .8 && (up > -size * .35 - grow || across >= (-size * .35 - up) * 1.1 - grow); };
  for (const grow of [1, 0]) for (let y = -reach; y < reach; y += .5) for (let x = -reach; x < reach; x += .5) if (inside(x + .25, y + .25, grow)) fill(context, cx + x, cy + y, .5, .5, grow ? INK : (x + .25) * cos + (y + .25) * sin < 0 ? light : shade);
}
function paintRim(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number, hole: number, compass: boolean): void {
  ring(context, cx, cy, hole, radius, () => INK);
  ring(context, cx, cy, hole + .75, radius - .75, (_turn, x, y) => x + y < -radius * .5 ? LIGHT : x + y > radius * .7 ? uiMixInk(RIM, INK, .35) : RIM);
  // Only a compass knows the winds: notches at the eight of them, the long ones at east, south and west.
  if (compass) for (let index = 1; index < 8; index++) {
    const turn = Math.PI * index / 4, wide = index % 2 === 0 ? 1 : .5;
    for (let at = hole + 1; at <= radius - 1; at += .5) fill(context, Math.round((cx + Math.sin(turn) * at - wide / 2) * 2) / 2, Math.round((cy - Math.cos(turn) * at - wide / 2) * 2) / 2, wide, wide, INK);
  }
}
/** A small round button on the rim; as a `well` it holds a picture. */
function paintButton(context: CanvasRenderingContext2D, r: UiRect, look: { readonly hot?: boolean; readonly off?: boolean; readonly well?: boolean }): void {
  uiPixelGrid(context); const cx = r.x + r.width / 2, cy = r.y + r.height / 2, radius = r.width / 2;
  disc(context, cx, cy, radius, INK); disc(context, cx, cy, radius - .75, look.well ? look.hot ? LIGHT : RIM : look.off ? '#3a2828' : '#6a3a28'); disc(context, cx - .25, cy - .5, radius - 1.25, look.off ? '#6a5048' : LIGHT);
  disc(context, cx, cy, radius - 1.5, look.well ? FACE : look.off ? '#4a3634' : look.hot ? '#d08a54' : '#a8663a');
}
function paintZoom(context: CanvasRenderingContext2D, r: UiRect, more: boolean, look: { readonly hot: boolean; readonly off: boolean }): void {
  paintButton(context, r, look); const shade = look.off ? '#3a2828' : '#6a3a28', ink = look.off ? '#8a7060' : '#fff0cf', x = r.x + r.width / 2, y = r.y + r.height / 2 - .5;
  fill(context, x - 3.5, y - .5, 7, 2.5, shade); if (more) fill(context, x - 1, y - 3, 2, 8, shade);
  fill(context, x - 3.5, y - 1, 7, 2, ink); if (more) fill(context, x - 1, y - 3.5, 2, 7, ink);
}
/** The marks of the compass: at their place, or at the rim with an arrow when they lie farther out. */
function paintMarks(context: CanvasRenderingContext2D, size: Exclude<UiRoundMapSize, 'closed'>, places: UiRoundMapPlaces, model: UiRoundMapModel): void {
  const { cx, cy, hole } = places, taken = [model.moon ? places.moon : null, places.open, places.out, places.in].filter(box => box !== null), edge = hole - (size === 'full' ? 1 : 2), tip = 7;
  // The first mark matters most, so it is painted last.
  for (const mark of [...model.marks ?? []].reverse()) {
    const turn = Math.atan2(mark.x, -mark.y), sin = Math.sin(turn), cos = Math.cos(turn), away = Math.hypot(mark.x, mark.y) * model.tile > edge - 5; let far = away ? edge : Math.hypot(mark.x, mark.y) * model.tile;
    // A mark never hides under a button: it comes nearer along its own line, so it still points the right way.
    while (away && far > 12 && taken.some(box => Math.hypot(cx + sin * far - box.x - box.width / 2, cy - cos * far - box.y - box.height / 2) < box.width / 2 + tip + 4)) far -= .5;
    const x = Math.round((cx + sin * far) * 2) / 2, y = Math.round((cy - cos * far) * 2) / 2, { rim, rows, inks } = SIGNS[mark.sign];
    if (away) paintArrow(context, x + sin * tip, y - cos * tip, turn, rim);
    disc(context, x, y, 6, INK); disc(context, x, y, 5.5, rim[1]); disc(context, x, y, 4.75, INK); disc(context, x, y, 4.5, FACE); paintDots(context, rows, inks, x - rows[0]!.length / 4, y - rows.length / 4);
  }
}
/** Everything but the land, the moon and the buttons. */
function paintOverLand(context: CanvasRenderingContext2D, art: UiKitArt, size: Exclude<UiRoundMapSize, 'closed'>, r: UiRect, model: UiRoundMapModel): void {
  uiPixelGrid(context); const places = uiRoundMapPlaces(size, r, model), { cx, cy, radius, hole } = places, full = size === 'full';
  // The glass is a little darker at its edge, where sight ends.
  context.save(); context.globalAlpha *= .28; ring(context, cx, cy, hole - 1.5, hole, () => '#0a0610'); context.globalAlpha *= .6; ring(context, cx, cy, hole - 3, hole - 1.5, () => '#0a0610'); context.restore();
  paintRim(context, cx, cy, radius, hole, model.compass);
  disc(context, cx, cy, full ? 3 : 2.5, INK); disc(context, cx, cy, full ? 2 : 1.75, '#fff3be');
  // The land never turns, so the letter is no more than an ornament.
  if (model.compass) { paintUiUnitWords(context, art, 'N', cx - measurePixelText('N') / 2 + .25, cy - radius - 1.5, 9, { color: '#f0c890' }); paintMarks(context, size, places, model); }
  const wide = nameWidth(model.zone, r.width), foot = cy + radius + 3; paintUiUnitWords(context, art, model.zone, Math.round(nameLeft(r, cx, wide) * 2) / 2, foot, r.width, { font: 'bold', color: '#fff0d2' });
  linesOf(model, full).forEach((line, row) => { let x = Math.round((cx - lineWidth(line) / 2) * 2) / 2; const top = foot + LINE * (row + nameRows(model));
    line.forEach((piece, index) => {
      if (index) { fill(context, x - GAP / 2 - 1, top + 2.5, 2, 2, INK); fill(context, x - GAP / 2 - .5, top + 3, 1, 1, CREAM); }
      if (piece.people) paintDots(context, PEOPLE.rows, PEOPLE.inks, x, top + .5);
      if (piece.mark) paintPrivateMark(context, x, top - 2, 1, piece.mark);
      if (piece.forecast) for (const { words, sign, ink, at } of forecastParts(piece.forecast, piece.wide!, measurePixelText).parts) {
        if (sign) paintForecastSign(context, sign, x + at, top);
        if (words) paintUiUnitWords(context, art, words, x + at, top, r.width, { color: ink! });
      } else paintUiUnitWords(context, art, piece.words, x + (piece.people ? 9 : piece.mark ? MARK : 0), top, r.width, { color: piece.ink }); x += pieceWidth(piece) + GAP;
    }); });
}
/** Folded: the name and the moon. A compass keeps its first arrow on the rim. */
function paintClosed(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, model: UiRoundMapModel): void {
  uiPixelGrid(context); const radius = UI_ROUND_MAP_CLOSED / 2, cx = r.x + r.width - radius, cy = r.y + radius;
  const mark = model.inPrivate ? MARK : 0; if (model.inPrivate) paintPrivateMark(context, r.x + 1, cy - 5.5, 1, model.inPrivate);
  paintUiUnitWords(context, art, model.zone, r.x + 1 + mark, cy - 3.5, r.width - UI_ROUND_MAP_CLOSED - 2 - mark, { font: 'bold', color: '#fff0d2' });
  disc(context, cx, cy, radius - 2, '#1c1420'); paintRim(context, cx, cy, radius, radius - 3, false);
  if (!model.moon) { disc(context, cx, cy, radius - 4, '#3e8948'); disc(context, cx, cy, 2.5, INK); disc(context, cx, cy, 1.75, '#fff3be'); }
}

export interface UiRoundMapOptions {
  readonly id?: string; readonly model: () => UiRoundMapModel | null;
  /** The land under the glass; it is cut round. */ readonly land: (context: CanvasRenderingContext2D, glass: UiRect, tile: number) => void;
  readonly drawMoon: (context: CanvasRenderingContext2D, bounds: UiRect) => void;
  readonly moonTip: () => string; readonly nameTip: () => string;
  readonly onFold: () => void; readonly onOpenMap?: () => void; readonly onZoom: (step: 1 | -1) => void; readonly onPlayers: () => void;
  readonly activateOn?: () => 'down' | 'up';
}
export interface UiRoundMapElement extends UiElement { /** Puts the map with its right top corner here, in this size. */ fit(right: number, top: number, size: UiRoundMapSize): void }
/** The round map of the HUD. Its glass folds it away; the small one opens the large map instead, for whoever carries one. */
export function uiRoundMap(options: UiRoundMapOptions): UiRoundMapElement {
  let size: UiRoundMapSize = 'full'; const over = new KeptPicture();
  const button = (id: string, press: () => void, paint: (context: CanvasRenderingContext2D, r: UiRect, hot: boolean, off: boolean) => void): UiElement => {
    let pressed = false;
    return new UiElement({ id, label: '', focusable: true, pointerMode: 'capture', style: { width: 'grow', height: 'grow' },
      onPointer(event, element) {
        if (event.type === 'down' && event.button === 0) { pressed = true; event.capture(); if (options.activateOn?.() !== 'up') press(); return true; }
        if (event.type === 'cancel') { pressed = false; return true; }
        if (event.type === 'up' && pressed) { pressed = false; if (options.activateOn?.() === 'up' && containsPoint(element.clip, event.point)) press(); return true; }
        return pressed;
      },
      onKey(event) { if (event.key !== 'Enter' && event.key !== ' ') return false; if (!event.repeat) press(); return true; },
      paint(element, { context, hovered, focused }) { paint(context, element.rect, hovered || focused, element.disabled); } });
  };
  const underline = (context: CanvasRenderingContext2D, r: UiRect, hot: boolean): void => { if (hot) { uiPixelGrid(context); fill(context, r.x + 2, r.y + r.height - 1, r.width - 4, 1, '#fff6e0'); } };
  const glass = button('hud.minimap', () => { if (size === 'small' && options.model()?.fieldMap && options.onOpenMap) options.onOpenMap(); else options.onFold(); }, () => {});
  const name = button('hud.zone', options.onFold, underline), people = button('hud.online-players', options.onPlayers, underline);
  const expand = button('hud.minimap.expand', options.onFold, () => {});
  const out = button('hud.minimap.zoom-out', () => options.onZoom(-1), (context, r, hot, off) => paintZoom(context, r, false, { hot, off })), into = button('hud.minimap.zoom-in', () => options.onZoom(1), (context, r, hot, off) => paintZoom(context, r, true, { hot, off }));
  const open = button('hud.minimap.field-map', () => options.onOpenMap?.(), (context, r, hot) => { paintButton(context, r, { well: true, hot }); paintDots(context, SHEET.rows, SHEET.inks, r.x + r.width / 2 - SHEET.rows[0]!.length / 4, Math.round((r.y + r.height / 2 - SHEET.rows.length / 4) * 2) / 2); });
  const moonView = uiViewport({ label: 'Moon phase', render: options.drawMoon }); moonView.focusable = true;
  const moon = uiTooltip(options.moonTip, moonView), tipped = (child: UiElement): UiElement => uiTooltip(options.nameTip, child, { width: 'grow', height: 'grow' }, { anchor: () => child.rect }), named = tipped(name), folded = tipped(expand);
  glass.label = 'Fold the map'; expand.label = 'Show the map'; out.label = 'Zoom out'; into.label = 'Zoom in'; open.label = 'Open Field Map';
  const root = new UiElement({ id: options.id ?? 'hud.round-map', kind: 'round-map', label: 'Map', style: { display: 'stack' }, children: [glass, named, people, folded, moon, open, out, into], onDispose: () => over.dispose(),
    onWheel(event) { if (size === 'closed' || event.deltaY === 0 || !options.model()?.fieldMap) return false; options.onZoom(event.deltaY < 0 ? 1 : -1); return true; },
    paint(element, { context, art }) {
      const model = options.model(); if (!art || !model) return; const r = element.rect;
      if (size === 'closed') { over.draw(context, r, JSON.stringify([model.zone, model.moon, model.inPrivate]), target => paintClosed(target, art, r, model)); return; }
      const shown = size, places = uiRoundMapPlaces(shown, r, model);
      context.save(); uiPixelGrid(context); clipDisc(context, places.cx, places.cy, places.hole + .5); options.land(context, places.glass, model.tile); context.restore();
      const marks = model.marks?.map(({ sign, x, y }) => [sign, Math.round(x * 2), Math.round(y * 2)]);
      over.draw(context, r, JSON.stringify([shown, { ...model, marks }]), target => paintOverLand(target, art, shown, r, model));
    },
  });
  /** The arrow of a folded map lies over the moon. */
  const needle = new UiElement({ kind: 'round-map-needle', style: { width: 'grow', height: 'grow' }, paint(element, { context }) {
    const model = options.model(), first = model?.compass ? model.marks?.[0] : undefined; if (!first || size !== 'closed') return;
    const r = element.rect, radius = UI_ROUND_MAP_CLOSED / 2, turn = Math.atan2(first.x, -first.y); uiPixelGrid(context);
    paintArrow(context, r.x + r.width - radius + Math.sin(turn) * (radius - 5), r.y + radius - Math.cos(turn) * (radius - 5), turn, SIGNS[first.sign].rim);
  } }); root.append(needle);
  /** A long name may reach to the edge, and a phone may set the map on half a pixel: nothing starts outside it. */
  const place = (node: UiElement, at: UiRect | null, from: UiRect): void => {
    node.setStyle({ visible: at !== null, ...(at && { position: 'absolute' as const, inset: { left: uiFixed(Math.max(0, at.x - from.x)), top: uiFixed(Math.max(0, at.y - from.y)) }, width: uiFixed(at.width), height: uiFixed(at.height) }) });
  };
  return Object.assign(root, { fit(right: number, top: number, next: UiRoundMapSize): void {
    size = next; const model = options.model(); if (!model) return; const { width, height } = uiRoundMapSize(size, model), r = { x: right - width, y: top, width, height };
    root.setStyle({ position: 'absolute', inset: { left: uiFixed(r.x), top: uiFixed(r.y) }, width: uiFixed(width), height: uiFixed(height) });
    const at = size === 'closed' ? null : uiRoundMapPlaces(size, r, model), all = { x: r.x, y: r.y, width, height }; name.label = model.zone ? `Fold the map: ${model.zone}` : 'Fold the map'; people.label = `Online players · ${model.online ?? 0}`;
    glass.label = size === 'small' && model.fieldMap && options.onOpenMap ? 'Open Field Map' : 'Fold the map';
    place(glass, at?.glass ?? null, r); place(named, at?.name ?? null, r); place(people, at?.people ?? null, r); place(folded, at ? null : all, r); place(needle, at ? null : all, r);
    place(moon, !model.moon ? null : at?.moon ?? { x: r.x + width - UI_ROUND_MAP_CLOSED + 4, y: r.y + 4, width: UI_ROUND_MAP_CLOSED - 8, height: UI_ROUND_MAP_CLOSED - 8 }, r);
    place(open, options.onOpenMap ? at?.open ?? null : null, r); place(out, at?.out ?? null, r); place(into, at?.in ?? null, r); out.setDisabled(!model.zoomOut); into.setDisabled(!model.zoomIn); root.invalidate();
  } });
}
