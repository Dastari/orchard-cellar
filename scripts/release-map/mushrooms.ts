/**
 * Offline map step: the mushrooms that were only scenery go off the map, for the content has pickable ones in their places (`resource.scattered`).
 *   npx tsx scripts/release-map/mushrooms.ts <directory with live-state.json> --rows rows.json --island main|willow
 * On the main island they follow from the seed of the world and are hidden, in Willowharbour they are things of the map and are taken away.
 * makeMapChange also writes the way back. The ground stays as it is.
 */
import { pathToFileURL } from 'node:url';
import { bootstrapContentRegistry, generateSurvivalProceduralDecorations, HEARTH_ISLANDS, normalizeMapDocumentV3, SURVIVAL_WORLD_SEED, type ContentRegistry, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { MAIN_PLACE } from '../main-island/ground.js';
import { makeMapChange } from '../map-change-make.js';

const SCENERY = /^village-nature-cf-mushroom-0[1-8]-sway$/u;

/** What the seed of the world strews over the main island. */
export function hideGrownMushrooms(map: MapDocumentV3, registry: ContentRegistry): MapDocumentV3 {
  const known = new Set(map.generatedSuppressions);
  const grown = generateSurvivalProceduralDecorations(map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, registry)
    .filter(({ id, kind }) => kind === 'nature_mushroom' && !known.has(`decoration-${id}`));
  return grown.length === 0 ? map : normalizeMapDocumentV3({ ...map, generatedSuppressions: [...known, ...grown.map(({ id }) => `decoration-${id}`)].sort() });
}
export function takePlacedMushrooms(map: MapDocumentV3): MapDocumentV3 {
  const objects = map.objects.filter(({ prefabId }) => !SCENERY.test(prefabId));
  return objects.length === map.objects.length ? map : { ...map, objects };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const words = process.argv.slice(2), main = words[words.indexOf('--island') + 1] === 'main', registry = bootstrapContentRegistry();
  const { arrival } = main ? MAIN_PLACE : HEARTH_ISLANDS.willowharbour;
  makeMapChange(words, {
    island: main ? MAIN_PLACE : HEARTH_ISLANDS.willowharbour, reaches: [], change: map => main ? hideGrownMushrooms(map, registry) : takePlacedMushrooms(map),
    // The ground does not change; the landing stands for the rest of it.
    survey: { minX: arrival.tileX - 4, minY: arrival.tileY - 4, maxX: arrival.tileX + 4, maxY: arrival.tileY + 4 },
    says: (base, target) => `${target.generatedSuppressions.length - base.generatedSuppressions.length} grown and ${base.objects.length - target.objects.length} placed mushrooms gave way to pickable ones.`,
  });
}
