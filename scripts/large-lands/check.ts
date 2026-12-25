/**
 * Proves a draft before anybody looks at it: every place and crossing is reached on foot from the landing, nothing but the crossings leads into another zone,
 * nothing hangs in the air, and nobody gets stuck. All crossings are open to everybody; cliffs and rivers part the zones all the same.
 * Climbing down a cliff counts as walking for "nobody gets stuck" and not for "nothing else leads out": whoever climbs has earned it.
 */
import { collisionMapForCompiledMapDocument, compileMapDocument, resolvedMapBiomeAt, terrainDocumentForMapV3, type CollisionMap } from '@orchard/sim';
import { createTileWalker, groundWithoutWayOut } from '../../packages/sim/src/map-change.js';
import { surveyMapDocument } from '../../packages/sim/src/terrain-survey.js';
import type { LandDraft } from './draft.js';
import type { LandPlan } from './plan.js';

export interface DraftFault { readonly kind: 'not_reached' | 'hole' | 'stuck' | 'floats' | 'drawing'; readonly what: string; readonly tileX: number; readonly tileY: number; readonly tiles: number }
const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

export function checkDraft(plan: LandPlan, zoneId: string, { document, box, zones, crossings }: LandDraft): { readonly faults: readonly DraftFault[]; readonly reached: Uint8Array; readonly walkable: number } {
  const { width, height } = document, compiled = compileMapDocument(terrainDocumentForMapV3(document)), collision: CollisionMap = collisionMapForCompiledMapDocument(compiled), walker = createTileWalker(collision);
  const own = plan.zones.findIndex(({ id }) => id === zoneId), faults: DraftFault[] = [], local = ([x, y]: readonly [number, number]): [number, number] => [x - box.left, y - box.top];
  const say = (kind: DraftFault['kind'], what: string, [x, y]: readonly [number, number], tiles = 1) => { faults.push({ kind, what, tileX: x + box.left, tileY: y + box.top, tiles }); };
  const reach = (from: readonly [number, number], closed: ReadonlySet<number>): Uint8Array => {
    const seen = new Uint8Array(width * height), queue = [from[1] * width + from[0]]; seen[queue[0]!] = 1;
    for (const index of queue) { const x = index % width, y = (index - x) / width; for (const [dx, dy] of STEPS) { const next = index + dy * width + dx; if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height || seen[next] === 1 || closed.has(next) || !walker.walk(x, y, dx, dy)) continue; seen[next] = 1; queue.push(next); } }
    return seen;
  };
  const near = (seen: Uint8Array, [x, y]: readonly [number, number], far: number): boolean => { for (let dy = -far; dy <= far; dy += 1) for (let dx = -far; dx <= far; dx += 1) if (seen[(y + dy) * width + x + dx] === 1) return true; return false; };
  const spot = plan.landings.find(({ zone }) => zone === zoneId)!, [lx, ly] = local(spot.at);
  let start: [number, number] = [lx, ly]; for (let far = 0; far < 12; far += 1) { const found = [[0, 0], [0, -far], [far, 0], [-far, 0], [0, far]].find(([dx, dy]) => walker.stand(lx + dx!, ly + dy!)); if (found !== undefined) { start = [lx + found[0]!, ly + found[1]!]; break; } }
  const all = reach(start, new Set()); let walkable = 0; for (let i = 0; i < all.length; i += 1) if (all[i] === 1 && zones[i] === own) walkable += 1;
  for (const place of plan.places) if (place.zone === zoneId && !near(all, local(place.at), 2)) say('not_reached', place.id, local(place.at));
  for (const { id, at, between } of plan.crossings) {
    if (!between.includes(zoneId)) continue;
    const other = plan.zones.findIndex((zone) => zone.id === between.find((name) => name !== zoneId)), tiles = crossings.get(id), [x, y] = local(at);
    if (tiles === undefined) { say('not_reached', `${id} was not laid`, [x, y]); continue; }
    let over = false; for (let dy = -16; dy <= 16 && !over; dy += 1) for (let dx = -16; dx <= 16; dx += 1) { const i = (y + dy) * width + x + dx; if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height && zones[i] === other && all[i] === 1) { over = true; break; } }
    if (!over) say('not_reached', `far side of ${id}`, [x, y]);
  }
  // With the crossings shut nothing of the other zones may be left. A border wanders a tile or two into the next zone, so only ground well inside counts.
  const without = reach(start, new Set([...crossings.values()].flat()));
  const deep = (i: number): boolean => { const x = i % width, y = Math.floor(i / width); for (let dy = -3; dy <= 3; dy += 1) for (let dx = -3; dx <= 3; dx += 1) if (zones[(y + dy) * width + x + dx] === own) return false; return true; };
  const holes = new Map<number, number[]>(); for (let i = 0; i < without.length; i += 1) if (without[i] === 1 && zones[i]! >= 0 && zones[i] !== own && deep(i)) holes.set(zones[i]!, [...holes.get(zones[i]!) ?? [], i]);
  for (const [zone, tiles] of holes) say('hole', `into ${plan.zones[zone]!.id}`, [tiles[0]! % width, Math.floor(tiles[0]! / width)], tiles.length);
  for (const { tiles, entered, level } of groundWithoutWayOut(collision, walker, [start])) if (entered) say('stuck', `level ${level}`, tiles[0]!, tiles.length);
  // Boards end on land or on other boards, and steps begin and end on ground.
  for (let i = 0; i < all.length; i += 1) if (resolvedMapBiomeAt(document, i % width, Math.floor(i / width)) === 'paving' && all[i] !== 1) say('floats', 'boards nobody gets to', [i % width, Math.floor(i / width)]);
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of document.transitions) if (!walker.stand(lowerTileX, lowerTileY) || !walker.stand(upperTileX, upperTileY)) say('floats', 'a step without ground', [lowerTileX, lowerTileY]);
  // The old tile art could not join every ground with every other; a painted land can.
  const drawn = new Set(['ground_border_missing', 'ground_on_cliff_rim', 'ground_too_thin']);
  for (const { kind, detail, tileX, tileY, tiles } of surveyMapDocument(document)) if (!drawn.has(kind)) say('drawing', `${kind}: ${detail}`, [tileX, tileY], tiles.length);
  return { faults, reached: all, walkable };
}
