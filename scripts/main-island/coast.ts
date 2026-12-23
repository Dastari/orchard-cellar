/** Gives the grounds of the main island a natural line: bays and headlands instead of rulers, circles and even steps, and beaches of changing depth. */
import { type Ground, type GroundPlan, MAIN_ISLAND } from './ground.js';

const WIDE = MAIN_ISLAND.maxX - MAIN_ISLAND.minX + 1, TALL = MAIN_ISLAND.maxY - MAIN_ISLAND.minY + 1;
const hash = (x: number, y: number, seed: number) => { let mixed = Math.imul(x, 0x9e37_79b1) ^ Math.imul(y, 0x85eb_ca77) ^ Math.imul(seed, 0xc2b2_ae3d); mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b_3c6d); return ((mixed ^ (mixed >>> 13)) >>> 0) / 0xffff_ffff; };
/** Smooth noise from -1 to 1, the same on every run. */
export function noise(x: number, y: number, size: number, seed: number): number {
  const fx = x / size, fy = y / size, x0 = Math.floor(fx), y0 = Math.floor(fy), ease = (t: number) => t * t * (3 - 2 * t), tx = ease(fx - x0), ty = ease(fy - y0);
  const row = (at: number) => hash(x0, at, seed) * (1 - tx) + hash(x0 + 1, at, seed) * tx;
  return (row(y0) * (1 - ty) + row(y0 + 1) * ty) * 2 - 1;
}
/** Distance to the nearest marked tile, in tiles; close enough for a shore. */
export function distances(marked: (x: number, y: number) => boolean): (x: number, y: number) => number {
  const far = new Float32Array(WIDE * TALL).fill(999), at = (x: number, y: number) => x < 0 || y < 0 || x >= WIDE || y >= TALL ? 999 : far[y * WIDE + x]!;
  for (let y = 0; y < TALL; y += 1) for (let x = 0; x < WIDE; x += 1) if (marked(x + MAIN_ISLAND.minX, y + MAIN_ISLAND.minY)) far[y * WIDE + x] = 0;
  for (let y = 0; y < TALL; y += 1) for (let x = 0; x < WIDE; x += 1) far[y * WIDE + x] = Math.min(at(x, y), at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41);
  for (let y = TALL - 1; y >= 0; y -= 1) for (let x = WIDE - 1; x >= 0; x -= 1) far[y * WIDE + x] = Math.min(at(x, y), at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41);
  return (x, y) => at(x - MAIN_ISLAND.minX, y - MAIN_ISLAND.minY);
}

const every = (visit: (x: number, y: number) => void) => { for (let y = MAIN_ISLAND.minY; y <= MAIN_ISLAND.maxY; y += 1) for (let x = MAIN_ISLAND.minX; x <= MAIN_ISLAND.maxX; x += 1) visit(x, y); };
const SOFT: ReadonlySet<Ground> = new Set(['grass', 'dry_grass', 'desert', 'beach']);
/** `hold`: tiles whose ground has to stay as it is, such as the ground around a camp or a stone. */
export function mendCoast(plan: GroundPlan, hold: (x: number, y: number) => boolean): void {
  const inner = (x: number, y: number) => x > MAIN_ISLAND.minX + 1 && x < MAIN_ISLAND.maxX - 1 && y > MAIN_ISLAND.minY + 1 && y < MAIN_ISLAND.maxY - 1;
  const toSea = distances((x, y) => plan.ground(x, y) === 'sea'), toLand = distances((x, y) => plan.ground(x, y) !== 'sea');
  const free: (readonly [number, number])[] = [];
  for (let y = MAIN_ISLAND.minY; y <= MAIN_ISLAND.maxY; y += 1) for (let x = MAIN_ISLAND.minX; x <= MAIN_ISLAND.maxX; x += 1)
    if (inner(x, y) && plan.level(x, y) === 0 && !hold(x, y) && (plan.ground(x, y) === 'sea' ? toLand(x, y) <= 5 : SOFT.has(plan.ground(x, y)) && toSea(x, y) <= 5)) free.push([x, y]);
  const isSea = (x: number, y: number) => plan.ground(x, y) === 'sea', flood = (x: number, y: number, wet: boolean) => { if (isSea(x, y) !== wet) plan.become(x, y, wet ? 'sea' : 'beach'); };
  const wish = free.map(([x, y]) => (isSea(x, y) ? .5 - toLand(x, y) : toSea(x, y) - .5) + 3 * noise(x, y, 21, 1) + 1.7 * noise(x, y, 8, 2) < 0);
  free.forEach(([x, y], i) => flood(x, y, wish[i]!));
  for (let round = 0; round < 3; round += 1) {
    const next = free.map(([x, y]) => { let wet = 0; for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) wet += Number(isSea(x + dx, y + dy)); return wet >= 5; });
    free.forEach(([x, y], i) => flood(x, y, next[i]!));
  }
  // No tongue of sand or water narrower than three tiles.
  for (let round = 0, moved = 1; moved > 0 && round < 30; round += 1) {
    moved = 0;
    for (const [x, y] of free) for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
      const own = isSea(x, y); let low = 0, high = 0; while (low < 3 && isSea(x - dx * (low + 1), y - dy * (low + 1)) === own) low += 1; while (high < 3 && isSea(x + dx * (high + 1), y + dy * (high + 1)) === own) high += 1;
      if (low + high + 1 < 3) { flood(x, y, !own); moved += 1; break; }
    }
  }
  // The depth of the beach swings between two and a dozen tiles. Sand behind it takes the ground that lies further inland.
  const now = distances((x, y) => plan.ground(x, y) === 'sea'), depth = (x: number, y: number) => Math.max(2, 4.2 + 2.6 * noise(x, y, 17, 3) + 1.3 * noise(x, y, 7, 4) + 7 * Math.max(0, noise(x, y, 46, 12))), inland: (readonly [number, number])[] = [];
  every((x, y) => {
    if (plan.level(x, y) !== 0) return; const ground = plan.ground(x, y);
    if (['grass', 'dry_grass', 'desert'].includes(ground) && now(x, y) <= depth(x, y)) plan.become(x, y, 'beach'); else if (ground === 'beach' && now(x, y) > depth(x, y)) inland.push([x, y]);
  });
  for (let left = inland, before = -1; left.length > 0 && left.length !== before;) {
    before = left.length;
    const found = left.map(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx!, y + dy!] as const).find(([nx, ny]) => plan.level(nx, ny) === 0 && ['grass', 'dry_grass', 'desert'].includes(plan.ground(nx, ny))));
    left.forEach(([x, y], i) => { const from = found[i]; if (from !== undefined) plan.set(x, y, plan.biome(...from)); }); left = left.filter((_, i) => found[i] === undefined);
  }
}

/** Lakes, ponds and the oases were drawn with a compass. Rivers stay as they are: only water around a deep middle changes its shore. */
export function mendLakes(plan: GroundPlan, hold: (x: number, y: number) => boolean): void {
  const wet = (x: number, y: number) => plan.ground(x, y) === 'fresh_water' && plan.level(x, y) === 0, toDry = distances((x, y) => !wet(x, y)), toWater = distances(wet), toDeep = distances((x, y) => toDry(x, y) >= 4);
  const wish: (readonly [number, number, boolean])[] = [];
  every((x, y) => {
    if (hold(x, y) || plan.level(x, y) !== 0 || toDeep(x, y) > 9 || (wet(x, y) ? toDry(x, y) > 4 : toWater(x, y) > 3 || !SOFT.has(plan.ground(x, y)))) return;
    wish.push([x, y, (wet(x, y) ? toDry(x, y) - .5 : .5 - toWater(x, y)) + 2 * noise(x, y, 11, 5) + 1.6 * noise(x, y, 5, 6) + .5 > 0]);
  });
  // The mouth of a river is no deep water, yet close to it: what is wet there stays wet.
  for (const [x, y, water] of wish) if (water !== wet(x, y) && (water || toDeep(x, y) <= 6)) plan.become(x, y, water ? 'fresh_water' : 'grass');
  for (let round = 0, moved = 1; moved > 0 && round < 20; round += 1) {
    moved = 0;
    for (const [x, y] of wish) for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
      const own = wet(x, y); let low = 0, high = 0; while (low < 3 && wet(x - dx * (low + 1), y - dy * (low + 1)) === own) low += 1; while (high < 3 && wet(x + dx * (high + 1), y + dy * (high + 1)) === own) high += 1;
      if (low + high + 1 < 3 && !(own && toDeep(x, y) > 6)) { plan.become(x, y, own ? 'grass' : 'fresh_water'); moved += 1; break; }
    }
  }
}
/** Borders between grass, dry grass, desert and dirt follow a bent line instead of the squares of the old generator. */
export function mendBorders(plan: GroundPlan, hold: (x: number, y: number) => boolean): void {
  const bends: ReadonlySet<Ground> = new Set(['grass', 'dry_grass', 'desert', 'dirt']), next: (() => void)[] = [];
  every((x, y) => {
    if (hold(x, y) || plan.level(x, y) !== 0 || !bends.has(plan.ground(x, y))) return;
    const fromX = Math.round(x + 4.2 * noise(x, y, 15, 7) + 1.6 * noise(x, y, 6, 8)), fromY = Math.round(y + 4.2 * noise(x, y, 15, 9) + 1.6 * noise(x, y, 6, 10)), ground = plan.ground(fromX, fromY), biome = plan.biome(fromX, fromY);
    if (ground !== plan.ground(x, y) && bends.has(ground) && plan.level(fromX, fromY) === 0) next.push(() => plan.set(x, y, biome));
  });
  for (const change of next) change();
}
/** Patches of a few tiles take the ground around them; an islet in a pond that nobody can reach goes under. */
export function dropCrumbs(plan: GroundPlan, hold: (x: number, y: number) => boolean): number {
  const seen = new Set<number>(); let moved = 0;
  every((x, y) => {
    const ground = plan.ground(x, y), start = y * plan.map.width + x; if (seen.has(start) || plan.level(x, y) !== 0 || !['grass', 'dry_grass', 'desert', 'dirt', 'beach'].includes(ground)) return;
    const patch: (readonly [number, number])[] = [[x, y]], beside = new Map<Ground, number>(); let high = false; seen.add(start);
    for (const [px, py] of patch) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const at = (py + dy) * plan.map.width + px + dx, other = plan.ground(px + dx, py + dy);
      if (plan.level(px + dx, py + dy) !== 0) high = true; else if (other !== ground) beside.set(other, (beside.get(other) ?? 0) + 1); else if (!seen.has(at)) { seen.add(at); patch.push([px + dx, py + dy]); }
    }
    const [around] = [...beside].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (high || patch.length >= 40 || around === undefined || around === 'other' || around === 'sea' || (around === 'fresh_water' && (beside.size > 1 || patch.length > 12 || patch.some(([px, py]) => hold(px, py)))) || patch.some(([px, py]) => hold(px, py) && ground === 'dirt')) return;
    for (const [px, py] of patch) { plan.become(px, py, around); moved += 1; }
  });
  return moved;
}
