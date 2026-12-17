import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseMapPrefabDocument, serializeMapPrefabDocument } from '@orchard/sim';
import type { GeneratedAssetCatalog } from '@orchard/ui/studio';
import { buildAssetPalette, filterAssetPalette } from '../object/asset-palette.js';
import { exactTilePaletteChoices } from './exact-tile-palette.js';
import { mapObjectCatalogEntries, mapPaletteItemAvailable } from './map-object-catalog.js';

// Optional generated atlas fixture for reviewing new art kits before publication.
const directory = process.env.CINDERWAKE_ATLAS;
it.skipIf(!directory)('round-trips every reviewed Cinderwake choice and exposes exact tile groups', () => {
  const read = (name: string) => JSON.parse(readFileSync(join(directory!, name), 'utf8'));
  const assets = Object.assign({}, ...readdirSync(directory!).filter(name => /^atlas_.*\.meta\.json$/u.test(name))
    .map(name => read(name).assets));
  const catalog: GeneratedAssetCatalog = { ...read('atlas.meta.json'), assets };
  const items = buildAssetPalette(catalog).filter(mapPaletteItemAvailable);
  const volcanic = filterAssetPalette(items, { search: 'cinderwake' });
  const entries = mapObjectCatalogEntries(volcanic, catalog.revision);
  expect(entries.length).toBeGreaterThan(0);
  const ids = new Set(entries.map(({ prefab }) => prefab.id));
  expect(ids.size).toBe(volcanic.length);
  const exact = new Set(exactTilePaletteChoices(entries.map(e => e.prefab), 'cinderwake').map(p => p.id));
  const animated = new Set(filterAssetPalette(items, { search: 'cinderwake animated' }).map(i => i.key));
  for (const { item, prefab } of entries) {
    const saved = parseMapPrefabDocument(serializeMapPrefabDocument(prefab));
    expect(saved.placements[0], item.key).toMatchObject({ assetName: item.assetName, visual: item.visual });
    expect(animated.has(item.key), item.key).toBe(item.visual.kind === 'animation');
    if (item.category === 'tiles') expect(exact.has(prefab.id), item.key).toBe(true);
  }
}, 30000);
