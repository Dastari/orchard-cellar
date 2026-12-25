import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { UiKitArt } from '../kit/components/art.js';
import type { UiFerryModel } from '../kit/components/ferry-window.js';
import type { UiReward, UiRewardsModel } from '../kit/components/rewards-window.js';
import { uiTestArt } from '../kit/lab/testing/art.js';
import { measurePixelText, setPixelTextDensity, withPixelTextZoom } from '../pixel-ui.js';
import { GameSmallWindows } from './small-windows.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); }); afterEach(() => setPixelTextDensity(2, 1));
const ferry = (more: Partial<UiFerryModel> = {}): UiFerryModel => ({ from: 'Orchard', shores: [{ id: 'town', name: 'Willowharbour', dangerous: false }, { id: 'ash', name: 'Cinderwake', dangerous: true }], pending: false, error: '', ...more });
const reward = (id: string, more: Partial<UiReward> = {}): UiReward => ({ id, title: 'ash shore', experience: 24, state: 'open', items: [{ itemKind: 'basalt', label: 'Basalt', quantity: 2 }, { itemKind: 'coal', label: 'Coal', quantity: 14 }, { itemKind: 'iron_ore', label: 'Iron ore', quantity: 3 }], ...more });
const rewards = (list: readonly UiReward[] = [reward('a'), reward('b')], blocked = false): UiRewardsModel => ({ rewards: list, blocked });
const SCREENS = [[640, 360, false], [480, 270, false], [390, 797, true], [844, 390, true], [320, 640, true], [320, 180, false]] as const, DESK = { width: 640, height: 360, touch: false };
function windows() {
  const onSail = vi.fn(), onCollect = vi.fn(), onClose = vi.fn(), key = vi.fn((code: string) => code === 'KeyO' || code === 'Digit2' || code === 'Enter'), window = new GameSmallWindows(art, { onSail, onCollect, onClose, key });
  const node = (id: string) => window.root.entries().find(({ element }) => element.id === id)?.element;
  const click = (id: string) => { const { x, y, width, height } = node(id)!.rect, point = { x: (x + width / 2) * window.root.zoom, y: (y + height / 2) * window.root.zoom }; for (const type of ['down', 'up'] as const) window.root.pointer({ type, point, pointerId: 1, button: 0 } as never); window.root.arrange(); };
  const says = (words: string) => window.root.entries().some(({ element }) => element.label.includes(words));
  return { window, onSail, onCollect, onClose, key, node, click, says };
}

it('stays inside every screen and cuts no button', () => {
  for (const [width, height, touch] of SCREENS) for (const [model, frame, page] of [[{ ferry: ferry() }, 'ferry-window', 'ferry.page'], [{ rewards: rewards() }, 'rewards-window', 'rewards.page']] as const) {
    const { window, node } = windows(); window.update(model, { width, height, touch }); window.root.arrange(); const { width: w, height: h } = window.root.viewport, r = node(frame)!.rect, where = `${width}x${height} ${frame}`, list = node(page)!.rect;
    expect(r.x, where).toBeGreaterThanOrEqual(0); expect(r.y, where).toBeGreaterThanOrEqual(0); expect(r.x + r.width, where).toBeLessThanOrEqual(w); expect(r.y + r.height, where).toBeLessThanOrEqual(h);
    const buttons = window.root.entries().filter(({ element }) => /^(ferry\.sail|rewards\.collect)\./u.test(element.id)); expect(buttons, where).toHaveLength(2);
    for (const { element } of buttons) { expect(element.rect.x, where).toBeGreaterThanOrEqual(list.x); expect(element.rect.x + element.rect.width, where).toBeLessThanOrEqual(list.x + list.width); expect(element.rect.height, where).toBeGreaterThanOrEqual(touch ? 28 : 20); }
    const context = createCanvas(width, height).getContext('2d') as unknown as CanvasRenderingContext2D; expect(() => { window.draw(context); }).not.toThrow(); window.dispose();
  }
});

// The letters of a phone with three device pixels to a point are a third larger than those of one with two.
it('cuts no button and no heading, and breaks no word in two, on a phone, whatever its letters', () => {
  const long = reward('a', { state: 'collected', items: ['Strawberry', 'Embersteel Ingot', 'Basalt', 'Leather'].map((label) => ({ itemKind: 'basalt', label, quantity: 2 })) });
  for (const [scale, dpr] of [[1, 2], [1, 3], [1, 2.625]] as const) for (const [width, height] of [[390, 797], [360, 740], [320, 640], [844, 390]] as const) for (const model of [{ ferry: ferry({ from: 'Willowharbour' }) }, { rewards: rewards([long, reward('b')]) }]) {
    setPixelTextDensity(scale, dpr); const { window } = windows(); window.update(model, { width, height, touch: true }); window.root.arrange(); const where = `${scale}x${dpr} ${width}x${height}`;
    withPixelTextZoom(window.root.zoom, () => { for (const { element } of window.root.entries()) {
      const { rect, kind, props } = element, label = String(props['label'] ?? '');
      if (kind === 'button' && /^(ferry\.sail|rewards\.collect)\./u.test(element.id)) expect(measurePixelText(label, 1, 'bold') + 12, `${where} "${label}"`).toBeLessThanOrEqual(rect.width);
      if (kind === 'heading') expect(measurePixelText(String(props['text']), 1, 'bold') + 11, `${where} ${element.label}`).toBeLessThanOrEqual(rect.width);
      if (kind === 'text') for (const word of element.label.split(' ')) expect(measurePixelText(word), `${where} "${word}"`).toBeLessThanOrEqual(rect.width);
    } }); window.dispose();
  }
});

it('makes a card with one good no higher than a card with two', () => {
  const height = (items: UiReward['items']) => { const { window, node } = windows(); window.update({ rewards: rewards([reward('a', { items })]) }, DESK); window.root.arrange(); const { height } = node('rewards-window')!.rect; window.dispose(); return height; };
  const goods = reward('a').items; expect(height(goods.slice(0, 1))).toBe(height(goods.slice(0, 2)));
});

it('gives the name of the dock the whole line on a phone, and says further down that trips are free', () => {
  const { window, says, node } = windows(); window.update({ ferry: ferry({ from: 'Orchard Landing' }) }, { width: 390, height: 797, touch: true }); window.root.arrange(); expect(says('All trips are free, and so is the way back.')).toBe(true);
  const heading = window.root.entries().map(({ element }) => element).find(({ label }) => label.startsWith('From Orchard Landing'))!; expect(heading.label).toBe('From Orchard Landing'); expect(heading.rect.width).toBeGreaterThan(node('ferry.page')!.rect.width * .85); window.dispose();
});

it('is no higher than what it says, and scrolls only what has no room', () => {
  for (const [model, frame, page] of [[{ ferry: ferry() }, 'ferry-window', 'ferry.page'], [{ rewards: rewards() }, 'rewards-window', 'rewards.page']] as const) {
    const { window, node } = windows(); window.update(model, { width: 640, height: 720, touch: false }); window.root.arrange();
    const last = node(page)!.children.at(-1)!.rect, edge = node(frame)!.rect; expect(edge.y + edge.height - last.y - last.height, frame).toBeLessThan(40); expect(node(page)!.scroll.maxY, frame).toBe(0);
    window.update(model, { width: 320, height: 180, touch: false }); window.root.arrange(); if (frame === 'rewards-window') expect(node(page)!.scroll.maxY).toBeGreaterThan(0); window.dispose();
  }
});

it('shows every shore with its danger and sails where one presses, once', () => {
  const { window, click, node, onSail, says } = windows(); window.update({ ferry: ferry() }, DESK); expect(says('From Orchard')).toBe(true); expect(says('Dangerous shore')).toBe(true); expect(says('Safe passage')).toBe(true);
  click('ferry.sail.ash'); expect(onSail.mock.calls).toEqual([[1]]); window.update({ ferry: ferry({ pending: true }) }, DESK); expect(node('ferry.sail.town')!.disabled).toBe(true); expect(says('Casting off')).toBe(true);
  window.update({ ferry: ferry({ error: 'The other dock is blocked. Try again.' }) }, DESK); expect(says('The other dock is blocked')).toBe(true); expect(node('ferry.sail.town')!.disabled).toBe(false);
  window.update({ ferry: ferry({ from: '', shores: [] }) }, DESK); expect(says('No ferry sails from here now')).toBe(true);
});

it('shows every reward with all of its goods, and takes the one that is pressed', () => {
  const { window, click, node, onCollect, says } = windows(); window.update({ rewards: rewards() }, DESK);
  for (const words of ['2 rewards wait', 'Ash shore', '24 combat experience already earned', 'Basalt', 'Coal', 'Iron ore']) expect(says(words), words).toBe(true);
  click('rewards.collect.b'); expect(onCollect.mock.calls).toEqual([['b']]);
  window.update({ rewards: rewards([reward('a', { state: 'waiting' }), reward('b', { state: 'pending' }), reward('c', { state: 'broken', items: [] })]) }, DESK); for (const id of ['a', 'b', 'c']) expect(node(`rewards.collect.${id}`)!.disabled, id).toBe(true);
  window.update({ rewards: rewards([reward('a', { items: [], trouble: 'Make space in your bags, then try again.' })]) }, DESK); expect(says('Make space')).toBe(true); expect((node('rewards.collect.a')!.props as { label: string }).label).toBe('Dismiss');
  window.update({ rewards: rewards([], true) }, DESK); expect(says('Nothing waits for you')).toBe(true);
});

it('leaves its letters, numbers and Enter to the game, and closes with Escape', () => {
  const { window, key, onClose, onCollect, node } = windows(); window.update({ rewards: rewards() }, DESK); const press = (name: string, repeat = false) => window.root.key({ key: name, repeat } as never);
  press('o'); press('2'); press('Enter'); expect(key.mock.calls).toEqual([['KeyO'], ['Digit2'], ['Enter']]); press('Enter', true); expect(key).toHaveBeenCalledTimes(3);
  window.root.focus.set(node('rewards.collect.b')!, 'keyboard'); press('Enter'); expect(onCollect.mock.calls).toEqual([['b']]); expect(key).toHaveBeenCalledTimes(3);
  window.update({ rewards: rewards([reward('a'), reward('b', { trouble: 'Try again.' })]) }, DESK); window.root.arrange(); expect(window.root.focus.current?.id).toBe('rewards.collect.b');
  press('Escape'); expect(onClose).toHaveBeenCalledTimes(1); window.update({}, DESK); expect(window.active).toBe(false); expect(node('rewards-window')).toBeUndefined();
});
