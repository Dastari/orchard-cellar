import { bootstrapContentDefinitions, buildContentRegistry, contentDefinitionTransportValue, definitionSlug } from '@orchard/sim';
import { ui, UiRoot, type UiElement } from '@orchard/ui/studio';
import { wardrobeArt } from '@orchard/ui/wardrobe';
import { wardrobeFetch } from '@orchard/ui/wardrobe/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import type { StudioFrameApp } from './app.js';
import { changeTitle } from './content-publish.js';
import { StudioPictures } from './pictures.js';
import { PeopleScreen } from './people-screen.js';
import { everybody } from './people-session.js';
import { TalkSession } from './talk-session.js';

const DEFINITIONS = bootstrapContentDefinitions(), HEAD = createItemsContentHeadSnapshot(DEFINITIONS, 4n), { registry } = buildContentRegistry(DEFINITIONS.map(entry => ({ id: entry.id, kind: entry.kind, slug: definitionSlug(entry.id) ?? undefined, json: contentDefinitionTransportValue(entry) })));
const JOBS = ['looks', 'place', 'day', 'walk', 'check'] as const, SMITH = 'npc:willow_smith';
beforeAll(async () => { vi.stubGlobal('fetch', await wardrobeFetch()); await wardrobeArt.load(); }); afterAll(() => vi.unstubAllGlobals());
/** The page with a draft behind it, on a screen of this size, without a world. */
function table(width = 960, height = 540, access: 'write' | 'read_only' = 'write') {
  const root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(width, height); const controller = { tools: { resolve: () => ({ access }) }, session: { snapshot: () => ({ role: 'owner' }) } };
  const model = createItemsTool({ access, kinds: ['npc', 'dialogue'], head: HEAD, history: [] as ContentRevisionRecord[], createPublishAdapter: () => ({ publishContentChangeSet: vi.fn(async () => undefined), restoreContentRevision: vi.fn(async () => undefined) }) }), session = new TalkSession(model, () => undefined);
  const app = { root, registry, controller, refresh: vi.fn(), go: vi.fn(), goTo: vi.fn(), talk: { session, show: vi.fn() }, rooms: { draw: vi.fn(), whole: () => null, around: () => ({ x: 0, y: 0, zoom: 1 }), walls: () => null, inside: (_space: number, _viewport: unknown, camera: unknown) => camera }, pictures: { somebody: () => undefined, person: () => undefined, asset: () => undefined, item: () => undefined, get wardrobe() { return wardrobeArt.wardrobe; } }, map: { session: { model: { terrainIdentity: () => ({}) }, renderer: { inspectionTerrain: () => null }, thingUnder: () => null } } };
  const screen = new PeopleScreen(app as unknown as StudioFrameApp); let shown: UiElement | null = null; const show = () => { if (shown) { root.unmount(shown); shown.dispose(); } shown = screen.page(); root.mount(shown); root.arrange(); return root.entries().map(({ element }) => element); };
  const press = (id: string) => { const found = show().find(element => element.id === id); expect(found, id).toBeDefined(); expect(found!.disabled, id).toBe(false); root.focus.set(found!); expect(root.key({ key: 'Enter' }), id).toBe(true); };
  const choose = (id: string, ...keys: string[]) => { root.focus.set(show().find(element => element.id === id)!); for (const key of ['Enter', ...keys, 'Enter']) expect(root.key({ key }), key).toBe(true); };
  return { app, screen, session, show, press, choose, person: (id = SMITH) => session.person(id)! };
}

describe('the page for people', () => {
  it.each([[640, 360, 'write'], [960, 540, 'read_only'], [1706, 610, 'write']] as const)('stands for everybody, on every job, at %i by %i (%s), and says no code', (width, height, access) => {
    const { screen, session, show } = table(width, height, access), people = everybody(session); expect(people.length).toBeGreaterThan(0);
    for (const { id } of people) for (const job of JOBS) { screen.show(id, job); const all = show(), ids = all.flatMap(element => element.id ? [element.id] : []); expect(new Set(ids).size, `${id} ${job}`).toBe(ids.length);
      const code = all.map(element => element.props['label'] ?? element.props['text'] ?? element.label).filter(said => typeof said === 'string' && /\b(npc|dialogue|space|cloth|metal):|undefined|NaN|_/u.test(said)); expect(code, `${id} ${job}`).toEqual([]); }
  }, 240_000);
  it('finds somebody by a name', () => { const { press, screen, show } = table(640, 360); screen.show(SMITH, 'day'); press('people.who'); expect(show().filter(({ id }) => id?.startsWith('people.who.npc:'))).toHaveLength(78); press('people.who.npc:marlow'); expect(screen.person!.id).toBe('npc:marlow'); expect(screen.job).toBe('day'); });
  it('shows every part of the wardrobe with its colours', () => {
    const it = table(); it.screen.show(SMITH, 'looks'); it.choose('people.kind', 'End'); expect(it.person().outfit).toBeDefined();
    for (const part of ['skin', 'eyes', 'hair', 'beard', 'head', 'body', 'cloak', 'legs', 'feet', 'hands', 'holds']) { it.press(`people.part.${part}`); const ids = it.show().flatMap(({ id }) => id ?? []); expect(ids.filter(id => id.startsWith('people.look.')).length, part).toBeGreaterThan(3); expect(new Set(ids).size).toBe(ids.length); }
    it.press('people.part.head'); it.press('people.look.head_wizard_hat'); expect(it.person().outfit!.wears!.head).toEqual({ piece: 'head_wizard_hat' }); it.press('people.colour.1'); it.press('people.ink.cloth.teal'); expect(it.person().outfit!.wears!.head!.way).toMatch(/^[a-z.]+\/cloth\.teal\//u); expect(it.session.undoName).toBe('colour');
    it.choose('people.kind', 'Home'); expect(it.person().outfit).toBeUndefined(); expect(it.session.changes).toHaveLength(0);
  });
  it('gives other hours and another bed, and the village\'s ones back', () => {
    const { screen, choose, press, person, session, show } = table(); screen.show(SMITH, 'day'); const usual = person(); choose('people.from', 'Home'); expect(person().day!.hours!.from).toBe(6); press('people.usual'); expect(person()).toEqual(usual);
    const free = show().find(({ id, disabled }) => id?.startsWith('people.bed.655') && !disabled)!; press(free.id!); expect(person().day!.bed).toBeDefined(); expect(session.model.snapshot().validation.valid).toBe(true); press('people.bed.usual'); expect(person()).toEqual(usual); expect(session.changes).toHaveLength(0);
    screen.show('npc:marlow', 'day'); expect(show().find(({ id }) => id === 'people.from')!.disabled).toBe(true);
  });
  it('moves somebody a step, but not into a wall or onto somebody else', () => {
    const { screen, person, session } = table(), key = (name: string) => screen.key({ key: name } as KeyboardEvent), start = person().home; screen.show(SMITH, 'place'); for (let step = 0; step < 40; step++) key('ArrowLeft');
    expect(person().home.tileX).toBeLessThan(start.tileX); expect(person().home.tileX).toBeGreaterThan(0); expect(screen.news?.state).toBe('needs'); session.undo(); expect(person().home).toEqual(start);
  });
  it('brings somebody new in beside the one on the page, and takes them away after a second word', () => {
    const { app, screen, press, session, show } = table(); screen.show(SMITH, 'looks'); press('people.add'); const field = show().find(({ id }) => id === 'people.new.name')!; app.root.focus.set(field); for (const letter of 'Tobit') app.root.key({ key: letter }); press('people.new.make'); expect(changeTitle(session, session.changes)).toBe('Tobit');
    expect(screen.person!.displayName).toBe('Tobit'); expect(session.person('npc:tobit')!.home.spaceId).toBe(session.person(SMITH)!.home.spaceId); expect(session.changes).toHaveLength(2);
    press('people.away'); expect(session.person('npc:tobit')).not.toBeNull(); press('people.away'); expect(session.person('npc:tobit')).toBeNull(); expect(session.changes).toHaveLength(0);
  });
  it('does not take changes from somebody who may only look', () => { const { screen, show } = table(960, 540, 'read_only'); screen.show(SMITH, 'looks'); expect(show().some(({ id }) => id === 'people.away' || id === 'people.add')).toBe(false); screen.show(SMITH, 'day'); expect(show().find(({ id }) => id === 'people.from')!.disabled).toBe(true); });
});

describe('the wardrobe behind the pictures', () => {
  it('is fetched by the first look, builds the page once when it is here, and then only paints again', () => {
    const real = wardrobeArt.wardrobe, now = vi.spyOn(wardrobeArt, 'wardrobe', 'get').mockReturnValue(undefined), load = vi.spyOn(wardrobeArt, 'load').mockReturnValue(new Promise(() => undefined)); let news = () => undefined as void;
    const hear = vi.spyOn(wardrobeArt, 'onChange').mockImplementation(listener => { news = listener; return () => undefined; }), changed = vi.fn(), repaint = vi.fn(), pictures = new StudioPictures(changed, repaint, () => null, () => null);
    expect([pictures.wardrobe, pictures.wardrobe]).toEqual([undefined, undefined]); expect(load).toHaveBeenCalledTimes(1); expect(pictures.pending).toBe(1);
    now.mockReturnValue(real); news(); expect(pictures.wardrobe).toBe(real); expect(pictures.pending).toBe(0); expect([changed.mock.calls.length, repaint.mock.calls.length]).toEqual([1, 0]);
    news(); expect([changed.mock.calls.length, repaint.mock.calls.length]).toEqual([1, 1]);
    for (const spy of [now, load, hear]) spy.mockRestore();
  });
});
