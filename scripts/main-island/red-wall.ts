/**
 * The red wall in the desert (wiki: Roadmap/Fewer Stairs on the Main Island, wall C): a block of six steps between the desert and the western sea, which
 * one sees from far. There is no way up, and its top is shut (`collision: force_block`): neither feet nor hands nor a rope get there, up or down.
 * Its foot is row 434. South of row 436 the ground stays as it is and no tree goes there, because something else is planned.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/red-wall.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it.
 * `publish.ts --change red-wall` runs this against a world. The world needs the release that draws walls of six steps in the right order.
 * Refuses when the ground is not flat any more, and for every reason of scripts/map-change-make.ts.
 */
import { pathToFileURL } from 'node:url';
import type { MapDocumentV3 } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { changeGround, type MovedTree } from './change.js';
import { type GroundPlan, MAIN_PLACE } from './ground.js';

type Tile = readonly [x: number, y: number];
const DESERT = { minX: 290, minY: 415, maxX: 335, maxY: 450 } as const;
export const TOP = 6, WALL_FOOT = 434, LAST_ROW = 436;
/** The block, row by row: its first and last column. In the north-west it follows the coast, and the beach stays open. */
const ROWS: Readonly<Record<number, Tile>> = { 427: [317, 320], 428: [317, 320], 429: [313, 321], 430: [313, 322], 431: [311, 322], 432: [311, 322], 433: [308, 321], 434: [308, 321] };
export const blockTiles = (): Tile[] => Object.entries(ROWS).flatMap(([y, [from, to]]) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, Number(y)] as const));
const around = (tiles: readonly Tile[], far: number): Tile[] => [...new Map(tiles.flatMap(([x, y]) => Array.from({ length: (2 * far + 1) ** 2 }, (_, i): Tile => [x + i % (2 * far + 1) - far, y + Math.floor(i / (2 * far + 1)) - far])).map(tile => [tile.join(), tile])).values()];

function raise(plan: GroundPlan): void {
  const block = blockTiles();
  for (const [x, y] of block) { if (plan.level(x, y) !== 0) throw new Error(`the desert is not flat at ${x},${y} as it was drawn`); plan.set(x, y, 'desert', TOP); }
  // Bare ground at the foot, and two tiles of dry grass between that and the beach or the green.
  const near = (x: number, y: number, ground: string) => around([[x, y]], 2).some(([a, b]) => plan.groundBefore(a, b) === ground);
  for (const [x, y] of around(block, 2)) if (plan.level(x, y) === 0 && plan.ground(x, y) === 'grass') plan.set(x, y, 'savanna');
  for (const [x, y] of around(block, 1)) if (plan.level(x, y) === 0 && !near(x, y, 'grass') && !near(x, y, 'beach')) plan.set(x, y, 'desert');
}

export function buildWall(map: MapDocumentV3, tables: RowTables): { readonly document: MapDocumentV3; readonly plan: GroundPlan; readonly moved: readonly MovedTree[] } {
  return changeGround(map, tables, raise, blockTiles(), (_, y) => y <= LAST_ROW);
}

export function main(words: readonly string[]): void {
  let made: ReturnType<typeof buildWall> | undefined;
  makeMapChange(words, { island: MAIN_PLACE, survey: DESERT, reaches: [[312, 435], [307, 430], [324, 430], [315, 426]],
    change: (map, tables) => (made = buildWall(map, tables)).document, closes: blockTiles, mayBe: 'ground_on_cliff_rim (desert)', // The painter draws the rim in its own ground; the old tiles had only a green one.
    says: () => `the red wall: ${blockTiles().length} tiles rise and are shut, ${made!.moved.length} wild trees make room: ${made!.moved.map(({ kind, from, to }) => `${kind} ${from.join()} -> ${to.join()}`).join('; ')}` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
