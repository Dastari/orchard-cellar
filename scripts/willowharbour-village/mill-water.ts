/**
 * The wheel of the village sawmill hangs in the river (BUG-263): two tiles of its bank, over which its paddles turned, become water,
 * and the grass of the bank moves one tile into the yard there, so that it stays two tiles wide as the ground rules want it.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/mill-water.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change village-mill-water` runs this against a world.
 * Refuses when something stands there, when the river does not reach them, and for every reason of map-change-make.ts.
 */
import { pathToFileURL } from 'node:url';
import { HEARTH_ISLANDS, mapObjectCollisionCells, resolvedMapBiomeAt, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';

type Tile = readonly [x: number, y: number];
/** Below the paddles. */
export const MILL_WATER: readonly Tile[] = [[141, 394], [141, 395]];
/** Yard that becomes bank. */
export const MILL_BANK: readonly Tile[] = [[143, 394], [143, 395]];
export const WHEEL = { id: 'village-scenery-village-waterwheel-142-393', asset: 'scenery_village_waterwheel', at: [142, 393] as Tile };
/** The dry bank beside the new water, the place at the saw and the way there. */
export const MILL_GOALS: readonly Tile[] = [[142, 394], [142, 395], [142, 396], [148, 393], [148, 396]];
const RIVER = { surface: 'water', biome: 'freshwater' } as const, BANK = { surface: 'grass', biome: 'meadow' } as const;

export function buildMillWater(map: MapDocumentV3): MapDocumentV3 {
  if (!map.objects.some(({ id, tileX, tileY }) => id === WHEEL.id && tileX === WHEEL.at[0] && tileY === WHEEL.at[1])) throw new Error('the wheel is not where this step knows it');
  const cells = { ...map.cells };
  for (const [x, y] of MILL_WATER) {
    if (resolvedMapBiomeAt(map, x, y) === 'freshwater') throw new Error(`${x},${y} is water already`);
    if (resolvedMapBiomeAt(map, x - 1, y) !== 'freshwater') throw new Error(`the river does not reach ${x},${y}`);
    const cell = map.cells[`${x},${y}`]; if (cell?.elevation !== undefined && cell.elevation !== 0) throw new Error(`${x},${y} is not level with the river`);
    const thing = map.objects.find(object => object.tileX === x && object.tileY === y || Math.abs(object.tileX - x) < 9 && Math.abs(object.tileY - y) < 9
      && mapObjectCollisionCells(map, object).some(({ tileX, tileY, collisionMask }) => tileX === x && tileY === y && collisionMask !== 0));
    if (thing !== undefined) throw new Error(`${thing.id} stands at ${x},${y}`);
    cells[`${x},${y}`] = { ...RIVER };
  }
  for (const [x, y] of MILL_BANK) cells[`${x},${y}`] = { ...BANK };
  return { ...map, cells };
}

export function main(words: readonly string[]): void {
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: 130, minY: 384, maxX: 156, maxY: 404 }, reaches: MILL_GOALS,
    change: buildMillWater, says: () => 'the wheel of the village sawmill hangs in the river' });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
