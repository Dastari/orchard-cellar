import { bootstrapContentDefinitions, buildContentRegistry, ContentBuildMemory, contentDefinitionTransportValue, type ItemContentDefinition, type SupportedContentDefinition } from '@orchard/sim';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ItemsContentHeadSnapshot, ItemsToolSnapshot } from './contracts.js';
import { diffContentDefinitions } from './diff.js';
import { createItemsContentHeadSnapshot, createItemsTool, verifyItemsContentHeadSnapshot } from './model.js';

const KINDS = ['item', 'npc', 'quest'] as const;
let head: ItemsContentHeadSnapshot, item: ItemContentDefinition;
const open = (from = head) => createItemsTool({ access: 'write', head: from, kinds: KINDS });
/** The same content read from nothing: every definition a new object, and nothing remembered. */
const afresh = (definitions: readonly SupportedContentDefinition[]) => buildContentRegistry(definitions.map((definition) => ({
  id: definition.id, kind: definition.kind, json: JSON.stringify(contentDefinitionTransportValue(definition)),
})));
function expectAsFresh(shown: ItemsToolSnapshot): void {
  const { registry, report } = afresh(shown.definitions);
  expect(shown.validation).toEqual(report);
  expect(shown.definitions).toEqual([...registry.definitions.values()]);
  expect(hashOf(shown)).toBe(registry.contentHash);
  expect(shown.diffs).toEqual(diffContentDefinitions(head.definitions, [...registry.definitions.values()]));
}
const hashOf = ({ definitions }: ItemsToolSnapshot): string => buildContentRegistry(definitions.map((definition) => ({
  id: definition.id, kind: definition.kind, json: contentDefinitionTransportValue(definition),
})), { memory: new ContentBuildMemory() }).registry.contentHash;

beforeAll(() => {
  head = createItemsContentHeadSnapshot(bootstrapContentDefinitions(), 4n);
  item = head.definitions.find((definition): definition is ItemContentDefinition => definition.kind === 'item' && definition.quality === 'common')!;
});

describe('a draft that remembers what it has read', () => {
  it('says the same as one that reads everything again, through changes, faults, deletions and steps back', () => {
    const model = open(), somebody = head.definitions.find(({ kind }) => kind === 'npc')!;
    expectAsFresh(model.snapshot());
    model.upsertDefinition({ ...item, displayName: 'Another name' });
    expectAsFresh(model.upsertDefinition({ ...item, displayName: 'A third name', quality: 'rare' }));
    expectAsFresh(model.upsertDefinition({ ...somebody, displayName: 'Somebody else' }));
    const broken = model.deleteDefinition(item.id);
    expectAsFresh(broken);
    model.upsertDefinitions([item, somebody]);
    const back = model.snapshot();
    expectAsFresh(back);
    expect(back.dirty).toBe(false);
  }, 120_000);

  it('reads one definition for one change, and nothing when a draft opens or a change is taken back', () => {
    const model = open(), before = model.snapshot();
    const byId = new Map(before.definitions.map((definition) => [definition.id, definition]));
    const after = model.upsertDefinition({ ...item, displayName: 'Another name' });
    expect(after.definitions.filter((definition) => byId.get(definition.id) !== definition).map(({ id }) => id)).toEqual([item.id]);
    expect(model.upsertDefinition(item).definitions).toBe(before.definitions);
    expect(open().snapshot().definitions).toBe(before.definitions);
    expect(verifyItemsContentHeadSnapshot(head)).toBe(verifyItemsContentHeadSnapshot(head));
  });

  it('still refuses a wrong head, and does not trust a head that can change', () => {
    expect(() => verifyItemsContentHeadSnapshot(Object.freeze({ ...head, contentHash: '00000000' }))).toThrow('items_content_head_hash_mismatch');
    const loose = Object.freeze({ ...head, definitions: [...head.definitions] });
    expect(verifyItemsContentHeadSnapshot(loose).definitions).toHaveLength(head.definitions.length);
    loose.definitions.pop();
    expect(() => verifyItemsContentHeadSnapshot(loose)).toThrow();
  });
});

describe('what a build remembers', () => {
  const row = (json: unknown) => [{ id: item.id, kind: item.kind, json }];
  const nameIn = (json: unknown, memory: ContentBuildMemory) => buildContentRegistry(row(json), { memory }).registry.items.get(item.id)?.displayName;

  it('knows a frozen row again, and reads a row that can change every time', () => {
    const memory = new ContentBuildMemory(), fixed = Object.freeze({ ...item }), loose = { ...item, displayName: 'First' };
    const read = () => buildContentRegistry(row(fixed), { memory }).registry.definitions.get(item.id);
    expect(read()).toBe(read());
    expect(nameIn(loose, memory)).toBe('First');
    loose.displayName = 'Second';
    expect(nameIn(loose, memory)).toBe('Second');
    expect(nameIn(JSON.stringify({ ...loose, displayName: 'Third' }), memory)).toBe('Third');
  });

  it('reports a fault at every build, not only at the first', () => {
    const memory = new ContentBuildMemory(), wrong = Object.freeze({ ...item, maxStack: 'many' });
    const errors = () => buildContentRegistry(row(wrong), { memory }).report.errors.map(({ code }) => code);
    expect(errors()).toContain('parse_error');
    expect(errors()).toEqual(errors());
  });
});
