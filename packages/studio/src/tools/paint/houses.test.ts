import { applyMapDocumentDelta, createEmptyMapDocument, createMapDocumentDelta, mapDocumentSemanticHash, migrateMapDocumentV2, normalizeMapDocumentV3, parseMapDocumentV3, type MapDocumentV3, type MapPoint, type WildRow } from '@orchard/sim';
import type { HousePointer } from '@orchard/sim/house-brush';
import { HOUSE_PLANS } from '@orchard/sim/house-plans';
import { HOUSE_LOOKS, HOUSE_PART_NAMES, housePartSheet, houseSheet } from '@orchard/sim/house-set';
import { mapHouses } from '@orchard/sim/map-houses';
import { ui, uiFixed, UiRoot, type UiElement } from '@orchard/ui/studio';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import { HouseHand, housePanel, houseShelf } from './houses.js';
import { MapScreen } from './map-screen.js';
import { MapPaintSession } from './session.js';

const at = (tileX: number, tileY: number): HousePointer => ({ tileX, tileY, x: tileX * 16 + 8, y: tileY * 16 + 8 });
/** A point on the front wall of a house: `up` pixels above the bottom of the tile. */
const over = (tileX: number, tileY: number, up: number, right = 0): HousePointer => {
  const x = tileX * 16 + 8 + right, y = (tileY + 1) * 16 - up;
  return { tileX: Math.floor(x / 16), tileY: Math.floor(y / 16), x, y };
};

const assetNames = [
  ...HOUSE_LOOKS.map(look => houseSheet(look, 'wall')),
  ...HOUSE_PART_NAMES.map(name => housePartSheet(name, 'old', 'normal')),
];
const pictures = { revision: 'e'.repeat(20), assetsById: Object.fromEntries(assetNames.map((name, index) => [String(index + 1), name])) };

async function table(options: { readonly rows?: readonly WildRow[]; readonly elevationAt?: (tile: MapPoint) => number; readonly water?: readonly MapPoint[] } = {}) {
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'houses-studio', title: 'Houses', width: 40, height: 40 }));
  const cells: Record<string, MapDocumentV3['cells'][string]> = { ...empty.cells };
  for (const { tileX, tileY } of options.water ?? []) cells[`${tileX},${tileY}`] = { surface: 'water', biome: 'freshwater' };
  let mine = normalizeMapDocumentV3({ ...empty, cells });
  const live = mine, before: MapDocumentV3[] = [], after: MapDocumentV3[] = [];
  const model = {
    document: () => mine, publishedDocument: () => live, dirty: () => mine !== live, terrainIdentity: () => mine,
    acceptDocument: (next: MapDocumentV3) => { before.push(mine); mine = next; },
    undo: () => { after.push(mine); mine = before.pop() ?? mine; },
    redo: () => { before.push(mine); mine = after.pop() ?? mine; },
  };
  const session = new MapPaintSession(
    model as unknown as MapEditorModel,
    { liveMarkers: () => [] } as unknown as MapEditorController,
    { cancelTerrainStroke: () => undefined, grownPlants: () => [], inspectionTerrain: () => null } as unknown as MapEditorRenderer,
    () => undefined,
  );
  if (options.elevationAt) session.elevationAt = options.elevationAt;
  session.known = options.rows ?? [];
  const hand = new HouseHand(session, () => undefined, () => Promise.resolve(pictures));
  await hand.open();
  const draw = (points: readonly HousePointer[]) => {
    hand.press(points[0]!);
    for (const point of points.slice(1)) hand.drag(point);
    hand.release();
  };
  return { session, hand, draw, live, map: () => mine };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('the house tool', () => {
  it('paints walls and roofs from corner to corner or freely, shows a live ghost, and undoes as one step', async () => {
    const t = await table();
    t.hand.hover(at(10, 10));
    expect(t.hand.ghost()).not.toBeNull();
    t.hand.press(at(10, 10));
    t.hand.drag(at(15, 13));
    expect(t.hand.busy).toBe(true);
    const ghost = t.hand.ghost();
    expect(ghost).not.toBeNull();
    expect(mapHouses(ghost!).tiles.size).toBe(24);
    expect(t.map()).toBe(t.live);

    t.hand.release();
    expect(t.hand.busy).toBe(false);
    expect(mapHouses(t.map()).tiles.size).toBe(24);
    expect(t.map().objects.every(({ id }) => !id.startsWith('house-hand'))).toBe(true);
    expect(t.session.changes).toHaveLength(1);
    expect(t.session.changes[0]).toMatchObject({ name: 'pale house', tiles: 24 });

    t.session.undo();
    expect(t.map()).toBe(t.live);
    t.session.redo();
    expect(mapHouses(t.map()).tiles.size).toBe(24);

    // Freehand stroke connects tiles without gaps.
    t.hand.shape = 'free';
    t.hand.look = 'old';
    t.draw([at(2, 2), at(7, 2), at(7, 5)]);
    expect(mapHouses(t.map()).tiles.size).toBe(24 + 9);
    expect(t.session.changes).toHaveLength(2);
  });

  it('hangs doors, windows, gables and chimneys on walls and roofs, and refuses invalid spots in plain words', async () => {
    const t = await table();
    t.hand.edge = 'gable';
    t.draw([at(10, 10), at(15, 13)]);

    // Hang a door on the front wall.
    t.hand.selectPart('door');
    t.hand.hover(over(12, 13, 10));
    expect(t.hand.ghost()).not.toBeNull();
    t.draw([over(12, 13, 10)]);
    expect(mapHouses(t.map()).parts.size).toBe(1);

    // Hang a window on the upper floor (auto short under eaves) and a gable window and chimney.
    t.hand.selectPart('window');
    t.hand.light = 'lit';
    t.draw([over(14, 13, 44)]);
    const win = [...mapHouses(t.map()).parts.values()].find(part => part.name === 'window')!;
    expect(win).toMatchObject({ storey: 2, shine: 'on' });

    t.hand.selectPart('attic');
    t.draw([over(13, 13, 72)]);
    t.hand.selectPart('chimney');
    t.hand.partKind = '2 pots';
    t.draw([over(11, 13, 76)]);
    expect(mapHouses(t.map()).parts.size).toBe(4);

    // Plain-word refusals: chimney on ground floor wall, overlapping door, door on grass.
    t.draw([over(11, 13, 8)]);
    expect(t.session.news).toMatchObject({ state: 'refused', words: 'This belongs on a roof.' });
    t.hand.selectPart('door');
    t.draw([over(12, 13, 10)]);
    expect(t.session.news).toMatchObject({ state: 'refused', words: 'Something hangs here already.' });
    t.draw([at(30, 30)]);
    expect(t.session.news).toMatchObject({ state: 'refused', words: 'This belongs on the front wall of a house.' });

    // Erase a single hanging part without removing the wall.
    t.hand.toggleErase();
    t.hand.hover(over(12, 13, 10));
    expect(t.hand.marks().bad).toEqual([{ tileX: 12, tileY: 13 }]);
    t.draw([over(12, 13, 10)]);
    expect(mapHouses(t.map()).parts.size).toBe(3);
    expect(mapHouses(t.map()).tiles.size).toBe(24);
  });

  it('puts up either of the two ready houses whole, and erases a whole house in one step', async () => {
    for (const plan of HOUSE_PLANS) {
      const t = await table();
      t.hand.selectPlan(plan.id);
      t.hand.hover(at(18, 20));
      const ghost = t.hand.ghost();
      expect(ghost, plan.id).not.toBeNull();
      expect(t.hand.marks().good.length, plan.id).toBeGreaterThan(20);

      t.draw([at(18, 20)]);
      const houses = mapHouses(t.map());
      const expectedTiles = plan.rows.join('').replaceAll('.', '').length;
      expect(houses.tiles.size, plan.id).toBe(expectedTiles);
      expect(houses.parts.size, plan.id).toBe(plan.parts.length);
      expect(houses.left, plan.id).toEqual([]);
      expect(t.session.changes).toHaveLength(1);

      // Erase the whole house in one click.
      t.hand.toggleErase();
      const target = [...houses.tiles.values()][0]!;
      t.hand.hover(at(target.tileX, target.tileY));
      expect(t.hand.marks().bad).toHaveLength(expectedTiles);
      t.draw([at(target.tileX, target.tileY)]);
      expect(mapHouses(t.map()).tiles.size, plan.id).toBe(0);
      expect(mapHouses(t.map()).parts.size, plan.id).toBe(0);

      // Undo brings the whole house back in one step.
      t.session.undo();
      expect(mapHouses(t.map()).tiles.size, plan.id).toBe(expectedTiles);
      expect(mapHouses(t.map()).parts.size, plan.id).toBe(plan.parts.length);
    }
  });

  it('refuses water, uneven ground, and player objects in the way in plain words', async () => {
    const t = await table({
      rows: [{ id: 'chest-1', kind: 'chest', tileX: 12, tileY: 12, tree: false }],
      water: [{ tileX: 5, tileY: 5 }],
      elevationAt: ({ tileX }) => (tileX >= 25 ? 1 : 0),
    });

    // Water refused.
    t.draw([at(5, 5)]);
    expect(t.session.news).toMatchObject({ state: 'refused', words: 'There is no free, level ground here.' });

    // Chest in the way refused and map untouched.
    t.draw([at(10, 10), at(13, 13)]);
    expect(t.session.news).toMatchObject({ state: 'refused', words: 'A chest stands in the way.' });
    expect(t.map()).toBe(t.live);
    expect(t.session.changes).toEqual([]);

    // Ready house over uneven ground refused.
    t.hand.selectPlan(HOUSE_PLANS[0]!.id);
    t.draw([at(25, 20)]);
    expect(t.session.news).toMatchObject({ state: 'refused', words: 'There is not enough free, level ground for this house.' });
  });

  it('fits all shelf controls at narrow and wide widths across every mode', async () => {
    const { hand } = await table();
    for (const mode of ['house', 'part', 'plan'] as const) {
      hand.selectMode(mode);
      for (const width of [560, 640, 960, 1706]) {
        const root = new UiRoot({ scale: 1, label: 'Test' });
        root.resize(width, 120);
        const app = { refresh: () => undefined, pictures: { frame: () => undefined } } as unknown as MapScreen['app'];
        const size = (value: string): UiElement => ui.flex({ width: uiFixed(66), shrink: 0 }, [ui.text(value)]);
        root.mount(ui.flex({ direction: 'row', width: 'grow', height: 'grow', gap: 2 }, houseShelf({ app }, hand, size, width)));
        root.arrange();
        const found = new Map(root.entries().map(({ element }) => [element.id, element]));
        for (const id of ['map.house.mode.house', 'map.house.mode.part', 'map.house.mode.plan', 'map.house.away']) {
          const rect = found.get(id)?.rect;
          expect(rect, `${mode}:${id} at ${width}`).toBeDefined();
          expect(rect!.x + rect!.width, `${mode}:${id} at ${width}`).toBeLessThanOrEqual(width);
        }
      }
    }
  });

  it('is a job of the map: chosen on the left, shows its right panel, draws with pointer, cancels with Escape', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined });
    vi.useFakeTimers();
    try {
      const t = await table();
      let camera = { x: 0, y: 0, zoom: 1 }, viewport = { x: 0, y: 0, width: 1, height: 1 };
      const controller = {
        liveMarkers: () => [],
        snapshot: () => ({ camera, viewport }),
        setViewport: (next: typeof viewport) => { viewport = next; },
        restoreSession: (next: { camera: typeof camera }) => { camera = next.camera; },
        tileAtPoint: ({ x, y }: { x: number; y: number }) => ({ tileX: Math.floor(x / 16), tileY: Math.floor(y / 16) }),
        screenToWorld: ({ x, y }: { x: number; y: number }) => ({ x: camera.x + x / camera.zoom, y: camera.y + y / camera.zoom }),
      };
      Object.assign(t.session.controller, controller);
      Object.assign(t.session.renderer, { inspectionTerrain: () => null });
      Object.assign(t.session.model, { reconcileLiveHead: () => undefined, baseRevision: () => 1, conflictRevision: () => null });
      const app = {
        root: new UiRoot({ scale: 1, label: 'Test' }),
        refresh: () => undefined,
        pictures: { frame: () => undefined, terrain: () => undefined, prefab: () => undefined },
        controller: { liveAdapter: () => null },
        registry: null,
        art: null,
        game: null,
      };
      const screen = new MapScreen(app as never, t.session, null as never);
      const draw = (height = 520) => {
        const root = app.root = new UiRoot({ scale: 1, label: 'Test' });
        root.resize(1000, height);
        root.mount(screen.page());
        root.arrange();
        return new Map(root.entries().map(({ element }) => [element.id, element]));
      };
      Object.defineProperty(screen.houses, 'pictures', { value: () => Promise.resolve(pictures) });
      screen.job('houses');
      await Promise.resolve();
      await Promise.resolve();
      expect(screen.houses.ready).toBe(true);

      const all = draw();
      expect(all.has('map.job.houses')).toBe(true);
      expect(all.has('map.houses')).toBe(true);
      expect(all.has('map.house.mode.house')).toBe(true);
      expect(housePanel(screen)).toBeDefined();

      // Jobs still fit on a short screen (340px) and normal screen (520px).
      for (const height of [340, 520]) {
        const seen = draw(height), last = seen.get('map.job.compare')!.rect;
        expect(last.y + last.height, `the jobs at ${height}`).toBeLessThanOrEqual(height);
      }

      const stage = all.get('map.stage')!;
      const pointer = (type: 'down' | 'move' | 'up', tileX: number, tileY: number) =>
        stage.hooks.onPointer!({ type, point: { x: tileX * 16 + 8, y: tileY * 16 + 8 }, button: 0, pointerId: 1, pointerType: 'mouse', capture: () => undefined, release: () => undefined } as never, stage);

      // Drag and cancel with Escape leaves map unchanged.
      pointer('down', 10, 10);
      pointer('move', 13, 12);
      expect(screen.busy).toBe(true);
      expect(screen.key({ key: 'Escape' } as KeyboardEvent)).toBe(true);
      pointer('up', 13, 12);
      expect(t.map()).toBe(t.live);
      expect(t.session.job).toBe('houses');

      // Drag and release builds a 4x3 house in one undo step.
      pointer('down', 10, 10);
      pointer('move', 13, 12);
      pointer('up', 13, 12);
      expect(mapHouses(t.map()).tiles.size).toBe(12);
      expect(screen.busy).toBe(false);
      t.session.undo();
      expect(t.map()).toBe(t.live);
    } finally {
      vi.useRealTimers();
    }
  });

  it('produces house prefabs whose canonical map delta survives live publication parsing with an identical hash', async () => {
    const t = await table();
    t.draw([at(10, 10), at(14, 13)]);
    t.hand.selectPart('door');
    t.draw([over(12, 13, 10)]);
    const delta = createMapDocumentDelta(t.live, t.map());
    const parsed = parseMapDocumentV3(applyMapDocumentDelta(t.live, delta));
    expect(mapDocumentSemanticHash(parsed)).toBe(delta.targetHash);
  });
});
