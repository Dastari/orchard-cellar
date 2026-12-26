import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, type CharacterGrimoireRecord } from '@orchard/sim';
import {
  registryWithTestGrimoire,
  TEST_GRIMOIRE_CHAPTER_KIND,
  TEST_GRIMOIRE_SPELL_SLUG,
  TEST_GRIMOIRE_TRAIL_SLUG,
} from '@orchard/sim/grimoire-fixture';
import type { FilledCells } from './pouches.js';
import { fixture } from './game-host/overworld-menus.fixture.js';
import type { OverworldUiContainerSlot, OverworldUiInventorySlot } from './overworld-ui.js';

const baseRegistry = bootstrapContentRegistry();

function filledMap(entries: readonly [bigint, readonly OverworldUiContainerSlot[]][]): FilledCells {
  const map = new Map(entries);
  return { get: (id) => map.get(id), revision: 1 };
}

describe('carried grimoire window wiring in OverworldUi', () => {
  const bookId = 901n;
  const spellPouchId = 902n;

  const inventoryWithBook = (extra: readonly OverworldUiInventorySlot[] = []): OverworldUiInventorySlot[] => [
    { container: 'backpack', index: 0, itemKind: 'field_grimoire', quantity: 1, contents: bookId },
    { container: 'backpack', index: 1, itemKind: 'spell_pouch', quantity: 1, contents: spellPouchId },
    ...extra,
  ];

  const bookCells: OverworldUiContainerSlot[] = [
    { index: 0, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 },
    { index: 3, itemKind: 'test_prism_page_1', quantity: 1 },
    { index: 4, itemKind: 'test_prism_page_2_faded', quantity: 1 },
  ];

  const grimoireRecord: CharacterGrimoireRecord = {
    claimedSpots: [`${TEST_GRIMOIRE_TRAIL_SLUG}:marker_one`],
    foundPages: [`${TEST_GRIMOIRE_TRAIL_SLUG}:1`, `${TEST_GRIMOIRE_TRAIL_SLUG}:2`],
    selfFoundPages: [`${TEST_GRIMOIRE_TRAIL_SLUG}:1`, `${TEST_GRIMOIRE_TRAIL_SLUG}:2`],
    unsealedPages: [],
    boundChapters: [TEST_GRIMOIRE_TRAIL_SLUG],
    followedTrail: '',
    earnedHints: { [`${TEST_GRIMOIRE_TRAIL_SLUG}:1`]: 'Test margin hint one.' },
    chapterBooks: { [TEST_GRIMOIRE_CHAPTER_KIND]: 'field_grimoire' },
  };

  it('keeps carried Field Grimoire as an ordinary two-part pouch when switched off, and swaps to the grimoire window without losing chapters or pages when switched on', () => {
    const offRegistry = registryWithTestGrimoire(baseRegistry, { enabled: false });
    const onRegistry = registryWithTestGrimoire(baseRegistry, { enabled: true });
    const filled = filledMap([
      [bookId, bookCells],
      [spellPouchId, [{ index: 0, itemKind: 'ash_wand', quantity: 1 }]],
    ]);

    const f = fixture('inventory', {
      contentRegistry: offRegistry,
      inventory: inventoryWithBook(),
      filledCells: filled,
      grimoire: grimoireRecord,
      resting: true,
    });

    // Open carried Field Grimoire with right-click on backpack slot 0.
    f.click(f.slot('backpack', 0), { button: 2 });
    f.update({});
    expect(f.ui.openPouchPlace).toEqual({ container: 'backpack', index: 0 });
    const offIds = f.root.entries().map((e) => e.element.id);
    // Switch OFF: ordinary two-part pouch window, NOT the grimoire book window.
    expect(offIds).toContain('pane:inventory.pouch.parts');
    expect(offIds.some((id) => id?.startsWith('grimoire.'))).toBe(false);

    // Flip switch ON while carrying the same grimoire: swaps cleanly to uiGrimoireWindow, zero cells lost.
    f.update({ contentRegistry: onRegistry, filledCells: filled, grimoire: grimoireRecord, resting: true });
    const onIds = f.root.entries().map((e) => e.element.id);
    expect(onIds).toContain('grimoire.backpack:0:field_grimoire.book');
    expect(onIds).toContain('grimoire.chapter.0');
    expect(onIds).toContain('grimoire.chapter.empty.1');
    expect(onIds).toContain('grimoire.chapter.empty.2');
    expect(onIds).toContain(`grimoire.pocket.${TEST_GRIMOIRE_TRAIL_SLUG}`);
    expect(onIds).not.toContain('pane:inventory.pouch.parts');
    expect(filled.get(bookId)).toHaveLength(3);

    // Pressing Escape closes the open grimoire back to inventory; opening an ordinary Spell Pouch still opens a normal pouch.
    f.root.key({ key: 'Escape' });
    f.update({});
    expect(f.ui.openPouchPlace).toBeNull();
    f.click(f.slot('backpack', 1), { button: 2 });
    f.update({});
    const pouchIds = f.root.entries().map((e) => e.element.id);
    expect(pouchIds.some((id) => id?.startsWith('grimoire.'))).toBe(false);
    expect(pouchIds).toContain('inventory.pouch');
    f.dispose();
  });

  it('wires take-out, put-in, follow trail, and send to spell bar through OverworldUi callbacks', () => {
    const onRegistry = registryWithTestGrimoire(baseRegistry, { enabled: true });
    const filled = filledMap([[bookId, bookCells]]);

    const f = fixture('inventory', {
      width: 1100,
      height: 640,
      contentRegistry: onRegistry,
      inventory: inventoryWithBook([
        { container: 'backpack', index: 2, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 },
        { container: 'backpack', index: 3, itemKind: 'test_prism_page_3_a', quantity: 1 },
      ]),
      filledCells: filled,
      grimoire: grimoireRecord,
      resting: true,
    });

    f.click(f.slot('backpack', 0), { button: 2 });
    f.update({});
    const node = (id: string) => {
      f.root.arrange();
      const found = f.root.entries().find((e) => e.element.id === id)?.element;
      if (!found) throw new Error(`Missing grimoire element ${id}`);
      return found;
    };

    // 1. Send bound chapter to spell bar (slot 0).
    f.click(node('grimoire.chapter.bar'));
    expect(f.handlers.placeSpell).toHaveBeenCalledWith(TEST_GRIMOIRE_SPELL_SLUG, 0);

    // 2. Take chapter out of slot 0 -> first free backpack slot (index 4).
    f.click(node('grimoire.chapter.take'));
    expect(f.handlers.moveInventoryItem).toHaveBeenCalledWith({
      fromContainer: 'pouch',
      fromIndex: 0,
      toContainer: 'backpack',
      toIndex: 4,
      quantity: 1,
    });

    // 3. Put carried chapter from backpack:2 into empty chapter slot 1 while resting.
    f.click(node('grimoire.chapter.empty.1'));
    expect(f.handlers.moveInventoryItem).toHaveBeenCalledWith({
      fromContainer: 'backpack',
      fromIndex: 2,
      toContainer: 'pouch',
      toIndex: 1,
      quantity: 1,
    });

    // 4. Put carried loose page from backpack:3 into pocket slot 5.
    f.click(node('grimoire.pocket.put'));
    expect(f.handlers.moveInventoryItem).toHaveBeenCalledWith({
      fromContainer: 'backpack',
      fromIndex: 3,
      toContainer: 'pouch',
      toIndex: 5,
      quantity: 1,
    });

    // 5. Select grouped pocket trail -> follow trail & take loose pages out.
    f.click(node(`grimoire.pocket.${TEST_GRIMOIRE_TRAIL_SLUG}`));
    f.click(node('grimoire.trail.follow'));
    expect(f.handlers.setFollowedSpellTrail).toHaveBeenCalledWith(TEST_GRIMOIRE_TRAIL_SLUG);

    f.click(node('grimoire.trail.take'));
    expect(f.handlers.moveInventoryItem).toHaveBeenCalledWith({
      fromContainer: 'pouch',
      fromIndex: 3,
      toContainer: 'backpack',
      toIndex: 4,
      quantity: 1,
    });
    expect(f.handlers.moveInventoryItem).toHaveBeenCalledWith({
      fromContainer: 'pouch',
      fromIndex: 4,
      toContainer: 'backpack',
      toIndex: 5,
      quantity: 1,
    });

    f.dispose();
  });
});
