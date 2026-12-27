import { bootstrapContentDefinitions, bootstrapContentRegistry, createEmptyMapDocument, mapRegionAt, mapRegionRows, migrateMapDocumentV2, normalizeMapDocumentV3, privateAreasAt, TILE_SIZE_FIXED, type MapDeck, type MapDocumentV3, type MapRegion, type PrivateAreaDefinition } from '@orchard/sim';
import { UiRoot, type UiElement } from '@orchard/ui/studio';
import { describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { PEOPLE_DRAFT_KINDS } from '../items/live-model.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import { changeWords, ContentSession } from './content-session.js';
import type { MapScreen } from './map-screen.js';
import { landLook, landOf } from './private-land.js';
import { PrivateLand } from './private-land-hand.js';
import { privateWelcome } from './private-panel.js';
import { regionsPanel } from './regions-panel.js';
import { RegionHand } from './regions.js';
import { RoomsScreen } from './rooms-screen.js';
import { MapPaintSession } from './session.js';

const SIZE = 32, rows = (x0: number, y0: number, x1: number, y1: number) => mapRegionRows(SIZE, SIZE, (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
/** The private places of the villages lie elsewhere: here there are none before a test makes one. */
const island = bootstrapContentDefinitions().filter(({ kind }) => kind !== 'private_area').map(definition =>
  definition.kind === 'town_law' ? { ...definition, standing: definition.standing?.map(rule => ({ ...rule, concerns: [] })) ?? [] } : definition);
const HEAD = createItemsContentHeadSnapshot(island, 7n), REGISTRY = { ...bootstrapContentRegistry(), privateAreas: new Map() } as ReturnType<typeof bootstrapContentRegistry>;
const REGIONS: readonly MapRegion[] = [{ id: 'isle', name: '', kind: 'island', rows: [] }, { id: 'west', name: 'West', kind: 'region', parentId: 'isle', color: '#5fc3d9', rows: rows(2, 2, 15, 20) }, { id: 'yard', name: 'Mill Yard', kind: 'place', parentId: 'west', color: '#8fd98a', rows: rows(4, 4, 7, 6) }];

/** The Regions tool with its Private list, on a small island without a world. The map cannot be changed by it: `acceptDocument` would fail the test. */
function table({ decks = [], regions = REGIONS, height = 540, access = 'write' as 'write' | 'read_only' } = {} as { decks?: readonly MapDeck[]; regions?: readonly MapRegion[]; height?: number; access?: 'write' | 'read_only' }) {
  const live: MapDocumentV3 = normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'land', title: 'Land', width: SIZE, height: SIZE })), regions, baseBiome: 'plains', baseElevation: 1, ...(decks.length > 0 ? { decks } : {}) }), accept = vi.fn(), publish = vi.fn(async () => undefined);
  const map = { document: () => live, publishedDocument: () => live, baseRevision: () => live.revision, dirty: () => false, publishing: () => false, terrainIdentity: () => live, conflictRevision: () => null, acceptDocument: accept, undo: vi.fn(), redo: vi.fn() };
  const session = new MapPaintSession(map as unknown as MapEditorModel, { liveMarkers: () => [] } as unknown as MapEditorController, { cancelTerrainStroke: () => undefined } as unknown as MapEditorRenderer, () => undefined); session.chooseJob('regions'); session.size = 1;
  const model = createItemsTool({ access, kinds: PEOPLE_DRAFT_KINDS as never, head: HEAD, history: [] as ContentRevisionRecord[], createPublishAdapter: () => ({ publishContentChangeSet: publish, restoreContentRevision: vi.fn(async () => undefined) }) }), content = new ContentSession(model, () => undefined);
  const root = new UiRoot({ scale: 1, label: 'Test' }), goTo = vi.fn(), go = vi.fn(); root.resize(960, height); const app = { root, registry: REGISTRY, talk: { session: content }, refresh: () => undefined, go, screen: 'map', map: null as unknown };
  const roomEditor = new RoomsScreen(app as never), screen = { session, app: { ...app, roomEditor }, goTo, job: vi.fn() } as unknown as MapScreen & { regions: RegionHand; privacy: PrivateLand };
  Object.assign(screen, { regions: new RegionHand(session, () => undefined), privacy: new PrivateLand(screen) }); Object.assign(app, { roomEditor, map: screen }); const hand = screen.privacy; hand.show(true); let shown: UiElement | null = null;
  const show = () => { if (shown) { root.unmount(shown); shown.dispose(); } shown = regionsPanel(screen); root.mount(shown); root.arrange(); return new Map(root.entries().map(({ element }) => [element.id, element])); };
  const press = (id: string) => { const element = show().get(id); expect(element, id).toBeDefined(); expect(element!.disabled, id).toBe(false); element!.hooks.onKey!({ type: 'down', key: 'Enter' } as never, element!); };
  const stroke = (...points: readonly (readonly [number, number])[]) => { const [first, ...rest] = points.map(([tileX, tileY]) => ({ tileX, tileY })); hand.press(first!); for (const point of rest) hand.drag(point); hand.release(); };
  const areas = () => [...content.definitions.values()].filter((entry): entry is PrivateAreaDefinition => entry.kind === 'private_area' && entry.places.some(place => 'land' in place));
  /** Whether the game itself says the tile is private, asked with the draft laid into its content. */
  const there = (x: number, y: number, deck = false) => privateAreasAt(roomEditor.registry()!, live.regions ?? [], { spaceId: 0, x: (x + .5) * TILE_SIZE_FIXED, y: (y + .5) * TILE_SIZE_FIXED, deck }, 0).map(({ name }) => name);
  return { live, session, content, model, hand, screen, app, roomEditor, accept, publish, goTo, go, show, press, stroke, areas, there };
}
const DECK: MapDeck = { id: 'walk', tileX: 4, tileY: 6, height: 2, rows: ['....', '#..#', ' .. '], ends: [{ tileX: 4, tileY: 6, side: 'w', way: 'stairs' }] };

describe('private areas of the land', () => {
  it('makes one with "New" and a stroke: tiles and rule are one step, and undo takes back both', () => {
    const t = table(), before = t.content.changes.length; t.press('private.new'); expect(t.content.changes).toHaveLength(before); t.hand.shape = 'box'; t.stroke([10, 10], [13, 12]);
    expect(t.areas()).toHaveLength(1); expect(t.areas()[0]).toMatchObject({ name: 'the yard', answer: 'guard', minds: 'guards', open: [], places: [{ land: rows(10, 10, 13, 12) }] }); expect([t.there(12, 11), t.there(14, 11)]).toEqual([['the yard'], []]);
    expect(t.content.changes).toHaveLength(before + 1); expect(t.accept, 'the map stays as it is').not.toHaveBeenCalled();
    t.content.undo(); expect(t.areas()).toEqual([]); expect(t.there(12, 11)).toEqual([]); expect(t.hand.row()?.name, 'the panel stays open for another try').toBe('the yard'); t.content.redo(); expect(t.there(12, 11)).toEqual(['the yard']);
  });
  it('sends tiles and rule to the world in one change', async () => {
    const t = table(); t.press('private.new'); t.hand.shape = 'box'; t.stroke([10, 10], [13, 12]); await t.roomEditor.goLive.go(t.content, 'the yard'); expect(t.publish).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(t.publish.mock.calls[0], (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value); expect(sent).toContain('private_area'); expect(sent).toContain('land'); expect(t.accept).not.toHaveBeenCalled();
  });
  it('is called in the content by the name it has when it gets its first tile', () => {
    const t = table(); t.hand.create(); t.hand.host().change('its name', { ...t.hand.row()!, name: 'the cider press' }); t.stroke([10, 10]); expect(t.areas()[0]!.id).toBe('private_area:cider_press'); expect(t.hand.chosen).toBe('private_area:cider_press');
    t.stroke([11, 10]); expect(t.areas()).toHaveLength(1);
  });
  it('chooses a tile outside as the place where people end up, moves it when the area grows over it, and keeps one that was chosen', () => {
    const t = table(), out = () => t.areas()[0]!.out!; t.hand.create(); t.hand.shape = 'box'; t.stroke([10, 10], [12, 12]); const first = out(); expect(t.there(first.tileX, first.tileY)).toEqual([]);
    t.stroke([first.tileX, first.tileY]); expect(out()).not.toEqual(first); expect(t.there(out().tileX, out().tileY)).toEqual([]);
    t.press('private.out'); expect(t.hand.pointing).toBe(true); t.hand.press({ tileX: 11, tileY: 11 }); expect(t.hand.pointing, 'inside is no place to end up').toBe(true); expect(t.session.news?.state).toBe('needs');
    t.hand.press({ tileX: 20, tileY: 25 }); expect(out()).toEqual({ tileX: 20, tileY: 25 }); t.stroke([14, 14]); expect(out()).toEqual({ tileX: 20, tileY: 25 }); expect(t.there(20, 25)).toEqual([]);
  });
  it('makes a painted region private with one press, and the region stays as it was', () => {
    const t = table(); t.hand.show(false); t.screen.regions.choose('yard'); t.press('map.region.private'); expect(t.areas()[0]).toMatchObject({ name: 'Mill Yard', places: [{ land: rows(4, 4, 7, 6) }] }); expect(t.hand.open).toBe(true); expect(mapRegionAt(t.live.regions!, 5, 5, 'place')?.id).toBe('yard'); expect(t.accept).not.toHaveBeenCalled();
  });
  it("adds a region's shape to an area by a press on the map: the place there before its region", () => {
    const t = table(); t.hand.create(); t.press('private.take'); t.hand.press({ tileX: 25, tileY: 25 }); expect(t.session.news?.title).toBe('This land has no name yet'); expect(t.hand.taking).toBe(true); t.hand.press({ tileX: 5, tileY: 5 }); expect(t.hand.taking).toBe(false);
    expect([t.there(5, 5), t.there(9, 9)]).toEqual([['the yard'], []]); t.press('private.take'); t.hand.press({ tileX: 9, tileY: 9 }); expect(t.there(9, 9)).toEqual(['the yard']);
  });
  it('paints any shape on both levels at one spot, and says what lies where', () => {
    const t = table({ decks: [DECK] }), held = (up: boolean) => landOf(t.live, t.areas()[0]!, up).reduce((sum, [, ...spans]) => sum + spans.reduce((part, at, index) => part + (index % 2 === 0 ? 1 - at : at), 0), 0); t.hand.create();
    // A ring with a hole, a piece apart from it, and a way one tile wide.
    t.hand.shape = 'box'; t.stroke([3, 4], [9, 9]); t.hand.shape = 'rub'; t.stroke([5, 6], [7, 6]); t.hand.shape = 'line'; t.stroke([12, 4], [12, 9]); expect([t.there(4, 6), t.there(6, 6), t.there(12, 7), t.there(11, 7)].map(names => names.length)).toEqual([1, 0, 1, 0]); expect(held(false)).toBe(42 - 3 + 6);
    t.press('private.deck'); expect(t.hand.raised).toBe(true); t.hand.shape = 'fill'; t.stroke([5, 6]); expect(held(true)).toBe(8); expect([t.there(4, 7, true), t.there(5, 8, true), t.there(4, 6, true)].map(names => names.length)).toEqual([0, 1, 1]); expect(held(false), 'the ground keeps its own').toBe(45);
    expect(t.hand.words({ tileX: 4, tileY: 6 })).toEqual(['the yard: call the guard', 'the yard: call the guard, up on the deck']); t.hand.shape = 'rub'; t.stroke([5, 6]); expect([held(true), held(false)]).toEqual([7, 45]);
    t.press('private.ground'); t.hand.shape = 'line'; t.stroke([5, 6], [7, 6]); t.hand.shape = 'fill'; expect(t.areas()).toHaveLength(1);
  });
  it('fills only up to its own edge, so a line around a yard is enough', () => {
    const t = table(); t.hand.create(); t.hand.shape = 'line'; t.stroke([10, 10], [14, 10]); t.stroke([14, 10], [14, 14]); t.stroke([14, 14], [10, 14]); t.stroke([10, 14], [10, 10]); expect(t.there(12, 12)).toEqual([]); t.hand.shape = 'fill'; t.stroke([12, 12]); expect([t.there(12, 12).length, t.there(16, 12).length]).toEqual([1, 0]);
  });
  it('stays at the height of the deck on which a stroke began', () => {
    const t = table({ decks: [{ ...DECK, height: 3, rows: ['....'], ends: [] }] }); t.hand.create(); t.hand.up = true; t.hand.press({ tileX: 4, tileY: 6 }); expect(t.hand.plane).toBe(3); t.hand.drag({ tileX: 9, tileY: 6 }); expect(t.hand.plane).toBe(3); t.hand.release(); expect(t.hand.plane).toBeUndefined(); t.hand.up = false; expect(t.hand.raised).toBe(false);
  });
  it('says whether everybody can get out, on the ground and up on a deck', () => {
    const look = (decks: readonly MapDeck[], up: boolean, from: readonly [number, number], to: readonly [number, number]) => { const t = table({ decks }); t.hand.create(); t.hand.up = up; t.hand.shape = 'box'; t.stroke(from, to); t.press('private.way'); return t; };
    expect(look([], false, [4, 4], [9, 9]).session.news).toMatchObject({ state: 'ready', title: 'Everybody can get out' }); expect(look([], true, [4, 4], [9, 9]).session.news).toMatchObject({ state: 'needs', title: 'There is no deck under the yard' });
    const wall = (ends: MapDeck['ends']) => look([{ id: 'walk', tileX: 4, tileY: 4, height: 4, rows: ['.....', '#####'], ends }], true, [4, 4], [9, 5]);
    expect(wall([{ tileX: 8, tileY: 4, side: 'e', way: 'stairs' }]).session.news).toMatchObject({ state: 'ready', words: expect.stringContaining('7 tiles lie beside the deck') as string });
    const caught = wall([]); expect(caught.session.news).toMatchObject({ state: 'refused', title: 'Nobody gets out of 5 tiles' }); expect(caught.hand.caught).toHaveLength(5); expect(caught.goTo).toHaveBeenCalledWith(caught.hand.caught[0]);
  });
  it('looks at the line as the game draws it: a stranger sees it outside the hours, whoever is let in never, an attack in red', () => {
    const t = table(); t.hand.create(); t.hand.shape = 'box'; t.stroke([10, 10], [12, 12]); t.hand.host().change('open hours', { ...t.hand.row()!, open: [{ from: 7, to: 21 }] }); const area = () => t.areas()[0]!, lines = (eyes: 'stranger' | 'member' | 'new', hour: number) => landLook(t.roomEditor.registry()!, t.live, area(), false, hour, privateWelcome(eyes, area().id)).length;
    expect([lines('stranger', 12), lines('member', 23)]).toEqual([0, 0]); expect(lines('stranger', 23)).toBe(4);
    const eyes = (who: 'stranger' | 'member' | 'new' | 'kept', hour: number, row = area()) => { t.hand.panel.eyes = who; t.hand.panel.hour = hour; return t.hand.panel.seen(row); }; expect(eyes('stranger', 23).line).toBe('yellow'); expect(eyes('stranger', 23).words).toContain('until somebody sees you'); expect(eyes('stranger', 12).line).toBeNull(); expect(eyes('stranger', 23, { ...area(), answer: 'strike' }).line).toBe('red');
  });
  it('turns a rule over a painted region into tiles of its own at the first stroke, and loses none', () => {
    const t = table({ regions: [...REGIONS, { id: 'old', name: 'Old Wall', kind: 'private', color: '#7fb2e5', rows: rows(20, 4, 22, 6) }] }), id = 'private_area:old_wall' as const; t.content.change('old', [{ id, kind: 'private_area', schemaVersion: 1, name: 'the old wall', places: [{ region: 'old' }], open: [], belongs: [], minds: 'guards', answer: 'guard', allow: [], block: [], out: { tileX: 25, tileY: 5 } }]);
    expect(t.show().has(`private.area.${id}`)).toBe(true); t.hand.choose(id); t.stroke([23, 5]); expect(t.areas()[0]!.places).toEqual([{ land: mapRegionRows(SIZE, SIZE, (x, y) => x >= 20 && x <= 22 && y >= 4 && y <= 6 || x === 23 && y === 5) }]); expect(t.there(21, 5)).toEqual(['the old wall']);
  });
  it('takes the rule away with its last tile, and changes nothing without the right to', () => {
    const t = table(); t.hand.create(); t.stroke([10, 10]); t.hand.shape = 'rub'; t.stroke([10, 10]); expect(t.areas()).toEqual([]); expect(t.hand.row()).not.toBeNull();
    const look = table({ access: 'read_only' }); expect(look.show().get('private.new')!.disabled).toBe(true); look.hand.create(); look.stroke([10, 10]); expect(look.areas()).toEqual([]);
  });
  it('goes one step back at a time with Escape', () => { const t = table(); t.hand.create(); t.hand.pointing = true; expect(t.hand.back()).toBe(true); expect(t.hand.chosen).not.toBeNull(); expect(t.hand.back()).toBe(true); expect(t.hand.chosen).toBeNull(); expect(t.hand.back()).toBe(false); });
  it('says in the list of changes what is different', () => {
    const t = table(); t.hand.create(); t.stroke([10, 10]); const [change] = t.content.changes, before = t.areas()[0]!; expect(changeWords(change!)).toBe('New'); expect(changeWords({ ...change!, kind: 'update', before, changedPaths: ['$.answer', '$.places[0].land', '$.open'] } as never)).toBe('What they do. Where it lies. Hours');
  });
  it('keeps every button on the screen, from a small one to a large one', () => {
    for (const height of [360, 450, 610]) { const t = table({ height }); expect(t.show().get('map.private')!.rect.height).toBeLessThanOrEqual(height - 76); t.hand.create(); t.stroke([10, 10]); t.hand.panel.looking = true; t.hand.panel.hour = 23;
      const { rect } = t.show().get('private.panel')!; expect(rect.y + rect.height, `${height}`).toBeLessThanOrEqual(height - 50 - 26); }
  });
});
