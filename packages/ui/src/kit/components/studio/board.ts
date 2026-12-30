import type { UiPoint, UiRect } from '../../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText, wrapPixelText } from '../../../pixel-ui.js';
import { UiElement } from '../../runtime/element.js';
import { uiFixed, uiOffset, type UiStyle } from '../../layout/box.js';
import { UI_GROUNDS, uiMixInk } from '../../skin/grounds.js';
import { uiButton } from '../button.js';
import { BERRY, BRASS, MOSSY, SEA, TIMBER } from '../look-pen.js';
import { uiStudioLook } from './look.js';
import { paintStudioGround } from './pane.js';
import { paintUiKitIcon, type UiKitIconName } from '../parts.js';

/** A drawing of cards joined by lines, larger than the room it lies in: pull the ground to move about, pull a line out of
 * the right edge of a card to join it to another. The host says in which column and lane a card stands. */
export type UiStudioBoardTone = 'start' | 'step' | 'choice' | 'good' | 'bad';
export type UiStudioBoardInk = 'on' | 'one' | 'two' | 'three' | 'bad' | 'walked';
export interface UiStudioBoardCard {
  readonly id: string; readonly title: string; readonly tone: UiStudioBoardTone; readonly column: number; readonly lane: number;
  readonly rows: readonly { readonly icon: UiKitIconName; readonly text: string }[];
  readonly foot?: { readonly text: string; readonly tone?: 'muted' | 'good' | 'bad' };
  /** Something is wrong here: a red hem, and this word on it. */
  readonly mark?: string; readonly chosen?: boolean;
  /** No line can start here. */ readonly last?: boolean;
}
export interface UiStudioBoardLine { readonly id: string; readonly from: string; readonly to: string; readonly ink: UiStudioBoardInk; readonly label?: string; readonly chosen?: boolean }
/** Where the ground has been pulled to. The host keeps it, so a page that is built anew stays where it was. */
export interface UiStudioBoardView { x: number; y: number; /** False until the first picture has set it. */ placed?: boolean; /** Somebody pulled it: it stays where they left it. */ pulled?: boolean; /** The room and the card it was last set for. */ seen?: string }

export const UI_STUDIO_BOARD_CARD = 107;
const HEAD = 14, ROW = 11.5, FOOT = 13, GAP = 22, LANE_GAP = 26, EDGE = 9, ROOM = UI_STUDIO_BOARD_CARD - 22, PORT = 12;
const HEADS: Readonly<Record<UiStudioBoardTone, string>> = { start: '#ffc83d', step: '#d99a52', choice: '#57aef2', good: '#74d860', bad: '#ea5560' };
/** The same five out of the ramps of the Art Bible, calmer, with an ink that reads on each. */
const CALM: Readonly<Record<UiStudioBoardTone, readonly [face: string, ink: string]>> = { start: [BRASS[4]!, '#2a1016'], step: [TIMBER[5]!, '#2a1016'], choice: [SEA[5]!, '#2a1016'], good: [MOSSY[4]!, '#2a1016'], bad: [BERRY[2]!, '#fff6e0'] };
const LINE: Readonly<Record<UiStudioBoardInk, string>> = { on: '#ffc83d', one: '#57aef2', two: '#b57bf0', three: '#4fd0c4', bad: '#f0606a', walked: '#74d860' };
const PILL: Readonly<Record<UiStudioBoardInk, readonly [string, string]>> = { on: ['#f0b02a', '#2a1210'], one: ['#236fbe', '#ffffff'], two: ['#8d46b0', '#ffffff'], three: ['#1f7f78', '#ffffff'], bad: ['#c22f42', '#ffffff'], walked: ['#2c7f3c', '#ffffff'] };

/** The words of a row take up to three lines. More is cut, and one can see that it is. */
const rowsOf = (card: UiStudioBoardCard) => card.rows.map(({ icon, text }) => { const all = wrapPixelText(text, ROOM, 1, 'body'); return { icon, lines: all.length <= 3 ? all : [...all.slice(0, 2), fitPixelText(all.slice(2).join(' '), ROOM, 1, 'body')] }; });
export function studioBoardCardHeight(card: UiStudioBoardCard): number { return Math.ceil(Math.max(33, HEAD + 4 + rowsOf(card).reduce((sum, { lines }) => sum + ROW + (lines.length - 1) * 8.5, 0) + (card.foot ? FOOT : 0) + 3)); }

/** Where every card lies, from its column and lane. A gap is as wide as the words of the lines that go through it. */
export function studioBoardPlaces(cards: readonly UiStudioBoardCard[], lines: readonly UiStudioBoardLine[] = []): ReadonlyMap<string, UiRect> {
  const columns = Math.max(0, ...cards.map(({ column }) => column)) + 1, columnOf = new Map(cards.map(({ id, column }) => [id, column])), gaps = Array.from({ length: columns }, () => GAP);
  for (const { from, to, label } of lines) { const a = columnOf.get(from), b = columnOf.get(to); if (label && a !== undefined && b === a + 1) gaps[a] = Math.max(gaps[a]!, Math.ceil(measurePixelText(label, 1, 'bold')) + 26); }
  const left = gaps.reduce<number[]>((all, gap, index) => { all.push(all[index]! + UI_STUDIO_BOARD_CARD + gap); return all; }, [0]);
  const first = Math.min(0, ...cards.map(({ lane }) => lane)), tall = Math.max(0, ...cards.map(studioBoardCardHeight)) + LANE_GAP;
  return new Map(cards.map(card => [card.id, { x: left[card.column]!, y: Math.round((card.lane - first) * tall), width: UI_STUDIO_BOARD_CARD, height: studioBoardCardHeight(card) }]));
}

export interface UiStudioBoardPath { readonly line: UiStudioBoardLine; readonly points: readonly UiPoint[]; readonly label?: UiRect }
/** How far below its top a line meets a card. The same on every card, so that lines between cards beside each other are straight. */
const PORT_Y = 22;
/** The way of every line, in right angles: straight on to the next column, through the gutter below a lane when it goes further, and along the foot when it goes back. */
export function studioBoardPaths(cards: readonly UiStudioBoardCard[], lines: readonly UiStudioBoardLine[], places = studioBoardPlaces(cards, lines)): readonly UiStudioBoardPath[] {
  const columnOf = new Map(cards.map(({ id, column }) => [id, column])), foot = Math.max(0, ...[...places.values()].map(({ y, height }) => y + height)); let back = 0;
  return lines.flatMap((line): UiStudioBoardPath[] => {
    const a = places.get(line.from), b = places.get(line.to); if (!a || !b) return [];
    const mine = lines.filter(({ from }) => from === line.from), at = mine.indexOf(line), y = a.y + PORT_Y + (at - (mine.length - 1) / 2) * Math.min(10, (a.height - 20) / Math.max(1, mine.length)), end = b.y + PORT_Y;
    const from = { x: a.x + a.width, y }, to = { x: b.x, y: end }, step = columnOf.get(line.to)! - columnOf.get(line.from)!; let points: UiPoint[];
    if (step === 1) { const x = Math.round((from.x + to.x) / 2 + (at - (mine.length - 1) / 2) * 3); points = Math.abs(from.y - to.y) < 1 ? [from, to] : [from, { x, y: from.y }, { x, y: to.y }, to]; }
    else if (step > 1) { const low = Math.max(a.y + a.height, b.y + b.height) + 8 + at * 4, out = from.x + 8 + at * 3; points = [from, { x: out, y: from.y }, { x: out, y: low }, { x: to.x - 9, y: low }, { x: to.x - 9, y: to.y }, to]; }
    else { const low = foot + 10 + 7 * back++, x = a.x + a.width / 2 + at * 5, into = b.x + b.width / 2 - 8 * back; points = [{ x, y: a.y + a.height }, { x, y: low }, { x: into, y: low }, { x: into, y: b.y + b.height }]; }
    if (!line.label) return [{ line, points }];
    // The word lies on the longest piece of the line.
    const width = Math.ceil(measurePixelText(line.label, 1, 'bold')) + 9, pieces = points.slice(1).map((point, index) => ({ from: points[index]!, to: point })), long = pieces.reduce((best, piece) => Math.abs(piece.to.x - piece.from.x) + Math.abs(piece.to.y - piece.from.y) > Math.abs(best.to.x - best.from.x) + Math.abs(best.to.y - best.from.y) ? piece : best);
    // Between two columns the gap was made wide enough for it: there it lies in the middle, and on no card.
    const middle = step === 1 ? { x: from.x + to.x, y: from.y + to.y } : { x: long.from.x + long.to.x, y: long.from.y + long.to.y };
    return [{ line, points, label: { x: Math.round((middle.x - width) / 2), y: Math.round((middle.y - 11) / 2), width, height: 11 } }];
  });
}
const near = (point: UiPoint, a: UiPoint, b: UiPoint): boolean => point.x >= Math.min(a.x, b.x) - 4 && point.x <= Math.max(a.x, b.x) + 4 && point.y >= Math.min(a.y, b.y) - 4 && point.y <= Math.max(a.y, b.y) + 4;
const inside = (point: UiPoint, r: UiRect): boolean => point.x >= r.x && point.y >= r.y && point.x < r.x + r.width && point.y < r.y + r.height;

/** What lies around a card: its shadow, and the hem that says it is open or that something is wrong. A card is clipped to itself, so the ground draws this. */
function cardHem(context: CanvasRenderingContext2D, card: UiStudioBoardCard, r: UiRect): void {
  const fill = (x: number, y: number, w: number, h: number, ink: string) => { context.fillStyle = ink; context.fillRect(x, y, w, h); };
  fill(r.x + 2, r.y + 2, r.width, r.height, 'rgba(12,5,10,.5)');
  if (card.mark) { fill(r.x - 2, r.y - 2, r.width + 4, r.height + 4, '#7c1028'); context.fillStyle = '#ff8c8c'; for (let along = 0; along < (r.width + r.height) * 2; along += 6) { const x = along < r.width ? r.x + along : along < r.width + r.height ? r.x + r.width : along < r.width * 2 + r.height ? r.x + r.width * 2 + r.height - along : r.x - 2, y = along < r.width ? r.y - 2 : along < r.width + r.height ? r.y + along - r.width : along < r.width * 2 + r.height ? r.y + r.height : r.y + (r.width + r.height) * 2 - along; context.fillRect(x, y, 3, 2); } }
  else if (card.chosen) fill(r.x - 1.5, r.y - 1.5, r.width + 3, r.height + 3, '#ffe28a');
}
function cardFace(card: UiStudioBoardCard, element: UiElement, { context, art, hovered }: Parameters<NonNullable<Parameters<typeof uiButton>[0]['face']>>[1]): void {
  const r = element.rect, ground = UI_GROUNDS.paper, fill = (x: number, y: number, w: number, h: number, ink: string) => { context.fillStyle = ink; context.fillRect(x, y, w, h); }, calm = uiStudioLook() === 'glass', [head, headInk] = calm ? CALM[card.tone] : [HEADS[card.tone], '#2a1016'];
  fill(r.x, r.y, r.width, r.height, '#1c0c14'); fill(r.x + .5, r.y + .5, r.width - 1, HEAD - 1, head); fill(r.x + .5, r.y + .5, r.width - 1, .5, uiMixInk(head, '#ffffff', .55)); fill(r.x + .5, r.y + HEAD - 1, r.width - 1, .5, uiMixInk(head, '#40101c', .45));
  fill(r.x + .5, r.y + HEAD, r.width - 1, r.height - HEAD - .5, hovered ? uiMixInk('#fcecc9', '#ffffff', .4) : '#fcecc9'); fill(r.x + .5, r.y + r.height - 1, r.width - 1, .5, ground.line);
  drawPixelText(context, art.pixel, fitPixelText(card.title, r.width - 9, 1, 'bold'), r.x + 4.5, r.y + 4, { font: 'bold', color: headInk });
  if (calm) { context.fillStyle = '#13121f'; for (const [x, top] of [[r.x, r.y], [r.x + r.width - 1, r.y], [r.x, r.y + r.height - 1], [r.x + r.width - 1, r.y + r.height - 1]] as const) context.fillRect(x, top, 1, 1); }
  let y = r.y + HEAD + 4;
  for (const { icon, lines } of rowsOf(card)) { paintUiKitIcon(context, art, icon, r.x + 3, y - 1.5, '#8a4b20'); lines.forEach((text, index) => drawPixelText(context, art.pixel, text, r.x + 15.5, y + index * 8.5, { color: ground.text })); y += ROW + (lines.length - 1) * 8.5; }
  if (card.foot) { fill(r.x + 4.5, r.y + r.height - FOOT - 1, r.width - 9, .5, '#e0bf8c'); drawPixelText(context, art.pixel, fitPixelText(card.foot.text, r.width - 9, 1, 'body'), r.x + 4.5, r.y + r.height - FOOT + 2.5, { color: ground[card.foot.tone ?? 'muted'] }); }
  if (hovered && !card.last) { fill(r.x + r.width - 3, r.y + PORT_Y - 4, 6, 8, '#1c0c14'); fill(r.x + r.width - 2.5, r.y + PORT_Y - 3.5, 5, 7, '#ffc83d'); }
}
function drawPath(context: CanvasRenderingContext2D, points: readonly UiPoint[], ink: string, dashed: boolean, thick = 1.5): void {
  const piece = (a: UiPoint, b: UiPoint, extra: number, colour: string) => {
    context.fillStyle = colour; const flat = Math.abs(a.y - b.y) < .5, half = thick / 2 + extra, from = flat ? Math.min(a.x, b.x) : Math.min(a.y, b.y), to = flat ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
    if (!dashed || extra > 0) { if (flat) context.fillRect(from - half, a.y - half, to - from + half * 2, half * 2); else context.fillRect(a.x - half, from - half, half * 2, to - from + half * 2); return; }
    for (let along = from; along < to; along += 6) { const length = Math.min(4, to - along); if (flat) context.fillRect(along, a.y - half, length, half * 2); else context.fillRect(a.x - half, along, half * 2, length); }
  };
  for (const [extra, colour] of [[.5, '#160a10'], [0, ink]] as const) points.slice(1).forEach((point, index) => piece(points[index]!, point, extra, colour));
  const end = points.at(-1)!, before = points.at(-2)!, up = Math.abs(end.x - before.x) < .5, way = Math.sign(up ? end.y - before.y : end.x - before.x);
  for (const [grow, colour] of [[1, '#160a10'], [0, ink]] as const) { context.fillStyle = colour; for (let row = 0; row < 5; row += .5) { const half = row * .8 + grow; if (up) context.fillRect(end.x - half, end.y - way * row - (way > 0 ? .5 : 0), half * 2, .5 + (row > 4 ? grow / 2 : 0)); else context.fillRect(end.x - way * row - (way > 0 ? .5 : 0), end.y - half, .5 + (row > 4 ? grow / 2 : 0), half * 2); } }
}

export interface UiStudioBoardOptions {
  readonly id?: string; readonly label: string; readonly cards: readonly UiStudioBoardCard[]; readonly lines: readonly UiStudioBoardLine[]; readonly view: UiStudioBoardView; readonly layout?: UiStyle;
  readonly onCard?: (id: string) => void; readonly onLine?: (id: string) => void; readonly onGround?: () => void;
  /** A line was pulled from one card to another, or into the open. */ readonly onJoin?: (from: string, to: string | null) => void;
  /** Room at the sides that something else covers. */ readonly margin?: { readonly left?: number; readonly top?: number; readonly right?: number; readonly bottom?: number };
}
export function uiStudioBoard(options: UiStudioBoardOptions): UiElement {
  const { cards, lines, view, margin = {} } = options, places = studioBoardPlaces(cards, lines), paths = studioBoardPaths(cards, lines, places), left = margin.left ?? 0, top = margin.top ?? 0;
  const size = { width: Math.max(0, ...[...places.values()].map(r => r.x + r.width)), height: Math.max(0, ...[...places.values()].map(r => r.y + r.height)) };
  let pull: { readonly from: string; to: UiPoint } | null = null, held: UiPoint | null = null, moved = false;
  const free = (board: UiElement) => ({ width: board.rect.width - left - (margin.right ?? 0), height: board.rect.height - top - (margin.bottom ?? 0) });
  const place = (board: UiElement) => { board.children.forEach((child, index) => { const r = places.get(cards[index]!.id)!; child.setStyle({ inset: { left: uiOffset(Math.round(r.x + view.x)), top: uiOffset(Math.round(r.y + view.y)) } }); }); };
  const move = (board: UiElement, x: number, y: number) => {
    const room = free(board), keep = (at: number, start: number, wide: number, all: number) => Math.round(Math.min(start + wide - 40, Math.max(start + 40 - all, at)));
    const next = { x: keep(x, left, room.width, size.width), y: keep(y, top, room.height, size.height) }; if (next.x === view.x && next.y === view.y) return; view.x = next.x; view.y = next.y; view.pulled = true; place(board);
  };
  const local = (board: UiElement, point: UiPoint): UiPoint => ({ x: point.x - board.rect.x - view.x, y: point.y - board.rect.y - view.y });
  const cardAt = (point: UiPoint) => cards.find(({ id }) => inside(point, places.get(id)!));
  const drag = (card: UiStudioBoardCard) => {
    let start: UiPoint | null = null, at: UiPoint = { x: 0, y: 0 }, joins = false;
    return {
      onMove(point: UiPoint, active: boolean) {
        if (!start) { start = point; at = { x: view.x, y: view.y }; joins = options.onJoin !== undefined && card.last !== true && local(element, point).x > places.get(card.id)!.x + UI_STUDIO_BOARD_CARD - PORT; return; }
        if (!active) return; if (joins) { pull = { from: card.id, to: local(element, point) }; element.invalidateRoot?.(false); } else move(element, at.x + point.x - start.x, at.y + point.y - start.y);
      },
      onDrop(point: UiPoint) { if (!joins) return; const to = cardAt(local(element, point)); if (to?.id !== card.id) options.onJoin?.(card.id, to?.id ?? null); },
      onEnd() { start = null; pull = null; element.invalidateRoot?.(false); },
    };
  };
  const children = cards.map(card => { const r = places.get(card.id)!;
    const button = uiButton({ id: `${options.id ?? 'board'}.card.${card.id}`, label: card.title, ariaLabel: `${card.title}. ${card.rows.map(({ text }) => text).join('. ')}${card.mark ? `. ${card.mark}` : ''}`, drag: drag(card), onPress: () => options.onCard?.(card.id), face: (target, paint) => cardFace(card, target, paint),
      layout: { position: 'absolute', inset: { left: uiOffset(r.x + view.x), top: uiOffset(r.y + view.y) }, width: uiFixed(r.width), height: uiFixed(r.height), padding: 0 } });
    button.setProps({ selected: card.chosen === true }, false); return button; });
  const element: UiElement = new UiElement({ id: options.id, kind: 'studio-board', label: options.label, focusable: true, pointerMode: 'capture', props: { focusChrome: true, cards: cards.length },
    style: { width: 'grow', height: 'grow', display: 'stack', overflow: 'clip', ...options.layout }, children,
    onArrange(board) {
      const room = free(board), chosen = cards.find(card => card.chosen), seen = [room.width, room.height, size.width, size.height, chosen?.id].join(); if (board.rect.width === 0 || view.seen === seen) return; view.seen = seen;
      // A drawing that fits lies in the middle, a larger one begins at the left. One that was pulled stays, unless the open card would be hidden.
      if (!view.placed || !view.pulled) { view.x = Math.round(size.width <= room.width - EDGE * 2 ? left + (room.width - size.width) / 2 : left + EDGE); view.y = Math.round(size.height <= room.height - EDGE * 2 ? top + (room.height - size.height) / 2 : top + EDGE); }
      if (chosen) { const r = places.get(chosen.id)!, into = (at: number, from: number, long: number, start: number, wide: number) => Math.round(Math.max(start + EDGE - from, Math.min(start + wide - EDGE - from - long, at))); view.x = into(view.x, r.x, r.width, left, room.width); view.y = into(view.y, r.y, r.height, top, room.height); }
      view.placed = true; place(board);
    },
    onPointer(event, board) {
      if (event.type === 'down') { held = event.point; moved = false; event.capture(); return true; }
      if (event.type === 'move') { if (!held) return false; if (!moved && Math.hypot(event.point.x - held.x, event.point.y - held.y) < 3) return true; moved = true; move(board, view.x + event.point.x - held.x, view.y + event.point.y - held.y); held = event.point; return true; }
      if (!held) return false; held = null; event.release(); if (event.type === 'cancel' || moved) return true;
      const point = local(board, event.point), hit = paths.find(({ points, label }) => (label && inside(point, label)) || points.slice(1).some((end, index) => near(point, points[index]!, end)));
      if (hit) options.onLine?.(hit.line.id); else options.onGround?.(); return true;
    },
    onWheel(event, board) { move(board, view.x - event.deltaX, view.y - event.deltaY); return true; },
    onKey(event, board) { const by = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[event.key]; if (!by) return false; move(board, view.x + by[0]!, view.y + by[1]!); return true; },
    paint(board, { context }) {
      const r = board.rect, calm = uiStudioLook() === 'glass'; if (calm) paintStudioGround(context, r, view); else { context.fillStyle = '#3a2a31'; context.fillRect(r.x, r.y, r.width, r.height); } context.fillStyle = '#5a454c'; const wrap = (value: number) => ((value % 16) + 16) % 16;
      if (!calm) for (let y = r.y + wrap(view.y); y < r.y + r.height; y += 16) for (let x = r.x + wrap(view.x); x < r.x + r.width; x += 16) context.fillRect(x, y, 1, 1);
      context.save(); context.beginPath(); context.rect(r.x, r.y, r.width, r.height); context.clip(); context.translate(r.x + view.x, r.y + view.y);
      for (const { line, points } of paths) { if (line.chosen) drawPath(context, points, '#fff3c4', false, 4); drawPath(context, points, LINE[line.ink], line.ink === 'bad'); }
      for (const card of cards) cardHem(context, card, places.get(card.id)!);
      context.restore();
    },
    paintOverlay(board, { context, art }) {
      if (!art) return; const r = board.rect; context.save(); context.beginPath(); context.rect(r.x, r.y, r.width, r.height); context.clip(); context.translate(r.x + view.x, r.y + view.y);
      for (const { line, label } of paths) if (label && line.label) { const [face, ink] = PILL[line.ink]; context.fillStyle = '#160a10'; context.fillRect(label.x - .5, label.y - .5, label.width + 1, label.height + 1); context.fillStyle = face; context.fillRect(label.x, label.y, label.width, label.height); context.fillStyle = uiMixInk(face, '#ffffff', .35); context.fillRect(label.x, label.y, label.width, .5); drawPixelText(context, art.pixel, line.label, label.x + 4.5, label.y + 2, { font: 'bold', color: ink }); }
      for (const card of cards) if (card.mark) { const place = places.get(card.id)!, width = measurePixelText(card.mark, 1, 'bold') + 9, x = place.x + place.width - width + 6, y = place.y - 8; context.fillStyle = '#160a10'; context.fillRect(x - .5, y - .5, width + 1, 12); context.fillStyle = '#c22f42'; context.fillRect(x, y, width, 11); drawPixelText(context, art.pixel, card.mark, x + 4.5, y + 2, { font: 'bold', color: '#ffffff' }); }
      if (pull) { const from = places.get(pull.from)!; drawPath(context, [{ x: from.x + from.width, y: from.y + PORT_Y }, { x: pull.to.x, y: from.y + PORT_Y }, { x: pull.to.x, y: pull.to.y }].filter((point, index, all) => index === 0 || Math.abs(point.x - all[index - 1]!.x) + Math.abs(point.y - all[index - 1]!.y) > 1).concat(Math.abs(pull.to.x - from.x - from.width) + Math.abs(pull.to.y - from.y - PORT_Y) <= 2 ? [{ x: from.x + from.width + 6, y: from.y + PORT_Y }] : []), '#fff3c4', true); }
      context.restore();
    } });
  return element;
}
