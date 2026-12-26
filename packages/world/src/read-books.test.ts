import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, type ContentRegistry } from '@orchard/sim';
import { BOOKS_READ_STATISTIC, learnRecipesAddedToReadBooks } from './read-books.js';

type Known = { id: string; identity: unknown; recipeId: string; learnedAtTick: bigint; sourceKind: string };
type Statistic = { identity: unknown; statisticKind: string; subjectKind: string; value: bigint };
const registry = bootstrapContentRegistry(), alice = { toHexString: () => 'alice' }, bob = { toHexString: () => 'bob' };
const teaches = (book: string, from: ContentRegistry = registry) => from.items.get(`item:${book}`)!.onUse
  .flatMap(action => action.effects.flatMap(effect => 'learnRecipes' in effect ? effect.learnRecipes : []));
const slug = (id: string) => id.slice(id.indexOf(':') + 1);
// Leaflets of alchemy teach for the notebook of the Alchemy Bench, which is another table.
const books = [...registry.items.values()].map(item => slug(item.id)).filter(book => teaches(book).some(id => !id.startsWith('mixture:')));
/** The content before and after `book` was given `added`. */
const withBook = (book: string, recipes: readonly string[]): ContentRegistry => {
  const item = registry.items.get(`item:${book}`)!;
  return { ...registry, items: new Map([...registry.items, [item.id, { ...item, onUse: item.onUse.map(action => ({ ...action,
    effects: action.effects.map(effect => 'learnRecipes' in effect ? { learnRecipes: recipes } : effect) })) }]]) } as ContentRegistry;
};

function world() {
  const known = new Map<string, Known>(), statistics: Statistic[] = [];
  const db = {
    player_known_recipe: { id: { find: (id: string) => known.get(id) ?? null },
      insert: (row: Known) => { if (known.has(row.id)) throw new Error('duplicate row'); known.set(row.id, row); return row; } },
    player_statistic: { by_identity: { filter: (identity: unknown) => statistics.filter(row => row.identity === identity) } },
  };
  return {
    /** What reading a book leaves behind. */
    read(book: string, content: ContentRegistry, identity = alice) {
      for (const id of teaches(book, content)) known.set(`${identity.toHexString()}:${slug(id)}`, { id: `${identity.toHexString()}:${slug(id)}`, identity, recipeId: slug(id), learnedAtTick: 1n, sourceKind: book });
      statistics.push({ identity, statisticKind: BOOKS_READ_STATISTIC, subjectKind: book, value: 1n });
    },
    know(recipeId: string, sourceKind: string) { known.set(`alice:${recipeId}`, { id: `alice:${recipeId}`, identity: alice, recipeId, learnedAtTick: 1n, sourceKind }); },
    count(statisticKind: string, subjectKind: string, value: bigint) { statistics.push({ identity: alice, statisticKind, subjectKind, value }); },
    join: (content: ContentRegistry, identity = alice) => learnRecipesAddedToReadBooks(db as never, identity as never, content, 9n),
    knows: (identity = alice) => [...known.values()].filter(row => row.identity === identity).map(row => row.recipeId).sort(),
    known,
  };
}

describe('recipes added to a book of plans later', () => {
  it('come to those who have read it, for every book of the game, and only once', () => {
    expect(books.length).toBeGreaterThan(50);
    for (const book of books) {
      const w = world(), all = teaches(book), later = all.at(-1)!;
      w.read(book, withBook(book, all.slice(0, -1)));
      expect(w.join(registry), book).toBe(1);
      expect(w.knows(), book).toEqual([...new Set(all.map(slug))].sort());
      expect(w.known.get(`alice:${slug(later)}`)).toMatchObject({ sourceKind: book, learnedAtTick: 9n });
      expect(w.join(registry), book).toBe(0);
    }
  });
  it('bring the three empty tables to somebody who read The Tower Study before', () => {
    const tables = ['desk', 'long', 'side'].map(name => `recipe:furniture_tower_plain_${name}`), w = world();
    expect(teaches('tower_study_plans')).toEqual(expect.arrayContaining(tables));
    w.read('tower_study_plans', withBook('tower_study_plans', teaches('tower_study_plans').filter(id => !tables.includes(id))));
    expect(w.join(registry)).toBe(3);
    expect(w.knows()).toEqual(expect.arrayContaining(tables.map(slug)));
  });
  it('do not come to anybody who has not read the book, even if they know its recipes from elsewhere', () => {
    const w = world(), all = teaches('tower_study_plans');
    for (const id of all.slice(0, -1)) w.know(slug(id), 'quest');
    w.count(BOOKS_READ_STATISTIC, 'tower_study_plans', 0n); w.count('items_crafted', 'tower_study_plans', 4n);
    w.read('tower_study_plans', registry, bob);
    expect(w.join(registry)).toBe(0);
    expect(w.knows()).toHaveLength(all.length - 1);
    const other = world(); other.read('tower_lamp_plans', registry);
    expect(other.join(registry)).toBe(0); expect(other.knows()).toEqual(teaches('tower_lamp_plans').map(slug).sort());
  });
  it('never take a recipe away, and leave out books and recipes the game no longer has', () => {
    const w = world(), all = teaches('tower_study_plans');
    w.read('tower_study_plans', registry); w.count(BOOKS_READ_STATISTIC, 'a_book_that_is_gone', 1n);
    expect(w.join(withBook('tower_study_plans', all.slice(0, 2)))).toBe(0);
    expect(w.knows()).toHaveLength(all.length);
    const v = world(), gone = all[0]!; v.count(BOOKS_READ_STATISTIC, 'tower_study_plans', 1n);
    const without = { ...registry, definitions: new Map([...registry.definitions, [gone, { ...registry.definitions.get(gone as never)!, retired: true }]]) } as unknown as ContentRegistry;
    expect(v.join(without)).toBe(all.length - 1); expect(v.knows()).not.toContain(slug(gone));
  });
});

describe('the world', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  it('counts each kind of book that is read, and looks at the count when a character joins', () => {
    expect(source).toContain("ctx, ctx.sender, 'recipe_books_read', 1n, authorityTick, selected.itemKind");
    expect(source).toMatch(/syncDelveCompletionKeepsake\(ctx, ctx\.sender[^\n]+\n[^\n]*learnRecipesAddedToReadBooks\(ctx\.db, ctx\.sender/);
  });
});
