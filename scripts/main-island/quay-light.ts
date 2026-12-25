/**
 * A small light on the spit west of the North Quay (wiki: Roadmap/The Crossing North), so that whoever comes home over the open sea by night finds the quay, with a lamp
 * where the ferry lies and a few goods of the harbour. Its beam is a row of `beacons` in seas.json, which shines only where a tower stands. Offline: reads and writes files.
 *   npx tsx scripts/main-island/quay-light.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change quay-light` runs this against a world.
 * The content of the same release has to be live first: the world does not know the tower before.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { normalizeMapDocumentV3, resolvedMapBiomeAt, type MapDocumentV3 } from '../../packages/sim/src/map-document-v3.js';
import { makeMapChange } from '../map-change-make.js';
import type { ArtEntry } from './change.js';
import { MAIN_PLACE } from './ground.js';
import { prefabOf } from './places.js';

export const QUAY_LIGHT = 'building_quay_light', MARK = 'main-island-quay-light-';
export const LIGHT_THINGS = [
  { art: QUAY_LIGHT, at: [436, 289] }, { art: 'prop_willow_quay_lamp', at: [440, 292] }, { art: 'prop_willow_coil', at: [439, 290] }, { art: 'prop_isle_crate', at: [434, 290] }, { art: 'prop_isle_crate', at: [433, 291] },
] as const;
/** Where people come off the ferry, the ground before the tower's door, and the way inland. */
export const LIGHT_REACHES = [[442, 291], [436, 291], [438, 292]] as const;

export function buildQuayLight(map: MapDocumentV3, art: readonly ArtEntry[], assetRegistryRevision: string): MapDocumentV3 {
  if (map.objects.some(({ id }) => id.startsWith(MARK))) throw new Error('the light is there already');
  const known = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), made = new Map(LIGHT_THINGS.map(({ art: name }) => {
    const entry = art.find(one => one.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`);
    return [name, prefabOf(entry, false, false, 'base', assetRegistryRevision)] as const;
  }));
  const objects = LIGHT_THINGS.map(({ art: name, at: [tileX, tileY] }) => {
    const prefab = made.get(name)!, left = tileX - prefab.pivot.tileX, top = tileY - prefab.pivot.tileY;
    for (const cell of prefab.cells) {
      const x = left + cell.tileX, y = top + cell.tileY;
      if (resolvedMapBiomeAt(map, x, y) !== 'beach' || map.objects.some(one => one.tileX === x && one.tileY === y)) throw new Error(`the ground of ${name} is not as it was drawn at ${x},${y}`);
    }
    return { id: `${MARK}${name.replace(/^(building|prop)_/u, '').replaceAll('_', '-')}-${tileX}-${tileY}`, prefabId: prefab.id, prefabRevision: known.get(prefab.id)?.revision ?? prefab.revision, tileX, tileY, elevation: 0, layer: 'objects' as const, quarterTurns: 0 as const, flipX: false, enabled: true };
  });
  return normalizeMapDocumentV3({ ...map, prefabs: [...map.prefabs, ...[...made.values()].filter(({ id }) => !known.has(id))], objects: [...map.objects, ...objects] });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) makeMapChange(process.argv.slice(2), {
  island: MAIN_PLACE, survey: { minX: 422, minY: 276, maxX: 456, maxY: 304 }, reaches: LIGHT_REACHES,
  change: map => { const { assets, revision } = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] }; return buildQuayLight(map, assets, revision); },
  says: () => 'a light on the spit west of the North Quay' });
