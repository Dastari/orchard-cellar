/**
 * Proves a draft before anybody looks at it: every place and crossing is reached on foot from one landing, nothing but the crossings leads from one zone into another,
 * nothing hangs in the air, no river breaks off, and nobody gets stuck. All crossings are open to everybody; cliffs and rivers part the zones all the same.
 * Climbing down a cliff counts as walking for "nobody gets stuck" and not for "nothing else leads out": whoever climbs has earned it.
 */
import { collisionMapForCompiledMapDocument, compileMapDocument, resolvedMapBiomeAt, terrainDocumentForMapV3, type CollisionMap } from '@orchard/sim';
import { createTileWalker, groundWithoutWayOut } from '../../packages/sim/src/map-change.js';
import { surveyMapDocument } from '../../packages/sim/src/terrain-survey.js';
import type { LandDraft } from './draft.js';
import { alongLine, type LandPlan } from './plan.js';

export interface DraftFault { readonly kind: 'not_reached' | 'hole' | 'stuck' | 'floats' | 'broken' | 'drawing'; readonly what: string; readonly tileX: number; readonly tileY: number; readonly tiles: number }
const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

export function checkDraft(plan: LandPlan, zoneIds: readonly string[], { document, box, zones, crossings }: LandDraft): { readonly faults: readonly DraftFault[]; readonly reached: Uint8Array; readonly walkable: number } {
  const { width, height } = document, compiled = compileMapDocument(terrainDocumentForMapV3(document)), collision: CollisionMap = collisionMapForCompiledMapDocument(compiled), walker = createTileWalker(collision);
  const drafted = zoneIds.map((zone) => plan.zones.findIndex(({ id }) => id === zone)), faults: DraftFault[] = [], local = ([x, y]: readonly [number, number]): [number, number] => [x - box.left, y - box.top];
  const say = (kind: DraftFault['kind'], what: string, [x, y]: readonly [number, number], tiles = 1) => { faults.push({ kind, what, tileX: x + box.left, tileY: y + box.top, tiles }); };
  const reach = (from: readonly [number, number], closed: ReadonlySet<number>): Uint8Array => {
    const seen = new Uint8Array(width * height), queue = [from[1] * width + from[0]]; seen[queue[0]!] = 1;
    for (const index of queue) { const x = index % width, y = (index - x) / width; for (const [dx, dy] of STEPS) { const next = index + dy * width + dx; if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height || seen[next] === 1 || closed.has(next) || !walker.walk(x, y, dx, dy)) continue; seen[next] = 1; queue.push(next); } }
    return seen;
  };
  const near = (seen: Uint8Array, [x, y]: readonly [number, number], far: number): boolean => { for (let dy = -far; dy <= far; dy += 1) for (let dx = -far; dx <= far; dx += 1) if (seen[(y + dy) * width + x + dx] === 1) return true; return false; };
  const openAt = ([lx, ly]: readonly [number, number]): [number, number] => { for (let far = 0; far < 14; far += 1) { const found = [[0, 0], [0, -far], [far, 0], [-far, 0], [0, far], [far, far], [-far, -far]].find(([dx, dy]) => walker.stand(lx + dx!, ly + dy!)); if (found !== undefined) return [lx + found[0]!, ly + found[1]!]; } return [lx, ly]; };
  const landing = plan.landings.find(({ zone }) => zoneIds.includes(zone)) ?? plan.places.find(({ zone }) => zoneIds.includes(zone))!, start = openAt(local(landing.at));
  const all = reach(start, new Set()); let walkable = 0; for (let i = 0; i < all.length; i += 1) if (all[i] === 1 && drafted.includes(zones[i]!)) walkable += 1;
  for (const place of plan.places) if (zoneIds.includes(place.zone) && !near(all, local(place.at), 2)) say('not_reached', place.id, local(place.at));
  for (const landing of plan.landings) if (zoneIds.includes(landing.zone) && !near(all, local(landing.at), 8)) say('not_reached', landing.id, local(landing.at));
  for (const { id, at, between } of plan.crossings) {
    if (!between.some((name) => zoneIds.includes(name))) continue;
    const sides = between.map((name) => plan.zones.findIndex((zone) => zone.id === name)), tiles = crossings.get(id), [x, y] = local(at);
    if (tiles === undefined) { say('not_reached', `${id} was not laid`, [x, y]); continue; }
    for (const side of sides) {
      let over = false; for (let dy = -20; dy <= 20 && !over; dy += 1) for (let dx = -20; dx <= 20; dx += 1) { const i = (y + dy) * width + x + dx; if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height && zones[i] === side && all[i] === 1) { over = true; break; } }
      if (!over) say('not_reached', `${plan.zones[side]!.id} from ${id}`, [x, y]);
    }
  }
  // With the crossings shut nothing of the other zones may be left. A border wanders a tile or two into the next zone, so only ground well inside counts.
  const closed = new Set([...crossings.values()].flat());
  drafted.forEach((own, n) => {
    const place = plan.places.find((one) => one.zone === zoneIds[n]), without = reach(place === undefined ? start : openAt(local(place.at)), closed);
    const deep = (i: number): boolean => { const x = i % width, y = Math.floor(i / width); for (let dy = -3; dy <= 3; dy += 1) for (let dx = -3; dx <= 3; dx += 1) if (zones[(y + dy) * width + x + dx] === own) return false; return true; };
    const holes = new Map<number, number[]>(); for (let i = 0; i < without.length; i += 1) if (without[i] === 1 && zones[i]! >= 0 && zones[i] !== own && deep(i)) holes.set(zones[i]!, [...holes.get(zones[i]!) ?? [], i]);
    for (const [zone, tiles] of holes) say('hole', `from ${zoneIds[n]} into ${plan.zones[zone]!.id}`, [tiles[0]! % width, Math.floor(tiles[0]! / width)], tiles.length);
  });
  for (const { tiles, entered, level } of groundWithoutWayOut(collision, walker, [start])) if (entered) say('stuck', `level ${level}`, tiles[0]!, tiles.length);
  // Boards end on land or on other boards, and steps begin and end on ground.
  for (let i = 0; i < all.length; i += 1) if (resolvedMapBiomeAt(document, i % width, Math.floor(i / width)) === 'paving' && all[i] !== 1) say('floats', 'boards nobody gets to', [i % width, Math.floor(i / width)]);
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of document.transitions) if (!walker.stand(lowerTileX, lowerTileY) || !walker.stand(upperTileX, upperTileY)) say('floats', 'a step without ground', [lowerTileX, lowerTileY]);
  // A river is one water from end to end, also at the foot of a fall and under boards. Water that joins the sea has arrived.
  const wet = (i: number): boolean => { const cell = document.cells[`${i % width},${Math.floor(i / width)}`]; return cell !== undefined && (cell.surface === 'water' || cell.parts?.some(({ slot }) => slot === 'water') === true); }, water = new Int32Array(width * height).fill(-1);
  let waters = 0; for (let i = 0; i < water.length; i += 1) if (water[i] === -1 && wet(i)) {
    const queue = [i]; water[i] = waters; for (const index of queue) for (const [dx, dy] of STEPS) { const x = index % width + dx, y = Math.floor(index / width) + dy, next = y * width + x; if (x >= 0 && x < width && y >= 0 && y < height && water[next] === -1 && wet(next)) { water[next] = waters; queue.push(next); } } waters += 1;
  }
  const atSea = (i: number): boolean => { for (let dy = -10; dy <= 10; dy += 1) for (let dx = -10; dx <= 10; dx += 1) if (document.cells[`${i % width + dx},${Math.floor(i / width) + dy}`] === undefined) return true; return false; };
  for (const { id, width: wide, line } of plan.rivers) {
    const own = new Set<number>(), done = new Set<string>(); alongLine(line, wide / 2 + 1, box, (i) => { if (water[i]! >= 0) own.add(i); });
    for (const i of own) for (let dy = -10; dy <= 10; dy += 1) for (let dx = -10; dx <= 10; dx += 1) {
      const x = i % width + dx, y = Math.floor(i / width) + dy, other = x >= 0 && x < width && y >= 0 && y < height ? water[y * width + x]! : -1, pair = `${water[i]!},${other}`;
      if (other <= water[i]! || done.has(pair) || !own.has(y * width + x) || atSea(i)) continue; done.add(pair); say('broken', `${id} breaks off`, [i % width, Math.floor(i / width)]);
    }
  }
  // Water comes down only where it falls towards us, and there it is a fall.
  for (let i = 0; i < water.length - width; i += 1) if (water[i]! >= 0 && water[i + width]! >= 0) { const here = document.cells[`${i % width},${Math.floor(i / width)}`]!, below = document.cells[`${i % width},${Math.floor(i / width) + 1}`]!; if ((here.elevation ?? 0) > (below.elevation ?? 0) && here.biome !== 'waterfall') say('drawing', 'water comes down without a fall', [i % width, Math.floor(i / width)]); }
  // The old tile art could not join every ground with every other; a painted land can.
  const drawn = new Set(['ground_border_missing', 'ground_on_cliff_rim', 'ground_too_thin']);
  for (const { kind, detail, tileX, tileY, tiles } of surveyMapDocument(document)) if (!drawn.has(kind)) say('drawing', `${kind}: ${detail}`, [tileX, tileY], tiles.length);
  return { faults, reached: all, walkable };
}
