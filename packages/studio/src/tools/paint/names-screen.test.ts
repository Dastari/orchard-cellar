import { bootstrapContentDefinitions, createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDocumentV3, type MapRegion } from '@orchard/sim';
import { ui, UiRoot, type UiElement } from '@orchard/ui/studio';
import { describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import type { StudioFrameApp } from './app.js';
import { changeTitle } from './content-publish.js';
import { ContentSession, changeWords } from './content-session.js';
import { aroundChange, asRead, NamesScreen } from './names-screen.js';
import { TalkSession } from './talk-session.js';

const HEAD = createItemsContentHeadSnapshot(bootstrapContentDefinitions(), 4n), BOB = 'npc:farmer_bob', REGIONS: readonly MapRegion[] = [{ id: 'long-meadow', name: 'Long Meadow', kind: 'region', rows: [[1, 1, 2]] }, { id: 'taken', name: 'Taken', kind: 'region', rows: [[3, 1, 2]] }];
function table(width = 960, height = 540, { access = 'write', scopes }: { readonly access?: 'write' | 'read_only'; readonly scopes?: readonly string[] } = {}) {
  const root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(width, height); const publish = vi.fn(async () => undefined);
  const draft = (kinds?: readonly ['npc', 'dialogue', 'quest', 'place', 'space', 'enemy']) => createItemsTool({ access, ...(kinds ? { kinds } : {}), head: HEAD, history: [] as ContentRevisionRecord[], createPublishAdapter: () => ({ publishContentChangeSet: publish, restoreContentRevision: vi.fn(async () => undefined) }) });
  const people = new TalkSession(draft(['npc', 'dialogue', 'quest', 'place', 'space', 'enemy']), () => undefined), items = new ContentSession(draft(), () => undefined), live = normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'names', title: 'Names', width: 8, height: 8 })), regions: REGIONS }), before: MapDocumentV3[] = [];
  const map = { document: live, changes: [] as object[], change: (next: MapDocumentV3, step: object) => { before.push(map.document); map.document = next; map.changes = [...map.changes, step]; }, undo: vi.fn(() => { map.document = before.pop() ?? map.document; map.changes = map.changes.slice(0, -1); }), redo: vi.fn(), model: { publishedDocument: () => live } };
  const controller = { tools: { resolve: () => ({ access }) }, session: { snapshot: () => ({ role: 'owner' }) }, liveAdapter: () => ({ view: () => ({ scopes }) }) };
  const app = { root, controller, refresh: vi.fn(), go: vi.fn(), talk: { session: people }, items: { session: items }, quests: { unready: () => [] }, pictures: { somebody: () => undefined, person: () => undefined, frame: () => undefined, item: () => undefined },
    backdrop: () => ui.flex({}), map: { session: map, backdrop: () => ui.flex({}), places: () => [{ name: 'x', at: { tileX: 1, tileY: 1 } }] } };
  const screen = new NamesScreen(app as unknown as StudioFrameApp); let shown: UiElement | null = null; const show = () => { if (shown) { root.unmount(shown); shown.dispose(); } shown = screen.page(); root.mount(shown); root.arrange(); return root.entries().map(({ element }) => element); };
  const press = (id: string) => { const found = show().find(element => element.id === id); expect(found, id).toBeDefined(); root.focus.set(found!); expect(root.key({ key: 'Enter' }), id).toBe(true); }, said = () => show().map(({ label }) => label ?? '').join('\n');
  return { app, screen, people, items, map, publish, show, press, said };
}

const live = (map: { readonly model: { readonly publishedDocument: () => MapDocumentV3 } }) => map.model.publishedDocument().regions;

describe('the page of names', () => {
  it('stands at every size and under every heading, with no id twice', () => {
    for (const [width, height, access] of [[640, 360, 'write'], [960, 540, 'read_only'], [2560, 915, 'write']] as const) { const it = table(width, height, { access }); for (const key of '12345678') { it.screen.key({ key } as KeyboardEvent); const all = it.show(), ids = all.flatMap(({ id }) => id ? [id] : []); expect(new Set(ids).size, key).toBe(ids.length); for (const { label } of all) expect(label ?? '').not.toMatch(/undefined|NaN|\{(?:name|first|family):/u); } }
  });
  it('gives somebody another name everywhere, in one step, and touches nothing else', () => {
    const { screen, people, items, said } = table(); screen.show(BOB); expect(screen.rename(BOB, 'Farmer Zeb')).toBe(true);
    expect(people.changes).toHaveLength(1); expect(people.changes[0]!.id).toBe(BOB); expect([...people.changes[0]!.changedPaths].map(path => path.replace(/^\$\.?/u, '')).sort()).toEqual(['displayName', 'shortName']); expect(items.changes).toHaveLength(0);
    expect(people.definitions.get('place:bob_farm')).toMatchObject({ name: "Farmer Zeb's farm" }); expect(people.model.snapshot().validation.valid).toBe(true); expect(said()).toContain('Live now: Farmer Bob'); expect(said()).toContain('Thank you, Zeb.'); expect(changeWords(people.changes[0]!)).toBe('Name Farmer Zeb, was Farmer Bob. Called Zeb');
    screen.rename(BOB, 'Farmer Zebedee'); people.undo(); expect(people.changes).toHaveLength(0); people.redo(); expect(people.person(BOB)!.displayName).toBe('Farmer Zebedee');
    screen.putBack(BOB); expect(people.changes).toHaveLength(0);
  });
  it('gives a whole family another name in one step, and puts it back', () => {
    const { screen, people, said } = table(), ada = 'npc:willow_furnisher', tavi = 'npc:willow_storekeeper', salome = 'npc:child_salome'; screen.show(ada); expect(screen.renameFamily(ada, 'Quist')).toBe(true); expect([people.person(ada)!.familyName, people.person(tavi)!.familyName, people.person(salome)!.familyName]).toEqual(['Quist', 'Quist', 'Quist']);
    expect(people.changes.map(({ id }) => id).sort()).toEqual([salome, 'npc:furnisher_father', ada, tavi]); expect(changeWords(people.changes[0]!)).toBe('Family Quist'); expect(said()).toContain('Live now: Ada Morgen'); expect(screen.renameFamily(ada, '')).toBe(false); expect(screen.renameFamily('npc:marlow', 'Quist')).toBe(false);
    screen.putBack(ada); expect(people.changes).toHaveLength(0);
  });
  it('keeps a name that holds another name joined to it', () => { const { screen, people } = table(); screen.rename('place:bob_farm', "Farmer Bob's old farm"); expect(people.model.snapshot().definitions.find(({ id }) => id === 'place:bob_farm')).toMatchObject({ name: "{name:npc:farmer_bob}'s old farm" }); expect(screen.changedNames(screen.names()!).map(({ id }) => id)).toEqual(['place:bob_farm']); });
  it('puts every name into the draft of the page where the thing is made', () => {
    const { screen, people, items, map } = table(); screen.show('item:apple'); expect(screen.session).toBe(items); expect(screen.rename('item:apple', 'Red Apple')).toBe(true); expect(items.changes.map(({ id }) => id)).toEqual(['item:apple']); expect(people.changes).toHaveLength(0);
    for (const [id, name] of [['space:willow_inn', 'The Blue Door'], ['enemy:cinder_skull', 'Skull']] as const) { screen.show(id); expect(screen.session).toBe(people); expect(screen.rename(id, name), id).toBe(true); } expect(people.changes).toHaveLength(2); expect(people.model.snapshot().canPublish).toBe(true); expect(changeTitle(people, people.changes)).toContain('The Blue Door');
    screen.show('region:long-meadow'); expect(screen.session).toBeNull(); expect(screen.rename('region:long-meadow', 'Short Meadow')).toBe(true); screen.rename('region:long-meadow', 'Shorter Meadow'); expect(map.document.regions!.find(({ id }) => id === 'long-meadow')).toEqual({ ...REGIONS[0], name: 'Shorter Meadow' }); expect(map.changes).toHaveLength(1); screen.key({ key: 'z', ctrlKey: true } as KeyboardEvent); expect(map.document.regions).toEqual(live(map)); expect(screen.changedNames(screen.names()!)).toHaveLength(3);
  });
  it('shows after a new name which texts say he or she, and only then', () => {
    const { screen, show, said } = table(), again = () => show().filter(({ id }) => id?.startsWith('names.again.')).map(({ label }) => label); screen.show(BOB); expect(again()).toEqual([]);
    screen.rename(BOB, 'Farmer Zeb'); expect(again()).toEqual(expect.arrayContaining([expect.stringContaining('He knows more about soil')])); expect(said()).toContain('Does it still fit Zeb?');
    screen.putBack(BOB); expect(again()).toEqual([]);
  });
  it('says why a name cannot be, and changes nothing', () => {
    const { screen, people, said } = table(); screen.show(BOB); for (const name of ['', '{name:npc:marlow}', 'x'.repeat(60)]) expect(screen.rename(BOB, name)).toBe(false); expect(people.changes).toHaveLength(0); expect(said()).toContain('No more than 48 letters.');
    screen.show('region:long-meadow'); expect(screen.rename('region:long-meadow', 'Taken')).toBe(false); expect(said()).toContain('There is one with this name already.');
  });
  it('warns of a name that is worn out, taken or too close, and shows the other one', () => {
    const { screen, press, said } = table(); screen.show(BOB); screen.rename(BOB, 'Elara'); expect(said()).toContain('Elara is on the list of worn-out names.'); screen.rename(BOB, 'Farmer Phin'); expect(said()).toContain('Easily mixed up with Fisherman Fin'); press('names.warning.0'); expect(said()).toContain('npc:fisherman_fin'); expect(screen.names()!.warnings.has(BOB)).toBe(true);
  });
  it('is only to look at without the right for it', () => {
    const it = table(960, 540, { access: 'read_only' }); it.screen.show(BOB); expect(it.screen.rename(BOB, 'Zeb')).toBe(false); expect(it.said()).toContain('You may look at this name, not change it.');
    const some = table(960, 540, { scopes: ['narrative', 'map'] }); expect(some.screen.rename(BOB, 'Zeb')).toBe(false); expect(some.screen.rename('place:moss_stone', 'The Old Stone')).toBe(true);
  });
  it('sends the draft of the name that is open, and stays with it until it is live', async () => {
    const { screen, people, publish } = table(); screen.show(BOB); screen.rename(BOB, 'Zeb'); const going = screen.goLive.go(people, ''); screen.show('item:apple'); expect(screen.session).toBe(people); await going; expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0]).toMatchObject([{ note: 'Zeb' }]);
  });
});

describe('texts in the list', () => {
  it('shows the part that changes', () => { const long = 'word '.repeat(60); expect(aroundChange({ before: `${long}Bob is here.`, after: `${long}Zeb is here.` })).toMatch(/^….*Zeb is here\.$/u); expect(aroundChange({ before: 'Bob', after: 'Zeb' })).toBe('Zeb'); });
  it('says a speaker once, after the sentences', () => { const text = (path: string, after: string) => ({ definition: 'dialogue:x', path, before: '', after }); expect(asRead([text('a', 'Zeb'), text('b', 'Zeb'), text('c', 'Hello, Zeb')], 'Zeb').map(({ after, times }) => [after, times])).toEqual([['Hello, Zeb', 1], ['Zeb', 2]]); });
});
