import { bootstrapContentDefinitions, type ItemContentDefinition, type RecipeContentDefinition } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord, ItemsPublishAdapter } from '../items/contracts.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import { contentRefusal } from './content-publish.js';
import { changeWords } from './content-session.js';
import { freshId, ItemSession, itemUses, recipeCells, recipeWith } from './item-session.js';

const DEFINITIONS = bootstrapContentDefinitions(), HEAD = createItemsContentHeadSnapshot(DEFINITIONS, 4n);
const recipe = (id: string): RecipeContentDefinition => { const found = DEFINITIONS.find(entry => entry.kind === 'recipe' && entry.output.item === id); if (found?.kind !== 'recipe') throw new Error(id); return found; };
function table() {
  const kept = new Map<string, string>(), adapter: ItemsPublishAdapter = { publishContentChangeSet: vi.fn(async () => undefined), restoreContentRevision: vi.fn(async () => undefined) };
  const make = () => createItemsTool({ access: 'write', head: HEAD, history: [] as ContentRevisionRecord[], createPublishAdapter: () => adapter, persistence: { load: key => kept.get(key) ?? null, save: (key, value) => { kept.set(key, value); }, remove: key => { kept.delete(key); } } });
  const session = new ItemSession(make(), () => undefined), pickaxe = () => session.item('item:iron_pickaxe')!;
  const price = (buy: number, more = true) => session.change('price in a shop', [{ ...pickaxe(), economy: { ...pickaxe().economy, buy } }], { more });
  return { session, make, pickaxe, price, kept };
}

describe('work on items', () => {
  it('names a step, joins what is typed in one go, and takes it back exactly', () => {
    const { session, pickaxe, price } = table(), was = pickaxe();
    price(12); price(125); expect(session.undoName).toBe('price in a shop'); expect(pickaxe().economy.buy).toBe(125);
    session.change('name', [{ ...pickaxe(), displayName: 'Old pick' }]); session.undo(); expect(pickaxe().displayName).toBe(was.displayName); expect(session.redoName).toBe('name');
    session.undo(); expect(pickaxe()).toEqual(was); expect(session.changes).toEqual([]); expect(session.undoName).toBeNull();
    session.redo(); expect(pickaxe().economy.buy).toBe(125); session.redo(); expect(pickaxe().displayName).toBe('Old pick'); expect(session.redoName).toBeNull();
  });
  it('makes a new thing with its recipe, and a step back takes both away', () => {
    const { session, pickaxe } = table(), id = freshId('item', 'Déjà vu ring!', session.definitions); expect(id).toBe('item:deja_vu_ring'); expect(freshId('item', 'Iron pickaxe', session.definitions)).toBe('item:iron_pickaxe_2');
    const ring = { ...pickaxe(), id, displayName: 'Déjà vu ring' } as ItemContentDefinition; session.change('new item', [ring, { ...recipe('item:iron_pickaxe'), id: 'recipe:deja_vu_ring', output: { item: ring.id, count: 1 } }]);
    expect(session.recipeOf(id)?.id).toBe('recipe:deja_vu_ring'); expect(session.changes.map(changeWords)).toEqual(['New', 'New']); session.undo(); expect(session.item(id)).toBeNull(); expect(session.recipeOf(id)).toBeNull(); expect(session.changes).toEqual([]);
  });
  it('is still there after the page was closed, and forgets its steps when the draft was changed elsewhere', () => {
    const { session, make, price, pickaxe } = table(); price(77); const again = make(); again.restorePersistedDraft(); expect(new ItemSession(again, () => undefined).item('item:iron_pickaxe')?.economy.buy).toBe(77);
    session.model.upsertDefinition({ ...pickaxe(), maxStack: 3 }); expect(session.undoName).toBeNull(); session.undo(); expect(pickaxe().maxStack).toBe(3);
  });
  it('lays mine on top of what somebody else made live, or takes theirs', () => {
    for (const mine of [true, false]) {
      const { session, price, pickaxe } = table(); price(77);
      session.model.receiveHead(createItemsContentHeadSnapshot(DEFINITIONS.map(entry => entry.kind === 'item' && entry.id === 'item:iron_pickaxe' ? { ...entry, economy: { ...entry.economy, buy: 900 } } : entry), 5n));
      expect(session.model.snapshot().conflict?.overlappingIds).toEqual(['item:iron_pickaxe']); session.onTop(mine); expect(pickaxe().economy.buy).toBe(mine ? 77 : 900); expect(session.model.snapshot().conflict).toBeNull();
    }
  });
  it('says what changed the way a person would', () => {
    const { session, price, pickaxe } = table(), was = pickaxe().economy.buy; price(77); session.change('strength', [{ ...pickaxe(), vigour: { ...pickaxe().vigour!, costCenti: 4300 } }]);
    const [diff] = session.changes; expect(changeWords(diff!)).toContain(`Price 77, was ${was ?? 'none'}`); expect(changeWords(diff!)).toContain('Strength 43, was '); expect(changeWords(diff!)).not.toMatch(/[$_{}]|Centi/u);
  });
  it('knows where a thing comes from and what it is for', () => {
    const { session } = table(), bar = itemUses(session, 'item:iron_bar'), pick = itemUses(session, 'item:iron_pickaxe');
    expect(pick.some(({ from, words }) => from && words === 'Anvil' || from && words === 'Workbench')).toBe(true); expect(bar.some(({ from, words }) => !from && words === 'Made from it')).toBe(true); expect(bar.some(({ from }) => from)).toBe(true);
    for (const use of session.items().flatMap(({ id }) => itemUses(session, id))) { expect(use.name).not.toBe(''); expect(`${use.name} ${use.words}`).not.toMatch(/[a-z]:[a-z]|_/u); }
  });
});

describe('a recipe on its grid', () => {
  it('comes back the same for every recipe of the game', () => {
    for (const entry of DEFINITIONS) if (entry.kind === 'recipe') { const back = recipeWith(entry, recipeCells(entry), entry.recipeKind === 'shaped')!; const cut = entry.recipeKind === 'shapeless' ? entry : back; expect(recipeCells(back).filter(Boolean)).toEqual(recipeCells(entry).filter(Boolean)); expect(back).toEqual(cut); }
  });
  it('cuts off empty edges, since the game looks for the smallest pattern', () => {
    const item = 'item:iron_bar' as const, cells = Array.from({ length: 9 }, (_, index) => index === 4 || index === 5 ? { item, count: 1 } : null), made = recipeWith(recipe('item:iron_pickaxe'), cells, true);
    expect(made).toMatchObject({ recipeKind: 'shaped', pattern: [[item, item]] }); expect(made).not.toHaveProperty('inputs');
  });
  it('counts heaps when the places do not matter, and lays them out again when they do', () => {
    const pick = recipe('item:iron_pickaxe'), loose = recipeWith(pick, recipeCells(pick), false)!; expect(loose.recipeKind).toBe('shapeless'); expect(loose).not.toHaveProperty('pattern');
    const total = (cells: ReturnType<typeof recipeCells>) => cells.reduce((sum, cell) => sum + (cell?.count ?? 0), 0); expect(total(recipeCells(loose))).toBe(total(recipeCells(pick))); expect(total(recipeCells(recipeWith(loose, recipeCells(loose), true)!))).toBe(total(recipeCells(pick)));
    expect(recipeWith(loose, [{ item: 'item:iron_bar', count: 10 }], true)).toBeNull(); expect(recipeWith(pick, [], true)).toBeNull();
  });
});

it('says in words why the world did not take it', () => {
  expect(contentRefusal(new Error('quest_words_unknown'))).toContain('private quest letters');
  expect(contentRefusal(new Error('content_revision_conflict'))).toMatch(/^Somebody else/u); expect(contentRefusal(new Error('content_validation_failed:missing_reference'))).toMatch(/^The world would not/u); expect(contentRefusal('Something new')).toBe('Something new');
  expect(contentRefusal(new Error('content_in_use: Try apple (9 carried, 7 in storage)'))).toBe('Players still have it. Try apple (9 carried, 7 in storage).');
});
