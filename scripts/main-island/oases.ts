/** The two oases of the main island: a pool with a shore of sand, and around it dry grass for the palms. Pure: reads and writes nothing. */
import { distances, noise } from './coast.js';
import { type GroundPlan, inMainIsland, key } from './ground.js';

type Tile = readonly [number, number];
/** A tile in the middle of each pool; its fish pool lies beside it. */
export const OASES: readonly Tile[] = [[344, 476], [499, 490]];
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const, AROUND = [...SIDES, [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
/** The pool ends well before this; more water than that is a river or the sea. */
const MOST_WATER = 400, REACH = 14;

function poolAt(plan: GroundPlan, [x, y]: Tile): Tile[] {
  const wet = (tx: number, ty: number) => plan.level(tx, ty) === 0 && (plan.biome(tx, ty) === 'freshwater' || plan.biome(tx, ty) === 'oasis_water');
  if (!wet(x, y)) throw new Error(`there is no oasis at ${x},${y}`);
  const pool: Tile[] = [[x, y]], seen = new Set([key(x, y)]);
  for (const [px, py] of pool) for (const [dx, dy] of SIDES) { const at: Tile = [px + dx, py + dy]; if (seen.has(key(...at)) || !wet(...at)) continue; seen.add(key(...at)); pool.push(at); if (pool.length > MOST_WATER) throw new Error(`the water at ${x},${y} is no pool`); }
  return pool;
}

/** `hold`: ground that stays as it is, such as the ground of a camp. */
export function mendOases(plan: GroundPlan, hold: (x: number, y: number) => boolean): void {
  for (const centre of OASES) {
    const pool = poolAt(plan, centre), water = new Set(pool.map(([x, y]) => key(x, y))), far = distances((x, y) => water.has(key(x, y)));
    const xs = pool.map(([x]) => x), ys = pool.map(([, y]) => y), near: Tile[] = [];
    for (let y = Math.min(...ys) - REACH; y <= Math.max(...ys) + REACH; y += 1) for (let x = Math.min(...xs) - REACH; x <= Math.max(...xs) + REACH; x += 1)
      if (inMainIsland(x, y) && !water.has(key(x, y)) && !hold(x, y) && plan.level(x, y) === 0 && ['grass', 'dry_grass', 'desert'].includes(plan.ground(x, y)) && AROUND.every(([dx, dy]) => plan.level(x + dx, y + dy) === 0)) near.push([x, y]);
    const box = { minX: Math.min(...xs) - REACH - 1, minY: Math.min(...ys) - REACH - 1, maxX: Math.max(...xs) + REACH + 1, maxY: Math.max(...ys) + REACH + 1 };
    // What was wrong with the ground before is not for this change to mend.
    const old = new Set(plan.faults(undefined, box).flatMap(({ kind, tiles }) => tiles.map(tile => `${kind} ${tile.join()}`))), faults = () => plan.faults(undefined, box).filter(({ kind, tiles }) => tiles.some(tile => !old.has(`${kind} ${tile.join()}`)));
    for (const [x, y] of pool) plan.set(x, y, 'oasis_water');
    // The sand follows a bent line without teeth: a tile goes with most of the nine around it.
    const reaches = (x: number, y: number) => far(x, y) <= 3.4 + 1.2 * noise(x, y, 7, 31), sandy = (x: number, y: number) => far(x, y) < 2 || [[0, 0], ...AROUND].filter(([dx, dy]) => reaches(x + dx!, y + dy!)).length > 4;
    for (const [x, y] of near) {
      if (sandy(x, y)) plan.set(x, y, 'desert_shore');
      else if (far(x, y) <= 7.8 + 1.8 * noise(x, y, 9, 32) && plan.ground(x, y) !== 'desert') plan.set(x, y, 'oasis');
    }
    const inside = new Set(near.map(([x, y]) => key(x, y)));
    // A patch needs two tiles each way for its edges: thin sand and dry grass grow to a square of four, and what green grass is left in a nook turns dry.
    for (let round = 0; round < 12; round += 1) for (const { kind, detail, tiles } of faults()) if (kind === 'ground_too_thin') for (const [x, y] of tiles) if (inside.has(key(x, y))) {
      if (detail === 'grass') { plan.set(x, y, 'oasis'); continue; }
      const squares = [[0, 0], [-1, 0], [0, -1], [-1, -1]].map(([left, top]) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => [x + left! + dx!, y + top! + dy!] as const)).filter(square => square.every(([tx, ty]) => inside.has(key(tx, ty))));
      const others = (square: readonly Tile[]) => square.filter(([tx, ty]) => plan.ground(tx, ty) !== plan.ground(x, y)), [best] = squares.sort((p, q) => others(p).length - others(q).length);
      for (const [tx, ty] of best === undefined ? [] : others(best)) plan.set(tx, ty, plan.biome(x, y));
    }
    const [left] = faults(); if (left !== undefined) throw new Error(`the oasis at ${centre.join()} keeps a fault: ${left.kind} (${left.detail}) at ${left.tileX},${left.tileY}`);
  }
}
