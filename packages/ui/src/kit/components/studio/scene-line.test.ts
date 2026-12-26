import { expect, it, vi } from 'vitest';
import { UiRoot } from '../../runtime/root.js';
import { ui } from '../index.js';
import { studioSceneWidth, UI_STUDIO_SCENE_HEAD, UI_STUDIO_SCENE_ROW, type UiStudioSceneView } from './scene-line.js';

const rows = [{ id: 'light', label: 'Light' }, { id: 'ann', label: 'Ann' }], NAMES = 60;
const moments = [{ id: 'a', seconds: 3 }, { id: 'b', seconds: 1 }, { id: 'c', seconds: 60 }, ...['d', 'e', 'f', 'g', 'h', 'i'].map(id => ({ id, seconds: 4 }))];
const blocks = [{ id: 'a.0', row: 'ann', moment: 'a', label: 'Walks 3', tone: 'walk' }, { id: 'a.1', row: 'ann', moment: 'a', label: 'Hello', tone: 'say' }, { id: 'x.0', row: 'gone', moment: 'a', label: 'Nobody', tone: 'say' }] as const;
function line(more: Partial<Parameters<typeof ui.studio.sceneLine>[0]> = {}) {
  const root = new UiRoot({ scale: 1 }); root.resize(420, 80); const view: UiStudioSceneView = { x: 0, y: 0 }, onFree = vi.fn(), onLength = vi.fn(), onMoment = vi.fn(), onBlock = vi.fn(), onRow = vi.fn();
  const element = root.mount(ui.studio.sceneLine({ id: 'line', label: 'The moments', rows, moments, blocks, view, names: NAMES, onFree, onLength, onMoment, onBlock, onRow, ...more })); root.arrange();
  const find = (id: string) => root.entries().find(entry => entry.element.id === `line.${id}`)!.element, middle = (id: string) => { const r = find(id).rect; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const drag = (from: { x: number; y: number }, ...to: { x: number; y: number }[]) => { root.pointer({ type: 'down', point: from, pointerId: 1, button: 0 }); for (const point of to) root.pointer({ type: 'move', point, pointerId: 1, button: 0 }); root.pointer({ type: 'up', point: to.at(-1) ?? from, pointerId: 1, button: 0 }); };
  return { root, view, element, find, middle, drag, onFree, onLength, onMoment, onBlock, onRow };
}

it('draws a moment as wide as it is long, never too narrow for a word and never too wide for the page', () => { expect(studioSceneWidth(1)).toBe(40); expect(studioSceneWidth(60)).toBe(96); expect(studioSceneWidth(3)).toBeGreaterThan(studioSceneWidth(2.5)); });
it('lays every block in its row and its moment, two in one cell side by side, and none that has no row', () => {
  const { find, root } = line(), a = find('moment.a').rect, one = find('block.a.0').rect, two = find('block.a.1').rect; expect(one.x).toBeGreaterThanOrEqual(a.x); expect(one.x + one.width).toBeLessThanOrEqual(two.x); expect(two.x + two.width).toBeLessThanOrEqual(a.x + a.width);
  for (const { y, height } of [one, two]) { expect(y).toBeGreaterThanOrEqual(UI_STUDIO_SCENE_HEAD + UI_STUDIO_SCENE_ROW); expect(y + height).toBeLessThanOrEqual(UI_STUDIO_SCENE_HEAD + 2 * UI_STUDIO_SCENE_ROW); } expect(root.entries().some(({ element }) => element.id === 'line.block.x.0')).toBe(false);
});
it('opens a moment, a block and a row by a press, and offers a free place to fill', () => {
  const { drag, middle, find, onMoment, onBlock, onRow, onFree } = line(); drag(middle('moment.a')); expect(onMoment).toHaveBeenCalledWith('a'); drag(middle('block.a.1')); expect(onBlock).toHaveBeenCalledWith('a.1'); drag(middle('row.ann')); expect(onRow).toHaveBeenCalledWith('ann');
  const b = find('moment.b').rect; drag({ x: b.x + 10, y: UI_STUDIO_SCENE_HEAD + 5 }); expect(onFree).toHaveBeenCalledWith('light', 'b');
});
it('makes a moment longer when its edge is pulled, in half seconds, and not when it is only looked at', () => {
  const { drag, find, onLength, onMoment } = line(), a = find('moment.a').rect, edge = { x: a.x + a.width - 3, y: a.y + 5 }; drag(edge, { x: edge.x + 9, y: edge.y }, { x: edge.x + 17, y: edge.y }); expect(onLength).toHaveBeenCalledWith('a', 4); expect(onMoment).not.toHaveBeenCalled();
  const still = line({ onLength: undefined }), r = still.find('moment.a').rect; still.drag({ x: r.x + r.width - 3, y: 5 }, { x: r.x + r.width + 20, y: 5 }); expect(still.find('moment.a').rect.width).toBe(r.width);
});
it('is pulled along with everything on it, and never further than its ends', () => {
  const { view, drag, find, element, root } = line(), free = { x: find('moment.b').rect.x + 10, y: UI_STUDIO_SCENE_HEAD + 5 }, was = find('moment.b').rect.x; drag(free, { x: free.x - 20, y: free.y }, { x: free.x - 30, y: free.y }); root.arrange(); expect(view.x).toBe(-30); expect(find('moment.b').rect.x).toBe(was - 30);
  root.focus.set(element); for (let step = 0; step < 60; step += 1) root.key({ key: 'ArrowRight' }); root.arrange(); const last = find('moment.i').rect; expect(last.x + last.width).toBeLessThanOrEqual(element.rect.width); expect(last.x + last.width).toBeGreaterThan(element.rect.width - 20); for (let step = 0; step < 60; step += 1) root.key({ key: 'ArrowLeft' }); expect(view.x).toBe(0);
});
it('brings the chosen moment into sight, also beside a window that lies over its end', () => {
  const { find, element } = line({ chosen: 'i' }), i = find('moment.i').rect; expect(i.x + i.width).toBeLessThanOrEqual(element.rect.width); const beside = line({ chosen: 'i', covered: 120 }), r = beside.find('moment.i').rect; expect(r.x + r.width).toBeLessThanOrEqual(beside.element.rect.width - 120); expect(r.x).toBeGreaterThanOrEqual(NAMES);
});
