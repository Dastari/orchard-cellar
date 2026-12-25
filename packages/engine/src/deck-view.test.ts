import { deckLayer } from '@orchard/sim/deck';
import type { MapDeck } from '@orchard/sim/map-decks';
import { describe, expect, it, vi } from 'vitest';
import { belowDeckMapY, deckFloorItems, deckLyingMapY, deckShadeItems, deckView, floorHides, pieceHidesWhoIsUp, pieceOnDeck } from './deck-view.js';
import { compareWorldDepthItems, type WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain-array.js';
import { terrainElevationAt, terrainProjectedDepthAtFoot } from './terrain-sampling.js';

const SIZE = 24;
const ground = (height = 0): TerrainArray => ({ spaceId: 1, seed: 0, version: 0, width: SIZE, height: SIZE, biomes: new Uint8Array(SIZE * SIZE), blocked: new Uint8Array(SIZE * SIZE),
  horseJumpableTerrain: new Uint8Array(SIZE * SIZE), elevations: new Int16Array(SIZE * SIZE).fill(height), dirtCliffRoles: new Uint8Array(SIZE * SIZE), dirtTerraces: new Uint8Array(SIZE * SIZE) });
const deck = (height: number): MapDeck => ({ id: 'bridge', tileX: 4, tileY: 10, height, rows: ['......', '......', '......', '......'], ends: [{ tileX: 4, tileY: 11, side: 'w', way: 'level' }] });
const at = { context: {} as CanvasRenderingContext2D, cameraX: 0, cameraY: 0, scale: 1 };
const floor: WorldDepthItem = { footY: 14 * 16, depthPhase: 'surface', tie: 'floor', draw: () => undefined };
/** The whole deck as one picture of six by four tiles. */
const piece = (elevation: number) => ({ elevation, left: 4 * 16, right: 10 * 16, top: 10 * 16, bottom: 14 * 16 });
const person = (tileY: number, name: string, lift = 0): WorldDepthItem => ({ footY: tileY * 16 + 12 - lift, mapY: tileY * 16 + 12, depthPhase: 'entity', tie: name, draw: () => undefined });
const order = (items: WorldDepthItem[]): string[] => items.sort(compareWorldDepthItems).map(({ tie }) => String(tie));

describe('the picture of a deck', () => {
  it('is nothing at all on a map without one', () => { expect(deckView(ground(), undefined)).toBeUndefined(); });

  it('lays the deck over the ground without touching the ground', () => {
    const land = ground(), view = deckView(land, deckLayer([deck(3)]))!;
    expect([terrainElevationAt(view.terrain, 5, 11), terrainElevationAt(land, 5, 11), terrainElevationAt(view.terrain, 3, 11)]).toEqual([3, 0, 0]);
    expect(terrainProjectedDepthAtFoot(view.terrain, 5 * 16 + 8, 11 * 16 + 8)).toBe(48);
    expect(view.lift).toBe(48);
    expect(deckView(land, view.layer)).toBe(view);
  });

  it('lifts whoever goes up a stair evenly, and lays the stair before all who are on it', () => {
    const stairs: MapDeck = { ...deck(3), rows: ['......', '//////', '//////', '//////'], ends: [{ tileX: 5, tileY: 13, side: 's', way: 'stairs' }] }, land = ground(), view = deckView(land, deckLayer([stairs]))!, x = 5 * 16 + 8;
    expect([14 * 16, 13 * 16, 12 * 16, 11 * 16, 10 * 16 + 8].map(y => terrainProjectedDepthAtFoot(view.terrain, x, y))).toEqual([0, 16, 32, 48, 48]);
    const laid = [...deckFloorItems(view, land, floor, { ...piece(3), bottom: 14 * 16 }, x, 14 * 16, at)]; expect(laid.map(({ mapY }) => mapY)).toEqual([11 * 16]);
    expect(order([...laid, ...[11, 12, 13].map(row => person(row, `${row}`, 24))])).toEqual(['floor', '11', '12', '13']);
  });

  it('hides who is below only from whoever stands on it, and only right below', () => {
    const view = deckView(ground(), deckLayer([deck(3)])), x = 5 * 16 + 8, footY = 12 * 16;
    expect([floorHides(view, true, false, x, footY), floorHides(view, false, false, x, footY), floorHides(view, true, true, x, footY), floorHides(view, true, false, 16, footY), floorHides(undefined, true, false, x, footY)]).toEqual([true, false, false, false, false]);
  });

  it('does not open the floor under the feet nor a parapet for whoever is up, but a tower and a deck above them', () => {
    const footY = 12 * 16, piece = (elevation: number, height: number) => ({ elevation, left: 0, right: 16, top: footY - height, bottom: footY });
    expect([pieceHidesWhoIsUp(piece(3, 64), true, footY, 3), pieceHidesWhoIsUp(piece(3, 36), false, footY, 3)]).toEqual([false, false]);
    expect([pieceHidesWhoIsUp(piece(3, 64), false, footY, 3), pieceHidesWhoIsUp(piece(5, 16), true, footY, 3), pieceHidesWhoIsUp(piece(5, 16), false, footY, 3)]).toEqual([true, true, true]);
  });

  it('knows its own pieces by their height, and leaves what stands below it on the ground', () => {
    const view = deckView(ground(), deckLayer([deck(3)]))!;
    expect(pieceOnDeck(view, 3, 5 * 16, 12 * 16)).toBe(true);
    expect(pieceOnDeck(view, 0, 5 * 16, 12 * 16)).toBe(false);
    expect(pieceOnDeck(view, 3, 2 * 16, 12 * 16)).toBe(false);
  });

  it('covers whoever is below and up to its height behind it, and nobody on it', () => {
    const land = ground(), view = deckView(land, deckLayer([deck(3)]))!;
    const rows = [...deckFloorItems(view, land, floor, piece(3), 5 * 16, 14 * 16, at)];
    expect(rows).toHaveLength(4);
    // What each row is drawn over: a person two tiles tall whose foot is at a row, against rows of floor lifted by three.
    const hidden = (tileY: number): string[] => {
      const lines = order([...rows, person(tileY, 'who')]), top = tileY * 16 + 12 - 22, bottom = tileY * 16 + 12;
      return lines.slice(lines.indexOf('who') + 1).filter(name => { const cover = rows.find(({ tie }) => tie === name)!.cover!()!; return 'bottom' in cover && cover.top < bottom && cover.bottom > top; });
    };
    // Lifted by three rows, the floor lies on the picture where its back row and the two rows of ground before that are.
    expect(hidden(10), 'below the back edge').not.toEqual([]);
    expect(hidden(8), 'two rows north of it').not.toEqual([]);
    expect(hidden(13), 'below the front edge only its front wall covers').toEqual([]);
    expect(hidden(15), 'south of it').toEqual([]);
    // On the deck: every row whose picture reaches under or behind the figure lies before it.
    const lines = order([...rows, person(12, 'who', 48)]);
    expect(lines.indexOf('who')).toBeGreaterThan(lines.indexOf('floor:row:2'));
  });

  it('draws only its own part of a picture that reaches over several rows', () => {
    const land = ground(), view = deckView(land, deckLayer([deck(3)]))!, context = { save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn() }, draw = vi.fn();
    const rows = [...deckFloorItems(view, land, { ...floor, draw }, piece(3), 5 * 16, 14 * 16, { ...at, context: context as unknown as CanvasRenderingContext2D })];
    for (const row of rows) row.draw();
    expect(context.rect.mock.calls.map(([, y, , height]) => [y, height])).toEqual([[160, 16], [176, 16], [192, 16], [208, 16]]);
    expect(draw).toHaveBeenCalledTimes(4);
  });

  it('lays a low bridge over the boats below it and under everybody on it', () => {
    const land = ground(), view = deckView(land, deckLayer([deck(0)]))!, rows = [...deckFloorItems(view, land, floor, piece(0), 5 * 16, 14 * 16, at)];
    expect(rows).toHaveLength(1);
    const boat = { ...person(12, 'boat'), mapY: belowDeckMapY(view, land, 5 * 16, 12 * 16 + 12, true)! };
    expect(order([...rows, boat, person(10, 'walker')])).toEqual(['boat', 'floor', 'walker']);
    // The hull still reaches under the bridge when its middle has come out on the south side.
    expect(belowDeckMapY(view, land, 5 * 16, 14 * 16 + 10, true)).toBeDefined();
    expect(belowDeckMapY(view, land, 5 * 16, 16 * 16, true)).toBeUndefined();
    expect(belowDeckMapY(view, land, 5 * 16, 14 * 16 + 10, false), 'a swimmer has no hull').toBeUndefined();
  });

  it('keeps shadows and marks on a deck above its floor', () => {
    for (const height of [0, 3]) {
      const land = ground(), view = deckView(land, deckLayer([deck(height)]))!, rows = [...deckFloorItems(view, land, floor, piece(height), 5 * 16, 14 * 16, at)];
      const mark: WorldDepthItem = { footY: 12 * 16 + 4, mapY: deckLyingMapY(view, land, 5 * 16, 12 * 16 + 4)!, depthPhase: 'surface', tie: 'mark', draw: () => undefined };
      const lines = order([...rows, mark, person(12, 'who')]);
      expect(lines.indexOf('mark')).toBeGreaterThan(lines.indexOf(height === 0 ? 'floor' : 'floor:row:2'));
      expect(lines.indexOf('mark')).toBeLessThan(lines.indexOf('who'));
    }
  });

  it('throws its shade on the ground right below it, over what lies there and under who walks there', () => {
    const land = ground(), all = { left: 0, top: 0, right: 400, bottom: 400 }; land.elevations[12 * SIZE + 6] = 2;
    const shade = (height: number, seen = all) => { const styles: string[] = [], context = { fillStyle: '', fillRect: vi.fn(() => { styles.push(context.fillStyle); }) }, items = [...deckShadeItems(deckView(land, deckLayer([deck(height)]))!, land, seen, { ...at, context: context as unknown as CanvasRenderingContext2D })]; for (const { item } of items) item.draw(); return { items, styles, rects: context.fillRect.mock.calls }; };
    // Six tiles wide and four rows deep; where the land comes up to the floor there is no below.
    expect(shade(3).rects).toEqual([[64, 160, 96, 16], [64, 176, 96, 16], [64, 192, 32, 16], [112, 192, 48, 16],
      // To the south it ends before its last tile does, in paler steps that take the corners off: no hard line on the grass.
      [64, 208, 96, 5], [66, 213, 92, 2], [68, 215, 88, 2], [70, 217, 84, 2]]);
    const tones = shade(3).styles.slice(-4).map(style => Number.parseInt(style.slice(7), 16)); expect(tones).toEqual([...tones].sort((a, b) => b - a)); expect(new Set(tones).size).toBe(4);
    expect(shade(1).rects).toEqual([]); expect(shade(3, { ...all, right: 40 }).rects).toEqual([]);
    const { item } = shade(3).items[0]!, road: WorldDepthItem = { ...item, mapY: item.mapY! - 0.5, tie: 'road' };
    expect(order([person(10, 'who'), { ...item, tie: 'shade' }, road])).toEqual(['road', 'shade', 'who']);
  });
});
