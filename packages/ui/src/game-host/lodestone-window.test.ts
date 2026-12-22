import { expect, it, vi } from 'vitest';
import { GameLodestoneWindow, type GameLodestoneModel } from './lodestone-window.js';

const model = (more: Partial<GameLodestoneModel> = {}): GameLodestoneModel => ({ title: 'Portal', essence: 9, notice: 'The door stands for 30 seconds.', warns: false, action: 'Open',
  rows: (['grass', 'sand', 'fern', 'falls', 'ash'] as const).map(look => ({ id: look, name: `Stone of ${look}`, look, note: '8 Essence', shut: look === 'sand', known: look !== 'sand' })), ...more });
/** Every word of the window from the top down, as a phone in landscape lays it out. */
function words(window: GameLodestoneWindow): { text: string; y: number }[] {
  window.resize(844, 390, 2, 1, true);
  return window.root.entries().map(({ element }) => ({ text: String((element.props as { text?: string }).text ?? ''), y: element.rect.y }));
}
it('says above the stones why no way is open, and below them what a way costs', () => {
  const window = new GameLodestoneWindow({ model: model(), onTravel: vi.fn(), onClose: vi.fn() }), y = (text: string): number => words(window).find(word => word.text === text)!.y;
  expect(y('The door stands for 30 seconds.')).toBeGreaterThan(y('Stone of ash'));
  window.update(model({ notice: 'Wake 3 lodestones first.', warns: true })); expect(y('Wake 3 lodestones first.')).toBeLessThan(y('Stone of grass'));
  window.update(model()); expect(y('The door stands for 30 seconds.')).toBeGreaterThan(y('Stone of ash')); window.dispose();
});
