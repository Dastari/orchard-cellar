import { describe, expect, it, vi } from 'vitest';
import { UiRoot } from '../runtime/root.js';
import { uiGrimoireWindow, type UiGrimoireWindowModel } from './grimoire-window.js';

const sampleModel = (over: Partial<UiGrimoireWindowModel> = {}): UiGrimoireWindowModel => ({
  id: 'grimoire-test',
  bookName: 'Field Grimoire',
  chapterCapacity: 3,
  pocketCapacity: 12,
  pocketUsed: 3,
  resting: true,
  chapters: [
    {
      slotIndex: 0,
      trailSlug: 'test_prism_spark',
      spellSlug: 'test_prism_spark',
      spellName: 'Test Prism Spark',
      road: 'Fire',
      rank: 'plain',
      chapterItem: { itemKind: 'test_prism_chapter', quantity: 1 },
      boundByYou: true,
      description: 'A test bolt of prism sparks.',
      mana: 14,
      cooldownSeconds: 2,
      rangeTiles: 8,
      minLevel: 20,
      onSpellBar: false,
    },
  ],
  pocketTrails: [
    {
      trailSlug: 'test_prism_spark',
      spellName: 'Test Prism Spark',
      road: 'Fire',
      iconItem: { itemKind: 'test_prism_page_1', quantity: 3 },
      foundCount: 2,
      totalPages: 3,
      carriedCount: 3,
      following: false,
      pages: [
        { number: 1, status: 'read', item: { itemKind: 'test_prism_page_1', quantity: 1 }, hint: 'Earned test margin hint one.', clue: null },
        { number: 2, status: 'faded', item: { itemKind: 'test_prism_page_2_faded', quantity: 1 }, hint: null, clue: 'Needs 1 Ink at a Bookbinder\u2019s Bench.' },
        { number: 3, status: 'missing', item: null, hint: null, clue: null },
      ],
    },
  ],
  selection: { kind: 'chapter', index: 0 },
  ...over,
});

describe('uiGrimoireWindow', () => {
  it('renders desktop two-leaf chapter spread, grouped pocket trail row, and empty chapter slots', () => {
    const onSendToSpellBar = vi.fn();
    const onTakeChapter = vi.fn();
    const win = uiGrimoireWindow({ model: sampleModel(), onSendToSpellBar, onTakeChapter });
    const root = new UiRoot({ scale: 1 });
    root.resize(480, 270);
    root.mount(win);
    win.arrangeGrimoire(480, 270, false);
    root.arrange();

    const ids = root.entries().map((e) => e.element.id);
    expect(ids).toContain('grimoire-test.book');
    expect(ids).toContain('grimoire.chapter.0');
    expect(ids).toContain('grimoire.chapter.empty.1');
    expect(ids).toContain('grimoire.chapter.empty.2');
    // All 3 loose pages of one spell appear as ONE grouped pocket entry.
    expect(ids.filter((id) => id.startsWith('grimoire.pocket.'))).toEqual(['grimoire.pocket.test_prism_spark']);
    expect(ids).toContain('grimoire.chapter.bar');
    expect(ids).toContain('grimoire.chapter.take');
    root.dispose();
  });

  it('shows earned margin hints on the trail view and switches cleanly between index and detail on phone', () => {
    const onFollowTrail = vi.fn();
    const win = uiGrimoireWindow({
      model: sampleModel({ selection: { kind: 'trail', trailSlug: 'test_prism_spark', pageNumber: 1 }, phoneView: 'detail' }),
      onFollowTrail,
    });
    const root = new UiRoot({ scale: 1 });
    root.resize(320, 420);
    root.mount(win);
    win.arrangeGrimoire(320, 420, true);
    root.arrange();

    const ids = root.entries().map((e) => e.element.id);
    expect(ids).toContain('grimoire-test.phone');
    expect(ids).toContain('grimoire.phone.back');
    expect(ids).toContain('grimoire.trail.page.1');
    expect(ids).toContain('grimoire.trail.page.2');
    expect(ids).toContain('grimoire.trail.page.3');
    expect(ids).toContain('grimoire.trail.follow');

    // Verify phone index view shows grouped pocket row without detail back button.
    win.updateGrimoire(sampleModel({ phoneView: 'index' }));
    root.arrange();
    const indexIds = root.entries().map((e) => e.element.id);
    expect(indexIds).not.toContain('grimoire.phone.back');
    expect(indexIds).toContain('grimoire.pocket.test_prism_spark');
    root.dispose();
  });
});
