/** Where somebody on foot gets to from the landing, and the pockets nobody gets into. Pure: reads and writes nothing. */
import { liveMapObjectCollisionObstacles } from '../../packages/engine/src/live-map-runtime.js';
import {
  climbTile, collisionMapForCompiledMapDocument, compileMapDocument, createTileWalker, findClimbDownLanding,
  findClimbUpLanding, findRopePlace, movePlayer, PLAYER_HITBOX_FOOT_OFFSET, resolvedMapBiomeAt,
  ROPE_STEPS_FROM_ABOVE, terrainDocumentForMapV3, TILE_SIZE_FIXED,
  type CollisionMap, type CollisionObstacle, type Direction, type EncounterContentDefinition,
  type MapDocumentV3, type PlayerState, type Vec2Fixed,
} from '../../packages/sim/src/index.js';
import { inIsland, ISLAND, readCinderGround, type Tile } from './ground.js';

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const CLIMB_DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]] as const;
export interface OnFoot { readonly reached: ReadonlySet<string>; stand(x: number, y: number): boolean }
export function onFootFrom(map: MapDocumentV3, starts: readonly Tile[], stop?: (x: number, y: number) => boolean): OnFoot {
  const walker = createTileWalker(collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))), liveMapObjectCollisionObstacles(map));
  const way: Tile[] = [], reached = new Set<string>();
  for (const [tileX, tileY] of starts) {
    const at = `${tileX},${tileY}`;
    if (inIsland(tileX, tileY) && !reached.has(at) && walker.stand(tileX, tileY) && stop?.(tileX, tileY) !== true) { reached.add(at); way.push([tileX, tileY]); }
  }
  for (const [x, y] of way) for (const [dx, dy] of STEPS) {
    const at = `${x + dx},${y + dy}`;
    if (inIsland(x + dx, y + dy) && !reached.has(at) && stop?.(x + dx, y + dy) !== true && walker.walk(x, y, dx, dy)) { reached.add(at); way.push([x + dx, y + dy]); }
  }
  return { reached, stand: walker.stand };
}
export interface ClimbChecker {
  reach(starts: readonly Tile[], options: { readonly maxClimbSteps: number; readonly climbingRope: boolean; readonly stop?: (x: number, y: number) => boolean }): ReadonlySet<string>;
}
/**
 * Builds a reusable reachability checker on Cinderwake covering walking, climbing down any wall, climbing up walls of
 * at most `maxClimbSteps` without a rope, and throwing/lowering a climbing rope (up to 8 steps).
 */
export function createClimbChecker(map: MapDocumentV3): ClimbChecker {
  const cmap = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map)));
  const obstacles = liveMapObjectCollisionObstacles(map);
  const walker = createTileWalker(cmap, obstacles);
  const ground = readCinderGround(map);
  const buckets = new Map<number, CollisionObstacle[]>();
  for (const obstacle of obstacles) {
    const x0 = Math.floor(obstacle.left / TILE_SIZE_FIXED) - 1, x1 = Math.floor(obstacle.right / TILE_SIZE_FIXED) + 1;
    const y0 = Math.floor(obstacle.top / TILE_SIZE_FIXED) - 1, y1 = Math.floor(obstacle.bottom / TILE_SIZE_FIXED) + 1;
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
      const idx = y * cmap.width + x;
      let list = buckets.get(idx);
      if (list === undefined) { list = []; buckets.set(idx, list); }
      list.push(obstacle);
    }
  }
  const localMap = (x: number, y: number): CollisionMap => {
    const found = new Set<CollisionObstacle>();
    for (let dy = -3; dy <= 3; dy += 1) for (let dx = -3; dx <= 3; dx += 1) {
      for (const obstacle of buckets.get((y + dy) * cmap.width + (x + dx)) ?? []) found.add(obstacle);
    }
    return { ...cmap, obstacles: [...found] };
  };
  const middle = (tileX: number, tileY: number): Vec2Fixed => ({
    x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
    y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 + PLAYER_HITBOX_FOOT_OFFSET,
  });
  const pushToEdge = (tileX: number, tileY: number, direction: Direction, local: CollisionMap): Vec2Fixed => {
    let player = { position: middle(tileX, tileY), facing: direction, moving: true, location: 'overworld' } as unknown as PlayerState;
    for (let step = 0; step < 60; step += 1) {
      const next = movePlayer(player, direction, local);
      if (next.position.x === player.position.x && next.position.y === player.position.y) break;
      const [cx, cy] = climbTile(next.position);
      if (Math.abs(cx - tileX) > 2 || Math.abs(cy - tileY) > 2) break;
      player = next;
    }
    return player.position;
  };
  return {
    reach(starts, { maxClimbSteps, climbingRope, stop }) {
      const reached = new Set<string>(), way: Tile[] = [];
      const visit = (x: number, y: number) => {
        const at = `${x},${y}`;
        if (inIsland(x, y) && !reached.has(at) && stop?.(x, y) !== true) { reached.add(at); way.push([x, y]); }
      };
      for (const [tileX, tileY] of starts) if (walker.stand(tileX, tileY)) visit(tileX, tileY);
      for (const [x, y] of way) {
        const level = ground.level(x, y);
        for (const [dir, dx, dy] of CLIMB_DIRS) {
          if (inIsland(x + dx, y + dy) && !reached.has(`${x + dx},${y + dy}`) && stop?.(x + dx, y + dy) !== true && walker.walk(x, y, dx, dy)) {
            visit(x + dx, y + dy);
          }
          if (maxClimbSteps <= 0 && !climbingRope) continue;
          if (ground.level(x + dx, y + dy) === level && ground.level(x + 2 * dx, y + 2 * dy) === level && ground.level(x + 3 * dx, y + 3 * dy) === level) continue;
          const local = localMap(x, y), edge = pushToEdge(x, y, dir, local), [ex, ey] = climbTile(edge);
          if (stop?.(ex, ey) === true) continue;
          const down = findClimbDownLanding(edge, dir, local);
          if (down !== null) { const [ux, uy] = climbTile(down); visit(ux, uy); }
          let up = maxClimbSteps > 0 ? findClimbUpLanding(edge, dir, local, () => maxClimbSteps) : null;
          if (up === null && climbingRope) {
            const rope = findRopePlace(edge, dir, local, ROPE_STEPS_FROM_ABOVE);
            if (rope !== null) up = findClimbUpLanding(edge, dir, local, () => rope.steps);
          }
          if (up !== null) { const [ux, uy] = climbTile(up); visit(ux, uy); }
        }
      }
      return reached;
    },
  };
}
export function onFootWithClimbingFrom(
  map: MapDocumentV3,
  starts: readonly Tile[],
  options: { readonly maxClimbSteps: number; readonly climbingRope: boolean; readonly stop?: (x: number, y: number) => boolean },
): ReadonlySet<string> {
  return createClimbChecker(map).reach(starts, options);
}
export function onFoot(map: MapDocumentV3): OnFoot {
  return onFootFrom(map, [[ISLAND.arrival.tileX, ISLAND.arrival.tileY]]);
}
/** Tiles reachable by landing a boat on a flat black sand shore (adjacent to sea at elevation 0). */
export function onFootFromBoatShores(map: MapDocumentV3): OnFoot {
  const landings: Tile[] = [];
  for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) {
    if (resolvedMapBiomeAt(map, x, y) !== 'black_beach' || (map.cells[`${x},${y}`]?.elevation ?? 0) !== 0) continue;
    if (STEPS.some(([dx, dy]) => resolvedMapBiomeAt(map, x + dx, y + dy) === 'water')) landings.push([x, y]);
  }
  return onFootFrom(map, landings);
}
/** Tiles with room for somebody that nobody can walk to, and that were no such pocket before: a closed corner looks like open ground and is not. */
export function newPockets(before: OnFoot, after: OnFoot, boatReached?: ReadonlySet<string>): string[] {
  const found: string[] = [], shut = ({ reached, stand }: OnFoot, x: number, y: number, extra?: ReadonlySet<string>) => !reached.has(`${x},${y}`) && extra?.has(`${x},${y}`) !== true && stand(x, y);
  for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) if (inIsland(x, y) && shut(after, x, y, boatReached) && !shut(before, x, y)) found.push(`${x},${y}`);
  return found;
}
type Fight = Pick<EncounterContentDefinition, 'id' | 'tileX' | 'tileY' | 'elevation' | 'members'>;
/** Fights whose ground on the island has another height than their row says: whoever guards there would stand idle. */
export function misplacedFights(fights: Iterable<Fight>, level: (x: number, y: number) => number): string[] {
  return [...fights].filter(({ tileX, tileY }) => inIsland(tileX, tileY)).flatMap(({ id, tileX, tileY, elevation, members }) => {
    const heights = new Set([{ tileX, tileY }, ...members].map(at => level(at.tileX, at.tileY)));
    return heights.size === 1 && heights.has(elevation) ? [] : [`${id} needs elevation ${[...heights].join(' and ')}, not ${elevation}`];
  });
}
type Row = Readonly<Record<string, unknown>>;
/** Guards of these fights that are not at home right now. New ground could cut them off from it, and then they never get back. */
export function guardsAway(fights: Iterable<Fight>, npcs: readonly Row[]): string[] {
  const homes = new Set([...fights].filter(({ tileX, tileY }) => inIsland(tileX, tileY)).flatMap(({ members }) => members.map(({ tileX, tileY }) => `${tileX},${tileY}`))), tile = (value: unknown) => Math.floor(Number(value) / TILE_SIZE_FIXED);
  return npcs.filter(row => Number(row.spaceId ?? 0) === 0 && homes.has(`${tile(row.homeX)},${tile(row.homeY)}`) && (row.x !== row.homeX || row.y !== row.homeY)).map(row => `${String(row.displayName || row.kind)} is at ${tile(row.x)},${tile(row.y)}, at home at ${tile(row.homeX)},${tile(row.homeY)}`);
}
