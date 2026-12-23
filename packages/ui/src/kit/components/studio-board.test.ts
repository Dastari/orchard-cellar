import { expect, it, vi } from 'vitest';
import { UiRoot } from '../runtime/root.js';
import { ui } from './index.js';
import { studioBoardPaths, studioBoardPlaces, type UiStudioBoardCard, type UiStudioBoardLine } from './studio/board.js';

const card = (id: string, column: number, lane: number, more: Partial<UiStudioBoardCard> = {}): UiStudioBoardCard => ({ id, title: id, tone: 'step', column, lane, rows: [{ icon: 'dot', text: 'One thing' }], ...more });
const cards = [card('a', 0, 0), card('b', 1, -.5), card('c', 1, .5), card('end', 2, 0, { last: true })], line = (id: string, from: string, to: string, label?: string): UiStudioBoardLine => ({ id, from, to, ink: 'on', ...(label ? { label } : {}) });
const lines = [line('ab', 'a', 'b', 'Tell them everything'), line('ac', 'a', 'c'), line('bend', 'b', 'end'), line('ca', 'c', 'a', 'Again')];
function board(more: Partial<Parameters<typeof ui.studio.board>[0]> = {}) {
  const root = new UiRoot({ scale: 1 }); root.resize(700, 400); const view = { x: 0, y: 0 }, onCard = vi.fn(), onLine = vi.fn(), onGround = vi.fn(), onJoin = vi.fn();
  const element = root.mount(ui.studio.board({ id: 'board', label: 'Drawing', cards, lines, view, onCard, onLine, onGround, onJoin, ...more })); root.arrange();
  const at = (id: string) => element.children[cards.findIndex(entry => entry.id === id)]!.rect;
  const drag = (from: { x: number; y: number }, ...to: { x: number; y: number }[]) => { root.pointer({ type: 'down', point: from, pointerId: 1, button: 0 }); for (const point of to) root.pointer({ type: 'move', point, pointerId: 1, button: 0 }); root.pointer({ type: 'up', point: to.at(-1) ?? from, pointerId: 1, button: 0 }); root.arrange(); };
  return { root, view, element, at, drag, onCard, onLine, onGround, onJoin };
}

it('lays cards in columns and lanes that never touch, with room for the words of a line', () => {
  const places = [...studioBoardPlaces(cards, lines).values()]; for (const [index, a] of places.entries()) for (const b of places.slice(index + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  const [a, b] = places, { label } = studioBoardPaths(cards, lines)[0]!; expect(b!.x - a!.x - a!.width).toBeGreaterThan(label!.width);
});
it('draws every line in right angles from card to card, and one that goes back along the foot', () => {
  const places = studioBoardPlaces(cards, lines), paths = studioBoardPaths(cards, lines, places); expect(paths).toHaveLength(4); for (const { points } of paths) points.slice(1).forEach((point, index) => { expect(Math.abs(point.x - points[index]!.x) < 1 || Math.abs(point.y - points[index]!.y) < 1).toBe(true); });
  expect(Math.max(...paths[3]!.points.map(({ y }) => y))).toBeGreaterThan(Math.max(...[...places.values()].map(({ y, height }) => y + height)));
});
it('opens a card, a line and the ground by a press', () => {
  const { at, drag, onCard, onLine, onGround, view, element } = board(), c = at('c'); drag({ x: c.x + 20, y: c.y + 6 }); expect(onCard).toHaveBeenCalledWith('c');
  const label = studioBoardPaths(cards, lines)[0]!.label!; drag({ x: element.rect.x + view.x + label.x + 5, y: element.rect.y + view.y + label.y + 5 }); expect(onLine).toHaveBeenCalledWith('ab'); drag({ x: element.rect.x + 3, y: element.rect.y + 3 }); expect(onGround).toHaveBeenCalledOnce();
});
it('moves with the ground, with a card, with the wheel and with the arrow keys, and never out of sight', () => {
  const { root, view, drag, at, element, onCard, onJoin } = board(), before = { ...view }; drag({ x: 3, y: 3 }, { x: 23, y: 13 }); expect(view).toMatchObject({ x: before.x + 20, y: before.y + 10 });
  const a = at('a'), was = view.x; drag({ x: a.x + 20, y: a.y + 6 }, { x: a.x + 30, y: a.y + 6 }, { x: a.x + 50, y: a.y + 6 }); expect(view.x).toBeGreaterThan(was); expect(onCard).not.toHaveBeenCalled(); expect(onJoin).not.toHaveBeenCalled();
  const now = view.x; root.focus.set(element); root.key({ key: 'ArrowRight' }); expect(view.x).toBe(now - 40); for (let step = 0; step < 60; step++) root.key({ key: 'ArrowRight' }); root.arrange(); expect(at('end').x + at('end').width).toBeGreaterThanOrEqual(40);
});
it('joins two cards by a line pulled out of the right edge, into the open for a new one, and never from the last card', () => {
  const { at, drag, onJoin } = board(), edge = (id: string) => { const r = at(id); return { x: r.x + r.width - 4, y: r.y + 24 }; }, b = at('b'), c = at('c');
  drag(edge('b'), { x: b.x + b.width + 10, y: b.y + 30 }, { x: c.x + 30, y: c.y + 10 }); expect(onJoin).toHaveBeenLastCalledWith('b', 'c'); drag(edge('c'), { x: c.x + c.width + 8, y: c.y + 40 }, { x: c.x + c.width + 10, y: c.y + c.height + 40 }); expect(onJoin).toHaveBeenLastCalledWith('c', null);
  onJoin.mockClear(); const end = at('end'); drag(edge('end'), { x: end.x - 30, y: end.y + 20 }, { x: c.x + 30, y: c.y + 10 }); expect(onJoin).not.toHaveBeenCalled();
});
it('stays where it was pulled to when the page is built anew', () => { const { view, drag } = board(); drag({ x: 3, y: 3 }, { x: 23, y: 13 }); const left = { ...view }; board({ view }); expect(view).toEqual(left); });
it('lies in the middle of the room that is free, and moves when a window takes some of it', () => {
  const { view, at } = board(), wide = view.x, end = at('end'); expect(end.x + end.width).toBeLessThan(700); board({ view, margin: { right: 150 } }); expect(view.x).toBe(wide - 75); board({ view }); expect(view.x).toBe(wide);
});
it('brings the open card into the free room, also when the drawing was pulled away', () => {
  const { view, drag } = board(); drag({ x: 3, y: 3 }, { x: 303, y: 13 }); const open = cards.map(entry => entry.id === 'end' ? { ...entry, chosen: true } : entry), { at } = board({ view, cards: open, margin: { right: 250 } }), end = at('end'); expect(end.x + end.width).toBeLessThanOrEqual(450); expect(end.x).toBeGreaterThanOrEqual(0);
});
it('draws a line between two cards beside each other straight, and lays its words on no card', () => {
  const pair = [card('a', 0, 0, { rows: [] }), card('b', 1, 0, { rows: [{ icon: 'dot', text: 'One thing and another, and yet another after that' }, { icon: 'dot', text: 'Two' }] })], said = [line('ab', 'a', 'b', 'Handed in')], places = studioBoardPlaces(pair, said), [{ points, label }] = studioBoardPaths(pair, said, places) as [ReturnType<typeof studioBoardPaths>[number]];
  expect(points).toHaveLength(2); expect(label!.x).toBeGreaterThan(places.get('a')!.x + places.get('a')!.width); expect(label!.x + label!.width).toBeLessThan(places.get('b')!.x);
});
