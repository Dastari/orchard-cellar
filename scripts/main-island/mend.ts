/**
 * Mends the old terrain generation of the main island: hills around their stairs, rivers, the waterfall, coasts and patches.
 * Works on the map of the day, so it follows from what is there and gives the same result each time. Pure: reads and writes nothing.
 */
import { northRampBanks, type TerrainTransition } from '../../packages/sim/src/index.js';
import { type Ground, GroundPlan, inMainIsland, key, MAIN_ISLAND } from './ground.js';

type Tile = readonly [number, number];
const AROUND = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
const stair = (contourLevel: number, left: number, lowerTileY: number): TerrainTransition[] => [0, 1].map(lane => ({ contourLevel, kind: 'slope', direction: 'up', lowerTileX: left + lane, lowerTileY, upperTileX: left + lane, upperTileY: lowerTileY - 1 }));

/** Step 1: every stair gets its straight cliff, two clear cells on both sides and two rows of ground above. */
export function mendHills(plan: GroundPlan): void {
  const raise = (x: number, y: number, level: number) => { if (plan.level(x, y) < level) plan.set(x, y, 'highland', level); };
  // The eastern hill had three stairs in a slot. Close the slot, and set each stair in its own cliff, one behind the other.
  const slot = plan.transitions.filter(({ lowerTileX, lowerTileY }) => (lowerTileX === 474 || lowerTileX === 475) && lowerTileY >= 406 && lowerTileY <= 408);
  if (slot.length === 6) {
    for (let x = 471; x <= 477; x += 1) { for (let y = 406; y <= 409; y += 1) raise(x, y, 2); for (let y = 410; y <= 414; y += 1) raise(x, y, 1); }
    plan.transitions = [...plan.transitions.filter(t => !slot.includes(t) || t.contourLevel === 3), ...stair(2, 474, 410), ...stair(1, 474, 415)];
  }
  for (const { left, right, lowerTileY, contourLevel } of northRampBanks(plan.transitions)) {
    if (!inMainIsland(left, lowerTileY)) continue;
    for (let x = left - 2; x <= right + 2; x += 1) { raise(x, lowerTileY - 1, contourLevel); raise(x, lowerTileY - 2, contourLevel); }
  }
  for (let again = true; again;) { again = false; for (const { kind, detail, tiles } of plan.faults()) if (kind === 'cliff_too_thin' && detail.startsWith('gap_in_level_')) for (const [x, y] of tiles) { raise(x, y, Number(detail.at(-1))); again = true; } }
}

/** A kept thing on dry ground, here or on a tile beside: water that came this close would leave it on a sliver of bank. */
const besideDry = (plan: GroundPlan, x: number, y: number, keep: ReadonlySet<string>) => [[0, 0], ...AROUND].some(([dx, dy]) => keep.has(key(x + dx!, y + dy!)) && plan.groundBefore(x + dx!, y + dy!) !== 'fresh_water');
/** Fills the river along its middle line with a round brush, so it is as wide on the slant as it is when it runs straight. */
function stroke(plan: GroundPlan, line: readonly Tile[], radius: number, keep: ReadonlySet<string>): void {
  const smooth = line.map((_, i) => { const part = line.slice(Math.max(0, i - 3), i + 4); return [part.reduce((sum, [x]) => sum + x, 0) / part.length, part.reduce((sum, [, y]) => sum + y, 0) / part.length] as const; });
  smooth.forEach(([x, y], i) => { const [nx, ny] = smooth[i + 1] ?? [x, y]; for (let step = 0; step < 4; step += 1) {
    const cx = x + (nx - x) * step / 4, cy = y + (ny - y) * step / 4;
    for (let ty = Math.floor(cy - radius); ty <= cy + radius; ty += 1) for (let tx = Math.floor(cx - radius); tx <= cx + radius; tx += 1)
      if ((tx + .5 - cx) ** 2 + (ty + .5 - cy) ** 2 <= radius ** 2 && plan.level(tx, ty) === 0 && plan.ground(tx, ty) !== 'fresh_water' && !besideDry(plan, tx, ty, keep)) plan.become(tx, ty, 'fresh_water');
  } });
}
/** Follows the water from tile to tile and gives the middle of each row (or column). */
function middle(plan: GroundPlan, from: Tile, to: number, along: 'x' | 'y'): Tile[] {
  const wet = (at: number, across: number) => along === 'y' ? plan.ground(across, at) === 'fresh_water' : plan.ground(at, across) === 'fresh_water', line: Tile[] = [];
  let [at, last] = along === 'y' ? [from[1], from[0]] : from;
  for (; at <= to; at += 1) {
    let across = last; for (let off = 0; off <= 4 && !wet(at, across); off += 1) across = wet(at, last + off) ? last + off : last - off;
    if (!wet(at, across)) throw new Error(`the river is not where the plan expects it, at ${along} ${at}`);
    let low = across, high = across; while (wet(at, low - 1)) low -= 1; while (wet(at, high + 1)) high += 1;
    last = Math.round((low + high) / 2); const centre = (low + high + 1) / 2; line.push(along === 'y' ? [centre, at + .5] : [at + .5, centre]);
  }
  return line;
}

/** Step 2: the two rivers as one ribbon, a spring at the head of the eastern one, and the waterfall in a cliff of its own. */
export function mendRivers(plan: GroundPlan, keep: ReadonlySet<string>): void {
  const main = middle(plan, [418, 329], 508, 'y'), east = middle(plan, [421, 357], 504, 'x');
  for (let y = 357; y <= 361; y += 1) for (let x = 414; x <= 416; x += 1) if (plan.biome(x, y) === 'waterfall') plan.set(x, y, 'freshwater');
  stroke(plan, [...main, [408, 509.5], [409.2, 510.7], [410.4, 511.9], [411.6, 513.1]], 1.9, keep); stroke(plan, [[416.5, 359.5], [418.5, 358.6], ...east], 1.9, keep);
  stroke(plan, [[507, 374.5], [507.5, 374.6], [508, 374.6]], 3.6, keep);
}
/** A hill north of the eastern river with a spring on it, which falls over its south cliff. Digits are levels of ground, `~` is water on the
 * second level, `=` water below. The old fall stood on flat grass in the main river, which comes from a lake at the same level and cannot drop. */
const SPRING_HILL = { tileX: 419, tileY: 334, stairs: [[1, 421, 349], [2, 423, 345]], rows: [
  '......11111111.....',
  '....111111111111...',
  '...11222222222111..',
  '..1122222222222211.',
  '..11222222222222211',
  '.112222222~~~222211',
  '.11222222~~~~~22211',
  '112222222~~~~~22211',
  '112222222~~~~~22211',
  '1122222222~~~222211',
  '1122222222~~~221111',
  '1111111122~~~221111',
  '1111111122~~~221111',
  '1111111122~~~22111.',
  '1111111122~~~22....',
  '........22~~~22....',
  '........22~~~22....',
  '..........===......',
  '.........=====.....',
  '.........=====.....',
  '..........===......',
  '..........===......',
] } as const;
/** The tile on the crest where the falling water hangs. */
export const FALL: Tile = [430, 350];
export function placeFall(plan: GroundPlan): void {
  const { tileX, tileY, rows, stairs } = SPRING_HILL;
  rows.forEach((row, dy) => [...row].forEach((sign, dx) => { const x = tileX + dx, y = tileY + dy;
    if (sign === '~') plan.set(x, y, 'freshwater', 2); else if (sign === '=') plan.set(x, y, 'freshwater', 0); else if (sign !== '.') plan.set(x, y, 'highland', Number(sign)); }));
  plan.transitions = [...plan.transitions, ...stairs.flatMap(([level, left, lower]) => stair(level, left, lower))];
}

/** The tiles of the island no farther than this from a kind of ground, in any direction. */
function near(plan: GroundPlan, ground: Ground, most: number): (x: number, y: number) => boolean {
  const wide = plan.map.width, marked = new Uint8Array(wide * plan.map.height);
  for (let y = MAIN_ISLAND.minY; y <= MAIN_ISLAND.maxY; y += 1) for (let x = MAIN_ISLAND.minX; x <= MAIN_ISLAND.maxX; x += 1) if (plan.ground(x, y) === ground)
    for (let row = y - most; row <= y + most; row += 1) marked.fill(1, row * wide + x - most, row * wide + x + most + 1);
  return (x, y) => marked[y * wide + x] === 1;
}

/** Step 3: two tiles of sand along the sea, two of grass around fresh water, and no patch narrower than two tiles. */
export function mendGrounds(plan: GroundPlan, keep: ReadonlySet<string>): void {
  const every = (visit: (x: number, y: number) => void) => { for (let y = MAIN_ISLAND.minY; y <= MAIN_ISLAND.maxY; y += 1) for (let x = MAIN_ISLAND.minX; x <= MAIN_ISLAND.maxX; x += 1) visit(x, y); };
  const collect = (wants: (x: number, y: number) => boolean) => { const list: Tile[] = []; every((x, y) => { if (wants(x, y)) list.push([x, y]); }); return list; };
  every((x, y) => { if (plan.biome(x, y) === 'desert_ridge') plan.set(x, y, 'desert'); });
  const bySea = near(plan, 'sea', 4);
  // Ponds that press against the beach draw back, so both keep their banks.
  for (const [x, y] of collect((x, y) => plan.ground(x, y) === 'fresh_water' && bySea(x, y))) if (!keep.has(key(x, y))) plan.become(x, y, 'grass');
  for (let round = 0; round < 12; round += 1) {
    let moved = 0; const turn = (tiles: readonly Tile[], ground: Exclude<Ground, 'other'>) => { for (const [x, y] of tiles) { plan.become(x, y, ground); moved += 1; } };
    const byRiver = near(plan, 'fresh_water', 2); turn(collect((x, y) => ['dry_grass', 'desert', 'beach'].includes(plan.ground(x, y)) && plan.level(x, y) === 0 && byRiver(x, y)), 'grass');
    const byCoast = near(plan, 'sea', 2); turn(collect((x, y) => ['grass', 'dry_grass'].includes(plan.ground(x, y)) && plan.level(x, y) === 0 && byCoast(x, y)), 'beach');
    for (const { kind, tiles } of plan.faults()) {
      if (kind === 'water_closed_by_banks') { turn(tiles.filter(([x, y]) => !keep.has(key(x, y))), 'grass'); continue; }
      if (kind !== 'ground_too_thin') continue;
      for (const [x, y] of tiles) {
        const own = plan.ground(x, y), count = new Map<Ground, number>();
        AROUND.forEach(([dx, dy], i) => { const other = plan.ground(x + dx, y + dy); if (other !== own && other !== 'other') count.set(other, (count.get(other) ?? 0) + (i < 4 ? 3 : 1)); });
        // Against the sea only sand will do, so a notch of sea fills up and a spit of grass turns to sand.
        const [best] = [...count].sort((a, b) => b[1] - a[1]); if (best !== undefined && !(keep.has(key(x, y)) && (best[0] === 'fresh_water' || best[0] === 'sea'))) { plan.become(x, y, best[0] as Exclude<Ground, 'other'>); moved += 1; }
      }
    }
    every((x, y) => { if (plan.ground(x, y) === 'desert') { const shore = AROUND.some(([dx, dy]) => ['water', 'oasis_water'].includes(plan.biome(x + dx, y + dy))); if (shore !== (plan.biome(x, y) === 'desert_shore')) plan.set(x, y, shore ? 'desert_shore' : 'desert'); } });
    if (moved === 0) return;
  }
}

/** Everything, in order. `keep`: tiles of things that have to stay on dry or on wet ground as they are. */
export function mendMainIsland(plan: GroundPlan, keep: ReadonlySet<string>): void {
  mendHills(plan); mendRivers(plan, keep); placeFall(plan); mendGrounds(plan, keep);
}
