import { drawArt } from '../../art-density.js';
import type { UiRect } from '../../geometry.js';
import { measurePixelText } from '../../pixel-ui.js';
import { uiMixInk } from '../skin/grounds.js';
import { uiSkinFrame, type UiKitArt } from './art.js';
import { disc, paintBoard, ring, type UiUnitDesign } from './unit-frame.js';
import { clipDisc, fill, paintUiUnitWords, uiPixelGrid } from './unit-frame-parts.js';

/** The round map in the two designs of the unit frames. Its glass is as round as the player's sight. What it can do
 * comes from what the player carries: a compass points to what the player follows, a field map gives memory, zoom and
 * the large map, a worn watch gives the time and the date. The moon shows for everyone. */
export type UiRoundMapSize = 'full' | 'small' | 'closed';
export type UiRoundMapSign = 'quest' | 'home' | 'door' | 'friend';
export interface UiRoundMapMark { readonly sign: UiRoundMapSign; /** Radians, clockwise from north. */ readonly turn: number; /** Logical pixels from the middle; farther than the glass, or left out: it waits at the rim with an arrow. */ readonly far?: number }
export interface UiRoundMapWatch { readonly time: string; /** Season and day. */ readonly date: string }
export interface UiRoundMapModel {
  readonly zone: string; /** Its phase; free for everyone. */ readonly moon?: string; /** Only while a watch is worn. */ readonly watch?: UiRoundMapWatch; readonly online?: number;
  readonly compass: boolean; readonly fieldMap: boolean;
  readonly marks?: readonly UiRoundMapMark[]; readonly zoomIn?: boolean; readonly zoomOut?: boolean;
}
export interface UiRoundMapLook { readonly hot?: 'in' | 'out' | 'open' | 'map' | null }
export type UiRoundMapLand = (context: CanvasRenderingContext2D, glass: UiRect) => void;
interface Shape { readonly width: number; readonly height: number; readonly radius: number; readonly hole: number; readonly top: number }
const SHAPES: Readonly<Record<UiUnitDesign, Readonly<Record<Exclude<UiRoundMapSize, 'closed'>, Shape>>>> = {
  plate: { full: { width: 126, height: 138, radius: 54, hole: 48, top: 5 }, small: { width: 92, height: 114, radius: 37, hole: 32, top: 5 } },
  medallion: { full: { width: 126, height: 138, radius: 52, hole: 48, top: 6 }, small: { width: 92, height: 114, radius: 35.5, hole: 32, top: 6 } },
};
export const UI_ROUND_MAP_CLOSED = 26;
export function uiRoundMapSize(design: UiUnitDesign, size: UiRoundMapSize, model: UiRoundMapModel): { readonly width: number; readonly height: number } {
  if (size === 'closed') return { width: UI_ROUND_MAP_CLOSED + 8 + measurePixelText(model.zone, 1, 'bold'), height: UI_ROUND_MAP_CLOSED };
  const { width, height } = SHAPES[design][size]; return { width, height };
}
export interface UiRoundMapPlaces { readonly cx: number; readonly cy: number; readonly radius: number; readonly hole: number; readonly moon: UiRect; readonly open: UiRect | null; readonly out: UiRect | null; readonly in: UiRect | null }
/** Where everything sits round the glass, by the hours of a clock: moon at ten, large map at two, zoom at eight and four. */
export function uiRoundMapPlaces(design: UiUnitDesign, size: Exclude<UiRoundMapSize, 'closed'>, r: UiRect, model: UiRoundMapModel): UiRoundMapPlaces {
  const shape = SHAPES[design][size], cx = r.x + r.width / 2, cy = r.y + shape.top + shape.radius, full = size === 'full';
  const at = (x: number, y: number, side: number): UiRect => ({ x: cx + Math.round(x * shape.radius) - side / 2, y: cy + Math.round(y * shape.radius) - side / 2, width: side, height: side });
  const button = full ? 17 : 16, map = model.fieldMap;
  return { cx, cy, radius: shape.radius, hole: shape.hole, moon: at(-.87, -.52, full ? 24 : 18), open: map ? at(.87, -.52, full ? 22 : 18) : null, out: map && full ? at(-.94, .36, button) : null, in: map && full ? at(.94, .36, button) : null };
}

const INK = '#120810', RIM = '#9a6434', LIGHT = '#f0bd70', FACE = '#2a191c', CREAM = '#ffe6b0';
const SIGNS: Readonly<Record<UiRoundMapSign, { readonly rows: readonly string[]; readonly inks: Readonly<Record<string, string>> }>> = {
  quest: { rows: ['..aaa.', '..aab.', '..aab.', '..aab.', '..aab.', '...b..', '......', '..aab.', '..aab.'], inks: { a: '#ffe27a', b: '#e0982a' } },
  home: { rows: ['....a.....', '...aaa....', '..aaaaa...', '.aaaaaab..', 'aaaaaaabb.', '.cccccd...', '.cckccd...', '.cckccd...', '.cckccd...'], inks: { a: '#f08058', b: '#b04434', c: '#ffe8c4', d: '#d0a880', k: '#4a2418' } },
  door: { rows: ['..aaaa..', '.accccb.', '.ackkcb.', '.ackkcb.', '.ackkcb.', '.ackkcb.', '.ackkcb.', '.ackkcb.'], inks: { a: '#e0c4ff', b: '#8a60c8', c: '#c49bff', k: '#1c1026' } },
  friend: { rows: ['...aa...', '..aaab..', '..aaab..', '...bb...', '.aaaaab.', 'aaaaaabb', 'aaaaaabb', '.abbbbb.'], inks: { a: '#a4dcff', b: '#4a94d8' } },
};
const SIGN_RIMS: Readonly<Record<UiRoundMapSign, readonly [string, string]>> = { quest: ['#ffe27a', '#d08a22'], home: ['#ffb088', '#b85038'], door: ['#e0c4ff', '#8a60c8'], friend: ['#a4dcff', '#3f86cc'] };
const paintSign = (context: CanvasRenderingContext2D, sign: UiRoundMapSign, cx: number, cy: number): void => {
  const { rows, inks } = SIGNS[sign], left = cx - rows[0]!.length / 4, top = cy - rows.length / 4;
  rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const ink = inks[row[i]!]; if (ink) fill(context, left + i * .5, top + j * .5, .5, .5, ink); } });
};
/** A kite in half pixels: its nose looks along `turn`. */
export function paintUiRoundMapArrow(context: CanvasRenderingContext2D, cx: number, cy: number, turn: number, size: number, light: string, shade: string, rim: string): void {
  uiPixelGrid(context); const sin = Math.sin(turn), cos = Math.cos(turn);
  // Along the nose (up) and across it.
  const inside = (x: number, y: number, grow: number): boolean => { const across = Math.abs(x * cos + y * sin), up = x * sin - y * cos; return up <= size + grow && up >= -size * .8 - grow && across <= (size - up) * .48 + grow * .8 && (up > -size * .35 - grow || across >= (-size * .35 - up) * 1.1 - grow); };
  const reach = size + 2;
  for (const grow of [1, 0]) for (let y = -reach; y < reach; y += .5) for (let x = -reach; x < reach; x += .5) if (inside(x + .25, y + .25, grow)) fill(context, cx + x, cy + y, .5, .5, grow ? rim : (x + .25) * cos + (y + .25) * sin < 0 ? light : shade);
}
function paintRim(context: CanvasRenderingContext2D, design: UiUnitDesign, { cx, cy, radius, hole }: Pick<UiRoundMapPlaces, 'cx' | 'cy' | 'radius' | 'hole'>, compass: boolean): void {
  disc(context, cx, cy, radius, INK);
  if (design === 'plate') {
    ring(context, cx, cy, radius - 1.5, radius - .5, (_turn, x, y) => x + y < 0 ? LIGHT : RIM);
    ring(context, cx, cy, hole + 1, radius - 2, (turn, x, y) => { const grain = Math.floor(turn * 90) % 7 === 3 && Math.floor((Math.hypot(x, y) - hole) * 2) % 4 === 1; return grain ? '#4a3030' : FACE; });
    ring(context, cx, cy, hole + .5, hole + 1, (_turn, x, y) => x + y > 0 ? '#c08648' : '#6a4026');
  } else ring(context, cx, cy, hole + .75, radius - .75, (_turn, x, y) => x + y < -radius * .5 ? LIGHT : x + y > radius * .7 ? uiMixInk(RIM, INK, .35) : RIM);
  // Only a compass knows the winds: notches at the eight of them, the long ones at east, south and west.
  if (compass) for (let index = 1; index < 8; index++) {
    const turn = Math.PI * index / 4, long = index % 2 === 0, from = hole + 1, to = radius - (design === 'plate' ? 2 : 1);
    for (let at = from; at <= to; at += .5) { const x = cx + Math.sin(turn) * at, y = cy - Math.cos(turn) * at, wide = long ? 1 : .5; fill(context, Math.round((x - wide / 2) * 2) / 2, Math.round((y - wide / 2) * 2) / 2, wide, wide, design === 'plate' ? long ? CREAM : '#a47448' : INK); }
  }
}
/** The land never turns, so the letter is no more than an ornament. */
function paintNorth(context: CanvasRenderingContext2D, art: UiKitArt, design: UiUnitDesign, cx: number, top: number): void {
  const x = cx - measurePixelText('N') / 2 + .25;
  if (design === 'plate') { fill(context, cx - 5, top - 1, 10, 9, INK); fill(context, cx - 4.5, top - 1.5, 9, 10, INK); fill(context, cx - 4.5, top - 1, 9, 9, RIM); fill(context, cx - 4.5, top - 1, 9, .5, LIGHT); fill(context, cx - 4, top - .5, 8, 8, FACE); }
  paintUiUnitWords(context, art, 'N', x, top + (design === 'plate' ? 0 : -1.5), 9, { color: '#f0c890', ...(design === 'plate' ? {} : { rim: '#1a0c14' }) });
}
/** A small round or cut button on the rim. */
function paintButton(context: CanvasRenderingContext2D, design: UiUnitDesign, r: UiRect, look: { readonly hot?: boolean; readonly off?: boolean; readonly well?: boolean }): void {
  const face = look.off ? '#4a3634' : look.hot ? '#d08a54' : '#a8663a', light = look.off ? '#6a5048' : LIGHT, shade = look.off ? '#3a2828' : '#6a3a28';
  if (design === 'medallion') { const cx = r.x + r.width / 2, cy = r.y + r.height / 2, radius = r.width / 2; disc(context, cx, cy, radius, INK); disc(context, cx, cy, radius - .75, look.well ? RIM : shade); disc(context, cx - .25, cy - .5, radius - 1.25, look.well ? LIGHT : light); disc(context, cx, cy, radius - 1.5, look.well ? FACE : face); return; }
  const { x, y, width: w, height: h } = r; fill(context, x + 1, y, w - 2, h, INK); fill(context, x, y + 1, w, h - 2, INK); fill(context, x + .5, y + 1, w - 1, h - 2, RIM); fill(context, x + 1, y + .5, w - 2, h - 1, RIM); fill(context, x + 1, y + .5, w - 2, .5, light);
  fill(context, x + 1.5, y + 1.5, w - 3, h - 3, look.well ? FACE : shade); if (!look.well) { fill(context, x + 1.5, y + 1.5, w - 3, h - 4.5, face); fill(context, x + 1.5, y + 1.5, w - 3, .5, light); }
}
function paintMoon(context: CanvasRenderingContext2D, art: UiKitArt, phase: string, r: UiRect): void {
  const entry = art.skin.feedback[`moon.${phase}`], source = entry && uiSkinFrame(entry); if (!entry || !source) return;
  context.save(); context.imageSmoothingEnabled = false; drawArt(context, entry.asset.image, source.x, source.y, source.width, source.height, r.x, r.y, r.width, r.height); context.restore();
}
/** The time and the date of a worn watch, and who else is there. The small map breaks the line. */
type Piece = { readonly words: string; readonly people?: boolean };
const linesOf = (model: UiRoundMapModel, full: boolean): readonly (readonly Piece[])[] => {
  const watch: Piece[] = model.watch ? [{ words: model.watch.time }, { words: model.watch.date }] : [], people: Piece[] = model.online === undefined ? [] : [{ words: String(model.online), people: true }];
  return (full ? [[...watch, ...people]] : [watch, people]).filter(line => line.length > 0);
};
const pieceWidth = (piece: Piece): number => measurePixelText(piece.words) + (piece.people ? 9 : 0), GAP = 9;
const lineWidth = (line: readonly Piece[]): number => line.reduce((sum, piece) => sum + pieceWidth(piece) + GAP, -GAP);
function paintLines(context: CanvasRenderingContext2D, art: UiKitArt, cx: number, y: number, lines: readonly (readonly Piece[])[], rim?: string): void {
  lines.forEach((line, row) => { let x = Math.round((cx - lineWidth(line) / 2) * 2) / 2; const top = y + row * 11;
    line.forEach((piece, index) => {
      if (index) { fill(context, x - GAP / 2 - .5, top + 3, 1, 1, rim ? '#ffe8c4' : '#a47448'); }
      if (piece.people) paintPeople(context, x, top - .5, rim);
      paintUiUnitWords(context, art, piece.words, x + (piece.people ? 9 : 0), top, 90, { color: '#ffe8c4', ...(rim ? { rim } : {}) }); x += pieceWidth(piece) + GAP;
    }); });
}
/** Two heads: who else is in the world. */
function paintPeople(context: CanvasRenderingContext2D, x: number, y: number, rim?: string): void {
  const rows = ['...oooo..oooo...', '..oaaabooccddo..', '..oaaabooccddo..', '..oaabboocdddo..', '...oooo..oooo...', '..oaaaaboccddo..', '.oaaaaaabocdddo.', '.oaaaaaabocdddo.', '.oaaaabbbocdddo.', '.oooooooooooooo.'], inks: Record<string, string> = { o: '#1a0c14', a: '#fff0cf', b: '#d8b080', c: '#b88a60', d: '#8a6040' };
  if (rim) rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] !== '.') fill(context, x + i * .5 - .5, y + .5 + j * .5, 1.5, 1.5, rim); });
  rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const ink = inks[row[i]!]; if (ink) fill(context, x + i * .5, y + 1 + j * .5, .5, .5, ink); } });
}
export interface UiRoundMapPictures { /** The field map's own picture, on the button of the large map. */ readonly fieldMap?: (context: CanvasRenderingContext2D, bounds: UiRect) => void }

export function paintUiRoundMap(context: CanvasRenderingContext2D, art: UiKitArt, design: UiUnitDesign, size: UiRoundMapSize, r: UiRect, model: UiRoundMapModel, land: UiRoundMapLand, pictures: UiRoundMapPictures = {}, look: UiRoundMapLook = {}): void {
  uiPixelGrid(context); const rim = '#1a0c14';
  if (size === 'closed') { paintClosed(context, art, design, r, model); return; }
  const places = uiRoundMapPlaces(design, size, r, model), { cx, cy, radius, hole } = places, full = size === 'full';
  paintRim(context, design, places, model.compass);
  context.save(); clipDisc(context, cx, cy, hole); land(context, { x: cx - hole, y: cy - hole, width: hole * 2, height: hole * 2 }); uiPixelGrid(context);
  // The glass is a little darker at its edge, where sight ends.
  context.globalAlpha *= .28; ring(context, cx, cy, hole - 1.5, hole, () => '#0a0610'); context.globalAlpha *= .6; ring(context, cx, cy, hole - 3, hole - 1.5, () => '#0a0610'); context.restore();
  disc(context, cx, cy, full ? 3 : 2.5, INK); disc(context, cx, cy, full ? 2 : 1.75, '#fff3be');
  if (model.compass) {
    paintNorth(context, art, design, cx, cy - radius);
    const taken = [model.moon ? places.moon : null, places.open, places.out, places.in].filter(box => box !== null);
    const wideBoard = design === 'plate' ? Math.max(full ? 84 : 62, measurePixelText(model.zone, 1, 'bold') + 16) / 2 + 6 : 0;
    for (const mark of model.marks ?? []) {
      const sin = Math.sin(mark.turn), cos = Math.cos(mark.turn), edge = hole - (full ? 1 : 2), away = mark.far === undefined || mark.far > edge - 5, tip = 7; let far = away ? edge : mark.far!;
      // A mark never hides under a button: it comes nearer along its own line, so it still points the right way.
      while (away && far > 12 && (Math.abs(sin * far) < wideBoard && -cos * far + 9 > radius - 8 || taken.some(box => Math.hypot(cx + sin * far - box.x - box.width / 2, cy - cos * far - box.y - box.height / 2) < box.width / 2 + tip + 4))) far -= .5;
      const x = Math.round((cx + sin * far) * 2) / 2, y = Math.round((cy - cos * far) * 2) / 2, [light, shade] = SIGN_RIMS[mark.sign];
      if (away) paintUiRoundMapArrow(context, x + sin * tip, y - cos * tip, mark.turn, 4.5, light, shade, INK);
      disc(context, x, y, 6, INK); disc(context, x, y, 5.5, shade); disc(context, x, y, 4.75, INK); disc(context, x, y, 4.5, FACE); paintSign(context, mark.sign, x, y);
    }
  }
  if (model.moon) { const m = places.moon; if (design === 'plate') { disc(context, m.x + m.width / 2, m.y + m.height / 2, m.width / 2 + 1.5, INK); disc(context, m.x + m.width / 2, m.y + m.height / 2, m.width / 2 + 1, RIM); disc(context, m.x + m.width / 2, m.y + m.height / 2, m.width / 2 + .5, INK); } paintMoon(context, art, model.moon, m); }
  if (places.open) { const b = places.open, inset = full ? 3 : 1; paintButton(context, design, b, { well: true, hot: look.hot === 'open' }); pictures.fieldMap?.(context, { x: b.x + inset, y: b.y + inset, width: 16, height: 16 }); }
  for (const part of ['out', 'in'] as const) {
    const b = places[part]; if (!b) continue; const off = part === 'in' ? model.zoomIn === false : model.zoomOut === false, ink = off ? '#8a7060' : '#fff0cf', x = b.x + b.width / 2, y = b.y + b.height / 2 - .5;
    paintButton(context, design, b, { off, hot: look.hot === part });
    fill(context, x - 3.5, y - .5, 7, 2.5, off ? '#3a2828' : '#6a3a28'); if (part === 'in') fill(context, x - 1, y - 3, 2, 8, off ? '#3a2828' : '#6a3a28');
    fill(context, x - 3.5, y - 1, 7, 2, ink); if (part === 'in') fill(context, x - 1, y - 3.5, 2, 7, ink);
  }
  // The name of the place lies over the foot of the rim, the time and the people under it.
  const wide = measurePixelText(model.zone, 1, 'bold'), foot = cy + radius, lines = linesOf(model, full);
  if (design === 'plate') {
    lines.forEach((line, row) => { const w = Math.round(lineWidth(line)) + (full ? 12 : 8), x = Math.round(cx - w / 2), y = foot + 5 + row * 11; fill(context, x, y, w, 12, INK); fill(context, x + 1, y, w - 2, 13, INK); fill(context, x + .5, y, w - 1, 12, RIM); fill(context, x + 1, y, w - 2, 11.5, FACE); });
    paintLines(context, art, cx, foot + 8, lines);
    const w = Math.max(full ? 84 : 62, wide + 16), board = { x: Math.round(cx - w / 2), y: foot - 8, width: w, height: 15 }; paintBoard(context, board, 'player', false);
    paintUiUnitWords(context, art, model.zone, cx - Math.min(wide, w) / 2, board.y + 4, w - 6, { font: 'bold', color: '#fff0d2' });
  } else {
    paintUiUnitWords(context, art, model.zone, cx - wide / 2, foot + 3, r.width, { font: 'bold', color: '#fff0d2', rim }); paintLines(context, art, cx, foot + 14, lines, rim);
  }
}
/** Closed: the name and the moon. A compass keeps the first mark on its rim. */
function paintClosed(context: CanvasRenderingContext2D, art: UiKitArt, design: UiUnitDesign, r: UiRect, model: UiRoundMapModel): void {
  const radius = UI_ROUND_MAP_CLOSED / 2, cx = r.x + r.width - radius, cy = r.y + radius, wide = measurePixelText(model.zone, 1, 'bold');
  if (design === 'plate') paintBoard(context, { x: r.x, y: cy - 7.5, width: r.width - radius, height: 15 }, 'player', false);
  paintUiUnitWords(context, art, model.zone, r.x + 5, cy - 3.5, wide + 2, { font: 'bold', color: '#fff0d2', ...(design === 'plate' ? {} : { rim: '#1a0c14' }) });
  paintRim(context, design, { cx, cy, radius, hole: radius - 3 }, false); disc(context, cx, cy, radius - 3, '#1c1420');
  if (model.moon) paintMoon(context, art, model.moon, { x: cx - 9, y: cy - 9, width: 18, height: 18 }); else { disc(context, cx, cy, radius - 4, '#3e8948'); disc(context, cx, cy, 2.5, INK); disc(context, cx, cy, 1.75, '#fff3be'); }
  const first = model.compass ? model.marks?.[0] : undefined;
  if (first) paintUiRoundMapArrow(context, cx + Math.sin(first.turn) * (radius - 1), cy - Math.cos(first.turn) * (radius - 1), first.turn, 4.5, ...SIGN_RIMS[first.sign], INK);
}
