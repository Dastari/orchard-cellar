import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDocumentV3, type MapPoint, type WildRow } from '@orchard/sim';
import { bridgePieces } from '@orchard/sim/bridge-set';
import { ui, uiFixed, UiRoot, type UiElement } from '@orchard/ui/studio';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import { BridgeHand, bridgeShelf } from './bridges.js';
import { MapScreen } from './map-screen.js';
import { MapPaintSession } from './session.js';

const at = (tileX: number, tileY: number): MapPoint => ({ tileX, tileY });
/** Every piece of the set by a number, as the list of all pictures gives them. */
const names = new Set(['stone', 'oak'].flatMap(kind => [false, true].flatMap(along => Array.from({ length: 12 }, (_, span) => bridgePieces({ kind: kind as 'stone', place: 'village', deck: kind === 'oak' ? 'oak' : 'brick', along, tileX: 0, tileY: 0, span: span + 1, width: 2 })).flat().map(({ asset }) => asset))));
const pictures = { revision: 'f'.repeat(20), assetsById: Object.fromEntries([...names].map((name, index) => [String(index + 1), name])) };
/** The tool beside a river of six tiles from north to south. */
async function table(rows: readonly WildRow[] = []) {
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'river', title: 'River', width: 32, height: 32 })), cells: Record<string, MapDocumentV3['cells'][string]> = { ...empty.cells };
  for (let y = 0; y < 32; y += 1) for (let x = 12; x < 18; x += 1) cells[`${x},${y}`] = { surface: 'water', biome: 'freshwater' };
  let mine = normalizeMapDocumentV3({ ...empty, cells }); const live = mine, before: MapDocumentV3[] = [], after: MapDocumentV3[] = [];
  const model = { document: () => mine, publishedDocument: () => live, dirty: () => mine !== live, terrainIdentity: () => mine, acceptDocument: (next: MapDocumentV3) => { before.push(mine); mine = next; }, undo: () => { after.push(mine); mine = before.pop() ?? mine; }, redo: () => { before.push(mine); mine = after.pop() ?? mine; } };
  const session = new MapPaintSession(model as unknown as MapEditorModel, { liveMarkers: () => [] } as unknown as MapEditorController, { cancelTerrainStroke: () => undefined, grownPlants: () => [] } as unknown as MapEditorRenderer, () => undefined);
  session.known = rows; const hand = new BridgeHand(session, () => undefined, () => Promise.resolve(pictures)); await hand.open();
  const draw = (from: MapPoint, to: MapPoint) => { hand.press(from); session.hover = to; hand.release(); };
  return { session, hand, draw, live, map: () => mine };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('the bridge tool', () => {
  it('shows a bridge while the pointer moves, lays it in one step, and gives it back with undo', async () => {
    const t = await table(); t.session.hover = at(4, 4); expect(t.hand.meant()).toBeNull(); t.session.hover = at(14, 8); expect(t.hand.meant()).toMatchObject({ ok: true });
    t.hand.press(at(11, 8)); t.session.hover = at(18, 8); const ghost = t.hand.ghost(); expect(ghost?.objects.length).toBeGreaterThan(20); expect(t.hand.ghost()).toBe(ghost); expect(t.map()).toBe(t.live); expect(t.hand.busy).toBe(true);
    t.hand.release(); expect(t.hand.busy).toBe(false); expect(t.map().objects).toHaveLength(ghost!.objects.length); expect(t.map().decks).toMatchObject([{ tileX: 12, rows: ['######', '......', '......', '######'] }]); expect(t.map().decks![0]!.id).toBe(/^bridge-[0-9a-z]+/u.exec(t.map().objects[0]!.id)![0]); expect(t.map().objects.every(({ id }) => /^bridge-[0-9a-z]+-\d{3}$/u.test(id) && !id.startsWith('bridge-hand'))).toBe(true);
    expect(t.session.changes).toMatchObject([{ name: 'stone bridge', tiles: 16, at: { tileX: 15, tileY: 8 } }]); expect(t.session.news).toMatchObject({ state: 'ready', title: 'A bridge over 6 tiles of water' });
    t.session.undo(); expect(t.map()).toBe(t.live); t.session.redo(); expect(t.map().objects.length).toBeGreaterThan(20);
  });
  it('takes the width, the kind and the lanterns that were chosen', async () => {
    const t = await table(); t.hand.kind = 'oak'; t.hand.lanterns = false; t.hand.change(1); t.hand.change(1); t.hand.change(1); expect(t.hand.width).toBe(3); t.draw(at(11, 8), at(18, 8));
    const assets = t.map().prefabs.map(({ placements }) => placements[0]!.assetName); expect(assets.some(name => name.includes('stone') || name.includes('lantern'))).toBe(false); expect(t.session.changes[0]).toMatchObject({ name: 'oak bridge', tiles: 24 });
    t.hand.change(-3); expect(t.hand.width).toBeNull(); for (let i = 0; i < 9; i += 1) t.hand.change(1); expect(t.hand.width).toBe(6);
  });
  it('says why there is none, and leaves the map alone', async () => {
    const t = await table([{ id: 'chest-1', kind: 'chest', tileX: 18, tileY: 8, tree: false }]);
    t.draw(at(2, 2), at(6, 2)); expect(t.session.news).toMatchObject({ state: 'refused', words: 'There is no water between these two places.' });
    t.draw(at(11, 8), at(18, 8)); expect(t.session.news).toMatchObject({ state: 'refused', words: 'A chest stands in the way.' }); expect(t.map()).toBe(t.live); expect(t.session.changes).toEqual([]);
  });
  it('takes a whole bridge away with one press', async () => {
    const t = await table(); t.draw(at(11, 8), at(18, 8)); t.hand.erase = true; t.session.hover = at(14, 8); expect(t.hand.doomed()).toHaveLength(t.map().objects.length); expect(t.hand.ghost()).toBeNull();
    t.hand.press(at(14, 8)); expect(t.map().objects).toEqual([]); expect(t.map().cells['14,8']).toMatchObject({ surface: 'water', biome: 'freshwater' }); t.hand.press(at(14, 8)); expect(t.session.news?.state).toBe('needs'); expect(t.session.changes).toHaveLength(2);
  });
  it('has all its buttons on a narrow shelf and on a wide one', async () => {
    const { hand } = await table();
    for (const width of [560, 640, 960, 1706]) {
      const root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(width, 120); const app = { refresh: () => undefined, pictures: { frame: () => undefined } } as unknown as MapScreen['app'], size = (value: string): UiElement => ui.flex({ width: uiFixed(66), shrink: 0 }, [ui.text(value)]);
      root.mount(ui.flex({ direction: 'row', width: 'grow', height: 'grow', gap: 2 }, bridgeShelf({ app }, hand, size, width))); root.arrange();
      const found = new Map(root.entries().map(({ element }) => [element.id, element])); for (const id of ['map.bridge.kind.stone', 'map.bridge.kind.oak', 'map.bridge.place.village', 'map.bridge.lanterns', 'map.bridge.away']) { const rect = found.get(id)?.rect; expect(rect, id).toBeDefined(); expect(rect!.x + rect!.width, `${id} at ${width}`).toBeLessThanOrEqual(width); }
    }
  });
  it('is a job of the map: chosen on the left, drawn with the pointer, dropped with Escape', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }); vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined }); vi.useFakeTimers();
    try {
      const t = await table(); let camera = { x: 0, y: 0, zoom: 1 }, viewport = { x: 0, y: 0, width: 1, height: 1 };
      const controller = { liveMarkers: () => [], snapshot: () => ({ camera, viewport }), setViewport: (next: typeof viewport) => { viewport = next; }, restoreSession: (next: { camera: typeof camera }) => { camera = next.camera; }, tileAtPoint: ({ x, y }: { x: number; y: number }) => at(Math.floor(x / 16), Math.floor(y / 16)) };
      Object.assign(t.session.controller, controller); Object.assign(t.session.renderer, { inspectionTerrain: () => undefined }); Object.assign(t.session.model, { reconcileLiveHead: () => undefined, baseRevision: () => 1, conflictRevision: () => null });
      const app = { root: new UiRoot({ scale: 1, label: 'Test' }), refresh: () => undefined, pictures: { frame: () => undefined, terrain: () => undefined, prefab: () => undefined }, controller: { liveAdapter: () => null }, registry: null, art: null, game: null };
      const screen = new MapScreen(app as never, t.session, null as never), draw = (height = 520) => { const root = app.root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(1000, height); root.mount(screen.page()); root.arrange(); return new Map(root.entries().map(({ element }) => [element.id, element])); };
      Object.defineProperty(screen.bridges, 'pictures', { value: () => Promise.resolve(pictures) }); screen.job('bridges'); await Promise.resolve(); await Promise.resolve(); expect(screen.bridges.ready).toBe(true);
      const all = draw(), stage = all.get('map.stage')!, hand = (type: 'down' | 'move' | 'up', tileX: number) => stage.hooks.onPointer!({ type, point: { x: tileX * 16 + 8, y: 8 * 16 + 8 }, button: 0, pointerId: 1, pointerType: 'mouse', capture: () => undefined, release: () => undefined } as never, stage);
      expect(all.has('map.bridge.kind.oak')).toBe(true);
      for (const height of [340, 520]) { const seen = draw(height), last = seen.get('map.job.compare')!.rect; expect(last.y + last.height, `the jobs at ${height}`).toBeLessThanOrEqual(height); }
      hand('down', 11); hand('move', 18); expect(screen.busy).toBe(true); expect(screen.key({ key: 'Escape' } as KeyboardEvent)).toBe(true); hand('up', 18); expect(t.map()).toBe(t.live); expect(t.session.job).toBe('bridges');
      hand('down', 11); hand('move', 18); hand('up', 18); expect(t.session.changes).toMatchObject([{ name: 'stone bridge' }]); expect(screen.busy).toBe(false); t.session.undo(); expect(t.map()).toBe(t.live);
    } finally { vi.useRealTimers(); }
  });
});
