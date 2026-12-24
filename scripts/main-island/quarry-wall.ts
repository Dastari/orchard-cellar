/**
 * The cut wall of the quarry (wiki: Roadmap/Fewer Stairs on the Main Island, wall A): the south of the hill becomes one sheer wall of four steps, thirteen
 * tiles long. The built stairs in the west still lead to the first shelf; from there three ramps wind up behind the wall to the top. The ramp in the
 * middle and the stairs above it go. It works after `ramps`, or on the stairs of before.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/quarry-wall.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it.
 * `publish.ts --change quarry-wall` runs this against a world. The world needs the release that draws walls of four steps in the right order.
 * Refuses when the hill is not as it was drawn, and for every reason of scripts/map-change-make.ts.
 */
import { pathToFileURL } from 'node:url';
import { planRamp, type CellPart, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { changeGround, type MovedTree } from './change.js';
import { type GroundPlan, key, MAIN_PLACE } from './ground.js';
import { RAMP_ISLANDS, trailTiles } from './ramps.js';

type Tile = readonly [x: number, y: number];
const HILL = { minX: 340, minY: 310, maxX: 400, maxY: 360 } as const;
/** The block behind the wall, row by row: its first and last column. */
const eastEnd = (y: number): number => y >= 344 ? 385 : y >= 342 ? 386 : y >= 334 ? 387 : y >= 332 ? 386 : 384;
const westEnd = (y: number): number => y >= 340 ? 373 : y >= 336 ? 374 : y >= 333 ? 375 : 367;
export const TOP = 4, WALL_FOOT = 345;
export const blockTiles = (): (readonly [x: number, y: number, level: number])[] => {
  const tiles: [number, number, number][] = [];
  for (let y = 330; y <= WALL_FOOT; y += 1) for (let x = westEnd(y); x <= eastEnd(y); x += 1) tiles.push([x, y, TOP]);
  // The last shelf before the top, in the lee of the block.
  for (let y = 333; y <= 335; y += 1) for (let x = 370; x < 375; x += 1) tiles.push([x, y, 3]);
  return tiles;
};
/** The first tile of each ramp, from the first shelf to the top. */
export const RAMPS: readonly Tile[] = [[363, 339], [366, 335], [371, 333]];
/** Feet have worn one way from the stairs to the top. */
export const TRAIL: readonly Tile[] = [[369, 344], [369, 341], [364, 341], [364, 340], [363, 340], [363, 336], [366, 336], [366, 333], [371, 333], [371, 331], [376, 331]];
const TRODDEN: CellPart = { slot: 'path:trodden', family: 'any' };

function raise(plan: GroundPlan): void {
  const gone = (x: number, y: number) => (y === 342 || y === 336) && x >= 372 && x <= 373, stairs = plan.transitions.filter(({ lowerTileX, lowerTileY }) => gone(lowerTileX, lowerTileY));
  if (![342, 336].every(row => stairs.some(({ lowerTileY }) => lowerTileY === row))) throw new Error('the quarry hill is not as it was drawn');
  for (const [x, y, level] of blockTiles()) { if (plan.level(x, y) > level) throw new Error(`the quarry hill is higher at ${x},${y} than it was drawn`); if (plan.level(x, y) < level) plan.set(x, y, plan.level(x, y) > 0 ? plan.biome(x, y) : 'highland', level); }
  plan.transitions = plan.transitions.filter(one => !stairs.includes(one));
  for (const [tileX, tileY] of RAMPS) {
    const way = planRamp({ width: plan.map.width, height: plan.map.height, elevationAt: (x, y) => plan.level(x, y) }, { tileX, tileY });
    if ('refused' in way || way.cells.length > 0) throw new Error(`no ramp fits at ${tileX},${tileY}: ${'refused' in way ? way.refused : 'the wall is too high'}`);
    plan.transitions = [...plan.transitions, ...way.transitions];
  }
}

export function buildWall(map: MapDocumentV3, tables: RowTables): { readonly document: MapDocumentV3; readonly plan: GroundPlan; readonly moved: readonly MovedTree[] } {
  const { document, plan, moved } = changeGround(map, tables, raise), cells = { ...document.cells };
  // The trail of `ramps` led straight up where the wall is now.
  for (const [x, y] of trailTiles(RAMP_ISLANDS.main.trails[0]!)) {
    const was = cells[key(x, y)]; if (was?.parts === undefined) continue;
    const { parts, ...rest } = was, left = parts.filter(({ slot }) => slot !== TRODDEN.slot);
    if (left.length > 0) cells[key(x, y)] = { ...rest, parts: left }; else if (Object.keys(rest).length > 0) cells[key(x, y)] = rest; else delete cells[key(x, y)];
  }
  for (const [x, y] of trailTiles(TRAIL)) { const was = cells[key(x, y)] ?? {}; cells[key(x, y)] = { ...was, parts: [...was.parts ?? [], TRODDEN] }; }
  return { document: { ...document, cells }, plan, moved };
}

/** Ground of the hill that is the edge of a cliff now, also where the middle ramp ended: people stand behind it, not on it. */
export function newEdges(plan: GroundPlan): Tile[] {
  return [[372, 341], ...blockTiles().filter(([x, y]) => [[0, 1], [1, 0], [-1, 0], [0, -1]].some(([dx, dy]) => plan.level(x + dx!, y + dy!) < plan.level(x, y))).map(([x, y]) => [x, y] as const)];
}

export function main(words: readonly string[]): void {
  let made: ReturnType<typeof buildWall> | undefined;
  makeMapChange(words, { island: MAIN_PLACE, survey: HILL, reaches: [...RAMPS.map(([x, y]) => [x, y - 1] as const), [380, 338], [380, 343]],
    change: (map, tables) => (made = buildWall(map, tables)).document, closes: () => newEdges(made!.plan),
    says: () => `the cut wall of the quarry: ${made!.plan.changed().length} tiles rise, three ramps, ${made!.moved.length} wild trees make room: ${made!.moved.map(({ kind, from, to }) => `${kind} ${from.join()} -> ${to.join()}`).join('; ')}` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
