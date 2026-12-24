import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseContentDefinition } from './content/definitions.js';
import { buildContentRegistry } from './content/registry.js';
import { runtimeItemContainerSize, runtimeItemHolds } from './content/runtime.js';
import {
  chaptersInGrimoires,
  EMPTY_GRIMOIRE_RECORD,
  grimoireCatalogue,
  grimoireSpellPagesEnabled,
  pageFoundKey,
  spellTrailProgress,
} from './grimoire.js';
import {
  registryWithTestGrimoire,
  TEST_GRIMOIRE_CHAPTER_KIND,
  TEST_GRIMOIRE_SPELL_SLUG,
  TEST_GRIMOIRE_TRAIL_ID,
  TEST_GRIMOIRE_TRAIL_SLUG,
  testGrimoireDefinitions,
} from './grimoire.fixture.js';
import { benchRecipes } from './trades.js';

const baseRegistry = bootstrapContentRegistry();

describe('grimoire and spell page trails content', () => {
  it('ships switched off by default with zero public spell trails and a two-part Field Grimoire', () => {
    expect(grimoireSpellPagesEnabled(baseRegistry)).toBe(false);
    expect(baseRegistry.spellTrails.size).toBe(0);
    // While switched off, Field Grimoire is hidden from Bookbinder's Bench recipes.
    expect(benchRecipes(baseRegistry, 'bookbinding').map((r) => r.output.itemKind)).not.toContain('field_grimoire');

    const grimoire = baseRegistry.items.get('item:field_grimoire')!;
    expect(grimoire.tags).toContain('spell.grimoire');
    expect(runtimeItemContainerSize(baseRegistry, 'field_grimoire')).toBe('small');
    const holds = runtimeItemHolds(baseRegistry, 'field_grimoire')!;
    expect(holds.parts).toEqual([
      { places: 3, columns: 3, words: 'Chapters', takes: ['spell.chapter'], resting: true },
      { places: 12, columns: 4, words: 'Loose pages', takes: ['spell.page'] },
    ]);

    const enabled = registryWithTestGrimoire(baseRegistry, { enabled: true });
    expect(grimoireSpellPagesEnabled(enabled)).toBe(true);
    expect(benchRecipes(enabled, 'bookbinding').map((r) => r.output.itemKind)).toContain('field_grimoire');
  });

  it('parses and validates a 3-page test trail across whole, faded, torn, and sealed states', () => {
    const tornRegistry = registryWithTestGrimoire(baseRegistry, { page3State: 'torn' });
    const tornCat = grimoireCatalogue(tornRegistry);
    expect(tornCat.bySpell.get(TEST_GRIMOIRE_SPELL_SLUG)?.trail.pageCount).toBe(3);
    expect(tornCat.byChapterItem.get(TEST_GRIMOIRE_CHAPTER_KIND)?.trailSlug).toBe(TEST_GRIMOIRE_TRAIL_SLUG);
    expect(tornCat.byPageItem.get('test_prism_page_3_a')?.role).toBe('half_a');
    expect(tornCat.byPageItem.get('test_prism_page_3_b')?.role).toBe('half_b');

    const sealedRegistry = registryWithTestGrimoire(baseRegistry, { page3State: 'sealed' });
    const sealedCat = grimoireCatalogue(sealedRegistry);
    expect(sealedCat.byPageItem.get('test_prism_page_3_sealed')?.role).toBe('sealed');
  });

  it('rejects malformed spell_trail rows and cross-definition tag/reference violations', () => {
    const defs = testGrimoireDefinitions(baseRegistry);
    const validTrail = defs.find((d) => d.id === TEST_GRIMOIRE_TRAIL_ID)!;

    // Parser rejections
    expect(() => parseContentDefinition('spell_trail', { ...validTrail, pageCount: 4 })).toThrow(/expected one of 3, 6, 12/u);
    expect(() => parseContentDefinition('spell_trail', {
      ...validTrail,
      pages: (validTrail as Extract<typeof validTrail, { kind: 'spell_trail' }>).pages.slice(0, 2),
    })).toThrow(/expected exactly 3 pages/u);
    expect(() => parseContentDefinition('spell_trail', {
      ...validTrail,
      pages: [
        ...(validTrail as Extract<typeof validTrail, { kind: 'spell_trail' }>).pages.slice(0, 2),
        { number: 3, item: 'item:test_prism_page_3', hint: 'Bad sealed', state: 'sealed', sealedItem: 'item:test_prism_page_3_a', seal: { kind: 'road' } },
      ],
    })).toThrow(/a road seal names its road/u);
    expect(() => parseContentDefinition('spell_trail', {
      ...validTrail,
      pages: [
        ...(validTrail as Extract<typeof validTrail, { kind: 'spell_trail' }>).pages.slice(0, 2),
        { number: 3, item: 'item:test_prism_page_3', hint: 'Bad torn', state: 'torn', halves: ['item:test_prism_page_3_a', 'item:test_prism_page_3_a'] },
      ],
    })).toThrow(/two distinct items/u);

    // Cross-definition rejection: chapter missing spell.chapter tag
    const badChapterDefs = defs.map((d) => (
      d.id === 'item:test_prism_chapter' && d.kind === 'item' ? { ...d, tags: ['item.crafted'] } : d
    ));
    const report = buildContentRegistry(badChapterDefs.map((d) => ({ id: d.id, kind: d.kind, json: d }))).report;
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.code === 'invalid_spell_trail_definition' && e.message.includes('spell.chapter'))).toBe(true);

    // Cross-definition rejection: page item missing spell.page tag
    const badPageDefs = defs.map((d) => (
      d.id === 'item:test_prism_page_1' && d.kind === 'item' ? { ...d, tags: ['item.crafted'] } : d
    ));
    const pageReport = buildContentRegistry(badPageDefs.map((d) => ({ id: d.id, kind: d.kind, json: d }))).report;
    expect(pageReport.valid).toBe(false);
    expect(pageReport.errors.some((e) => e.code === 'invalid_spell_trail_definition' && e.message.includes('spell.page'))).toBe(true);
  });

  it('finds chapters only inside the chapter part of carried grimoires and picks the first book found', () => {
    const registry = registryWithTestGrimoire(baseRegistry);
    const cells = new Map<bigint, readonly { index: number; itemKind: string; quantity: number }[]>([
      [101n, [{ index: 0, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 }]],
      [102n, [{ index: 4, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 }]], // index 4 is in the loose-pages pocket, not chapters
      [103n, [{ index: 1, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 }]],
    ]);
    // Chapter sitting in the loose-pages index range does not count as a bound chapter.
    const wrongPart = chaptersInGrimoires(registry, [{ itemKind: 'field_grimoire', contents: 102n }], (id) => cells.get(id) ?? []);
    expect(wrongPart.size).toBe(0);

    // Non-grimoire pouch (spell_pouch) is ignored even if it somehow held a chapter.
    const notABook = chaptersInGrimoires(registry, [{ itemKind: 'spell_pouch', contents: 101n }], (id) => cells.get(id) ?? []);
    expect(notABook.size).toBe(0);

    // Two carried grimoires holding the same chapter: counts once, named after the first book.
    const both = chaptersInGrimoires(
      registry,
      [{ itemKind: 'field_grimoire', contents: 101n }, { itemKind: 'field_grimoire', contents: 103n }],
      (id) => cells.get(id) ?? [],
    );
    expect(both.get(TEST_GRIMOIRE_CHAPTER_KIND)).toEqual({
      chapterItemKind: TEST_GRIMOIRE_CHAPTER_KIND,
      bookItemKind: 'field_grimoire',
      bookName: 'Field Grimoire',
    });
  });

  it('tracks mending, self-found counts, and binding readiness for a trail', () => {
    const registry = registryWithTestGrimoire(baseRegistry, { minSelfFound: 2 });
    const trail = registry.spellTrails.get(TEST_GRIMOIRE_TRAIL_ID)!;
    const bag = new Map<string, number>([
      ['test_prism_page_1', 1],
      ['test_prism_page_2_faded', 1],
      ['ink', 1],
      ['test_prism_page_3_a', 1],
      ['paper', 1],
      ['string', 2],
      ['glue', 1],
      ['leather', 1],
    ]);
    const mid = spellTrailProgress(
      trail,
      { ...EMPTY_GRIMOIRE_RECORD, foundPages: [pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 1)], selfFoundPages: [pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 1)] },
      (kind) => bag.get(kind) ?? 0,
    );
    expect(mid.pages.map((p) => p.status)).toEqual(['ready', 'faded', 'half_only']);
    expect(mid.pages[1]!.canMend).toBe(true);
    expect(mid.pages[2]!.canMend).toBe(false);
    expect(mid.needsMoreSelfFound).toBe(1);
    expect(mid.canBind).toBe(false);

    // All three whole pages + materials + 2 self-found -> canBind is true.
    bag.set('test_prism_page_2', 1);
    bag.set('test_prism_page_3', 1);
    const ready = spellTrailProgress(
      trail,
      {
        ...EMPTY_GRIMOIRE_RECORD,
        foundPages: [1, 2, 3].map((n) => pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, n)),
        selfFoundPages: [1, 2].map((n) => pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, n)),
      },
      (kind) => bag.get(kind) ?? 0,
    );
    expect(ready.canBind).toBe(true);
  });
});
