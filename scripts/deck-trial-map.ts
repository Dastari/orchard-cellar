/**
 * A map to try decks on (wiki: Architecture/Decks): two hills with a road and a river between them. A high bridge goes from hill to hill, over both;
 * a low one carries the road over the river. Only for a world of one's own:
 *
 *     npx tsx scripts/deck-trial-map.ts deck-map.json
 *     TRAVEL_MAP=$PWD/deck-map.json bash scripts/travel-world.sh up
 *     bash scripts/travel-world.sh play decks
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { bridgeStroke, deckFaults, parseMapDocumentV3, planRamp, serializeMapDocumentV3, withBridge, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { stableAssetId } from '../packages/tools/src/assets/asset-id.js';
import { productionShapedDocumentJson } from './chunk-runtime-browser-acceptance.js';

/** The meadow around, the valley (its first and last column), the road and the river in it, the way over the high bridge and over the low one. */
export const TRIAL = { left: 676, right: 744, top: 54, bottom: 108, hillTop: 60, hillFoot: 80, valley: [700, 712], road: [702, 704], river: [705, 710], high: [70, 72], low: [90, 92], ramps: [690, 721] } as const;
type Cell = MapDocumentV3['cells'][string];

export function deckTrialMap(json: string, pictures: Parameters<typeof bridgeStroke>[4]): MapDocumentV3 {
  const base = parseMapDocumentV3(json), { left, right, top, bottom, valley, road, river, high, low, ramps } = TRIAL, cells: Record<string, Cell> = { ...base.cells };
  const inside = (x: number, y: number): boolean => x >= left && x <= right && y >= top && y <= bottom, within = (at: number, [first, last]: readonly [number, number]): boolean => at >= first && at <= last;
  const elevation = (x: number, y: number): number => y >= TRIAL.hillTop && y <= TRIAL.hillFoot && (x >= left + 6 && x < valley[0] || x > valley[1] && x <= right - 6) ? 2 : 0;
  const ways = ramps.map(tileX => { const plan = planRamp({ width: base.width, height: base.height, elevationAt: elevation }, { tileX, tileY: TRIAL.hillFoot + 1 }, 2); if ('refused' in plan) throw new Error(plan.refused); return plan; });
  for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) {
    const hill = elevation(x, y), up = ramps.some(at => within(x, [at, at + 1])), wet = within(x, river);
    const paved = !wet && (within(x, road) || within(y, low) && x >= ramps[0] && x <= ramps[1] + 1 || up && y >= high[0] && y <= low[1] || within(y, high) && hill > 0 && x >= ramps[0] && x <= ramps[1] + 1);
    cells[`${x},${y}`] = { ...(wet ? { surface: 'water', biome: 'freshwater' } : paved ? { surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_brick' }] } : { surface: 'grass', biome: 'meadow' }), ...(hill === 0 ? {} : { elevation: hill }) } as Cell;
  }
  for (const { cells: cut } of ways) for (const { tileX, tileY, elevation: height } of cut) cells[`${tileX},${tileY}`] = { ...cells[`${tileX},${tileY}`]!, elevation: height } as Cell;
  let map: MapDocumentV3 = { ...base, cells, objects: base.objects.filter(({ tileX, tileY }) => !inside(tileX, tileY)), transitions: [...base.transitions.filter(({ lowerTileX, lowerTileY }) => !inside(lowerTileX, lowerTileY)), ...ways.flatMap(way => way.transitions)] };
  for (const [name, row] of [['high', high[0]], ['low', low[0]]] as const) {
    const [from, to] = name === 'high' ? [valley[0] - 1, valley[1] + 1] : [river[0] - 1, river[1] + 1];
    const done = bridgeStroke(map, { tileX: from, tileY: row }, { tileX: to, tileY: row }, { kind: 'stone', place: 'village', lanterns: true, width: 3 }, pictures, `trial-${name}`); if (!done.ok) throw new Error(`${name}: ${done.why}`);
    map = withBridge(map, done.change);
  }
  const faults = deckFaults(map); if (faults.length > 0) throw new Error(faults.map(({ words }) => words).join(' ')); return map;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2]; if (file === undefined) throw new Error('deck-trial-map.ts <file for the map>');
  const map = deckTrialMap(productionShapedDocumentJson(), name => ({ assetId: stableAssetId(name), revision: 'source-fixture' }));
  writeFileSync(file, serializeMapDocumentV3(map)); console.log(`${file}: ${map.decks?.length} decks, ${map.objects.length} things`);
}
