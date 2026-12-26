import { expect, it, vi } from 'vitest';
import { GameTownWindow, type GameTownModel } from './town-window.js';

const model = (more: Partial<GameTownModel> = {}): GameTownModel => ({ title: 'Town Guard', words: 'You have something that is not yours.', notice: 'If you say nothing it costs nothing. 60 s',
  rows: [{ id: 'give_back', name: 'Give it back', note: '50 bronze', actions: [{ id: 'choose', label: 'Give', says: 'Give it back for 50 bronze' }] }, { id: 'pay', name: 'Pay', note: 'Not now', actions: [{ id: 'choose', label: 'Pay', says: 'Pay 1000 bronze', shut: true }] }], ...more });
const built = (window: GameTownWindow) => { window.resize(844, 390, 2, 1, true); return window.root.entries().map(({ element }) => element); };

it('says what each answer costs, and gives the answer that was pressed', () => {
  const onAction = vi.fn(), window = new GameTownWindow({ model: model(), picture: () => undefined, onAction, onClose: vi.fn() });
  const give = built(window).find(({ label }) => label === 'Give it back for 50 bronze')!; window.root.focus.set(give); window.root.key({ key: 'Enter' });
  expect(onAction).toHaveBeenCalledExactlyOnceWith('give_back', 'choose');
  expect(built(window).find(({ label }) => label === 'Pay 1000 bronze')?.disabled).toBe(true); window.dispose();
});
it('keeps its buttons while the seconds count, so that no press is lost', () => {
  const window = new GameTownWindow({ model: model(), picture: () => undefined, onAction: vi.fn(), onClose: vi.fn() }), give = () => built(window).find(({ label }) => label === 'Give it back for 50 bronze');
  const before = give(); window.update(model({ notice: 'If you say nothing it costs nothing. 59 s' })); expect(give()).toBe(before);
  window.update(model({ rows: [] })); expect(give()).toBeUndefined(); window.dispose();
});
it.each([[844, 390], [390, 844], [1280, 720]])('fits on a screen of %i x %i', (width, height) => {
  const window = new GameTownWindow({ model: model(), picture: () => undefined, onAction: vi.fn(), onClose: vi.fn() }); window.resize(width, height, 2, 1, true);
  const zoom = window.root.zoom, frame = window.root.entries().find(({ element }) => element.id === 'town')!.element.rect;
  expect(frame.x).toBeGreaterThanOrEqual(0); expect(frame.y).toBeGreaterThanOrEqual(0); expect((frame.x + frame.width) * zoom).toBeLessThanOrEqual(width); expect((frame.y + frame.height) * zoom).toBeLessThanOrEqual(height); window.dispose();
});
it('keeps its buttons on the paper of a small window', () => {
  const window = new GameTownWindow({ model: model(), picture: () => undefined, onAction: vi.fn(), onClose: vi.fn() }); window.resize(270, 230, 2, 1, false);
  const all = window.root.entries().map(({ element }) => element), frame = all.find(({ id }) => id === 'town')!.rect, buttons = all.filter(({ id }) => id?.startsWith('town.choose.'));
  expect(frame.width).toBeLessThan(296); expect(buttons).toHaveLength(2);
  for (const { rect } of buttons) expect(rect.x + rect.width).toBeLessThanOrEqual(frame.x + frame.width - 16); window.dispose();
});
it.each([[844, 390], [390, 844], [1280, 720]])('reads out a long list on a screen of %i x %i, and both answers stay in sight', (width, height) => {
  const deeds = Array.from({ length: 14 }, (_, at) => ({ id: `deed.${at}`, name: `Took the Gold Goblet ${at}`, note: '200 bronze or 1 minute.', actions: [] }));
  const window = new GameTownWindow({ model: model({ rows: [...deeds, ...model().rows] }), picture: () => undefined, onAction: vi.fn(), onClose: vi.fn() }); window.resize(width, height, 2, 1, true);
  const all = window.root.entries().map(({ element }) => element), { zoom } = window.root, facts = all.find(({ id }) => id === 'town:facts')!, frame = all.find(({ id }) => id === 'town')!.rect, buttons = all.filter(({ id }) => id?.startsWith('town.choose.'));
  expect(facts.scroll.maxY).toBeGreaterThan(0); expect(buttons).toHaveLength(2); expect((frame.y + frame.height) * zoom).toBeLessThanOrEqual(height); expect(frame.y).toBeGreaterThanOrEqual(0);
  for (const { rect } of buttons) { expect(rect.y).toBeGreaterThanOrEqual(facts.rect.y + facts.rect.height); expect(rect.y + rect.height).toBeLessThanOrEqual(frame.y + frame.height); }
  window.update(model()); expect(facts.visible).toBe(false); window.dispose();
});
