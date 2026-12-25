import { bootstrapContentDefinitions, buildContentRegistry, contentDefinitionTransportValue, definitionSlug } from '@orchard/sim';
import { ui, UiRoot, type UiElement } from '@orchard/ui/studio';
import { describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import type { StudioFrameApp } from './app.js';
import { changeSubject, wipedOut } from './content-publish.js';
import { ItemScreen } from './item-screen.js';
import { ItemSession } from './item-session.js';

const DEFINITIONS = bootstrapContentDefinitions(), HEAD = createItemsContentHeadSnapshot(DEFINITIONS, 4n), { registry } = buildContentRegistry(DEFINITIONS.map(entry => ({ id: entry.id, kind: entry.kind, slug: definitionSlug(entry.id) ?? undefined, json: contentDefinitionTransportValue(entry) })));
/** The page with a draft behind it, on a screen of this size, without a world. */
function table(width = 960, height = 540, access: 'write' | 'read_only' = 'write') {
  const publish = vi.fn(async () => undefined), restore = vi.fn(async () => undefined), root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(width, height);
  const app = { root, registry, refresh: vi.fn(), goTo: vi.fn(), pictures: { item: (id: string) => ({ item: id, art: {} }), items: {}, asset: () => undefined, frame: () => undefined }, backdrop: () => ui.flex({}), map: { backdrop: () => ui.flex({}), places: () => [{ at: { tileX: 0, tileY: 0 } }, { at: { tileX: 0, tileY: 0 } }] } };
  const model = createItemsTool({ access, head: HEAD, history: [] as ContentRevisionRecord[], createPublishAdapter: () => ({ publishContentChangeSet: publish, restoreContentRevision: restore }) }), session = new ItemSession(model, () => undefined);
  const screen = new ItemScreen(app as unknown as StudioFrameApp); vi.spyOn(screen, 'session', 'get').mockReturnValue(session);
  let shown: UiElement | null = null; const show = () => { if (shown) { root.unmount(shown); shown.dispose(); } shown = screen.page(); root.mount(shown); root.arrange(); return root.entries().map(({ element }) => element); };
  return { screen, session, model, publish, restore, show };
}

describe('the page of one item', () => {
  it('stands for every kind of thing, on every job, at every size, and says no code', () => {
    const kinds = ['item:iron_pickaxe', 'item:bread', 'item:iron_bar', 'item:coal', 'item:wheat_seed', ...DEFINITIONS.filter(entry => entry.kind === 'item').filter((_, index) => index % 90 === 0).map(({ id }) => id)];
    for (const [width, height, access] of [[640, 360, 'write'], [960, 540, 'read_only'], [1706, 610, 'write']] as const) { const { screen, session, show } = table(width, height, access);
      for (const id of kinds) if (session.item(id)) for (const job of ['picture', 'facts', 'recipe', 'found', 'used', 'check'] as const) { screen.show(id, job); for (const element of show()) { const said = element.props['label'] ?? element.props['text']; if (typeof said === 'string') expect(said, `${id} ${job}`).not.toMatch(/\b(item|recipe|shop|station|process|loot):|Centi|undefined|NaN/u); } } }
  });
  it('does not take changes from somebody who may only look', () => {
    const { screen, show } = table(960, 540, 'read_only'); screen.show('item:iron_pickaxe', 'facts'); const fields = show().filter(({ id }) => id?.startsWith('item.fact.') && /[.](less|more)$/u.test(id)); expect(fields.length).toBeGreaterThan(4); for (const field of fields) expect(field.disabled, field.id).toBe(true);
  });
});

describe('items from "I am done" to "everybody has it"', () => {
  it('goes live under the names of what was done, and is live only when the world shows it', async () => {
    const { screen, session, model, publish } = table(), pick = session.item('item:iron_pickaxe')!; session.change('price in a shop', [{ ...pick, economy: { ...pick.economy, buy: 777 } }]); screen.toggle('publish');
    await screen.goLive.go(session, ''); expect(publish).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 4n, note: 'Iron Pickaxe', deletes: '[]' })); expect(screen.goLive.sending).toBe(true); expect(screen.news).toBeNull();
    model.receiveHead(createItemsContentHeadSnapshot(DEFINITIONS.map(entry => entry.id === pick.id ? { ...pick, economy: { ...pick.economy, buy: 777 } } : entry), 5n)); screen.goLive.arrived(); expect(screen.goLive.sending).toBe(false); expect(screen.news?.title).toBe('It is live'); expect(screen.panel).toBeNull();
  });
  it('keeps the changes and says why when the world does not take them', async () => {
    const { screen, session, publish } = table(), pick = session.item('item:iron_pickaxe')!; publish.mockRejectedValueOnce(new Error('content_revision_conflict')); session.change('stack', [{ ...pick, maxStack: 2 }]);
    await screen.goLive.go(session, 'Two at once'); expect(screen.goLive.error).toMatch(/^Somebody else/u); expect(screen.goLive.sending).toBe(false); expect(session.changes).toHaveLength(1);
  });
  it('does not take back a change that made a thing, as players may carry it', () => {
    const { session } = table(), pick = session.item('item:iron_pickaxe')!; session.change('new item', [{ ...pick, id: 'item:moon_pick', displayName: 'Moon pick' }]); const [made] = session.changes;
    expect(changeSubject(session, made!)).toEqual({ id: 'item:moon_pick', kind: 'item', name: 'Moon pick' }); expect(wipedOut([{ ...made!, kind: 'delete', before: made!.after!, after: undefined as never }])).toEqual(['Moon pick']); expect(wipedOut(session.changes)).toEqual([]);
  });
});
