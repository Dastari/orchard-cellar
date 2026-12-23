/**
 * Mends the old terrain generation of the main island: hills around their stairs, rivers, the waterfall, coasts and patches.
 * Works on the map of the day, so it follows from what is there and gives the same result each time. Pure: reads and writes nothing.
 */
import { northRampBanks, type TerrainTransition } from '../../packages/sim/src/index.js';
import { distances, dropCrumbs, mendBorders, mendCoast, mendLakes, noise } from './coast.js';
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

/** What the survey still finds on the coast: notches fill up, spits wash away, and a coast like a ruler or a stair gets a bulge of sand. */
function bendCoast(plan: GroundPlan, keep: ReadonlySet<string>): number {
  let moved = 0; const turn = (x: number, y: number, ground: 'sea' | 'beach') => { if (!keep.has(key(x, y)) && plan.level(x, y) === 0 && plan.ground(x, y) !== ground) { plan.become(x, y, ground); moved += 1; } };
  const sides = [[0, -1], [-1, 0], [1, 0], [0, 1]] as const, sea = (x: number, y: number) => plan.ground(x, y) === 'sea';
  for (const { kind, detail, tiles } of plan.faults()) {
    if (kind === 'coast_too_thin') for (const [x, y] of tiles) turn(x, y, detail === 'sea' ? 'beach' : 'sea');
    if (kind !== 'coast_too_regular') continue;
    const middle = tiles[Math.floor(tiles.length / 2)]!;
    if (detail === 'straight') { const out = sides.find(([dx, dy]) => sea(middle[0] + dx, middle[1] + dy)); if (out !== undefined) for (let i = -2; i <= 2; i += 1) turn(middle[0] + out[0] + i * Math.abs(out[1]), middle[1] + out[1] + i * Math.abs(out[0]), 'beach'); }
    // The nearest inner corner of the steps fills with sand, and two steps become a longer one.
    else {
      const corners = tiles.flatMap(([x, y]) => sides.map(([dx, dy]) => [x + dx, y + dy] as const)).filter(([x, y]) => sea(x, y) && sides.filter(([dx, dy]) => plan.ground(x + dx, y + dy) === 'beach').length === 2);
      const [corner] = corners.sort((a, b) => Math.hypot(a[0] - middle[0], a[1] - middle[1]) - Math.hypot(b[0] - middle[0], b[1] - middle[1])); if (corner !== undefined) turn(corner[0], corner[1], 'beach');
    }
  }
  return moved;
}

/** The top of the desert was closed like a cliff but drawn as open sand (BUG-153). The shore of the desert and the lagoon of the oasis have no
 * edge towards the blue water, so the desert ends in dry grass and the oasis becomes a green pond. */
export function openGround(plan: GroundPlan): void {
  for (let y = MAIN_ISLAND.minY; y <= MAIN_ISLAND.maxY; y += 1) for (let x = MAIN_ISLAND.minX; x <= MAIN_ISLAND.maxX; x += 1) {
    const biome = plan.biome(x, y); if (biome === 'desert_ridge' || biome === 'desert_shore') plan.set(x, y, 'desert'); else if (biome === 'oasis_water') plan.set(x, y, 'freshwater');
  }
}
/** The sea leaves room for a beach and a bank before water that has to stay, such as a fish pool. */
function roomBySea(plan: GroundPlan, keep: ReadonlySet<string>, far: number): void {
  for (const tile of keep) { const [x, y] = tile.split(',').map(Number) as [number, number]; if (inMainIsland(x, y) && plan.ground(x, y) === 'fresh_water')
    for (let dy = -far; dy <= far; dy += 1) for (let dx = -far; dx <= far; dx += 1) if (dx * dx + dy * dy <= far * far + 1 && plan.ground(x + dx, y + dy) === 'sea') plan.become(x + dx, y + dy, 'beach'); }
}
/** Step 3: every ground meets only grounds it has an edge for. The sea wants beach, fresh water wants grass, the desert wants dry grass, and dirt
 * and the rim of a cliff want grass; each belt is at least two tiles wide, and no patch is narrower than that. */
export function mendGrounds(plan: GroundPlan, keep: ReadonlySet<string>, hold: (x: number, y: number) => boolean): void {
  const every = (visit: (x: number, y: number) => void) => { for (let y = MAIN_ISLAND.minY; y <= MAIN_ISLAND.maxY; y += 1) for (let x = MAIN_ISLAND.minX; x <= MAIN_ISLAND.maxX; x += 1) visit(x, y); };
  const collect = (wants: (x: number, y: number) => boolean) => { const list: Tile[] = []; every((x, y) => { if (wants(x, y)) list.push([x, y]); }); return list; };
  roomBySea(plan, keep, 6);
  const toSea = near(plan, 'sea', 4), shore = distances((x, y) => plan.ground(x, y) === 'sea'), bySea = (x: number, y: number) => toSea(x, y) || shore(x, y) < 5.6 + 2.4 * noise(x, y, 6, 14);
  // Ponds that press against the beach draw back, so both keep their banks.
  for (const [x, y] of collect((x, y) => plan.ground(x, y) === 'fresh_water' && bySea(x, y))) if (!keep.has(key(x, y))) plan.become(x, y, 'grass');
  let last: readonly string[] = [];
  for (let round = 0; round < 40; round += 1) {
    const seen: string[] = [];
    let moved = 0; const turn = (tiles: readonly Tile[], ground: Exclude<Ground, 'other'>) => { for (const [x, y] of tiles) { plan.become(x, y, ground); moved += 1; seen.push(`${key(x, y)} ${ground}`); } };
    const belt = (from: readonly Ground[], beside: readonly Ground[], to: Exclude<Ground, 'other'>) => { const close = beside.map(ground => near(plan, ground, 2)); turn(collect((x, y) => plan.level(x, y) === 0 && from.includes(plan.ground(x, y)) && close.some(by => by(x, y))), to); };
    belt(['dry_grass', 'desert', 'beach', 'dirt'], ['fresh_water'], 'grass');
    belt(['grass', 'dry_grass', 'desert', 'dirt'], ['sea'], 'beach');
    belt(['dry_grass', 'beach'], ['dirt'], 'grass');
    belt(['desert'], ['grass', 'dirt', 'beach', 'sea'], 'dry_grass');
    for (const [x, y] of collect((x, y) => ['dry_grass', 'desert', 'beach', 'dirt'].includes(plan.ground(x, y)) && AROUND.some(([dx, dy]) => plan.level(x + dx, y + dy) !== plan.level(x, y)))) { plan.set(x, y, plan.level(x, y) > 0 ? 'highland' : 'plains'); moved += 1; }
    for (const { kind, tiles } of plan.faults()) {
      if (kind === 'water_closed_by_banks') { turn(tiles.filter(([x, y]) => !keep.has(key(x, y))), 'grass'); continue; }
      if (kind !== 'ground_too_thin') continue;
      for (const [x, y] of tiles) {
        const own = plan.ground(x, y);
        // Two rules that pull a tile back and forth: give the patch its second tile instead.
        if (round > 12 && own !== 'sea' && own !== 'fresh_water' && own !== 'other') {
          const squares = [[0, 0], [-1, 0], [0, -1], [-1, -1]].map(([left, top]) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => [x + left! + dx!, y + top! + dy!] as const))
            .filter(square => square.every(([tx, ty]) => plan.level(tx, ty) === 0 && !['sea', 'fresh_water', 'other'].includes(plan.ground(tx, ty)))).sort((a, b) => b.filter(([tx, ty]) => plan.ground(tx, ty) === own).length - a.filter(([tx, ty]) => plan.ground(tx, ty) === own).length);
          if (squares[0] !== undefined) { turn(squares[0].filter(([tx, ty]) => plan.ground(tx, ty) !== own), own); continue; }
        }
        const count = new Map<Ground, number>();
        AROUND.forEach(([dx, dy], i) => { const other = plan.ground(x + dx, y + dy); if (other !== own && other !== 'other') count.set(other, (count.get(other) ?? 0) + (i < 4 ? 3 : 1)); });
        // Against the sea only sand will do, so a notch of sea fills up and a spit of grass turns to sand.
        const [best] = [...count].sort((a, b) => b[1] - a[1]); if (best !== undefined && !(keep.has(key(x, y)) && (best[0] === 'fresh_water' || best[0] === 'sea'))) { plan.become(x, y, best[0] as Exclude<Ground, 'other'>); moved += 1; }
      }
    }
    if (moved === 0 && round < 30) moved += dropCrumbs(plan, hold);
    if (moved === 0 && round < 34) moved += bendCoast(plan, keep);
    if (moved === 0) return;
    last = seen;
  }
  throw new Error(`the grounds do not come to rest: ${last.slice(0, 12).join('; ')}`);
}

/** Everything, in order. `keep`: tiles of things that have to stay on dry or on wet ground as they are. `hold`: ground no coast may touch. */
export function mendMainIsland(plan: GroundPlan, keep: ReadonlySet<string>, hold: (x: number, y: number) => boolean): void {
  mendHills(plan); openGround(plan); mendRivers(plan, keep); placeFall(plan); mendLakes(plan, hold); mendBorders(plan, hold); roomBySea(plan, keep, 9); mendCoast(plan, hold); mendGrounds(plan, keep, hold);
}
