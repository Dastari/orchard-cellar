/**
 * Can the guards of a town walk their rounds on this map? Every leg is planned with the way finder of the world itself.
 *
 *   npx tsx scripts/guard-rounds.ts <map.json> [--draw <x,y> <x,y> ...]
 *
 * Without `--draw` it walks the rounds of `packages/assets/content/town-law.json` and says which leg has no way.
 * With `--draw` it finds a way through these places and back to the first, and prints the stops to write there.
 */
import { readFileSync } from 'node:fs';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { mapCollision } from '../packages/engine/src/island-walker.js';
import { bootstrapContentRegistry, parseMapDocumentV3, positionCollides, TILE_SIZE_FIXED as TILE, townLawOf, type CollisionMap } from '../packages/sim/src/index.js';
import { route, site, type Point } from '../packages/world/src/resident-route.js';

type Stop = { readonly tileX: number; readonly tileY: number };
const [file, flag, ...places] = process.argv.slice(2), map = parseMapDocumentV3(readFileSync(file!, 'utf8')), all = liveMapObjectCollisionObstacles(map);
const near = (stops: readonly Stop[]): CollisionMap => {
  const xs = stops.map(({ tileX }) => tileX), ys = stops.map(({ tileY }) => tileY), box = { left: (Math.min(...xs) - 30) * TILE, right: (Math.max(...xs) + 30) * TILE, top: (Math.min(...ys) - 30) * TILE, bottom: (Math.max(...ys) + 30) * TILE };
  return { ...mapCollision(map), obstacles: all.filter(o => o.right > box.left && o.left < box.right && o.bottom > box.top && o.top < box.bottom) };
};
const point = ({ tileX, tileY }: Stop): Point => site(0, tileX, tileY), name = ({ tileX, tileY }: Stop): string => `${tileX},${tileY}`;
if (flag === '--draw') {
  const goals = places.map(text => { const [tileX, tileY] = text.split(',').map(Number) as [number, number]; return { tileX, tileY }; }), ground = near(goals), stops: Stop[] = [];
  for (const [at, from] of goals.entries()) {
    const to = goals[(at + 1) % goals.length]!, before = new Map<string, Stop | null>([[name(from), null]]), queue: Stop[] = [from];
    for (const here of queue) {
      if (name(here) === name(to)) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const next = { tileX: here.tileX + dx, tileY: here.tileY + dy };
        if (before.has(name(next)) || Math.abs(next.tileX - from.tileX) > 80 || Math.abs(next.tileY - from.tileY) > 80 || positionCollides(point(next), ground) || route(ground, point(here), point(next)).length !== 1) continue;
        before.set(name(next), here); queue.push(next);
      }
    }
    if (!before.has(name(to))) { console.log(`no way from ${name(from)} to ${name(to)}`); process.exitCode = 1; continue; }
    const way: Stop[] = []; for (let stop: Stop | null = to; stop !== null; stop = before.get(name(stop))!) way.unshift(stop);
    const legs = Math.max(1, Math.ceil((way.length - 1) / 12)); for (let leg = 0; leg < legs; leg += 1) stops.push(way[Math.round(leg * (way.length - 1) / legs)]!);
  }
  console.log(JSON.stringify(stops));
} else for (const guard of townLawOf(bootstrapContentRegistry())!.guards) {
  const outside = [...guard.round, guard.rest].filter(({ space }) => space === undefined), ground = near(outside); let tiles = 0, bad = 0;
  for (const [at, from] of outside.entries()) {
    const to = outside[(at + 1) % outside.length]!, way = route(ground, point(from), point(to));
    tiles += Math.abs(from.tileX - to.tileX) + Math.abs(from.tileY - to.tileY);
    if (way.length === 0 && name(from) !== name(to)) { bad += 1; console.log(`${guard.npc}: no way from ${name(from)} to ${name(to)}`); }
  }
  console.log(`${guard.npc}: ${outside.length} stops, about ${tiles} tiles, ${bad} without a way`); if (bad > 0) process.exitCode = 1;
}
