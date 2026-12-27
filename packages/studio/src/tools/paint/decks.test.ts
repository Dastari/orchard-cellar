import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDocumentV3, type MapPoint } from '@orchard/sim';
import { BRIDGE_DECKS } from '@orchard/sim/bridge-set';
import { ui, uiFixed, UiRoot, type UiElement } from '@orchard/ui/studio';
import { describe, expect, it } from 'vitest';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import type { MapEditorModel } from '../map/model.js';
import { DECK_HANDS, DeckHand, deckShelf } from './decks.js';
import type { MapScreen } from './map-screen.js';
import { MapPaintSession } from './session.js';

const at = (tileX: number, tileY: number): MapPoint => ({ tileX, tileY });
const pictures = { revision: 'f'.repeat(20), assetsById: Object.fromEntries(BRIDGE_DECKS.map((name, index) => [String(index + 1), `prop_bridge_deck_${name}`])) };
/** The tool beside a valley of six tiles between two hills of height 2. */
async function table() {
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'valley', title: 'Valley', width: 32, height: 32 })), cells: Record<string, MapDocumentV3['cells'][string]> = { ...empty.cells }, height = (x: number) => x < 12 || x >= 18 ? 2 : 0;
  for (let y = 0; y < 32; y += 1) for (let x = 0; x < 32; x += 1) if (height(x) > 0) cells[`${x},${y}`] = { elevation: height(x) };
  let mine = normalizeMapDocumentV3({ ...empty, cells }); const live = mine, before: MapDocumentV3[] = [];
  const model = { document: () => mine, publishedDocument: () => live, dirty: () => mine !== live, terrainIdentity: () => mine, acceptDocument: (next: MapDocumentV3) => { before.push(mine); mine = next; }, undo: () => { mine = before.pop() ?? mine; } };
  const session = new MapPaintSession(model as unknown as MapEditorModel, { liveMarkers: () => [] } as unknown as MapEditorController, { cancelTerrainStroke: () => undefined, grownPlants: () => [], inspectionTerrain: () => undefined } as unknown as MapEditorRenderer, () => undefined);
  Object.defineProperty(session, 'elevationAt', { value: ({ tileX }: MapPoint) => height(tileX) });
  const hand = new DeckHand(session, () => undefined, () => Promise.resolve(pictures)); await hand.open();
  const draw = (from: MapPoint, to: MapPoint = from) => { hand.press(from); session.hover = to; hand.release(); };
  return { session, hand, draw, live, map: () => mine };
}

describe('the deck tool', () => {
  it('shows the deck while the pointer moves, lays it at the height of the hill it began on, and gives it back with undo', async () => {
    const t = await table(); t.hand.press(at(10, 8)); t.session.hover = at(19, 10); const ghost = t.hand.ghost();
    expect(ghost?.decks).toMatchObject([{ tileX: 12, tileY: 8, height: 2, rows: ['......', '......', '......'] }]); expect(t.hand.ghost()).toBe(ghost); expect(t.map()).toBe(t.live); expect(t.hand.busy).toBe(true);
    t.hand.release(); expect(t.map().decks).toEqual(ghost!.decks); expect(t.map().objects).toHaveLength(18); expect(t.session.changes).toMatchObject([{ name: 'deck', tiles: 18 }]); expect(t.session.news).toMatchObject({ state: 'ready', title: '18 tiles at height 2' });
    t.session.undo(); expect(t.map()).toBe(t.live);
  });
  it('keeps the selected plane for drawing, ways and removal, including a drag across another deck', async () => {
    const t = await table();
    t.hand.height = 2; t.draw(at(12, 8), at(14, 9));
    const before = t.map();
    t.hand.height = 3;
    for (const mode of ['floor', 'wall', 'way', 'gone'] as const) {
      t.hand.mode = mode;
      expect(t.hand.plane(height => at(12, height ?? 0))).toEqual(at(12, 3));
      t.draw(at(12, 8), at(11, 8));
      expect(t.map()).toBe(before);
      expect(t.session.news?.words).toContain('another height');
    }
    t.hand.height = 2; t.draw(at(12, 8));
    expect(t.map().objects.length).toBe(before.objects.length - 1);
    t.session.undo(); expect(t.map()).toBe(before);
  });

  it('sets walls, opens a way up, and takes a part away', async () => {
    const t = await table(); t.draw(at(11, 8), at(18, 9)); t.hand.mode = 'wall'; t.draw(at(12, 10), at(17, 10)); expect(t.map().decks![0]!.rows).toEqual(['......', '......', '######']);
    t.hand.mode = 'way'; t.draw(at(14, 8), at(14, 7)); expect(t.session.news?.title).toBe('Stairs lead up here'); t.draw(at(14, 8), at(14, 7)); expect(t.session.news?.title).toBe('A ladder leads up here'); t.draw(at(14, 8), at(14, 7)); expect(t.session.news?.title).toBe('This edge is closed');
    t.hand.mode = 'gone'; t.draw(at(14, 0), at(14, 31)); expect(t.map().decks).toHaveLength(2); t.draw(at(2, 2)); expect(t.session.news).toMatchObject({ state: 'refused', title: 'Nothing to take away' });
  });
  it('means the tile up on the deck where a deck is under the pointer, and says how high it is', async () => {
    const t = await table(); t.draw(at(11, 8), at(18, 9));
    // The pointer is over the ground of row 6, which the floor of row 8 covers.
    const pointer = (plane?: number) => at(14, 6 + (plane ?? 0)); expect(t.hand.plane(pointer)).toEqual(at(14, 8)); expect(t.hand.plane((plane?: number) => at(4, 6 + (plane ?? 0)))).toEqual(at(4, 6)); expect(t.hand.words(at(14, 8))).toEqual(['Deck at height 2']);
  });
  it('says why nothing fits, and the check finds a deck without a way onto it', async () => {
    const t = await table(); t.draw(at(2, 2), at(4, 4)); expect(t.session.news).toMatchObject({ state: 'refused', title: 'No deck fits here' }); expect(t.map()).toBe(t.live);
    t.hand.height = 3; t.draw(at(14, 20), at(15, 21)); expect(t.map().decks).toMatchObject([{ height: 3, ends: [] }]); expect(t.session.wrong(t.live).map(({ kind }) => kind)).toEqual(['deck']);
    t.hand.mode = 'bridge'; t.draw(at(3, 3)); expect(t.session.news).toMatchObject({ state: 'needs', title: 'There is no old bridge here' });
  });
  it('has all its hands on a narrow shelf and on a wide one', async () => {
    const { hand } = await table();
    for (const width of [560, 640, 960, 1706]) {
      const root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(width, 120); const app = { refresh: () => undefined, pictures: { frame: () => undefined } } as unknown as MapScreen['app'], size = (value: string): UiElement => ui.flex({ width: uiFixed(66), shrink: 0 }, [ui.text(value)]);
      root.mount(ui.flex({ direction: 'row', width: 'grow', height: 'grow', gap: 2 }, deckShelf({ app }, hand, size, width))); root.arrange();
      const found = new Map(root.entries().map(({ element }) => [element.id, element])); for (const id of [...DECK_HANDS.map(({ id: name }) => `map.deck.hand.${name}`), 'map.deck.carries', 'map.deck.look.brick']) { const rect = found.get(id)?.rect; expect(rect, id).toBeDefined(); expect(rect!.x + rect!.width, `${id} at ${width}`).toBeLessThanOrEqual(width); }
    }
  });
});
