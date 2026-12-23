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
it('fills a stone at once, and asks before it wipes one', () => {
  const onTend = vi.fn(), stones = [{ id: 'backpack:3', name: 'Near the Ash Stone', look: 'ash', note: '4 of 10 journeys', fill: { price: 5, shut: false }, wipe: true }] as const;
  const window = new GameLodestoneWindow({ model: model({ title: 'Middle Stone', stones }), onTravel: vi.fn(), onTend, onClose: vi.fn() });
  const press = (label: string): void => { words(window); const found = window.root.entries().find(({ element }) => element.label === label); expect(found, label).toBeDefined(); window.root.focus.set(found!.element); window.root.key({ key: 'Enter' }); };
  press('Fill Near the Ash Stone for 5 Essence'); expect(onTend).toHaveBeenLastCalledWith('backpack:3', false);
  // Seconds that are counted leave the buttons and the focus alone.
  const fill = window.root.focus.current; expect(fill?.id).toBe('memory.fill.backpack:3'); window.update(model({ title: 'Middle Stone', stones, notice: 'Wait 1:19 minutes.' })); words(window); expect(window.root.focus.current).toBe(fill);
  press('Wipe Near the Ash Stone'); expect(onTend).toHaveBeenCalledOnce(); expect(window.root.focus.current?.label).toBe('Forget Near the Ash Stone for good'); window.root.key({ key: 'Enter' }); expect(onTend).toHaveBeenLastCalledWith('backpack:3', true); window.dispose();
});
