import { bootstrapContentDefinitions, buildContentRegistry, contentDefinitionTransportValue, definitionSlug } from '@orchard/sim';
import { ui, UiRoot, type UiElement } from '@orchard/ui/studio';
import { describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import type { StudioFrameApp } from './app.js';
import { TalkScreen } from './talk-screen.js';
import { letterOf, TalkSession } from './talk-session.js';

const DEFINITIONS = bootstrapContentDefinitions(), HEAD = createItemsContentHeadSnapshot(DEFINITIONS, 4n), { registry } = buildContentRegistry(DEFINITIONS.map(entry => ({ id: entry.id, kind: entry.kind, slug: definitionSlug(entry.id) ?? undefined, json: contentDefinitionTransportValue(entry) })));
const JOBS = ['talk', 'letters', 'shop', 'quests', 'try', 'check'] as const;
/** The page with a draft behind it, on a screen of this size, without a world. */
function table(width = 960, height = 540, access: 'write' | 'read_only' = 'write') {
  const publish = vi.fn(async () => undefined), root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(width, height);
  const controller = { tools: { resolve: () => ({ access }) }, session: { snapshot: () => ({ role: 'owner' }) } };
  const app = { root, registry, controller, refresh: vi.fn(), goTo: vi.fn(), go: vi.fn(), items: { show: vi.fn() }, pictures: { item: (id: string) => ({ item: id, art: {} }), items: {}, asset: () => undefined, frame: () => undefined, person: () => undefined }, backdrop: () => ui.flex({}), map: { backdrop: () => ui.flex({}) } };
  const model = createItemsTool({ access, kinds: ['npc', 'dialogue'], head: HEAD, history: [] as ContentRevisionRecord[], createPublishAdapter: () => ({ publishContentChangeSet: publish, restoreContentRevision: vi.fn(async () => undefined) }) }), session = new TalkSession(model, () => undefined);
  const screen = new TalkScreen(app as unknown as StudioFrameApp); vi.spyOn(screen, 'session', 'get').mockReturnValue(session);
  let shown: UiElement | null = null; const show = () => { if (shown) { root.unmount(shown); shown.dispose(); } shown = screen.page(); root.mount(shown); root.arrange(); return root.entries().map(({ element }) => element); };
  const press = (id: string) => { const found = show().find(element => element.id === id); expect(found, id).toBeDefined(); expect(found!.disabled, id).toBe(false); root.focus.set(found!); expect(root.key({ key: 'Enter' }), id).toBe(true); };
  return { app, screen, session, model, publish, show, press };
}

describe('the page of what people say', () => {
  it('stands for everybody, on every job, at every size, and says no code', () => {
    for (const [width, height, access] of [[640, 360, 'write'], [960, 540, 'read_only'], [1706, 610, 'write']] as const) { const { screen, session, show } = table(width, height, access);
      for (const { id } of session.people()) for (const job of JOBS) { screen.show(id, job); const all = show(), ids = all.flatMap(element => element.id ? [element.id] : []); expect(new Set(ids).size, `${id} ${job}`).toBe(ids.length);
        for (const element of all) { const said = element.props['label'] ?? element.props['text'] ?? element.label; if (typeof said === 'string') expect(said, `${id} ${job}`).not.toMatch(/\b(npc|dialogue|quest|shop|item):|undefined|NaN|turned_in/u); } } }
  });
  it('does not take changes from somebody who may only look', () => {
    const { show, screen } = table(960, 540, 'read_only'); screen.show('npc:farmer_bob', 'talk'); expect(show().find(({ id }) => id === 'talk.answer')!.disabled).toBe(true); expect(show().some(({ id }) => id === 'talk.away')).toBe(false);
  });
  it('makes an answer, lets it lead to a new letter, goes there and back, and takes it all back', () => {
    const { press, session, screen, show } = table(), bob = () => session.talk('dialogue:farmer_bob')!, before = bob(), many = before.nodes.length; screen.show('npc:farmer_bob', 'talk');
    press('talk.answer'); expect(letterOf(bob(), 'greeting')!.choices).toHaveLength(12); expect(show().some(({ id }) => id === 'talk.answer.words')).toBe(true);
    press('talk.answer.to'); press('talk.lead.new'); expect(bob().nodes).toHaveLength(many + 1); expect(session.changes).toHaveLength(1); expect(session.undoName).toBe('new letter');
    press('talk.away'); expect(bob().nodes).toHaveLength(many); press('talk.job.talk'); expect(show().find(({ id }) => id === 'talk.first')!.disabled).toBe(true);
    session.undo(); session.undo(); session.undo(); expect(bob()).toEqual(before); expect(session.changes).toHaveLength(0);
  });
  it('keeps the shop of a person and of their talk the same', () => {
    const { app, screen, session, show } = table(), person = () => session.person('npc:farmer_bob')!, talk = () => session.talk('dialogue:farmer_bob')!, before = [person(), talk()]; screen.show('npc:farmer_bob', 'shop');
    const choose = (...keys: string[]) => { app.root.focus.set(show().find(({ id }) => id === 'talk.shop')!); for (const key of ['Enter', ...keys, 'Enter']) expect(app.root.key({ key }), key).toBe(true); };
    expect(person().shop).toBeDefined();
    choose('Home'); expect(person().shop).toBeUndefined(); expect(talk().shop).toBeUndefined(); expect(talk().nodes.some(node => 'frameId' in node)).toBe(false); expect(session.model.snapshot().validation.valid).toBe(true);
    choose('End'); expect(person().shop).toMatch(/^shop:/u); expect(talk().shop).toBe(person().shop); expect(session.model.snapshot().validation.valid).toBe(true);
    session.undo(); session.undo(); expect([person(), talk()]).toEqual(before);
  });
  it('plays the talk with the window of the game', () => {
    const { press, screen, show } = table(); screen.show('npc:farmer_bob', 'try'); press('dialogue:jane'); expect(show().some(({ id }) => id === 'dialogue:jane')).toBe(false); press('talk.again'); press('dialogue:goodbye'); press('talk.over.again'); expect(show().some(({ id }) => id === 'dialogue:jane')).toBe(true);
  });
  it('goes live under the name of the person', async () => {
    const { screen, session, publish, press } = table(); screen.show('npc:farmer_bob', 'talk'); press('talk.answer'); await screen.goLive.go(session, ''); expect(publish).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 4n, note: 'Talk: Farmer Bob', deletes: '[]' }));
  });
});
