import { readdirSync } from 'node:fs';
import { bootstrapContentRegistry, createLiveIslandMapDocument, createMapPrefabDocument, isNaturalObjectProjection } from '@orchard/sim';
import type { AtlasMetadata, LoadedAsset, PixelUi, UiSkin } from '@orchard/ui';
import { describe, expect, it, vi } from 'vitest';

const asked = vi.hoisted(() => new Set<string>());
vi.mock('../../ui/src/assets.js', async original => ({ ...await original<object>(),
  loadGeneratedAssetRegistry: async () => ({ assetsById: Object.fromEntries([...drawn].entries()) }),
  loadGeneratedAsset: async (name: string) => { asked.add(name); return { name, metadata: { animations: {} } } as unknown as LoadedAsset; } }));
import { loadAllLazyArt } from './lazy-art.js';
import { missingMapArt } from './map-art-check.js';
import { loadMapEditorArt } from './overworld-art.js';

/** Every drawing that has a source file. The build gives each of them a place in the atlas. */
const drawn = new Set(readdirSync(new URL('../../assets', import.meta.url), { recursive: true, encoding: 'utf8' })
  .filter(file => !/^(?:generated|detail|node_modules)\b/u.test(file)).map(file => /([^/\\]+)\.(?:sprite|tile)\.json$/u.exec(file)?.[1]).filter(name => name !== undefined));
const metadata = (names: readonly string[]): AtlasMetadata => ({ image: '', animations: Object.fromEntries(names.map(name => [name, [{ x: 0, y: 0, width: 1, height: 1, durationTicks: 1 }]])) });

describe('art of the map', () => {
  it('has a drawing for everything the game and the map editor put on a map by themselves', async () => {
    const art = await loadMapEditorArt({} as PixelUi, {} as UiSkin);
    await loadAllLazyArt();
    expect(asked.size).toBeGreaterThan(300);
    expect([...asked].filter(name => !drawn.has(name))).toEqual([]);
    // Every landmark kind of the island the game starts with is one of those drawings, or is drawn by code.
    const known = (kind: string) => kind in art.poiDecorations || kind in art.natureDecorations || /^farm_(?:crop_[a-z]+|fence|gate|tree_oak|cow|flowers)$/u.test(kind);
    expect([...new Set(createLiveIslandMapDocument().landmarks.map(({ kind }) => kind))].filter(kind => !known(kind))).toEqual([]);
  });

  it('has a drawing for every object of the content', () => {
    // Trees, rocks, ores and plants have looks of their own name, which the test above goes over as the art they are drawn from.
    const sprites = [...bootstrapContentRegistry().objects.values()].filter(object => !isNaturalObjectProjection(object)).flatMap(({ components }) => components.sprite === undefined ? [] : [components.sprite.asset]);
    expect(sprites.length).toBeGreaterThan(20);
    expect([...new Set(sprites)].filter(name => !drawn.has(name))).toEqual([]);
  });

  it('names what a map asks for and the art does not have, each kind once with how often', () => {
    const placement = (id: string, assetName: string, name: string) => ({ id, assetId: 1, assetName, tileX: 0, tileY: 0, elevation: 0, layer: 'object' as const,
      quarterTurns: 0 as const, flipX: false, visual: { kind: 'state' as const, name, frameIndex: 0 } });
    const prefab = (id: string, ...placements: readonly ReturnType<typeof placement>[]) => ({ ...createMapPrefabDocument({ id, title: id }), placements });
    const good = prefab('good', placement('a', 'bench', 'base')), gone = prefab('gone', placement('a', 'old_tent', 'base')), other = prefab('other', placement('a', 'bench', 'broken'));
    const object = (id: string, of: typeof good) => ({ id, prefabId: of.id, prefabRevision: of.revision, tileX: 5, tileY: 10, elevation: 0, layer: 'objects' as const,
      quarterTurns: 0 as const, flipX: false, scale: 1 as const, enabled: true });
    const map = { ...createLiveIslandMapDocument(), prefabs: [good, gone, other], objects: [object('1', good), object('2', gone), object('3', gone), object('4', other)] };
    expect(missingMapArt(map, name => name === 'bench' ? metadata(['base']) : undefined)).toEqual([
      { asset: 'old_tent', drawing: 'base', why: 'no such art', things: 2, first: '2' }, { asset: 'bench', drawing: 'broken', why: 'no such drawing', things: 1, first: '4' }]);
    expect(missingMapArt(map, () => metadata(['base', 'broken']))).toEqual([]);
  });
});
