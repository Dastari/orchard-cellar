/**
 * Writes the rules by which a tall stone wall joins itself (packages/assets/content/tilesets.json):
 *
 *   npx tsx packages/tools/src/garden-walls.ts [--check]
 *
 * A wall is five families that join each other: the plain wall, the wall under ivy, a pier, a pier with a lamp and the
 * pier beside a gate. The picture sheets have their first 16 pictures in the order of the mask (1 north, 2 east, 4 south,
 * 8 west); what follows are other pictures of a straight run. Another stone is another entry of WALLS with sheets of
 * its own in the same order, and a line for each of its families under `joins` in object-bounds.json.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { assetsRoot } from './assets/load.js';

/** Straight runs: east and west, north and south. */
const ACROSS = 10, ALONG = 5, MASKS = Array.from({ length: 16 }, (_, mask) => mask);
interface Sheet { readonly family: string; readonly asset: string; /** Further pictures: the mask, how many there are and how often one is taken beside FIRST for the first. */ readonly more?: readonly (readonly [mask: number, weights: readonly number[]])[] }
/** How often the first picture of a run is taken. The weights of a run must have an odd sum: the number that chooses is a
 * multiple of 8 on every tile, so with a sum of 16 only two pictures would ever be seen. */
const FIRST = 5;
/** A picture with a joint in the coping is taken half as often as one without. */
export const WALLS: Readonly<Record<string, readonly Sheet[]>> = {
  garden_wall: [
    { family: 'garden_wall', asset: 'prop_garden_wall', more: [[ACROSS, [4, 2, 2, 2, 2]], [ALONG, [4, 2, 2]]] },
    { family: 'garden_wall_ivy', asset: 'prop_garden_wall_ivy', more: [[ACROSS, [4]], [ALONG, [4]]] },
    { family: 'garden_wall_pier', asset: 'prop_garden_wall_pier' },
    { family: 'garden_wall_pier_lamp', asset: 'prop_garden_wall_pier_lamp' },
    { family: 'garden_wall_gate_pier', asset: 'prop_garden_wall_gate_pier' },
  ],
};

export function wallFamilies(sheets: readonly Sheet[]): readonly Record<string, unknown>[] {
  return sheets.map(({ family, asset, more = [] }) => {
    let next = MASKS.length;
    const further = new Map(more.map(([mask, weights]) => [mask, weights.map(weight => ({ assetId: asset, frame: next++, weight }))]));
    return {
      id: family, kind: 'connect4', topology: 'cardinal', neighbourPredicate: 'connects-to',
      members: { definitionIds: [asset.replace(/^prop_/, 'object:')], assetIds: [asset], tags: [], exactAssetIds: [] },
      masks: MASKS.map(mask => ({ mask, roles: [`mask_${mask}`] })), fallback: [],
      roles: Object.fromEntries(MASKS.map(mask => [`mask_${mask}`, {
        frame: { assetId: asset, frame: mask }, blocksMovement: true, blocksLight: true,
        variants: further.has(mask) ? [{ assetId: asset, frame: mask, weight: FIRST }, ...further.get(mask)!] : [], seasonalRemaps: {},
      }])),
      transforms: [0], smart: { halo: 1, formations: ['isolated', 'line', 'corner', 'tee', 'cross'] },
      compatibleFamilies: sheets.map(sheet => sheet.family).filter(id => id !== family),
    };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL('content/tilesets.json', assetsRoot), old = await readFile(file, 'utf8');
  const sets = JSON.parse(old) as { id: string; ruleCatalogue?: { families: { id: string }[] } }[], catalogue = sets.find(set => set.id === 'tileset:basic')!.ruleCatalogue!;
  const mine = Object.values(WALLS).flatMap(wallFamilies) as unknown as { id: string }[], ids = new Set(mine.map(({ id }) => id));
  const at = catalogue.families.findIndex(({ id }) => ids.has(id)), kept = catalogue.families.filter(({ id }) => !ids.has(id));
  catalogue.families = at < 0 ? [...kept, ...mine] : [...kept.slice(0, at), ...mine, ...kept.slice(at)];
  const now = `${JSON.stringify(sets, null, 2)}\n`;
  if (now === old) console.log('The rules of the walls are up to date.');
  else if (process.argv.includes('--check')) { console.error('The rules of the walls differ: npx tsx packages/tools/src/garden-walls.ts'); process.exitCode = 1; }
  else { await writeFile(file, now); console.log(`Wrote ${mine.length} families.`); }
}
