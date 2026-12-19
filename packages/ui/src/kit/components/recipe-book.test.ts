import { expect, it, vi } from 'vitest';
import { UiRoot } from '../runtime/root.js';
import { uiRecipeBook, type UiRecipeBookEntry } from './recipe-book.js';

it('keeps long recipes actionable and never places a hidden search result', () => {
  const root = new UiRoot({ scale: 1 });
  root.resize(320, 240);
  const onPlace = vi.fn();
  const recipes: UiRecipeBookEntry[] = ['Fence', 'Gate'].map(name => ({
    id: name, name, status: 'ready', output: { itemKind: 'wood', quantity: 1 },
    ingredients: Array.from({ length: 6 }, () => ({ name: 'Wood', itemKind: 'wood', have: 12, need: 1 })),
  }));
  root.mount(uiRecipeBook({ id: 'book', recipes, onSelect: vi.fn(), onPlace }));
  root.arrange();
  const find = (id: string) => root.entries().find(entry => entry.element.id === id)?.element;
  const row = find('book.recipe.Gate')!;
  root.focus.set(row, 'keyboard');
  root.key({ key: 'Enter' });
  root.arrange();
  expect(root.focus.current).toBe(row);
  const search = find('book.search')!;
  root.focus.set(search, 'keyboard');
  root.text('fence');
  root.arrange();
  const place = find('book.place')!;
  root.focus.set(place, 'keyboard');
  root.arrange();
  expect(place.clip).toEqual(place.rect);
  root.key({ key: 'Enter' });
  expect(onPlace).toHaveBeenCalledWith('Fence');
  root.focus.set(search, 'keyboard');
  root.text('zzz');
  root.arrange();
  expect(find('book.place')).toBeUndefined();
  expect(root.entries().some(entry => entry.element.label === 'No matches')).toBe(true);
  root.dispose();
});
