/** Where somebody on foot gets to from the landing, and the pockets nobody gets into. Pure: reads and writes nothing. */
import { liveMapObjectCollisionObstacles } from '../../packages/engine/src/live-map-runtime.js';
import { collisionMapForCompiledMapDocument, compileMapDocument, createTileWalker, terrainDocumentForMapV3, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { inIsland, ISLAND } from './ground.js';

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
export interface OnFoot { readonly reached: ReadonlySet<string>; stand(x: number, y: number): boolean }
export function onFoot(map: MapDocumentV3): OnFoot {
  const walker = createTileWalker(collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))), liveMapObjectCollisionObstacles(map)), { tileX, tileY } = ISLAND.arrival, way: (readonly [number, number])[] = [[tileX, tileY]], reached = new Set([`${tileX},${tileY}`]);
  for (const [x, y] of way) for (const [dx, dy] of STEPS) { const at = `${x + dx},${y + dy}`; if (inIsland(x + dx, y + dy) && !reached.has(at) && walker.walk(x, y, dx, dy)) { reached.add(at); way.push([x + dx, y + dy]); } }
  return { reached, stand: walker.stand };
}
/** Tiles with room for somebody that nobody can walk to, and that were no such pocket before: a closed corner looks like open ground and is not. */
export function newPockets(before: OnFoot, after: OnFoot): string[] {
  const found: string[] = [], shut = ({ reached, stand }: OnFoot, x: number, y: number) => !reached.has(`${x},${y}`) && stand(x, y);
  for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) if (inIsland(x, y) && shut(after, x, y) && !shut(before, x, y)) found.push(`${x},${y}`);
  return found;
}
