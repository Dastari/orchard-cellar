import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { beforeAll, expect, it, vi } from 'vitest';
import type { UiKitArt } from '../kit/components/art.js';
import { uiTestArt } from '../kit/lab/testing/art.js';
import { GameDockMenu, type GameDockModel } from './dock-menu.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const parts = ['Hand Mill', 'Powered Sawmill', 'Water Wheel', 'Belt', 'Belt Corner', 'Storage Bin', 'Boiler', 'Steam Engine', 'Shaft', 'Gearbox', 'Hopper', 'Loader', 'Crusher', 'Press'];
const model = (selected = 'Belt', words = 'Belt · East', enabled = false): GameDockModel => ({
  title: 'Workshop',
  head: [{ kind: 'buttons', buttons: [{ id: 'inspect', label: 'Inspect', icon: 'search', selected: !enabled }, { id: 'rotate', label: 'Rotate', icon: 'turn', disabled: !enabled }] }, { kind: 'text', text: words, tone: 'muted' }],
  body: [{ kind: 'tiles', tiles: parts.map(name => ({ id: `part:${name}`, name, words: `${name} · Cost · 4 × Plank`, selected: name === selected, price: [{ itemKind: 'plank', count: 4 }, { itemKind: 'iron_bar', count: 2, short: true }] })) },
    { kind: 'choice', id: 'dwell', name: 'Wait', value: '1 s' }, { kind: 'check', id: 'back', label: 'Turn back there', value: false }],
});
function menu() {
  const onAction = vi.fn(), onClose = vi.fn(), dock = new GameDockMenu({ id: 'dock', model: model(), art, onAction, onClose });
  const node = (id: string) => dock.root.entries().find(({ element }) => element.id === `dock.${id}`)!.element;
  const press = (id: string) => { const { clip } = node(id), point = { x: clip.x + clip.width / 2, y: clip.y + clip.height / 2 }; for (const type of ['down', 'up'] as const) dock.root.pointer({ type, point, pointerId: 1, button: 0 }); };
  return { dock, onAction, onClose, node, press };
}
it('takes no more of the world than its window needs, and lets the list scroll under a head that stays', () => {
  const { dock, node } = menu();
  for (const [width, height, scale, touch] of [[1264, 500, 2, false], [374, 354, 1, true], [422, 382, 1, true]] as const) {
    const screen = touch ? width < height + 30 ? { width: 390, height: 844 } : { width: 844, height: 390 } : { width: 1280, height: 800 };
    const size = dock.resize({ width, height }, screen, 2, scale, touch), unit = scale * dock.root.zoom, { rect } = node('close').parent!;
    expect(size.width).toBeLessThanOrEqual(Math.min(width, 214 * unit)); expect(size.height).toBeLessThanOrEqual(height);
    expect(Math.abs(rect.height * unit - size.height)).toBeLessThanOrEqual(unit);
    const scroll = node('scroll'); expect(scroll.scroll.maxY).toBeGreaterThan(0);
    expect(node('inspect').rect.y).toBeLessThan(scroll.rect.y); expect(node('scroll').rect.height).toBeGreaterThanOrEqual(51);
    expect(node('part:Hand Mill').rect.y).toBe(node('part:Powered Sawmill').rect.y);
    if (touch) expect(node('part:Hand Mill').rect.height * unit).toBeGreaterThanOrEqual(44);
    const evidence = process.env['ORCHARD_DOCK_EVIDENCE'];
    if (evidence) { mkdirSync(evidence, { recursive: true }); const canvas = createCanvas(size.width * 2, size.height * 2); dock.root.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D); writeFileSync(`${evidence}/dock-${width}.png`, canvas.toBuffer('image/png')); }
  }
  dock.dispose();
});
it('answers a press on a part, a step and a box, keeps the place in the list and closes with its own button', () => {
  const { dock, onAction, onClose, node, press } = menu(); dock.resize({ width: 1264, height: 1400 }, { width: 1280, height: 1500 }, 1, 2, false);
  press('part:Water Wheel'); press('dwell+'); press('back'); press('inspect');
  expect(onAction.mock.calls.flat()).toEqual(['part:Water Wheel', 'dwell+', 'back', 'inspect']);
  dock.resize({ width: 1264, height: 400 }, { width: 1280, height: 800 }, 1, 2, false); node('scroll').scroll.y = 40;
  // Another choice repaints; other words may need another size.
  expect(dock.update(model('Water Wheel'))).toBe(true); expect(dock.update(model('Belt'))).toBe(false); expect(dock.update(model('Belt', 'Belt · East\nMissing 2 × Iron bar'))).toBe(true);
  expect(node('scroll').scroll.y).toBe(40); expect(node('part:Belt').props['selected']).toBe(true);
  press('close'); expect(onClose).toHaveBeenCalledOnce(); dock.dispose();
});
it('keeps the place in the list when other words above it need another size', () => {
  const { dock, node } = menu(), fit = () => dock.resize({ width: 1264, height: 400 }, { width: 1280, height: 800 }, 1, 2, false); fit();
  node('scroll').scroll.y = 40; dock.root.arrange(); const before = node('part:Press').rect.y - node('scroll').rect.y;
  expect(dock.update(model('Belt', 'Belt · East\nMissing 2 × Iron bar'))).toBe(true); fit();
  expect(node('scroll').scroll.y).toBe(40); expect(node('part:Press').rect.y - node('scroll').rect.y).toBe(before);
  // Never past the end.
  node('scroll').scroll.y = 9999; fit(); expect(node('scroll').scroll.y).toBe(node('scroll').scroll.maxY); dock.dispose();
});
it('shows the whole price: a tile with much to pay is taller, and so is the one beside it', () => {
  const price = (...counts: number[]) => counts.map((count, at) => ({ itemKind: ['beam', 'plank', 'iron_bar', 'rope'][at]!, count })), tile = (name: string, ...counts: number[]) => ({ id: `part:${name}`, name, words: name, price: price(...counts) });
  const long: GameDockModel = { title: 'Workshop', head: [], body: [{ kind: 'tiles', tiles: [tile('Belt', 1), tile('Paper Mill', 4, 14, 3, 1), tile('Bin', 1), tile('Hopper', 1)] }] };
  const { dock, node } = menu(); dock.update(long); dock.resize({ width: 1264, height: 1400 }, { width: 1280, height: 1500 }, 1, 2, false);
  expect(node('part:Belt').rect.height).toBe(node('part:Paper Mill').rect.height); expect(node('part:Paper Mill').rect.height).toBeGreaterThan(node('part:Bin').rect.height);
  expect(node('part:Bin').rect.height).toBe(34);
  expect(node('part:Bin').rect.y - node('part:Belt').rect.y).toBe(node('part:Belt').rect.height + 2);
  dock.dispose();
});
