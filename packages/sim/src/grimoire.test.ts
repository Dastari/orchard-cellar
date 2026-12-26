import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseContentDefinition } from './content/definitions.js';
import { parseObjectDefinition } from './content/object-definition.js';
import { buildContentRegistry } from './content/registry.js';
import { runtimeItemContainerSize, runtimeItemHolds } from './content/runtime.js';
import { parseSpellTrailSecret, spellTrailSecretIssues } from './content/spell-trail-definition.js';
import {
  chaptersInGrimoires,
  DEFAULT_BIND_TICKS_BY_PAGE_COUNT,
  DEFAULT_PAGE_MEND_TICKS,
  EMPTY_GRIMOIRE_RECORD,
  grimoireCatalogue,
  grimoireSpellPagesEnabled,
  groupedPocketPages,
  pageFoundKey,
  spellTrailProgress,
  trailBindTicks,
} from './grimoire.js';
import {
  registryWithTestGrimoire,
  TEST_GRIMOIRE_CHAPTER_KIND,
  TEST_GRIMOIRE_SPELL_SLUG,
  TEST_GRIMOIRE_TRAIL_ID,
  TEST_GRIMOIRE_TRAIL_SLUG,
  testGrimoireDefinitions,
  testGrimoireSecret,
} from './grimoire.fixture.js';
import { benchRecipes } from './trades.js';

const baseRegistry = bootstrapContentRegistry();

describe('grimoire and spell page trails content', () => {
  it('ships the first spell trail and a two-part Field Grimoire', () => {
    expect(grimoireSpellPagesEnabled(baseRegistry)).toBe(true);
    expect(grimoireCatalogue(baseRegistry).bySpell.get('kindle')?.trail).toMatchObject({
      minLevel: 0, pageCount: 3, pages: [{ state: 'whole' }, { state: 'faded' }, { state: 'whole' }],
    });
    expect(benchRecipes(baseRegistry, 'bookbinding').map((r) => r.output.itemKind)).toContain('field_grimoire');

    const grimoire = baseRegistry.items.get('item:field_grimoire')!;
    expect(grimoire.tags).toContain('spell.grimoire');
    expect(runtimeItemContainerSize(baseRegistry, 'field_grimoire')).toBe('small');
    const holds = runtimeItemHolds(baseRegistry, 'field_grimoire')!;
    expect(holds.parts).toEqual([
      { places: 3, columns: 3, words: 'Chapters', takes: ['spell.chapter'], resting: true },
      { places: 12, columns: 4, words: 'Loose pages', takes: ['spell.page'] },
    ]);

    const disabled = registryWithTestGrimoire(baseRegistry, { enabled: false });
    expect(grimoireSpellPagesEnabled(disabled)).toBe(false);
    expect(benchRecipes(disabled, 'bookbinding').map((r) => r.output.itemKind)).not.toContain('field_grimoire');
  });

  it('keeps places, drops, hints, and minSelfFound out of public spell_trail rows and validates private secrets separately', () => {
    const tornRegistry = registryWithTestGrimoire(baseRegistry, { page3State: 'torn' });
    const trail = tornRegistry.spellTrails.get(TEST_GRIMOIRE_TRAIL_ID)!;
    const raw = JSON.stringify(trail);
    expect(raw).not.toContain('spots');
    expect(raw).not.toContain('hint');
    expect(raw).not.toContain('minSelfFound');
    expect(trailBindTicks(trail)).toBe(DEFAULT_BIND_TICKS_BY_PAGE_COUNT[3]);
    expect(DEFAULT_PAGE_MEND_TICKS).toBe(800);
    expect(DEFAULT_BIND_TICKS_BY_PAGE_COUNT).toEqual({ 3: 9_000, 6: 18_000, 12: 54_000 });

    const tornCat = grimoireCatalogue(tornRegistry);
    expect(tornCat.bySpell.get(TEST_GRIMOIRE_SPELL_SLUG)?.trail.pageCount).toBe(3);
    expect(tornCat.byChapterItem.get(TEST_GRIMOIRE_CHAPTER_KIND)?.trailSlug).toBe(TEST_GRIMOIRE_TRAIL_SLUG);
    expect(tornCat.byPageItem.get('test_prism_page_3_a')?.role).toBe('half_a');
    expect(tornCat.byPageItem.get('test_prism_page_3_b')?.role).toBe('half_b');

    // Public parser rejects private secret fields so they can never slip into content_definition.
    expect(() => parseContentDefinition('spell_trail', { ...trail, minSelfFound: 2 })).toThrow(/unknown field/u);
    expect(() => parseContentDefinition('spell_trail', {
      ...trail,
      pages: [{ ...trail.pages[0]!, hint: 'leaked' }, ...trail.pages.slice(1)],
    })).toThrow(/unknown field/u);
    expect(() => parseContentDefinition('spell_trail', {
      ...trail,
      pages: [{ ...trail.pages[0]!, spots: [] }, ...trail.pages.slice(1)],
    })).toThrow(/unknown field/u);

    // Private secret parses and validates cleanly against the public trail and enemy catalog.
    const secret = parseSpellTrailSecret(testGrimoireSecret(baseRegistry, { page3State: 'torn', minSelfFound: 2 }));
    expect(spellTrailSecretIssues(secret, trail, { enemies: tornRegistry.enemies })).toEqual([]);

    const badSecret = parseSpellTrailSecret({
      ...secret,
      spots: [{ id: 'wrong', pageNumber: 1, kind: 'world_tile', item: 'item:test_prism_page_2', spaceId: 0, tileX: 1, tileY: 1 }],
    });
    expect(spellTrailSecretIssues(badSecret, trail, { enemies: tornRegistry.enemies }).some((i) => i.path === 'spots[0].item')).toBe(true);

    const sealedRegistry = registryWithTestGrimoire(baseRegistry, { page3State: 'sealed' });
    const sealedCat = grimoireCatalogue(sealedRegistry);
    expect(sealedCat.byPageItem.get('test_prism_page_3_sealed')?.role).toBe('sealed');
  });

  it('parses maxBindPages on bookbinding bench objects', () => {
    const bench = baseRegistry.objects.get('object:bookbinders_bench')!;
    expect(bench.maxBindPages).toBeUndefined();
    const apprentice = parseObjectDefinition({ ...bench, id: 'object:apprentice_press', maxBindPages: 3 });
    expect(apprentice.maxBindPages).toBe(3);
    expect(() => parseObjectDefinition({ ...bench, maxBindPages: 0 })).toThrow(/expected a safe integer/u);
  });

  it('rejects malformed spell_trail rows and cross-definition tag/reference violations', () => {
    const defs = testGrimoireDefinitions(baseRegistry);
    const validTrail = defs.find((d) => d.id === TEST_GRIMOIRE_TRAIL_ID)!;

    expect(() => parseContentDefinition('spell_trail', { ...validTrail, pageCount: 4 })).toThrow(/expected one of 3, 6, 12/u);
    expect(() => parseContentDefinition('spell_trail', {
      ...validTrail,
      pages: (validTrail as Extract<typeof validTrail, { kind: 'spell_trail' }>).pages.slice(0, 2),
    })).toThrow(/expected exactly 3 pages/u);
    expect(() => parseContentDefinition('spell_trail', {
      ...validTrail,
      pages: [
        ...(validTrail as Extract<typeof validTrail, { kind: 'spell_trail' }>).pages.slice(0, 2),
        { number: 3, item: 'item:test_prism_page_3', state: 'sealed', sealedItem: 'item:test_prism_page_3_a', seal: { kind: 'road' } },
      ],
    })).toThrow(/a road seal names its road/u);
    expect(() => parseContentDefinition('spell_trail', {
      ...validTrail,
      pages: [
        ...(validTrail as Extract<typeof validTrail, { kind: 'spell_trail' }>).pages.slice(0, 2),
        { number: 3, item: 'item:test_prism_page_3', state: 'torn', halves: ['item:test_prism_page_3_a', 'item:test_prism_page_3_a'] },
      ],
    })).toThrow(/two distinct items/u);

    const badChapterDefs = defs.map((d) => (
      d.id === 'item:test_prism_chapter' && d.kind === 'item' ? { ...d, tags: ['item.crafted'] } : d
    ));
    const report = buildContentRegistry(badChapterDefs.map((d) => ({ id: d.id, kind: d.kind, json: d }))).report;
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.code === 'invalid_spell_trail_definition' && e.message.includes('spell.chapter'))).toBe(true);

    const badPageDefs = defs.map((d) => (
      d.id === 'item:test_prism_page_1' && d.kind === 'item' ? { ...d, tags: ['item.crafted'] } : d
    ));
    const pageReport = buildContentRegistry(badPageDefs.map((d) => ({ id: d.id, kind: d.kind, json: d }))).report;
    expect(pageReport.valid).toBe(false);
    expect(pageReport.errors.some((e) => e.code === 'invalid_spell_trail_definition' && e.message.includes('spell.page'))).toBe(true);
  });

  it('finds chapters only inside the chapter part of carried grimoires and groups loose pocket pages by spell', () => {
    const registry = registryWithTestGrimoire(baseRegistry);
    const cells = new Map<bigint, readonly { index: number; itemKind: string; quantity: number }[]>([
      [101n, [
        { index: 0, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 },
        { index: 3, itemKind: 'test_prism_page_1', quantity: 1 },
        { index: 4, itemKind: 'test_prism_page_2_faded', quantity: 2 },
        { index: 5, itemKind: 'test_prism_page_3_a', quantity: 1 },
      ]],
      [102n, [{ index: 4, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 }]],
      [103n, [{ index: 1, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 }]],
    ]);
    const wrongPart = chaptersInGrimoires(registry, [{ itemKind: 'field_grimoire', contents: 102n }], (id) => cells.get(id) ?? []);
    expect(wrongPart.size).toBe(0);

    const notABook = chaptersInGrimoires(registry, [{ itemKind: 'spell_pouch', contents: 101n }], (id) => cells.get(id) ?? []);
    expect(notABook.size).toBe(0);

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

    const holds = runtimeItemHolds(registry, 'field_grimoire')!;
    const grouped = groupedPocketPages(registry, holds, cells.get(101n)!);
    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toMatchObject({
      trailSlug: TEST_GRIMOIRE_TRAIL_SLUG,
      pageSlots: [3, 4, 5],
      totalItems: 4,
      pageNumbers: [1, 2, 3],
    });
  });

  it('tracks mending, earned hints, and binding readiness for a trail', () => {
    const registry = registryWithTestGrimoire(baseRegistry);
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
    const p1Key = pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 1);
    const mid = spellTrailProgress(
      trail,
      {
        ...EMPTY_GRIMOIRE_RECORD,
        foundPages: [p1Key],
        selfFoundPages: [p1Key],
        earnedHints: { [p1Key]: 'Only earned hint for page 1' },
      },
      (kind) => bag.get(kind) ?? 0,
    );
    expect(mid.pages.map((p) => p.status)).toEqual(['ready', 'faded', 'half_only']);
    expect(mid.pages.map((p) => p.earnedHint)).toEqual(['Only earned hint for page 1', null, null]);
    expect(mid.pages[1]!.canMend).toBe(true);
    expect(mid.pages[2]!.canMend).toBe(false);
    expect(mid.canBind).toBe(false);

    bag.set('test_prism_page_2', 1);
    bag.set('test_prism_page_3', 1);
    const ready = spellTrailProgress(
      trail,
      { ...EMPTY_GRIMOIRE_RECORD, foundPages: [p1Key], selfFoundPages: [p1Key] },
      (kind) => bag.get(kind) ?? 0,
    );
    expect(ready.canBind).toBe(true);
  });
});
