import { expect, it, vi } from 'vitest';
import type { LoadedAsset } from '@orchard/ui';
const mocks = vi.hoisted(() => ({ registry: vi.fn(), load: vi.fn() }));
vi.mock('@orchard/ui', async original => ({ ...await original<typeof import('@orchard/ui')>(),
  loadGeneratedAssetRegistry: mocks.registry, loadGeneratedAsset: mocks.load }));
import { HEARTH_RESOURCE_ASSET_NAMES, loadHearthResourceArt } from './hearth-resource-art.js';
it('loads only assets in the current atlas and keeps old-atlas loading valid', async () => {
  mocks.registry.mockResolvedValue({ assetsById: {} }); mocks.load.mockClear();
  expect(await loadHearthResourceArt()).toEqual({}); expect(mocks.load).not.toHaveBeenCalled();
});
it('loads all named nodes as they are drawn', async () => {
  mocks.registry.mockResolvedValue({ assetsById: Object.fromEntries(Object.values(HEARTH_RESOURCE_ASSET_NAMES).map((name,index)=>[index,name])) });
  const original = { anchor: [8,15], image: {}, metadata: {} } as unknown as LoadedAsset;
  mocks.load.mockReset().mockResolvedValue(original);
  const bank = await loadHearthResourceArt();
  expect(Object.keys(bank).sort()).toEqual(Object.keys(HEARTH_RESOURCE_ASSET_NAMES).sort());
  expect(mocks.load).toHaveBeenCalledTimes(14);
  for (const asset of Object.values(bank)) expect(asset).toBe(original);
});
