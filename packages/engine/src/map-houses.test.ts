import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime, type MapObjectInstance } from '@orchard/sim';
import { HOUSE_LAYERS } from '@orchard/sim/house-set';
import { HOUSE_TILE_PROPERTIES, housePartProperties, mapHouses } from '@orchard/sim/map-houses';
import type { LoadedAsset } from '@orchard/ui';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./light-occlusion.js', async original => ({
  ...await original<typeof import('./light-occlusion.js')>(),
  createFrameLightOccluder: (asset: LoadedAsset, frame: { width: number; height: number }, x: number, y: number) => ({ left: x - asset.anchor[0], top: y - asset.anchor[1], width: frame.width, height: frame.height, opaque: new Uint8Array(frame.width * frame.height).fill(1) }),
}));
import { enqueueMapHouses, mapHouseShape, mapHouseSheets } from './map-houses.js';
import type { MapObjectRecords, MapObjectRenderOptions } from './map-object-presentation.js';
import type { WorldDepthItem } from './renderer.js';

const prefab = (id: string, assetName: string, properties: ReturnType<typeof housePartProperties>) => ({
  schemaVersion: 2, kind: 'map_prefab', id, title: id, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'test', tags: [], collection: null, behaviors: [], cells: [],
  placements: [{ id: 'picture', assetId: 1, assetName, visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
  presentation: { properties, rules: [] },
});
const object = (id: string, prefabId: string, tileX: number, tileY: number, state: NonNullable<MapObjectInstance['state']> = {}): MapObjectInstance => ({ id, prefabId, prefabRevision: 1, tileX, tileY, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true, state });
const houses = (objects: readonly MapObjectInstance[]): MapObjectRecords => ({ id: 'map', layers: [{ id: 'objects', order: 1 }], objects, prefabs: [prefab('house', 'prop_house_old_wall', HOUSE_TILE_PROPERTIES), prefab('window', 'prop_house_old_window', housePartProperties('window')), prefab('chimney', 'prop_house_old_chimney', housePartProperties('chimney'))] } as unknown as MapObjectRecords);
const block = Array.from({ length: 15 }, (_, n) => object(`tile-${n}`, 'house', n % 5, Math.floor(n / 5))), whole = houses([...block, object('window', 'window', 2, 2, { light: 'bright' }), object('chimney', 'chimney', 1, 0)]);

/** Every sheet has frames of 20 by 40 and stands on its bottom middle. */
const sheets = (name: string) => ({ name, anchor: [10, 40], image: { name }, metadata: { animations: Object.fromEntries(['base', 'on', 'dim', 'bright'].map((state, row) => [state, Array.from({ length: 200 }, (_, n) => ({ x: n * 20, y: row * 40, width: 20, height: 40 }))])) } }) as unknown as LoadedAsset;
const hour = (hours: number) => BigInt(Math.round(dayProgressAtClockTime(hours, 0) * Number(AUTHORITY_TICKS_PER_DAY)));
function draw(records: MapObjectRecords, more: Partial<MapObjectRenderOptions> = {}) {
  const items: WorldDepthItem[] = [], drawn: { sheet: string; x: number; y: number; sourceY: number }[] = [];
  const context = { drawImage: (image: { name: string }, _sx: number, sourceY: number, _sw: number, _sh: number, x: number, y: number) => { drawn.push({ sheet: image.name, x, y, sourceY }); } } as unknown as CanvasRenderingContext2D;
  const count = enqueueMapHouses(records, { context, cameraX: 0, cameraY: 0, scale: 1, timeMs: 0, visible: () => true, calendarTick: hour(12), enqueue: (_x, _y, item) => { items.push(item); }, ...more }, sheets);
  for (const item of [...items].sort((a, b) => a.footY - b.footY || String(a.tie).localeCompare(String(b.tie)))) item.draw();
  return { count, items, drawn };
}

describe('painted houses in the world', () => {
  it('draws every picture of a house, in the order of its rule', () => {
    const { count, drawn } = draw(whole), { pieces } = mapHouses(whole);
    expect(count).toBe(pieces.length); expect(drawn.map(entry => entry.sheet)).toEqual(pieces.map(piece => piece.sheet));
    expect(new Set(drawn.map(entry => entry.sheet))).toEqual(new Set(mapHouseSheets(whole)));
    expect(drawn.find(entry => entry.sheet === 'prop_house_old_window')).toMatchObject({ x: 2 * 16 + 8 - 10, y: 3 * 16 - 40 });
  });

  it('lights the windows by the clock', () => {
    const row = (tick: bigint) => draw(whole, { calendarTick: tick }).drawn.find(entry => entry.sheet === 'prop_house_old_window')!.sourceY;
    expect(row(hour(12))).toBe(0); expect(row(hour(22))).toBe(3 * 40);
  });

  it('takes the shape of the house from the whole map when an editor shows a part of it', () => {
    const one = { ...whole, objects: [block[7]!] }, { items } = draw(one, { connectionDocument: whole });
    expect(items).toHaveLength(mapHouses(whole).pieces.filter(piece => piece.objectId === 'tile-7').length);
    expect(items.length).toBeGreaterThan(0);
  });

  it('leaves out what lies beside the view, but not a roof whose foot is below it', () => {
    const view = { viewport: { width: 400, height: 30 }, projectionAt: () => 0 };
    expect(draw(whole, view).count).toBeGreaterThan(0);
    expect(draw(whole, { ...view, cameraX: 500 }).count).toBe(0); expect(draw(whole, { ...view, cameraY: -400 }).count).toBe(0);
  });

  it('covers people with the picture that is drawn', () => {
    const { items } = draw(whole), { pieces } = mapHouses(whole);
    for (const [index, item] of items.entries()) { const cover = item.cover?.(); expect(cover).toMatchObject({ top: item.footY - pieces[index]!.up - 40, scale: 1 }); }
  });

  it('gives the sun one outline for wall and roof of a tile, and none for a window', () => {
    const front = mapHouseShape(whole, 'tile-12', sheets)!, highest = Math.max(...mapHouses(whole).pieces.filter(piece => piece.objectId === 'tile-12' && piece.layer !== HOUSE_LAYERS.patch).map(piece => piece.up));
    expect([front.top, front.top + front.height]).toEqual([-highest - 40, 0]);
    expect(mapHouseShape(whole, 'window', sheets)).toBeNull(); expect(mapHouseShape(whole, 'nobody', sheets)).toBeNull(); expect(mapHouseShape(whole, 'chimney', sheets)).not.toBeNull();
  });
});
