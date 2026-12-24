/**
 * Natural ramps where built stairs stand on open hills (wiki: Roadmap/Fewer Stairs on the Main Island). No tile changes its height: the way up stays where it
 * is and gets the look of a ramp, one or two tiles wide, and on the main island a trodden trail leads over it.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/ramps.ts <directory with live-state.json> --rows rows.json --island main | willow [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it.
 * `publish.ts --change ramps` and `--change willow-ramps` run this against a world. The world needs the release that knows ramps and trails.
 * Refuses when a way up is not as it was drawn, and for every reason of scripts/map-change-make.ts: above all when a tile people walk to today is cut off.
 */
import { pathToFileURL } from 'node:url';
import { compiledMapElevationAt, compileMapDocument, HEARTH_ISLANDS, normalizeMapDocumentV3, planRamp, terrainDocumentForMapV3, type CellPart, type MapDocumentV3, type MapDocumentV3CellOverride } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import { key, MAIN_PLACE } from './ground.js';

type Tile = readonly [x: number, y: number];
export interface Ramp {
  /** The first tile at its foot, and how many tiles it is wide. */ readonly foot: Tile; readonly width: 1 | 2;
  /** The lanes of the stairs that stand there today: their first column and how many. */ readonly stairs: readonly [x: number, lanes: number];
}
/** One trail over the ramps of a hill, corner after corner. It goes along the rows and columns, and by turns where both change. */
export type Trail = readonly Tile[];
export interface RampIsland { readonly ramps: readonly Ramp[]; readonly trails: readonly Trail[] }

export const RAMP_ISLANDS: Readonly<Record<'main' | 'willow', RampIsland>> = {
  main: {
    ramps: [
      { foot: [372, 342], width: 1, stairs: [372, 2] }, // Quarry hill
      { foot: [421, 349], width: 1, stairs: [421, 2] }, { foot: [423, 345], width: 1, stairs: [423, 2] }, // Spring hill
      { foot: [379, 457], width: 2, stairs: [379, 2] }, { foot: [380, 452], width: 1, stairs: [380, 2] }, { foot: [376, 446], width: 1, stairs: [376, 2] }, // Look Hill
      { foot: [450, 499], width: 2, stairs: [450, 2] }, { foot: [448, 495], width: 2, stairs: [448, 2] }, // South-east hill
    ],
    trails: [
      [[369, 344], [372, 343], [372, 340], [372, 337]],
      [[421, 353], [421, 347], [423, 346], [423, 343], [425, 341]],
      [[379, 461], [379, 455], [380, 453], [380, 450], [376, 448], [376, 443]],
      [[449, 502], [450, 500], [450, 497], [448, 496], [448, 492]],
    ],
  },
  // These two have a path of their own already.
  willow: { ramps: [{ foot: [84, 415], width: 1, stairs: [83, 3] }, { foot: [177, 454], width: 1, stairs: [176, 3] }], trails: [] },
};
const TRODDEN: CellPart = { slot: 'path:trodden', family: 'any' };

/** Every tile of a trail. */
export function trailTiles(corners: Trail): Tile[] {
  const tiles: Tile[] = [corners[0]!];
  for (const [toX, toY] of corners.slice(1)) for (let [x, y] = tiles.at(-1)!; x !== toX || y !== toY; tiles.push([x, y])) {
    if (Math.abs(toY - y) >= Math.abs(toX - x)) y += Math.sign(toY - y); else x += Math.sign(toX - x);
  }
  return tiles;
}

/** The columns where stairs go and the cliff closes again. */
const closedLanes = ({ foot: [x], width, stairs: [first, lanes] }: Ramp): number[] => Array.from({ length: lanes }, (_, lane) => first + lane).filter(lane => lane < x || lane >= x + width);

export function layRamps(map: MapDocumentV3, { ramps, trails }: RampIsland): MapDocumentV3 {
  const compiled = compileMapDocument(terrainDocumentForMapV3(map)), elevationAt = (x: number, y: number) => compiledMapElevationAt(compiled, x, y);
  let transitions = [...map.transitions];
  const cells: Record<string, MapDocumentV3CellOverride> = { ...map.cells };
  for (const ramp of ramps) {
    const { foot: [x, y], width, stairs: [first, lanes] } = ramp;
    const mine = transitions.filter(({ direction, look, lowerTileX, lowerTileY }) => direction === 'up' && look === undefined && lowerTileY === y && lowerTileX >= first && lowerTileX < first + lanes);
    if (mine.length !== lanes) throw new Error(`the way up at ${x},${y} is not as it was drawn`);
    const plan = planRamp({ width: map.width, height: map.height, elevationAt }, { tileX: x, tileY: y }, width);
    if ('refused' in plan) throw new Error(`no ramp fits at ${x},${y}: ${plan.refused}`);
    if (plan.cells.length > 0) throw new Error(`the hill at ${x},${y} is higher than it was drawn`);
    transitions = [...transitions.filter(one => !mine.includes(one)), ...plan.transitions];
    // Where the stairs were wider the cliff closes again, and the old path does not run into it.
    for (const lane of closedLanes(ramp)) for (const row of [y, y - 1]) {
      const was = cells[key(lane, row)]; if (was?.parts === undefined) continue;
      const { parts, ...rest } = was, left = parts.filter(({ slot }) => slot !== 'surface');
      cells[key(lane, row)] = left.length > 0 ? { ...rest, parts: left } : rest;
    }
  }
  for (const [x, y] of trails.flatMap(trailTiles)) { const was = cells[key(x, y)] ?? {}; cells[key(x, y)] = { ...was, parts: [...was.parts ?? [], TRODDEN] }; }
  return normalizeMapDocumentV3({ ...map, cells, transitions });
}

export function main(words: readonly string[]): void {
  const island = words[words.indexOf('--island') + 1]; if (!words.includes('--island') || (island !== 'main' && island !== 'willow')) throw new Error('--island main or --island willow is missing');
  const facts = RAMP_ISLANDS[island], xs = facts.ramps.map(({ foot }) => foot[0]), ys = facts.ramps.map(({ foot }) => foot[1]), around = 16;
  makeMapChange(words, {
    island: island === 'main' ? MAIN_PLACE : HEARTH_ISLANDS.willowharbour, change: map => layRamps(map, facts),
    survey: { minX: Math.min(...xs) - around, minY: Math.min(...ys) - around, maxX: Math.max(...xs) + around, maxY: Math.max(...ys) + around },
    // The top of each ramp: nobody loses a hill, and on one of them people live.
    reaches: facts.ramps.map(({ foot: [x, y] }) => [x, y - 1]),
    closes: () => facts.ramps.flatMap(ramp => closedLanes(ramp).map(lane => [lane, ramp.foot[1] - 1] as const)),
    says: () => `${facts.ramps.length} built stairs become ramps, ${facts.trails.flatMap(trailTiles).length} tiles get a trodden trail, no tile changes its height`,
  });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
