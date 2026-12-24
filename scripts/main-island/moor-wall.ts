/**
 * The head of the moor (wiki: Roadmap/Fewer Stairs on the Main Island, wall B): a block of five steps that stands alone on the open moor, with one way up
 * in its south that winds first to the right and then back to the left, three tiles wide. Today the ground there is flat.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/moor-wall.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it.
 * `publish.ts --change moor-wall` runs this against a world. The world needs the release that draws walls of five steps in the right order.
 * Refuses when the ground is not flat any more, and for every reason of scripts/map-change-make.ts.
 */
import { pathToFileURL } from 'node:url';
import { planTrail, windingLine, type CellPart, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { changeGround, type MovedTree } from './change.js';
import { type GroundPlan, key, MAIN_PLACE } from './ground.js';
import { trailTiles } from './ramps.js';

type Tile = readonly [x: number, y: number];
const MOOR = { minX: 436, minY: 325, maxX: 500, maxY: 366 } as const;
export const TOP = 5, WALL_FOOT = 350;
/** The block, row by row: its first and last column. The way up is cut out of its south-west. */
const westEnd = (y: number): number => y < 337 ? 457 : y < 339 ? 455 : y < 347 ? 453 : 456;
const eastEnd = (y: number): number => y < 338 ? 473 : y < 345 ? 475 : y < 348 ? 476 : 475;
export const blockTiles = (): Tile[] => { const tiles: Tile[] = []; for (let y = 336; y <= WALL_FOOT; y += 1) for (let x = westEnd(y); x <= eastEnd(y); x += 1) tiles.push([x, y]); return tiles; };
/** The foot of the way up, and what it needs: 13 tiles from side to side, and three lanes of ground wide. */
export const WAY = { foot: { tileX: 455, tileY: WALL_FOOT }, steps: TOP, across: 13, width: 3 } as const;
/** Feet have worn one line from the moor to the head. */
export const TRAIL: readonly Tile[] = [[452, 351], [452, 349], [467, 349], [467, 346], [456, 346]];
const TRODDEN: CellPart = { slot: 'path:trodden', family: 'any' };

function raise(plan: GroundPlan): void {
  for (const [x, y] of blockTiles()) { if (plan.level(x, y) !== 0) throw new Error(`the moor is not flat at ${x},${y} as it was drawn`); plan.set(x, y, plan.biome(x, y), TOP); }
  const way = planTrail({ width: plan.map.width, height: plan.map.height, elevationAt: (x, y) => plan.level(x, y) }, windingLine(WAY.foot, WAY), WAY);
  if ('refused' in way) throw new Error(`the way up does not fit: ${way.refused}`);
  for (const { tileX, tileY, elevation } of way.cells) plan.set(tileX, tileY, plan.biome(tileX, tileY), elevation);
  plan.transitions = [...plan.transitions, ...way.transitions];
}

export function buildWall(map: MapDocumentV3, tables: RowTables): { readonly document: MapDocumentV3; readonly plan: GroundPlan; readonly moved: readonly MovedTree[] } {
  const { document, plan, moved } = changeGround(map, tables, raise), cells = { ...document.cells };
  for (const [x, y] of trailTiles(TRAIL)) { const was = cells[key(x, y)] ?? {}; cells[key(x, y)] = { ...was, parts: [...was.parts ?? [], TRODDEN] }; }
  return { document: { ...document, cells }, plan, moved };
}

/** Raised ground beside lower ground is the edge of a cliff: people stand behind it, not on it. */
export const newEdges = (plan: GroundPlan): Tile[] => plan.changed().filter(([x, y]) => [[0, 1], [1, 0], [-1, 0], [0, -1]].some(([dx, dy]) => plan.level(x + dx!, y + dy!) < plan.level(x, y)));

export function main(words: readonly string[]): void {
  let made: ReturnType<typeof buildWall> | undefined;
  makeMapChange(words, { island: MAIN_PLACE, survey: MOOR, reaches: [TRAIL[3]!, TRAIL.at(-1)!, [456, 342], [472, 347], [465, 338]],
    change: (map, tables) => (made = buildWall(map, tables)).document, closes: () => newEdges(made!.plan),
    says: () => `the head of the moor: ${made!.plan.changed().length} tiles rise, one winding way of five steps, ${made!.moved.length} wild trees make room: ${made!.moved.map(({ kind, from, to }) => `${kind} ${from.join()} -> ${to.join()}`).join('; ')}` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
