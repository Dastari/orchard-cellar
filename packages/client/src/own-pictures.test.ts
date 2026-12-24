import { describe, expect, it, vi } from 'vitest';
import type { LoadedAsset } from '@orchard/ui';
import { LiveContentRegistry } from './content/live-content.js';
import { LiveObjectPresentationCache } from './content/object-presentation.js';
import { KeyedStore } from './net/keyed-store.js';
import type { OwnRow } from './gameplay-own-shown.js';
import { OwnPictures } from './own-pictures.js';
import type { TopsideMapRecords } from './topside-map-records.js';

const content = new LiveContentRegistry('own-pictures', null).state, LAMP = 'object:willow_street_lamp';
const row = (more: Partial<OwnRow>): OwnRow => ({ npcId: 1n, kind: 'object', spaceId: 0, tileX: 20, tileY: 21, facing: 'down', name: '', line: undefined, answers: false, glint: false, look: JSON.stringify({ object: LAMP, lit: false, there: LAMP }), ...more });
const placed = (more: object) => ({ id: 7n, kind: 'willow_street_lamp', definitionId: LAMP, spaceId: 0, tileX: 20, tileY: 21, open: false, lit: true, stateJson: '{"lit":true}', ...more });
type Placed = ReturnType<typeof placed>;
const object = (id: string, tileX: number, prefabId = 'lamp') => ({ id, prefabId, prefabRevision: 1, tileX, tileY: 21, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false, enabled: true });
const prefab = (id: string, assetName: string) => ({ id, revision: 1, placements: [{ assetName }] });
const records = { id: 'map', layers: [], prefabs: [prefab('lamp', 'prop_willow_street_lamp'), prefab('tub', 'prop_village_flower_tub')], objects: [object('a', 20), object('b', 25), object('c', 20, 'tub')], landmarks: [], generatedSuppressions: [] } as unknown as TopsideMapRecords;
const look = (rows: readonly OwnRow[], stands: readonly Placed[], map: TopsideMapRecords | null = records, pictures = new OwnPictures(), spaceId = 0) => {
  const placeables = new KeyedStore<bigint, Placed>(); for (const one of stands) placeables.set(one.id, one);
  return pictures.look({ content, spaceId, rows, placeables, records: map });
};

describe('objects that look different for one player', () => {
  it('leaves everything alone when nothing is different', () => {
    const person = row({ kind: 'person', npcId: 2n }), seen = look([person, row({ kind: 'gone', npcId: 3n })], [placed({})]);
    expect(seen.records).toBe(records); expect(seen.rows).toEqual([person]); expect(seen.altered.size).toBe(0);
  });

  it('gives a row of the world another picture, and only the one that is meant', () => {
    const seen = look([row({})], [placed({}), placed({ id: 8n, tileX: 21 }), placed({ id: 9n, definitionId: 'object:village_flower_tub' }), placed({ id: 10n, carriedBy: 'somebody' })]);
    expect([...seen.altered.keys()]).toEqual([7n]); expect(seen.altered.get(7n)).toMatchObject({ definitionId: LAMP, lit: false, stateJson: '{"lit":false}' });
    // The row is enough: the map is drawn as it is.
    expect(seen.records).toBe(records); expect(seen.rows).toEqual([]);
  });

  it('draws the other picture in the place of a piece of the map', () => {
    const seen = look([row({})], []);
    expect(seen.records!.objects.map(({ id }) => id)).toEqual(['b', 'c']); expect(records.objects).toHaveLength(3); expect(seen.rows).toEqual([{ ...row({}), kind: 'thing' }]);
  });

  it('shows nothing when the object is no longer there, or in another space', () => {
    for (const seen of [look([row({ tileX: 40 })], []), look([row({})], [placed({})], null, new OwnPictures(), 5)]) { expect(seen.rows).toEqual([]); expect(seen.altered.size).toBe(0); }
  });

  it('works it out again only after a change', () => {
    const pictures = new OwnPictures(), rows = [row({})], placeables = new KeyedStore<bigint, Placed>(), scene = { content, spaceId: 0, rows, placeables, records }, first = pictures.look(scene);
    expect(pictures.look({ ...scene })).toBe(first); expect(pictures.turn).toBe(1);
    placeables.set(7n, placed({})); expect(pictures.look(scene).altered.size).toBe(1); pictures.look({ ...scene, rows: [] }); expect(pictures.turn).toBe(2);
  });

  it('changes the picture and the light, and nothing that can be done with the object', async () => {
    const cache = new LiveObjectPresentationCache(() => undefined, (name) => Promise.resolve({ name, emissiveFrames: {} } as unknown as LoadedAsset)), lamp = placed({}), usual = () => cache.resolve(content, lamp);
    await vi.waitFor(() => { usual(); expect(usual().sprite?.asset).toBeTruthy(); });
    const before = usual(); expect([before.sprite?.animation, before.light?.enabled]).toEqual(['on', true]);
    cache.altered = look([row({})], [lamp]).altered; const seen = usual();
    expect([seen.sprite?.animation, seen.light?.enabled]).toEqual(['base', false]); expect(seen.state).toBe(before.state); expect(seen.collision).toBe(before.collision); expect(usual()).toBe(seen);
    cache.altered = new Map(); expect(usual()).toBe(before);
  });
});
