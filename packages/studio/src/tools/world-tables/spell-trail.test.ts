import { describe, expect, it } from 'vitest';
import {
  bootstrapContentRegistry,
  CONTENT_FIELD_SCHEMAS,
} from '@orchard/sim';
import {
  TEST_GRIMOIRE_TRAIL_ID,
  testGrimoireDefinitions,
} from '@orchard/sim/grimoire-fixture';
import { createItemsContentHeadSnapshot } from '../items/model.js';
import { createWorldAuthoringModel, WORLD_TABLE_KINDS } from './model.js';

describe('Studio ordinary world-tables editing for spell_trail', () => {
  it('registers spell_trail in WORLD_TABLE_KINDS with a generated field schema', () => {
    expect(WORLD_TABLE_KINDS).toContain('spell_trail');
    expect(CONTENT_FIELD_SCHEMAS.roots['spell_trail']).toBeDefined();
  });

  it('lets an author browse, edit, validate, and diff a spell_trail row in the world tables model', () => {
    const definitions = testGrimoireDefinitions(bootstrapContentRegistry());
    const head = createItemsContentHeadSnapshot(definitions, 1n);
    const model = createWorldAuthoringModel({ access: 'write', head });

    const listed = model.browser('spell_trail');
    expect(listed.map((entry) => entry.id)).toEqual([TEST_GRIMOIRE_TRAIL_ID]);

    const trail = model.definition(TEST_GRIMOIRE_TRAIL_ID)!;
    expect(trail.kind).toBe('spell_trail');
    if (trail.kind !== 'spell_trail') throw new Error('expected spell_trail');

    // Editing a page hint through the ordinary table model validates and marks a clean diff.
    model.upsert({
      ...trail,
      pages: [
        { ...trail.pages[0]!, hint: 'Updated test margin hint for page one.' },
        ...trail.pages.slice(1),
      ],
    });
    const afterEdit = model.snapshot();
    expect(afterEdit.dirty).toBe(true);
    expect(afterEdit.validation.valid).toBe(true);
    expect(afterEdit.diffs.some((diff) => diff.id === TEST_GRIMOIRE_TRAIL_ID)).toBe(true);

    // Invalid state (wrong pageCount or missing seal) is rejected by the table parser.
    expect(() => model.upsert({ ...trail, pageCount: 5 })).toThrow(/expected one of 3, 6, 12/u);
  });
});
