import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { UiKitArt } from '../kit/components/art.js';
import type { UiWorkBoardModel, UiWorkJob } from '../kit/components/work-board.js';
import { uiTestArt } from '../kit/lab/testing/art.js';
import { measurePixelText, setPixelTextDensity, withPixelTextZoom } from '../pixel-ui.js';
import { GameWorkBoard } from './work-board.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); }); afterEach(() => setPixelTextDensity(2, 1));
const job = (id: string, more: Partial<UiWorkJob> = {}): UiWorkJob => ({ id, itemKind: 'raw_fish', title: '3 Raw fish', way: 'From the ferry landing to the kitchen', asks: 'For the cook', bronze: 30, time: '10 minutes left', status: 'open',
  actions: [{ id: `take ${id}`, label: 'Take it', tone: 'success' }, { id: `no ${id}`, label: 'Not for me', tone: 'neutral' }], ...more });
const model = (more: Partial<UiWorkBoardModel> = {}): UiWorkBoardModel => ({ title: 'Willowharbour', standing: 'Good name: 2', jobs: [job('a'), job('b')], places: [{ id: 'farm', name: 'The farm', here: false, actions: [{ id: 'plant', label: 'Plant' }] }, { id: 'landing', name: 'The ferry landing', here: true, actions: [{ id: 'stock', label: 'Give 3 raw fish' }] }],
  stores: [{ name: 'Orchard tea', value: '4 of 12' }], supper: { headline: 'Full supper', lines: ['Fish came in time.'], good: 'working', served: '1 of 6 served', mood: 'Cook: content', dishes: [{ name: 'Fish', note: '3 left', bronze: 16, sprite: 'fish', out: false }],
    seats: [{ id: 's1', name: 'Table 1, seat 1', guest: 'You', state: 'Eats', eaten: .5, action: { id: 'pay', label: 'Pay 20 bronze' } }], voices: [{ name: 'Cook', line: 'Eat well.' }] }, cart: { text: 'Bring your boat to the pier.', actions: [{ id: 'load', label: 'Load two apples' }] }, ...more });
const SCREENS = [[640, 360, false], [480, 270, false], [390, 797, true], [844, 390, true], [320, 640, true], [320, 180, false]] as const;
function board() {
  const onAction = vi.fn(), onClose = vi.fn(), window = new GameWorkBoard(art, { onAction, onClose });
  const node = (id: string) => window.root.entries().find(({ element }) => element.id === id)?.element;
  const click = (id: string) => { const { x, y, width, height } = node(id)!.rect, point = { x: x + width / 2, y: y + height / 2 }, zoom = window.root.zoom, at = { x: point.x * zoom, y: point.y * zoom };
    for (const type of ['down', 'up'] as const) window.root.pointer({ type, point: at, pointerId: 1, button: 0 } as never); window.root.arrange(); };
  return { window, onAction, onClose, node, click };
}

it('stays inside every screen and cuts no button, on every page', () => {
  for (const [width, height, touch] of SCREENS) for (const tab of ['jobs', 'supper', 'cart', 'places'] as const) {
    const { window, node } = board(); window.update(model(), { width, height, touch }, tab); window.root.arrange();
    const { width: w, height: h } = window.root.viewport, frame = node('work-board')!.rect, page = node('work.page')!, where = `${width}x${height} ${tab}`;
    expect(frame.x, where).toBeGreaterThanOrEqual(0); expect(frame.y, where).toBeGreaterThanOrEqual(0); expect(frame.x + frame.width, where).toBeLessThanOrEqual(w); expect(frame.y + frame.height, where).toBeLessThanOrEqual(h);
    const buttons = window.root.entries().filter(({ element }) => /^work\.(job|seat|cart|place)\./u.test(element.id)); expect(buttons.length, where).toBeGreaterThan(0);
    for (const { element } of buttons) { expect(element.rect.x, `${where} ${element.id}`).toBeGreaterThanOrEqual(page.rect.x); expect(element.rect.x + element.rect.width, `${where} ${element.id}`).toBeLessThanOrEqual(page.rect.x + page.rect.width); if (touch) expect(element.rect.height * window.root.zoom, `${where} ${element.id}`).toBeGreaterThanOrEqual(26); }
    window.dispose();
  }
});

// The letters of a phone with three device pixels to a point are a third larger than those of one with two. The supper is
// inside the inn and the cart outside, so the two never share the row of tabs.
it('cuts no word of a button, a tab or a heading on a phone, whatever its letters', () => {
  const places = [{ id: 'landing', name: 'The ferry landing', here: true, actions: [{ id: 'sell', label: 'Sell 1 apple', bronze: 1 }, { id: 'back', label: 'Give the fish back' }] }, { id: 'no', name: 'Give up work', here: false, actions: [{ id: 'refuse', label: 'Give up the lunch job', short: 'No lunch job' }] }];
  for (const [scale, dpr] of [[1, 2], [1, 3], [1, 2.625], [2, 1]] as const) for (const [width, height] of [[390, 797], [360, 740], [320, 640], [844, 390]] as const) for (const tab of ['jobs', 'supper', 'cart', 'places'] as const) {
    setPixelTextDensity(scale, dpr); const { window, node } = board(), base = model(), where = `${scale}x${dpr} ${width}x${height} ${tab}`;
    window.update(model({ places, said: { text: 'Finish your current order first', good: false }, ...(tab === 'supper' ? { supper: { ...base.supper!, mood: 'Willow Cook: in a hurry' }, cart: null } : { supper: null }) }), { width, height, touch: true }, tab); window.root.arrange();
    withPixelTextZoom(window.root.zoom, () => {
      const all = window.root.entries().map(({ element }) => element), strip = node('work-board')!.rect;
      for (const element of all) {
        const { rect } = element, text = String(element.props['label'] ?? '');
        if (element.id?.startsWith('work.tab.')) expect(rect.x + rect.width, `${where} ${element.id}`).toBeLessThanOrEqual(strip.x + strip.width - 14);
        else if (element.id?.startsWith('work.') && element.kind === 'button') expect(measurePixelText(text, 1, 'bold') + 12, `${where} "${text}"`).toBeLessThanOrEqual(rect.width);
        if (element.kind === 'heading') expect(measurePixelText(String(element.props['text']), 1, 'bold') + 11 + (element.props['right'] ? measurePixelText(String(element.props['right'])) + 5 : 0), `${where} ${element.label}`).toBeLessThanOrEqual(rect.width);
      }
    }); window.dispose();
  }
});

it('shows what a sale brings beside its button, on every screen', () => {
  const places = [{ id: 'landing', name: 'The ferry landing', here: true, actions: [{ id: 'sell', label: 'Sell 1 apple', bronze: 1 }] }];
  for (const [width, height, touch] of SCREENS) { const { window, node } = board(); window.update(model({ places }), { width, height, touch }, 'places'); window.root.arrange();
    const where = `${width}x${height}`, page = node('work.page')!.rect, button = node('work.place.landing.sell')!, coins = window.root.entries().map(({ element }) => element).filter(({ kind }) => kind === 'currency'); expect(coins, where).toHaveLength(1);
    expect(button.label, where).toBe('Sell 1 apple for 1b'); expect(coins[0]!.rect.x, where).toBeGreaterThanOrEqual(button.rect.x + button.rect.width); expect(coins[0]!.rect.x + coins[0]!.rect.width, where).toBeLessThanOrEqual(page.x + page.width); window.dispose(); }
});

it('leaves the words of a job room on a phone', () => {
  const { window } = board(); window.update(model({ jobs: [job('a'), job('b', { status: 'yours', next: 'Collect it.' }), job('c', { aside: true })] }), { width: 390, height: 797, touch: true }); window.root.arrange();
  const words = window.root.entries().map(({ element }) => element).filter(({ label }) => label === 'From the ferry landing to the kitchen' || label.startsWith('3 Raw fish: not')); expect(words.length).toBeGreaterThanOrEqual(3);
  for (const word of words) expect(word.rect.width).toBeGreaterThan(80); window.dispose();
});

it('writes every line of the menu in full on a phone', () => {
  const { window, node } = board(), long = { name: 'Hearth Turnip Broth With Bread', note: 'Kept for tomorrow and the day after', bronze: 20, sprite: 'fish', out: true }, full = model(); window.update(model({ supper: { ...full.supper!, dishes: [long, { ...long, out: false }] } }), { width: 390, height: 797, touch: true }, 'supper'); window.root.arrange();
  const page = node('work.page')!.rect, lines = window.root.entries().map(({ element }) => element).filter(({ kind, label }) => kind === 'text' && (label === long.name || label === long.note)); expect(lines).toHaveLength(4);
  for (const { rect } of lines) { expect(rect.height).toBeGreaterThan(12); expect(rect.x + rect.width).toBeLessThanOrEqual(page.x + page.width); } window.dispose();
});

it('keeps one frame on every page', () => {
  const { window, node } = board(); window.update(model(), { width: 640, height: 360, touch: false }); const before = { ...node('work-board')!.rect };
  for (const tab of ['supper', 'cart', 'places', 'jobs'] as const) { window.openTab(tab); window.root.arrange(); expect(node('work-board')!.rect, tab).toEqual(before); }
});

it('hands on what is pressed, and nothing while the world is asked or where one does not stand', () => {
  const { window, click, node, onAction } = board(), screen = { width: 640, height: 360, touch: false }; window.update(model(), screen); window.root.arrange();
  click('work.job.a.take a'); expect(onAction.mock.calls).toEqual([['take a']]);
  window.update(model({ busy: true }), screen); window.root.arrange(); expect(node('work.job.a.take a')!.disabled).toBe(true); click('work.job.a.take a'); expect(onAction).toHaveBeenCalledTimes(1);
  window.update(model(), screen); click('work.tab.places'); expect(node('work.place.farm.plant')!.disabled).toBe(true); expect(node('work.place.landing.stock')!.disabled).toBe(false);
  click('work.again'); expect(onAction).toHaveBeenLastCalledWith('check');
});

it('gives the keys back to the same button when new words come, and closes with Escape', () => {
  const { window, node, onClose, onAction } = board(), screen = { width: 640, height: 360, touch: false }; window.update(model(), screen); window.root.focus.set(node('work.job.b.take b')!, 'keyboard');
  window.update(model({ said: { text: 'Done.', good: true } }), screen); window.root.arrange(); window.root.arrange();
  expect(window.root.focus.current?.id).toBe('work.job.b.take b'); window.root.key({ key: 'Enter' } as never); expect(onAction).toHaveBeenCalledWith('take b');
  window.update(model({ jobs: [job('a')] }), screen); window.root.arrange(); window.root.arrange(); expect(window.root.focus.current).not.toBeNull();
  window.root.key({ key: 'Escape' } as never); expect(onClose).toHaveBeenCalledTimes(1);
  window.update(null, screen); expect(window.open).toBe(false); expect(window.root.entries().some(({ element }) => element.id === 'work-board')).toBe(false);
});

it('leaves a page that is no longer there', () => {
  const { window, node } = board(), screen = { width: 640, height: 360, touch: false }; window.update(model(), screen, 'supper'); window.root.arrange(); expect(node('work.seat.s1')).toBeDefined();
  window.update(model({ supper: null }), screen); window.root.arrange(); expect(node('work.tab.supper')).toBeUndefined(); expect(node('work.job.a.take a')).toBeDefined();
  const canvas = createCanvas(640, 360); window.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D); expect(canvas.getContext('2d').getImageData(300, 180, 1, 1).data[3]).toBeGreaterThan(0);
});

it('leaves no web panel behind', () => {
  const source = readFileSync(new URL('../../../client/src/inn-orders.ts', import.meta.url), 'utf8') + readFileSync(new URL('../../../client/src/inn-service.ts', import.meta.url), 'utf8');
  expect(source).not.toMatch(/createElement|\.css'/u);
});
