import { createCanvas } from '@napi-rs/canvas';
import { beforeAll, expect, it, vi } from 'vitest';
import type { UiKitArt } from '../kit/components/art.js';
import type { UiFieldMapElement, UiFieldMapModel } from '../kit/components/field-map.js';
import { uiTestArt } from '../kit/lab/testing/art.js';
import { GameFieldMap } from './field-map.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const model = (more: Partial<UiFieldMapModel> = {}): UiFieldMapModel => ({ width: 800, height: 600, sheet: null, names: [{ text: 'West', x: 300, y: 300, kind: 'region' }], player: { x: 200, y: 150 }, charted: .123, ...more });
const SCREENS = [[640, 360, false], [480, 270, false], [390, 797, true], [844, 390, true], [320, 640, true], [320, 180, false]] as const;
function open(width = 640, height = 360, touch = false) {
  const onClose = vi.fn(), window = new GameFieldMap(art, onClose); window.update(model(), { width, height, touch }); window.root.arrange();
  const node = (id: string) => window.root.entries().find(({ element }) => element.id === id)!.element, map = node('field-map') as UiFieldMapElement, sheet = node('field-map.sheet');
  const press = (type: 'down' | 'move' | 'up', x: number, y: number, pointerId = 1) => { window.root.pointer({ type, point: { x: x * window.root.zoom, y: y * window.root.zoom }, pointerId, button: 0 } as never); };
  const click = (id: string) => { const { x, y, width: w, height: h } = node(id).rect; press('down', x + w / 2, y + h / 2); press('up', x + w / 2, y + h / 2); };
  return { window, onClose, node, map, sheet, view: map.view, press, click };
}

it('fills every screen with the land, and every button is whole and in sight', () => {
  for (const [width, height, touch] of SCREENS) {
    const { window, node, sheet } = open(width, height, touch), { width: w, height: h } = window.root.viewport, where = `${width}x${height}`;
    for (const id of ['field-map', 'field-map.out', 'field-map.in', 'field-map.whole', 'field-map.me']) { const { x, y, width: wide, height: high } = node(id).rect; expect(x, `${where} ${id}`).toBeGreaterThanOrEqual(0); expect(y, where).toBeGreaterThanOrEqual(0); expect(x + wide, `${where} ${id}`).toBeLessThanOrEqual(w); expect(y + high, where).toBeLessThanOrEqual(h); expect(wide * high, where).toBeGreaterThan(300); }
    for (const id of ['out', 'in', 'whole', 'me']) { const { x, width: wide } = node(`field-map.${id}`).rect; expect(x, `${where} ${id}`).toBeGreaterThanOrEqual(sheet.rect.x); expect(x + wide, `${where} ${id}`).toBeLessThanOrEqual(sheet.rect.x + sheet.rect.width); }
    expect(sheet.rect.width, where).toBeGreaterThan(w * .75); expect(sheet.rect.height, where).toBeGreaterThan(h * .45);
    const canvas = createCanvas(width, height), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D; expect(() => { window.draw(context); }).not.toThrow(); window.dispose();
  }
});

it('opens at the player, is dragged with one finger and drawn nearer with two', () => {
  const { view, press, sheet } = open(), { x, y, width, height } = sheet.rect, cx = x + width / 2, cy = y + height / 2; expect([view.x, view.y]).toEqual([200, 150]);
  const size = view.scale(width, height); press('down', cx, cy); press('move', cx - 40, cy - 10); expect((view.x - 200) * size).toBeCloseTo(40); expect((view.y - 150) * size).toBeCloseTo(10);
  press('down', cx + 40, cy - 10, 2); const zoom = view.zoom; press('move', cx + 120, cy - 10, 2); expect(view.zoom).toBeCloseTo(zoom * 2); press('up', cx - 40, cy - 10); press('up', cx + 120, cy - 10, 2);
  const rest = [view.x, view.y]; press('move', cx, cy); expect([view.x, view.y]).toEqual(rest);
});

it('keeps the point under the wheel where it is', () => {
  const { window, view, sheet } = open(), { x, y, width, height } = sheet.rect, at = { x: x + width / 2 + 60, y: y + height / 2 }, before = view.scale(width, height), tile = view.x + 60 / before;
  window.root.wheel({ point: at, deltaX: 0, deltaY: -100 }); expect(view.zoom).toBe(8); expect((tile - view.x) * view.scale(width, height)).toBeCloseTo(60);
});

it('does by button and by key what it did before: nearer, farther, all of it, back to oneself, and the arrows', () => {
  const { window, view, click, onClose } = open(), key = (name: string, repeat = false) => window.root.key({ key: name, repeat } as never);
  click('field-map.in'); expect(view.zoom).toBe(8); click('field-map.out'); click('field-map.out'); expect(view.zoom).toBe(2); click('field-map.whole'); expect([view.zoom, view.x, view.y]).toEqual([1, 400, 300]);
  click('field-map.me'); expect([view.zoom, view.x, view.y]).toEqual([4, 200, 150]); key('ArrowRight'); expect(view.x).toBeGreaterThan(200); key('ArrowUp'); expect(view.y).toBeLessThan(150); key('Home'); expect([view.x, view.y]).toEqual([200, 150]);
  key('+'); expect(view.zoom).toBe(8); key('-'); expect(view.zoom).toBe(4); key('m', true); expect(onClose).not.toHaveBeenCalled(); key('m'); key('Escape'); expect(onClose).toHaveBeenCalledTimes(2);
});

it('follows the player without losing the place one looks at, and tells the share and the place in words', () => {
  const { window, view, map, sheet } = open(); view.move(100, 0); window.update(model({ player: { x: 201.4, y: 150 }, charted: .2 }), { width: 640, height: 360, touch: false });
  expect(view.x).toBe(300); expect(window.root.entries().some(({ element }) => element.label === '20.0% charted, you are at 201, 150')).toBe(true); expect(sheet.disposed).toBe(false); expect(map.disposed).toBe(false);
  window.update(null, { width: 640, height: 360, touch: false }); expect(window.open).toBe(false); expect(map.disposed).toBe(true);
});
