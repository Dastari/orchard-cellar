import { createEmptyMapDocument, mapPrivateRegionAt, mapRegionAt, mapRegionRows, mapRegionTileCount, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDeck, type MapDocumentV3, type MapRegion } from '@orchard/sim';
import { UiRoot, type UiElement } from '@orchard/ui/studio';
import { describe, expect, it, vi } from 'vitest';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import type { MapScreen } from './map-screen.js';
import { regionsPanel, regionShelf } from './regions-panel.js';
import { RegionHand } from './regions.js';
import { MapPaintSession } from './session.js';

const SIZE = 32, rows = (x0: number, y0: number, x1: number, y1: number) => mapRegionRows(SIZE, SIZE, (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
const REGIONS: readonly MapRegion[] = [{ id: 'isle', name: '', kind: 'island', rows: [] }, { id: 'east', name: 'East', kind: 'region', parentId: 'isle', color: '#f2c14e', rows: rows(16, 2, 29, 20) }, { id: 'west', name: 'West', kind: 'region', parentId: 'isle', color: '#5fc3d9', rows: rows(2, 2, 15, 20) }];

/** The tool with its panel, on a small island without a world. */
function table(regions: readonly MapRegion[] = REGIONS, width = 960, height = 540, decks: readonly MapDeck[] = []) {
  let mine: MapDocumentV3 = normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'names', title: 'Names', width: SIZE, height: SIZE })), ...(regions.length > 0 ? { regions } : {}), ...(decks.length > 0 ? { decks, baseBiome: 'plains', baseElevation: 1 } : {}) }); const live = mine, before: MapDocumentV3[] = [], after: MapDocumentV3[] = [];
  const model = { document: () => mine, publishedDocument: () => live, baseRevision: () => live.revision, dirty: () => mine !== live, publishing: () => false, terrainIdentity: () => mine, conflictRevision: () => null, acceptDocument: (next: MapDocumentV3) => { before.push(mine); after.length = 0; mine = next; },
    undo: () => { after.push(mine); mine = before.pop() ?? mine; }, redo: () => { before.push(mine); mine = after.pop() ?? mine; } };
  const session = new MapPaintSession(model as unknown as MapEditorModel, { liveMarkers: () => [] } as unknown as MapEditorController, { cancelTerrainStroke: () => undefined } as unknown as MapEditorRenderer, () => undefined);
  session.chooseJob('regions'); session.size = 1; const hand = new RegionHand(session, () => undefined), root = new UiRoot({ scale: 1, label: 'Test' }), goTo = vi.fn(); root.resize(width, height);
  const screen = { regions: hand, session, app: { root, refresh: () => undefined }, goTo, job: vi.fn() } as unknown as MapScreen; let shown: UiElement | null = null;
  const show = () => { if (shown) { root.unmount(shown); shown.dispose(); } shown = regionsPanel(screen); root.mount(shown); root.arrange(); return new Map(root.entries().map(({ element }) => [element.id, element])); };
  const press = (id: string) => { const element = show().get(id); expect(element, id).toBeDefined(); expect(element!.disabled, id).toBe(false); element!.hooks.onKey!({ type: 'down', key: 'Enter' } as never, element!); };
  const stroke = (...points: readonly (readonly [number, number])[]) => { const [first, ...rest] = points.map(([tileX, tileY]) => ({ tileX, tileY })); hand.press(first!); for (const point of rest) hand.drag(point); hand.release(); };
  return { session, hand, screen, show, press, stroke, goTo, root, at: (x: number, y: number) => mapRegionAt(mine.regions ?? [], x, y)?.id ?? null };
}
const name = ({ hand }: ReturnType<typeof table>, text: string) => { hand.naming!.editor.setValue(text); return hand.finishNaming(); };

describe('the regions tool', () => {
  it('says whether everybody gets out of a private area, on the ground and up on a deck', () => {
    const it = table([...REGIONS, { id: 'yard', name: 'The Yard', kind: 'private', color: '#7fb2e5', rows: rows(4, 4, 9, 9) }]); it.hand.choose('yard'); it.press('map.region.way');
    expect(it.session.news).toMatchObject({ state: expect.stringMatching(/ready|refused/u) as string, title: expect.stringContaining('gets out of') as string }); it.hand.lift(true);
    // Up there is nothing yet to stand on.
    it.press('map.region.way'); expect(it.session.news).toMatchObject({ state: 'needs', title: 'There is no deck under The Yard' });
    const up = (ends: MapDeck['ends']) => { const t = table([...REGIONS, { id: 'wall', name: 'The Wall', kind: 'private', deck: true, color: '#7fb2e5', rows: rows(4, 4, 9, 5) }], 960, 540, [{ id: 'walk', tileX: 4, tileY: 4, height: 4, rows: ['.....', '#####'], ends }]); t.hand.choose('wall'); t.press('map.region.way'); return t.session.news; };
    expect(up([{ tileX: 8, tileY: 4, side: 'e', way: 'stairs' }])).toMatchObject({ state: 'ready', title: 'Everybody gets out of The Wall', words: expect.stringContaining('7 tiles lie beside the deck') as string });
    expect(up([])).toMatchObject({ state: 'refused', title: 'Nobody gets out of 5 tiles' });
  });
  it('paints any shape on both levels at one spot, fills the floor of a deck, and says what lies where', () => {
    const both: readonly MapRegion[] = [...REGIONS, { id: 'yard', name: 'The Yard', kind: 'private', color: '#7fb2e5', rows: [] }, { id: 'walk', name: 'The Walk', kind: 'private', deck: true, color: '#c97fe5', rows: [] }];
    const t = table(both, 960, 540, [{ id: 'walk', tileX: 4, tileY: 6, height: 2, rows: ['....', '#..#', ' .. '], ends: [{ tileX: 4, tileY: 6, side: 'w', way: 'stairs' }] }]), held = (deck: boolean) => mapRegionTileCount(t.session.document.regions!.find(({ id }) => id === (deck ? 'walk' : 'yard'))!);
    const there = (x: number, y: number, deck: boolean) => mapPrivateRegionAt(t.session.document.regions!, x, y, deck)?.id ?? null;
    // A ring with a hole, a piece apart from it, and a way one tile wide.
    t.hand.choose('yard'); t.hand.shape = 'box'; t.stroke([3, 4], [9, 9]); t.hand.shape = 'rub'; t.stroke([5, 6], [7, 6]); t.hand.shape = 'line'; t.stroke([12, 4], [12, 9]);
    expect([there(4, 6, false), there(6, 6, false), there(12, 7, false), there(11, 7, false), held(false)]).toEqual(['yard', null, 'yard', null, 42 - 3 + 6]);
    t.hand.choose('walk'); expect(t.hand.raised).toBe(true); t.hand.shape = 'fill'; t.stroke([5, 6]); expect(held(true)).toBe(8); expect([there(4, 7, true), there(5, 8, true), there(4, 6, true)]).toEqual([null, 'walk', 'walk']);
    expect(held(false), 'the ground keeps its own').toBe(45); expect(t.hand.words({ tileX: 4, tileY: 6 })).toEqual(['The Yard: private', 'The Walk: private, up on the deck', 'West']);
    t.hand.shape = 'rub'; t.stroke([5, 6]); expect([there(5, 6, true), held(true), held(false)]).toEqual([null, 7, 45]);
  });
  it('stays at the height of the deck on which a stroke began', () => {
    const t = table([...REGIONS, { id: 'walk', name: 'The Walk', kind: 'private', deck: true, color: '#c97fe5', rows: [] }], 960, 540, [{ id: 'walk', tileX: 4, tileY: 6, height: 3, rows: ['....'], ends: [] }]); t.hand.choose('walk');
    t.hand.press({ tileX: 4, tileY: 6 }); expect(t.hand.plane).toBe(3); t.hand.drag({ tileX: 9, tileY: 6 }); expect(t.hand.plane).toBe(3); t.hand.release(); expect(t.hand.plane).toBeUndefined(); t.hand.choose('west'); expect(t.hand.raised).toBe(false);
  });
  it('paints the chosen region in one step that can be undone, and asks for one first', () => {
    const t = table(); t.stroke([4, 4], [8, 4]); expect(t.session.changes).toEqual([]); expect(t.session.news?.title).toBe('Choose a region first');
    t.hand.choose('east'); t.stroke([14, 4], [10, 4], [10, 7]); expect([t.at(12, 4), t.at(10, 7), t.at(9, 4)]).toEqual(['east', 'east', 'west']); expect(t.session.changes.map(change => change.name)).toEqual(['East']);
    t.session.undo(); expect(t.at(12, 4)).toBe('west'); t.session.redo(); expect(t.at(12, 4)).toBe('east');
  });
  it('makes a region, names it, merges it and takes it away after a second yes', () => {
    const t = table(); t.hand.choose('isle'); t.press('map.region.new'); expect(name(t, 'east')).toBe(false); expect(t.hand.naming!.fault).not.toBeNull(); expect(name(t, 'South Down')).toBe(true); expect(t.hand.region).toMatchObject({ id: 'south-down', parentId: 'isle' });
    t.hand.shape = 'box'; t.stroke([4, 22], [9, 26]); expect(t.at(9, 26)).toBe('south-down'); t.hand.startNaming(null); expect(name(t, 'South Hill')).toBe(true); expect(t.at(4, 22)).toBe('south-down'); expect(t.hand.region!.name).toBe('South Hill');
    t.hand.choose('west'); t.press('map.region.merge'); expect(regionShelf(t.screen)).toEqual([]); t.hand.choose('south-down'); expect(t.at(4, 22)).toBe('west');
    t.press('map.region.away'); expect(t.at(4, 22)).toBe('west'); t.press('map.region.away'); expect(t.at(4, 22)).toBeNull(); expect(t.hand.region).toBeUndefined(); t.session.undo(); expect(t.at(4, 22)).toBe('west');
  });
  it('paints a private area over a region, lifts it onto a deck and puts it down again', () => {
    const t = table(), there = (deck = false) => mapPrivateRegionAt(t.session.document.regions ?? [], 5, 5, deck)?.id ?? null; t.press('map.region.new'); t.press('map.region.kind.private'); expect(name(t, 'Castle Wall')).toBe(true);
    t.hand.shape = 'box'; t.stroke([4, 4], [6, 6]); expect([there(), t.at(5, 5)]).toEqual(['castle-wall', 'west']); t.press('map.region.deck'); expect([there(), there(true)]).toEqual([null, 'castle-wall']);
    t.stroke([5, 5], [7, 7]); expect(mapPrivateRegionAt(t.session.document.regions!, 7, 7, true)?.id).toBe('castle-wall'); t.press('map.region.ground'); expect([there(), there(true)]).toEqual(['castle-wall', null]);
    t.hand.choose('castle-wall'); t.hand.shape = 'rub'; t.hand.choose('castle-wall'); t.stroke([4, 4], [6, 6]); expect([there(), t.at(5, 5)]).toEqual([null, 'west']);
  });
  it('starts on a map that has no names yet', () => { const t = table([]); expect(t.show().has('map.region.new')).toBe(true); t.press('map.region.new'); expect(name(t, 'First Shore')).toBe(true); t.stroke([1, 1], [3, 1]); expect(t.at(2, 1)).toBe('first-shore'); });
  it('keeps every button on the screen, from a small one to a large one', () => {
    for (const [width, height] of [[640, 360], [800, 450], [1706, 610]] as const) { const t = table(REGIONS, width, height); t.hand.choose('east');
      for (const ask of [() => undefined, () => t.hand.startNaming('place'), () => { t.hand.rest(); t.hand.merging = true; }]) { ask(); const frame = t.show().get('map.regions')!.rect; expect(frame.y + frame.height, `${height}`).toBeLessThanOrEqual(height - 50 - 26); } }
  });
});
