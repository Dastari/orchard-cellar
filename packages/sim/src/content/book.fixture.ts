import type { ItemContentDefinition } from './definitions.js';
import type { ContentRegistry } from './registry.js';

/** The registry of the game with a book that has two parts: three places for chapters, which only change at rest, and a
 * pocket for twelve pages. The game has no such item yet. */
export function registryWithBook(registry: ContentRegistry): ContentRegistry {
  const items = new Map(registry.items), quiver = items.get('item:quiver_hunter')!, arrow = items.get('item:arrow')!;
  const add = (from: ItemContentDefinition, kind: string, displayName: string, more: Partial<ItemContentDefinition>) => {
    const id = `item:${kind}` as ItemContentDefinition['id']; items.set(id, { ...from, id, displayName, ...more });
  };
  add(quiver, 'test_book', 'Test Book', { tags: ['spell.grimoire'], holds: { parts: [
    { places: 3, columns: 3, words: 'Chapters', takes: ['spell.chapter'], resting: true },
    { places: 12, columns: 4, words: 'Loose pages', takes: ['spell.page'] },
  ] } });
  for (const [kind, name] of [['test_chapter_ice', 'Chapter of Ice'], ['test_chapter_fire', 'Chapter of Fire']] as const) add(arrow, kind, name, { tags: ['spell.chapter'], maxStack: 1 });
  for (const page of [1, 2, 3]) add(arrow, `test_page_${page}`, `Page ${page}`, { tags: ['spell.page'] });
  return { ...registry, items };
}
