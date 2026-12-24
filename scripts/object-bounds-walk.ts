/**
 * Walks a player over the whole island, pixel by pixel, from every place the game puts a player, and reports what the
 * objects seal off, open up or leave as a slit.
 *
 *   npx tsx scripts/object-bounds-walk.ts --map=<live-map.json> [--save=<file>] [--compare=<file>]
 *
 * `--save` keeps the walked area; `--compare` lists the tiles a player could reach in that file and cannot reach now,
 * and the other way round. Movement across terrain uses the game's own step rule.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  authoredMapObstacles, bootstrapContentRegistry, movementPositionAllowed, positionCollides, runtimeActorCollision, runtimeResourceObstacle, runtimeSpacePortalPlans, serializeMapDocumentV3,
  JOIN_BOUNDS, objectBounds, FIXED_UNITS_PER_PIXEL as U, LIVE_ISLAND_MAP_ID, type CollisionMap, type CollisionObstacle, type ContentRegistry, type MapDocumentV3,
} from '@orchard/sim';
import { mapObjectConnectionMasks } from '@orchard/sim/connected-objects';
import { placedKind, serverLiveIslandReference } from '../packages/studio/src/world-chunks/server-reference.js';

export interface SourcedObstacle { readonly sourceId: string; readonly obstacle: CollisionObstacle }
export function islandCollision(mapPath: string, authored: (document: MapDocumentV3, registry: ContentRegistry) => readonly SourcedObstacle[] = (document, registry) => authoredMapObstacles(document, 'ground', registry)) {
  const registry = bootstrapContentRegistry(), document = JSON.parse(readFileSync(mapPath, 'utf8')) as MapDocumentV3;
  // The compiled island is kept by revision and hash: two maps of one revision need different hashes, or the second gets the ground of the first.
  const documentJson = serializeMapDocumentV3(document), contentHash = createHash('sha256').update(documentJson).digest('hex');
  const reference = serverLiveIslandReference({ mapId: LIVE_ISLAND_MAP_ID, revision: document.revision, contentHash, documentJson }, registry);
  const composed = reference.composed.ground, own = authoredMapObstacles(reference.document, 'ground', registry);
  const placements = new Map((reference.document.resourcePlacements ?? []).map(placement => [placement.id, placement]));
  const sources: SourcedObstacle[] = (composed.obstacles ?? []).slice(0, (composed.obstacles ?? []).length - own.length).map((obstacle, index) => ({ sourceId: `island:${index}`, obstacle }));
  for (const resource of reference.resources) {
    if (resource.suppressed) continue;
    const { tileX, tileY } = resource.effectiveTile, kind = placedKind(resource, placements), obstacle = runtimeResourceObstacle(registry, { kind }, tileX, tileY);
    if (obstacle !== null) sources.push({ sourceId: `resource:${kind}:${resource.id}`, obstacle });
  }
  sources.push(...authored(reference.document, registry));
  const map = runtimeActorCollision(registry, { ...composed, obstacles: sources.map(source => source.obstacle) }, { kind: 'placement', medium: 'ground' }, 0n);
  return { registry, document: reference.document, map, water: reference.composed.water, sources };
}
/** The smallest stretch of ground that counts as land of its own: 60 tiles. */
const LAND_PIXELS = 60 * 256;
/** The positions a player may take: 1 blocked by an object, 2 reached, 3 a pocket nobody can walk into, 0 not looked at. */
export function walkMap(map: CollisionMap, seeds: readonly { readonly x: number; readonly y: number }[], everyLand = false): { readonly size: number; readonly state: Uint8Array; readonly areas: readonly number[] } {
  const size = map.width * 16, state = new Uint8Array(size * size);
  for (const o of map.obstacles ?? []) {
    const x0 = Math.max(0, Math.floor(o.left / U) - 3), x1 = Math.min(size - 1, Math.ceil((o.right + 1) / U) + 3);
    for (let y = Math.max(0, Math.floor(o.top / U) + 7), y1 = Math.min(size - 1, Math.ceil((o.bottom + 1) / U) + 11); y <= y1; y += 1) state.fill(1, y * size + x0, y * size + x1 + 1);
  }
  const bare = { ...map, obstacles: [] }, width = map.width, height = map.height, open = new Uint8Array(width * height), strides = (map.terrainPlaneBlocked?.length ?? 0) / (width * height);
  const clear = (index: number) => {
    if (map.blocked[index] !== 0) return false;
    for (let plane = 0; plane < strides; plane += 1) if (map.terrainPlaneBlocked![plane * width * height + index] === 1) return false;
    return true;
  };
  for (let y = 1; y < height - 1; y += 1) for (let x = 1; x < width - 1; x += 1) {
    const elevation = map.elevations?.[y * width + x] ?? 0;
    let all = true;
    for (let dy = -1; dy <= 1 && all; dy += 1) for (let dx = -1; dx <= 1 && all; dx += 1) { const index = (y + dy) * width + x + dx; all = clear(index) && (map.elevations?.[index] ?? 0) === elevation; }
    if (all && map.clearance === undefined) open[y * width + x] = 1;
  }
  let stack = new Int32Array(1 << 22), length = 0;
  const push = (index: number, value: number) => { if (length === stack.length) { const next = new Int32Array(length * 2); next.set(stack); stack = next; } stack[length++] = index; state[index] = value; };
  const spread = () => { let count = 0; while (length > 0) {
    const index = stack[--length]!, x = index % size, y = (index - x) / size;
    count += 1;
    for (let side = 0; side < 4; side += 1) {
      const nx = x + (side === 0 ? 1 : side === 1 ? -1 : 0), ny = y + (side === 2 ? 1 : side === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const next = ny * size + nx;
      if (state[next] !== 0) continue;
      if (open[Math.floor((ny - 7) / 16) * width + (nx >> 4)] === 1 || movementPositionAllowed({ x: x * U, y: y * U }, { x: nx * U, y: ny * U }, bare)) push(next, 2);
    }
  } return count; };
  for (const seed of seeds) { const index = seed.y * size + seed.x; if (state[index] === 0) push(index, 2); }
  const areas = [spread()];
  // The other islands are reached by boat: every further stretch of land counts, and what is smaller is a pocket.
  if (everyLand) for (let tileY = 1; tileY < height - 2; tileY += 1) for (let tileX = 1; tileX < width - 1; tileX += 1) {
    const start = (tileY * 16 + 14) * size + tileX * 16 + 8;
    if (state[start] !== 0 || positionCollides({ x: (tileX * 16 + 8) * U, y: (tileY * 16 + 14) * U }, bare)) continue;
    push(start, 2);
    const count = spread();
    if (count >= LAND_PIXELS) { areas.push(count); continue; }
    push(start, 3);
    while (length > 0) { const index = stack[--length]!; for (const step of [1, -1, size, -size]) if (state[index + step] === 2) push(index + step, 3); }
  }
  return { size, state, areas };
}
export function islandSeeds(registry: ContentRegistry) {
  const centre = (tileX: number, tileY: number) => ({ x: tileX * 16 + 8, y: tileY * 16 + 14 });
  return [
    ...runtimeSpacePortalPlans(registry).filter(portal => portal.toSpaceId === 0).map(portal => ({ name: `exit ${portal.portalKind}`, ...centre(portal.toTileX, portal.toTileY) })),
    ...[...registry.npcs.values()].filter(npc => npc.home.spaceId === 0 && npc.home.tileX > 0).map(npc => ({ name: npc.id, ...centre(npc.home.tileX, npc.home.tileY) })),
  ];
}
const near = (state: Uint8Array, size: number, x: number, y: number, reach: number) => {
  for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) if (state[(y + dy) * size + x + dx] === 2) return true;
  return false;
};
/** Solid map objects whose drawing states no foot area, most used first. */
export function mapObjectsWithoutBounds(document: MapDocumentV3): readonly string[] {
  const masks = mapObjectConnectionMasks(document), prefabs = new Map(document.prefabs.map(prefab => [prefab.id, prefab])), counts = new Map<string, number>();
  for (const object of document.objects) {
    const prefab = prefabs.get(object.prefabId);
    if (!object.enabled || prefab === undefined || object.layer === 'ground' || JOIN_BOUNDS[masks.get(object.id)?.family ?? ''] !== undefined || prefab.cells.every(cell => cell.collisionMask === 0)) continue;
    for (const { assetName } of prefab.placements) if (objectBounds(assetName) === null) counts.set(assetName, (counts.get(assetName) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => `${name} x${count}`);
}
/** Groups tiles that touch, so a sealed yard is one line of output. */
function clusters(tiles: ReadonlyMap<number, number>, width: number) {
  const left = new Set(tiles.keys()), result: { x: number; y: number; tiles: number; pixels: number }[] = [];
  for (const start of tiles.keys()) {
    if (!left.delete(start)) continue;
    const queue = [start]; let pixels = 0;
    for (let i = 0; i < queue.length; i += 1) { pixels += tiles.get(queue[i]!)!; for (const step of [1, -1, width, -width]) if (left.delete(queue[i]! + step)) queue.push(queue[i]! + step); }
    result.push({ x: start % width, y: Math.floor(start / width), tiles: queue.length, pixels });
  }
  return result.sort((a, b) => b.pixels - a.pixels);
}
export function compareWalks(before: Uint8Array, after: Uint8Array, size: number) {
  const width = size / 16, lost = new Map<number, number>(), gained = new Map<number, number>();
  for (let index = 0; index < after.length; index += 1) {
    // Free in both, but reached in only one of them.
    if (before[index] === after[index] || before[index] === 1 || after[index] === 1) continue;
    const x = index % size, tile = ((index - x) / size >> 4) * width + (x >> 4), into = before[index] === 2 ? lost : gained;
    into.set(tile, (into.get(tile) ?? 0) + 1);
  }
  return { lost: clusters(lost, width), gained: clusters(gained, width) };
}

const option = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
if (process.argv[1]?.endsWith('object-bounds-walk.ts')) {
  const mapPath = option('map');
  if (mapPath === undefined) throw new Error('--map=<live-map.json> is needed');
  const { registry, map, document } = islandCollision(mapPath), seeds = islandSeeds(registry), { size, state, areas } = walkMap(map, seeds, true);
  for (const seed of seeds) if (state[seed.y * size + seed.x] !== 2) console.log(`BLOCKED ${seed.name} at tile ${seed.x >> 4},${seed.y >> 4}`);
  for (const portal of runtimeSpacePortalPlans(registry)) if (portal.fromSpaceId === 0 && !near(state, size, portal.fromTileX * 16 + 8, portal.fromTileY * 16 + 14, 16)) console.log(`NO WAY TO ${portal.portalKind} at tile ${portal.fromTileX},${portal.fromTileY}`);
  for (const name of mapObjectsWithoutBounds(document)) console.log(`NO FOOT AREA ${name}; it keeps the cells of its prefab`);
  let reached = 0; for (const value of state) if (value === 2) reached += 1;
  console.log(`${seeds.length} places a player or neighbour stands; ${Math.round(reached / 256)} tiles of ground reached, in ${areas.length} separate stretches of land`);
  console.log(areas.map(area => Math.round(area / 256)).join(" "));
  if (option('save')) writeFileSync(option('save')!, state);
  if (option('compare')) for (const [name, list] of Object.entries(compareWalks(readFileSync(option('compare')!), state, size))) {
    console.log(`${name}: ${list.length} places`); for (const c of list.slice(0, 40)) console.log(`  tile ${c.x},${c.y}: ${c.tiles} tiles, ${c.pixels} px`);
  }
}
