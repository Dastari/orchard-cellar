/**
 * Where boats can land on a map, island by island, and what nobody reaches any more: today's rule (any dry tile within three) beside the rule for landings.
 *
 *   npx tsx scripts/landings.ts <map.json> [--picture out.png] [--report out.json]
 *
 * Green: a landing. Yellow: one could get off there, and no more. The column `sloop` counts docks alone; from there on its people row. Red: never. A place counts as reached when one can walk or climb down to it from a landing.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { boatLanding, collisionMapForCompiledMapDocument, compileMapDocument, createTileWalker, dockTiles, findBoatDismountPosition, mapRegionAt, parseMapDocumentV3, positionCollides, terrainDocumentForMapV3, TILE_SIZE_FIXED as T, type CollisionMap, type CollisionObstacle, type MapDocumentV3, type NoLanding, type Shore } from '../packages/sim/src/index.js';
import { resolvedMapBiomeAt } from '../packages/sim/src/map-document-v3.js';

const [file, ...flags] = process.argv.slice(2), flag = (name: string): string | undefined => { const at = flags.indexOf(name); return at < 0 ? undefined : flags[at + 1]; };
const map: MapDocumentV3 = parseMapDocumentV3(readFileSync(file!, 'utf8'));
const compiled = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))), { width, height } = compiled, size = width * height;
const biomes = Array.from({ length: size }, (_, i) => resolvedMapBiomeAt(map, i % width, Math.floor(i / width)));
const things = liveMapObjectCollisionObstacles(map), wet = Uint8Array.from(biomes, biome => biome === 'water' || biome === 'freshwater' || biome === 'oasis_water' ? 0 : 1);
const ground: CollisionMap = { ...compiled, obstacles: things }, water: CollisionMap = { width, height, blocked: wet, obstacles: things }, walker = createTileWalker(ground);
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const, FACINGS = ['up', 'down', 'left', 'right'] as const;

// Only what lies near counts, and the list of things is long.
const boxes = new Map<number, CollisionObstacle[]>(), cell = (x: number, y: number): number => (y >> 3) * width + (x >> 3);
for (const box of things) for (let y = Math.floor(box.top / T) >> 3; y <= Math.floor(box.bottom / T) >> 3; y += 1) for (let x = Math.floor(box.left / T) >> 3; x <= Math.floor(box.right / T) >> 3; x += 1) { const at = y * width + x; boxes.set(at, [...boxes.get(at) ?? [], box]); }
const near = (x: number, y: number): CollisionObstacle[] => { const found = new Set<CollisionObstacle>(); for (let dy = -8; dy <= 8; dy += 8) for (let dx = -8; dx <= 8; dx += 8) for (const box of boxes.get(cell(x + dx, y + dy)) ?? []) found.add(box); return [...found]; };
const docks = dockTiles(map), shoreBy = (x: number, y: number): Shore => { const obstacles = near(x, y); return { ground: { ...ground, obstacles }, water: { ...water, obstacles }, docks, biomeAt: (a, b) => a < 0 || b < 0 || a >= width || b >= height ? undefined : biomes[b * width + a] }; };

// The sea: all water that hangs together with the corner of the map, and every lake a boat can be on.
const seas = new Int32Array(size).fill(-1); let seaCount = 0;
for (let first = 0; first < size; first += 1) if (wet[first] === 0 && seas[first] === -1) { const queue = [first]; seas[first] = seaCount; for (const i of queue) for (const [dx, dy] of SIDES) { const x = i % width + dx, y = Math.floor(i / width) + dy, next = y * width + x; if (x >= 0 && y >= 0 && x < width && y < height && wet[next] === 0 && seas[next] === -1) { seas[next] = seaCount; queue.push(next); } } seaCount += 1; }
const main = seas[2 * width + 2];
const named = (x: number, y: number): string => x >= 608 && y <= 239 ? 'Cinderwake' : x <= 223 && y >= 320 && y <= 479 ? 'Willowharbour' : x > 223 && x < 620 && y > 240 ? 'Main island' : 'Elsewhere';

interface Row { coast: number; before: number; beforeOntoHigher: number; beforeSloop: number; landings: number; sloop: number; beach: number; bank: number; dock: number; rock: number; high: number; full: number; shallow: number }
const rows: Record<string, Row> = {}, before = new Set<number>(), after = new Set<number>(), asked = new Map<number, { row: boolean; ship: boolean }>(), shown = new Map<number, 'landing' | 'gone' | 'never'>();
for (let y = 1; y < height - 1; y += 1) for (let x = 1; x < width - 1; x += 1) {
  const index = y * width + x; if (wet[index] !== 0 || SIDES.every(([dx, dy]) => wet[(y + dy) * width + x + dx] === 0)) continue;
  const shore = shoreBy(x, y), boat = { x: (x + 0.5) * T, y: (y + 0.5) * T + 7 * T / 16 }; if (positionCollides(boat, shore.water)) continue;
  const where = seas[index] === main ? named(x, y) : `${named(x, y)}, lakes and rivers`;
  const row = rows[where] ??= { coast: 0, before: 0, beforeOntoHigher: 0, beforeSloop: 0, landings: 0, sloop: 0, beach: 0, bank: 0, dock: 0, rock: 0, high: 0, full: 0, shallow: 0 };
  row.coast += 1; const level = compiled.elevations![index]!; let old = false, higher = false, oldSloop = false, sloop = false;
  for (const facing of FACINGS) {
    const at = findBoatDismountPosition(boat, facing, shore.ground);
    if (at !== null) { const to = Math.floor(at.y / T) * width + Math.floor(at.x / T); old = true; before.add(to); if (compiled.elevations![to]! > level) higher = true; }
  }
  // The sloop lies further out; it is asked from three tiles off the shore.
  for (const [dx, dy] of SIDES) {
    if (wet[(y - dy) * width + x - dx] === 0) continue;
    const far = { x: boat.x + 2 * dx * T, y: boat.y + 2 * dy * T, kind: 'orchard_sloop' }; if (wet[(y + 2 * dy) * width + x + 2 * dx] !== 0) continue;
    oldSloop ||= findBoatDismountPosition(far, 'down', shore.ground) !== null; sloop ||= typeof boatLanding(far, 'down', shore) !== 'string';
  }
  if (old) row.before += 1; if (higher) row.beforeOntoHigher += 1; if (oldSloop) row.beforeSloop += 1; if (sloop) row.sloop += 1;
  const landing = boatLanding(boat, 'down', shore);
  if (typeof landing === 'string') { if (landing !== 'far') row[landing satisfies Exclude<NoLanding, 'far'>] += 1; }
  else { row.landings += 1; row[landing.kind] += 1; after.add(Math.floor(landing.y / T) * width + Math.floor(landing.x / T)); }
  asked.set(index, { row: typeof landing !== 'string', ship: sloop });
  shown.set(index, typeof landing !== 'string' ? 'landing' : old ? 'gone' : 'never');
}
console.table(rows);
// Every water by itself: whoever sails or rows there must be able to leave it.
const waters = new Map<number, { tiles: number; at: string; shores: number; rowboat: number; sloop: number }>();
for (let i = 0; i < size; i += 1) if (seas[i]! >= 0) { const known = waters.get(seas[i]!) ?? { tiles: 0, at: `${i % width},${Math.floor(i / width)}`, shores: 0, rowboat: 0, sloop: 0 }; known.tiles += 1; waters.set(seas[i]!, known); }
for (const [i, { row, ship }] of asked) { const known = waters.get(seas[i]!)!; known.shores += 1; if (row) known.rowboat += 1; if (ship) known.sloop += 1; }
console.log('Waters without a landing for one of the two:', [...waters.values()].filter(({ tiles, rowboat, sloop }) => tiles >= 20 && (rowboat === 0 || sloop === 0)).map(water => JSON.stringify(water)).join(' ') || 'none');

/** Everywhere one comes on foot or by climbing down. */
function reached(starts: ReadonlySet<number>): Uint8Array {
  const seen = new Uint8Array(size), queue = [...starts].filter(i => walker.stand(i % width, Math.floor(i / width))); for (const i of queue) seen[i] = 1;
  for (const i of queue) { const x = i % width, y = Math.floor(i / width); for (const [dx, dy] of SIDES) {
    const next = (y + dy) * width + x + dx; if (seen[next] === 0 && walker.walk(x, y, dx, dy)) { seen[next] = 1; queue.push(next); }
    const down = walker.climb(x, y, dx, dy); if (down !== null) { const to = down[1] * width + down[0]; if (seen[to] === 0) { seen[to] = 1; queue.push(to); } }
  } }
  return seen;
}
const now = reached(before), then = reached(after), lost: number[] = [];
for (let i = 0; i < size; i += 1) if (now[i] === 1 && then[i] === 0) lost.push(i);
// What the content of the game puts somewhere: camps, chests, stones, quest places. Everything with a tile in it.
const known: { tileX: number; tileY: number; name: string }[] = [];
const look = (value: unknown, name: string, space: number): void => {
  if (Array.isArray(value)) { value.forEach(entry => look(entry, name, space)); return; }
  if (value === null || typeof value !== 'object') return;
  const row = value as Record<string, unknown>, here = typeof row['spaceId'] === 'number' ? row['spaceId'] : space, own = typeof row['id'] === 'string' && name.length < 60 ? `${name} ${row['id']}`.trim() : name;
  if (here === 0 && typeof row['tileX'] === 'number' && typeof row['tileY'] === 'number') known.push({ tileX: row['tileX'], tileY: row['tileY'], name: own });
  // Wild plants name their places as [id, x, y].
  if (here === 0 && Array.isArray(row['sites'])) for (const site of row['sites'] as unknown[]) if (Array.isArray(site) && site.length === 3) known.push({ tileX: Number(site[1]), tileY: Number(site[2]), name: own });
  for (const entry of Object.values(row)) look(entry, own, here);
};
for (const name of readdirSync('packages/assets/content', { recursive: true, encoding: 'utf8' })) if (name.endsWith('.json')) look(JSON.parse(readFileSync(`packages/assets/content/${name}`, 'utf8')), '', 0);
const left = new Set(lost), places: { climb: number | null; content: string[]; where: string; tiles: number; from: string; level: number; named: string; things: string[]; shores: string[] }[] = [];
const prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab.title]));
for (const first of left) {
  left.delete(first); const part = [first]; for (const i of part) for (const next of [i - 1, i + 1, i - width, i + width]) if (left.delete(next)) part.push(next);
  const tiles = new Set(part), on = (thing: { tileX: number; tileY: number }): boolean => tiles.has(thing.tileY * width + thing.tileX), x = first % width, y = Math.floor(first / width);
  const count = new Map<string, number>(); for (const title of [...map.objects.filter(thing => thing.enabled && on(thing)).map(({ prefabId }) => prefabs.get(prefabId) ?? prefabId), ...map.anchors.filter(on).map(({ id }) => `anchor ${id}`), ...(map.resourcePlacements ?? []).filter(on).map(() => 'resource')]) count.set(title, (count.get(title) ?? 0) + 1);
  // Who climbs down from here to ground that is still reached shows where a rope or a climber comes up.
  const steps = part.flatMap(i => SIDES.flatMap(([dx, dy]) => { const down = walker.climb(i % width, Math.floor(i / width), dx, dy); return down !== null && then[down[1] * width + down[0]] === 1 ? [compiled.elevations![i]! - compiled.elevations![down[1] * width + down[0]]!] : []; }));
  places.push({ climb: steps.length === 0 ? null : Math.min(...steps), content: [...new Set(known.filter(on).map(({ name }) => name))], where: seas[first] === -1 ? named(x, y) : 'water', tiles: part.length, from: `${x},${y}`, level: compiled.elevations![first]!, named: mapRegionAt(map.regions ?? [], x, y)?.name ?? '', things: [...count].map(([title, n]) => `${title} x${n}`), shores: [...new Set(part.map(i => biomes[i]!))] });
}
places.sort((a, b) => b.tiles - a.tiles);
console.log(`Ground reached before: ${now.reduce((a, b) => a + b, 0)} tiles, now: ${then.reduce((a, b) => a + b, 0)}. Lost: ${lost.length} tiles in ${places.length} places.`);
console.log(`${places.filter(({ tiles }) => tiles <= 3).length} of them are rocks of one to three tiles.`);
for (const place of places.filter(({ tiles }) => tiles > 3)) console.log(`${place.where} ${place.from}: ${place.tiles} tiles at level ${place.level}, ${place.shores.join('/')}${place.named === '' ? '' : `, ${place.named}`}; ${place.climb === null ? 'no way up' : `up a wall of ${place.climb}`}; content: ${place.content.slice(0, 8).join(', ') || 'none'}; ${place.things.slice(0, 4).join(', ') || 'nothing on it'}`);
const report = flag('--report'); if (report !== undefined) writeFileSync(report, JSON.stringify({ rows, places, shores: [...shown].map(([i, kind]) => [i % width, Math.floor(i / width), kind]) }));

const picture = flag('--picture');
if (picture !== undefined) {
  const canvas = createCanvas(width * 2, height * 2), context = canvas.getContext('2d');
  for (let i = 0; i < size; i += 1) { const x = i % width, y = Math.floor(i / width), level = compiled.elevations![i]!, light = 60 + 14 * Math.min(level, 6); context.fillStyle = wet[i] === 0 ? '#24435a' : biomes[i] === 'lava' ? '#e0702a' : biomes[i] === 'beach' ? '#c9b37c' : biomes[i] === 'volcanic_ash' ? `rgb(${light},${light - 6},${light + 4})` : biomes[i] === 'paving' ? '#8d8578' : `rgb(${light - 10},${light + 30},${light - 10})`; context.fillRect(x * 2, y * 2, 2, 2); }
  const COLOUR = { landing: '#62ff7e', gone: '#ffd23c', never: '#e0413c' };
  for (const [i, kind] of shown) { context.fillStyle = COLOUR[kind]; context.fillRect(i % width * 2 - 1, Math.floor(i / width) * 2 - 1, 4, 4); }
  writeFileSync(picture, canvas.toBuffer('image/png'));
}
