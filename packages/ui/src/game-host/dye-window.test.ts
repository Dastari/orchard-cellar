import { expect, it, vi } from 'vitest';
import { GameDyeWindow, type GameDyeModel, type GameDyePart } from './dye-window.js';

const inks = ['#111111', '#222222', '#333333'] as const;
const colours = [{ dye: 'madder', name: 'Red', inks, cost: '3 Beetroot', lacks: '' }, { dye: 'sky', name: 'Sky', inks, cost: '2 Copper', lacks: '1 Copper' }];
const part = (id: string, name: string, dye = '-'): GameDyePart => ({ part: id, name, inks, dye, colours });
const model = (dye = '-'): GameDyeModel => ({ pieces: [{ slot: 'chest', name: 'Coat', parts: [part('main', 'Main', dye), part('trim', 'Trim')] }, { slot: 'back', name: 'Cloak', parts: [part('main', 'Main')] }] });
function opened(first: GameDyeModel) {
  const onDye = vi.fn(), window = new GameDyeWindow({ model: first, drawFigure: vi.fn(), onDye, onClose: vi.fn() });
  const lay = (): void => window.resize(844, 390, 2, 1, true), all = () => { lay(); return window.root.entries().map(({ element }) => element); };
  const find = (label: string) => all().find(element => element.label === label);
  const press = (label: string): void => { const found = find(label); expect(found, label).toBeDefined(); window.root.focus.set(found!); window.root.key({ key: 'Enter' }); };
  return { window, onDye, find, press, says: (text: string) => all().some(element => (element.props as { text?: string }).text === text) };
}
it('dyes the picked part of the picked piece, and only after a colour was tried', () => {
  const { window, onDye, find, press, says } = opened(model());
  expect(find('Dye')!.disabled).toBe(true); expect(says('Pick a colour.')).toBe(true);
  press('Red, 3 Beetroot'); expect(onDye).not.toHaveBeenCalled(); expect(says('Red: 3 Beetroot')).toBe(true);
  press('Dye the main red for 3 Beetroot'); expect(onDye).toHaveBeenLastCalledWith('chest', 'main', 'madder');
  press('Trim'); press('Red, 3 Beetroot'); press('Dye the trim red for 3 Beetroot'); expect(onDye).toHaveBeenLastCalledWith('chest', 'trim', 'madder');
  press('Cloak'); press('Red, 3 Beetroot'); press('Dye the main red for 3 Beetroot'); expect(onDye).toHaveBeenLastCalledWith('back', 'main', 'madder'); window.dispose();
});
it('shows a colour that cannot be paid, names what is missing, and does not sell it', () => {
  const { window, onDye, find, press, says } = opened(model()); press('Sky, needs 1 Copper');
  expect(says('Sky still needs 1 Copper')).toBe(true); expect(find('Dye the main sky for 2 Copper')!.disabled).toBe(true); expect(onDye).not.toHaveBeenCalled(); window.dispose();
});
it('shows in green which piece and which part the colours are for', () => {
  const { window, find, press } = opened(model()), green = () => ['Coat', 'Cloak', 'Main', 'Trim'].filter(label => find(label)?.props['tone'] === 'success');
  expect(green()).toEqual(['Coat', 'Main']); press('Trim'); expect(green()).toEqual(['Coat', 'Trim']); press('Cloak'); expect(green()).toEqual(['Cloak', 'Main']); window.dispose();
});
it('washes out only what is dyed', () => {
  const { window, onDye, find, press } = opened(model()); expect(find('Wash the dye out of the main')!.disabled).toBe(true);
  window.update(model('madder')); expect(find('Wash the dye out of the main')!.disabled).toBe(false); press('Wash the dye out of the main'); expect(onDye).toHaveBeenLastCalledWith('chest', 'main', '-'); window.dispose();
});
it('tells somebody without cloth or leather what to do', () => { const { window, says } = opened({ pieces: [] }); expect(says('You wear nothing that takes a dye. Put on a piece of cloth or leather first.')).toBe(true); window.dispose(); });
