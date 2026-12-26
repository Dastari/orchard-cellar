/**
 * A first draft of the ground of one or more zones from the plan: heights, cliffs, rivers with falls, shores, woods, ways with ramps and boards, and a strip of every
 * zone beside it. The same plan always gives the same map. What the plan does not say (where a wood stands in the open, how a coast bends) is noise.
 */
import { MAP_BIOME_IDS, createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, planRamp, type CellPart, type MapDocumentV3, type MapDocumentV3CellOverride, type TerrainTransition } from '@orchard/sim';
import { facingOf, hillGate, hillsOf, throughGates, type Facing, type HillGate, type HillPlan } from './hills.js';
import { curvedWays } from './curves.js';
import { floorOf, HARD, type Floor } from './floors.js';
import { alongLine, distanceTo, fillRing, keepWide, noiseField, type Box, type Corner, type LandPlan, type PlanCrossing, type ZoneGround } from './plan.js';

type Biome = typeof MAP_BIOME_IDS[number];
/** How the lands of the plan look: names of the painter's table, and what feet find there. */
const LOOK: Readonly<Record<string, { readonly land: string; readonly biome: Biome; readonly surface: 'grass' | 'sand' | 'stone'; readonly wood: string | null; readonly ground?: string; /** The land whose earth its ways have, where that is not its own. */ readonly road?: string }>> = {
  green: { land: 'green', biome: 'meadow', surface: 'grass', wood: 'mixed' }, 'tall forest': { land: 'green', biome: 'forest', surface: 'grass', wood: 'pine_old', ground: 'forest', road: 'swamp' }, moor: { land: 'green', biome: 'highland', surface: 'grass', wood: 'pine', ground: 'heath', road: 'swamp' },
  swamp: { land: 'swamp', biome: 'meadow', surface: 'grass', wood: 'cypress' }, desert: { land: 'desert', biome: 'desert', surface: 'sand', wood: null }, jungle: { land: 'jungle', biome: 'meadow', surface: 'grass', wood: 'jungle' },
  mushroom: { land: 'mushroom', biome: 'meadow', surface: 'grass', wood: 'mushroom' }, volcanic: { land: 'volcanic', biome: 'volcanic_ash', surface: 'stone', wood: 'charred' }, snow: { land: 'snow', biome: 'meadow', surface: 'grass', wood: 'snowpine' },
  ethereal: { land: 'ethereal', biome: 'meadow', surface: 'grass', wood: 'ethereal' }, desolate: { land: 'desolate', biome: 'meadow', surface: 'grass', wood: 'dead' },
};
/** Tiles of the zones beside it that belong to the draft, and how many of them close it at its far edge. */
export const STRIP = 26, SHUT = 6;
/** How far a crossing keeps woods and bends away, and how wide the cliff at a stair is made straight to either side. */
const CLEAR = 5, STRAIGHT = 8;
/** Bends that stand for a hill with a flat top, not for a line. */
const HILLS: ReadonlySet<string> = new Set(['low cliff', 'hill']);
/** Where a line crosses a row, at the place nearest to a column. */
function nearestCrossing(line: readonly Corner[], row: number, column: number): number | null {
  let best: number | null = null;
  for (let n = 1; n < line.length; n += 1) { const [ax, ay] = line[n - 1]!, [bx, by] = line[n]!; if (ay === by || (ay - row) * (by - row) > 0) continue; const x = ax + (bx - ax) * (row - ay) / (by - ay); if (best === null || Math.abs(x - column) < Math.abs(best - column)) best = x; }
  return best;
}

/** Bends with a look of their own: the ground stays flat and closed there, and pieces are laid on it. Every other row is a step of rock. */
export const PIECES: ReadonlySet<string> = new Set(['log', 'root', 'bones', 'hut', 'crystal', 'silver', 'curtain', 'stalk', 'iron', 'glass', 'ice', 'thorn', 'heather', 'wall']);
/** Open lands where flocks go their own ways. */
const SHEEP: ReadonlySet<string> = new Set(['green', 'moor']);
const SEA = 0, LAND = 1, RIVER = 2;

export interface LandDraft {
  readonly box: Box; readonly document: MapDocumentV3;
  /** By tile: -1 at sea, else the place of the zone in the plan. */
  readonly zones: Int8Array;
  /** Tiles that carry a crossing, by its id. */
  readonly crossings: ReadonlyMap<string, readonly number[]>;
  /** What could not be laid as the plan says. */
  readonly notes: readonly string[];
}

export function draftLand(plan: LandPlan, grounds: ReadonlyMap<string, ZoneGround>, seed = 1225, finish?: (cells: Record<string, MapDocumentV3CellOverride>, box: Box) => void): LandDraft {
  const parts = plan.zones.flatMap((zone, n) => grounds.has(zone.id) ? [{ zone, n, ground: grounds.get(zone.id)! }] : []), notes: string[] = [], noise = noiseField(seed), step = (v: number) => Math.floor(v / 64) * 64;
  if (parts.length === 0 || parts.length !== grounds.size) throw new Error('the plan does not know every zone that is to be drafted');
  const numbers = new Set(parts.map(({ n }) => n)), mine = (n: number): boolean => numbers.has(n), flat = (n: number): number => n < 0 ? 0 : plan.zones[n]!.elevation, numberOf = (id: string): number => plan.zones.findIndex((zone) => zone.id === id);
  let west = Infinity, north = Infinity, east = 0, south = 0; for (const { zone } of parts) for (const [x, y] of zone.areas.flat()) { west = Math.min(west, x); north = Math.min(north, y); east = Math.max(east, x); south = Math.max(south, y); }
  const left = Math.max(0, step(west - STRIP - 8)), top = Math.max(0, step(north - STRIP - 8));
  const box: Box = { left, top, width: Math.min(plan.width, step(east + STRIP + 72)) - left, height: Math.min(plan.height, step(south + 28 + 64)) - top }, { width, height } = box, size = width * height;
  const at = (x: number, y: number): number => x < left || y < top || x >= left + width || y >= top + height ? -1 : (y - top) * width + x - left;

  // Whose tile it is. The strip beside the zones ends in a rough line.
  const whole = new Int8Array(size).fill(-1);
  plan.zones.forEach(({ areas }, n) => { for (const ring of areas) fillRing(ring, box, (i) => { whole[i] = n; }); });
  const zones = whole.slice(), fromZone = distanceTo((i) => mine(zones[i]!), box);
  for (let i = 0; i < size; i += 1) if (fromZone[i]! > STRIP + noise(i % width, Math.floor(i / width), 9) * 3) zones[i] = -1;
  /** The nearest zone that is drafted, for land won from the sea. */
  const nearest = (i: number): number => { for (let far = 1; far < 9; far += 1) for (let dy = -far; dy <= far; dy += 1) for (let dx = -far; dx <= far; dx += 1) { const n = whole[at(left + i % width + dx, top + Math.floor(i / width) + dy)] ?? -1; if (mine(n)) return n; } return parts[0]!.n; };
  // A coast that bends: no sea draws the straight lines of a plan.
  const inland = distanceTo((i) => zones[i]! < 0, box), offshore = distanceTo((i) => zones[i]! >= 0, box);
  for (let i = 0; i < size; i += 1) {
    const x = i % width, y = Math.floor(i / width), bend = noise(x, y, 4) * 1.6 + noise(x + 900, y, 10) * 2.2, far = inland[i]! - offshore[i]!;
    if (mine(zones[i]!) && far + bend < 0) zones[i] = -1; else if (zones[i]! < 0 && far + bend > 0 && fromZone[i]! < 5) zones[i] = nearest(i);
  }
  const kind = new Uint8Array(size), base = new Int16Array(size); for (let i = 0; i < size; i += 1) { kind[i] = zones[i]! < 0 ? SEA : LAND; base[i] = flat(zones[i]!); }
  const zoneAt = (x: number, y: number): number => { const i = at(Math.round(x), Math.round(y)); return i < 0 ? -1 : zones[i]!; };

  // Heights: hills with their gates, long ridges, and rows of whatever stands in the way.
  const rise = new Int16Array(size), scarp = new Uint8Array(size), hedge = new Uint8Array(size), wall = new Uint8Array(size), piece = new Uint8Array(size), pieceLook = new Map<number, string>();
  const hills = parts.flatMap(({ n, ground }) => ground.bends.filter(({ kind: bend }) => HILLS.has(bend)).map(({ id, line, gaps }): HillPlan & { readonly zone: number } => ({ id, ring: line, gaps, steps: 2, zone: n })));
  const hillOf = hillsOf(hills, box, (x, y) => [noise(x + 70, y, 9) * 2.4, noise(x, y + 70, 9) * 2.4]); for (let i = 0; i < size; i += 1) if (hillOf[i]! >= 0 && hills[hillOf[i]!]!.zone !== zones[i]) hillOf[i] = -1;
  const hillAt = (x: number, y: number): number => { const i = at(Math.round(x), Math.round(y)); return i < 0 ? -1 : hillOf[i]!; }, gateOf = (hill: number, place: Corner): HillGate => hillGate(hill, place, (x, y) => hillAt(x, y) === hill);
  const gates: HillGate[] = hills.flatMap((hill, n) => hill.gaps.map(([x, y]) => gateOf(n, [x, y])));
  for (const { zone: of, steps, half, line } of plan.ridges) if (grounds.has(of)) { const n = numberOf(of); alongLine(line, half + 1.5, box, (i, far, x, y) => { if (zones[i] === n && far <= half + noise(x, y, 6)) { rise[i] = Math.max(rise[i]!, steps); scarp[i] = 1; } }); }
  for (const { n, ground } of parts) for (const { kind: bend, look = '', line, gaps } of ground.bends) {
    if (HILLS.has(bend)) continue;
    const wood = bend === 'hedge' || bend === 'thicket' || bend === 'green', open = (x: number, y: number) => gaps.some(([gx, gy, half]) => Math.hypot(x - gx, y - gy) <= half + 1.5);
    alongLine(line, 3, box, (i, far, x, y) => { if (zones[i] !== n || far > (look === 'wall' ? .75 : (wood ? 1.2 : 1.6) + noise(x, y, 5) * .5) || open(x, y)) return; (PIECES.has(look) ? piece : wood ? hedge : wall)[i] = 1; if (PIECES.has(look)) pieceLook.set(i, look); });
  }

  // Rivers. One on a border lies as low as the lower of its two lands; one that leaves high ground falls straight down a cliff that faces us, and steps down where none does.
  const water = new Int16Array(size).fill(-1), straight: { x: number; y: number; high: number; low: number; half: number }[] = [], falls: { from: number; to: number; y: number }[] = [];
  const borderLevel = (id: string): number => Math.min(...plan.borders.find((one) => one.id === id)!.between.map((name) => flat(numberOf(name)))), wholeAt = (x: number, y: number): number => { const i = at(x, y); return i < 0 ? -1 : whole[i]!; };
  for (const { id, width: wide, line: drawn, border } of [...plan.rivers].sort((a, b) => Number(a.border === true) - Number(b.border === true))) {
    const stretches: { readonly line: Corner[]; level: number; banks: boolean }[] = [];
    if (border === true) stretches.push({ line: [...drawn], level: borderLevel(id), banks: false });
    else {
      // The corner after the last one on land is kept: it says where the river meets the sea.
      const on = (corner: Corner | undefined): boolean => corner !== undefined && wholeAt(...corner) >= 0, ashore = drawn.filter(on); if (ashore.length === 0) continue;
      const seen = drawn.filter((corner, n) => on(corner) || on(drawn[n - 1]) || on(drawn[n + 1])), up = flat(wholeAt(...ashore[0]!)) < flat(wholeAt(...ashore.at(-1)!)); if (seen.length < 2) continue;
      const line = up ? seen.reverse() : seen; let now = { line: [line[0]!], level: flat(wholeAt(...(up ? ashore.at(-1)! : ashore[0]!))), banks: false }; stretches.push(now);
      for (const [x, y] of line.slice(1)) {
        const next = on([x, y]) ? Math.min(now.level, flat(wholeAt(x, y))) : now.level; if (next === now.level) { now.line.push([x, y]); continue; }
        // The river that feeds it from the border above may lie lower than the land there.
        const above = Math.min(now.level, ...plan.rivers.flatMap((other) => other.border === true && other.line.some(([ox, oy]) => oy < y && Math.hypot(ox - x, oy - y) < 8) ? [borderLevel(other.id)] : []));
        if (above > next && flat(wholeAt(x, y - 7)) > next && flat(wholeAt(x, y + 6)) <= next) {
          const from = x - Math.floor(wide / 2); falls.push({ from, to: from + wide - 1, y }); straight.push({ x, y, half: wide + 3, high: above, low: next }); now.level = above; now.banks = true;
          for (let row = y - 6; row <= y + 4; row += 1) for (let column = from; column < from + wide; column += 1) { const i = at(column, row); if (i >= 0) water[i] = row < y ? above : next; }
          // A river that comes in or goes on at a slant is led over to the straight piece of water at the fall.
          for (const [row, surface] of [[y - 6, above], [y + 5 - wide, next]] as const) {
            const meet = nearestCrossing(line, row < y ? y - 7 : y + 5, x); if (meet === null) continue;
            for (let down = Math.max(row, row < y ? row : y + 2); down < row + wide && (down < y - 1 || down > y + 1); down += 1) for (let column = Math.min(from, Math.round(meet) - (wide >> 1)); column < Math.max(from + wide, Math.round(meet) + (wide >> 1)); column += 1) { const i = at(column, down); if (i >= 0 && kind[i] !== SEA) water[i] = surface; }
          }
        }
        now.line.push([x, y]); now = { line: [[x, y]], level: next, banks: false }; stretches.push(now);
      }
    }
    for (const { line, level: surface, banks } of stretches) alongLine(line, wide / 2 + 3, box, (i, far, x, y) => {
      if (kind[i] === SEA || falls.some((one) => y >= one.y - 6 && y <= one.y + 4 && Math.abs(x - one.from) < 16)) return;
      const near = falls.find((one) => border === true && y < one.y && one.y - y < 24 && Math.abs(x - one.from) < 24), half = (near === undefined ? wide : Math.min(wide, 4 + Math.max(0, near.y - 6 - y) * .5)) / 2;
      // Up to its fall a river keeps the height of the land it comes from, and the banks with it.
      if (banks) base[i] = Math.min(base[i]!, surface);
      if (far <= half + noise(x, y, 7) * .7) water[i] = water[i]! < 0 ? surface : Math.min(water[i]!, surface);
    });
  }
  for (const { zone, n } of parts) for (const { at: [lx, ly], radius: [rx, ry] } of zone.lakes) for (let y = ly - ry - 3; y <= ly + ry + 3; y += 1) for (let x = lx - rx - 3; x <= lx + rx + 3; x += 1) { const i = at(x, y); if (i >= 0 && zones[i] === n && Math.hypot((x - lx) / rx, (y - ly) / ry) + noise(x, y, 9) * .16 < 1) water[i] = flat(n); }

  // Crossings: a ramp up the cliff between two lands, or boards from bank to bank and a ramp behind the higher one. Boats land on a beach, also below a high coast.
  interface Climb { readonly id: string; readonly gate: HillGate; readonly high: number; readonly low: number; readonly zones: ReadonlySet<number> }
  const climbs: Climb[] = [], crossings = new Map<string, number[]>(), spans: { readonly line: readonly Corner[] }[] = [], known = plan.crossings.filter(({ between }) => between.some((id) => grounds.has(id)));
  /** Where the ways of a land meet a crossing, and how much of them the crossing takes the place of. */
  const meets: { readonly at: Corner; readonly ends: ReadonlyMap<number, Corner> }[] = [];
  const climb = (id: string, place: Corner, upper: number, lower: number, low: number, more: { readonly half?: number; readonly reach?: number; readonly facing?: Facing }): HillGate => {
    const gate = hillGate(-1, place, (x, y) => zoneAt(x, y) === upper, { steps: flat(upper) - low, ...more }); climbs.push({ id, gate, high: flat(upper), low, zones: new Set([upper, lower]) }); return gate;
  };
  const dry = (x: number, y: number, n: number): boolean => { const i = at(x, y); return i >= 0 && kind[i] === LAND && water[i]! < 0 && zones[i] === n; };
  for (const { id, kind: of, at: [cx, cy], between } of known) {
    const [one, other] = between.map(numberOf) as [number, number], [upper, lower] = flat(one) >= flat(other) ? [one, other] : [other, one];
    if (of !== 'bridge' && of !== 'ford') {
      const { route } = climb(id, [cx, cy], upper, lower, flat(lower), { half: STRAIGHT, reach: 6 }); meets.push({ at: [cx, cy], ends: new Map([[lower, route[0]!], [upper, route.at(-1)!]]) }); continue;
    }
    // The shortest way over the water, straight across or straight down the map.
    const found = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).flatMap(([dx, dy]) => {
      const bank = (sign: 1 | -1, n: number): number => { for (let far = 0; far < 26; far += 1) if (dry(cx + dx * sign * far, cy + dy * sign * far, n) && dry(cx + dx * sign * (far + 2), cy + dy * sign * (far + 2), n)) return far; return 99; };
      const up = bank(1, upper), down = bank(-1, lower); return up + down > 60 ? [] : [{ dx, dy, up, down }];
    }).sort((a, b) => a.up + a.down - b.up - b.down)[0];
    if (found === undefined) { notes.push(`${id}: no two banks at ${cx},${cy}`); continue; }
    const { dx, dy, up, down } = found, low = flat(lower), foot: Corner = [cx - dx * (down + 3), cy - dy * (down + 3)]; let end: Corner = [cx + dx * (up + 3), cy + dy * (up + 3)];
    const tiles: number[] = []; for (let far = -down; far <= up; far += 1) for (const aside of [-1, 0, 1]) tiles.push(at(cx + dx * far + dy * aside, cy + dy * far + dx * aside)); crossings.set(id, tiles.filter((i) => i >= 0));
    if (flat(upper) > low) {
      const facing: Facing = dx > 0 ? 'west' : dx < 0 ? 'east' : dy > 0 ? 'north' : 'south', { route } = climb(id, [cx + dx * (up + 5), cy + dy * (up + 5) - (dx === 0 ? 0 : 1)], upper, lower, low, { facing, reach: 7 });
      spans.push({ line: [[cx + dx * (up + 2), cy + dy * (up + 2)], ...route] }); end = route.at(-1)!;
    }
    spans.push({ line: [foot, [cx + dx * (up + 1), cy + dy * (up + 1)]] }); meets.push({ at: [cx, cy], ends: new Map([[lower, foot], [upper, end]]) });
  }
  // A landing below a high coast lies at the nearest water, whatever tile the plan names, and its steps lead on to the nearest way of its land.
  for (const { id, zone, at: planned } of plan.landings) if (grounds.has(zone) && flat(numberOf(zone)) > 0) {
    const sea = (x: number, y: number): boolean => { const i = at(x, y); return i < 0 || kind[i] === SEA; };
    let shore: Corner = planned, best = Infinity;
    for (let y = planned[1] - 24; y <= planned[1] + 24; y += 1) for (let x = planned[0] - 24; x <= planned[0] + 24; x += 1) { const far = Math.hypot(x - planned[0], y - planned[1]); if (far < best && !sea(x, y) && zoneAt(x, y) === numberOf(zone) && [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => sea(x + dx!, y + dy!))) { best = far; shore = [x, y]; } }
    if (best === Infinity) { notes.push(`${id}: no shore near ${planned[0]},${planned[1]}`); continue; }
    const n = numberOf(zone), [lx, ly] = shore, facing = facingOf(shore, (x, y) => !sea(x, y)), [dx, dy] = { south: [0, -1], north: [0, 1], east: [-1, 0], west: [1, 0] }[facing] as [number, number];
    const { route } = climb(id, [lx + dx * 5, ly + dy * 5], n, n, 0, { facing, reach: 12 }), top = route.at(-1)!; spans.push({ line: route }); meets.push({ at: planned, ends: new Map([[n, top]]) });
    const wet = ([x, y]: Corner): boolean => { for (let k = 0; k <= 40; k += 1) { const i = at(Math.round(top[0] + (x - top[0]) * k / 40), Math.round(top[1] + (y - top[1]) * k / 40)); if (i < 0 || kind[i] === SEA || water[i]! >= 0) return true; } return false; };
    const on = grounds.get(zone)!.ways.flatMap(({ line }) => line).filter((point) => !wet(point)).sort((p, q) => Math.hypot(p[0] - top[0], p[1] - top[1]) - Math.hypot(q[0] - top[0], q[1] - top[1]))[0]; if (on !== undefined) spans.push({ line: [top, on] });
  }

  // Ways: they cut through whatever stands in them.
  const way = new Uint8Array(size), slabs = new Uint8Array(size), fromWay = new Float32Array(size).fill(99);
  const lay = (line: readonly Corner[], road: boolean, thing: 1 | 2) => alongLine(line, 5, box, (i, far) => { fromWay[i] = Math.min(fromWay[i]!, far); if (far <= (road ? 1 : .8)) way[i] = Math.max(way[i]!, thing); });
  /** Nobody walks along a ruler: a way strays up to a tile and a half from its line, and is back on it at both ends. */
  const strayed = (line: readonly Corner[]): Corner[] => {
    const points: Corner[] = [line[0]!], long = line.reduce((sum, [x, y], n) => n === 0 ? 0 : sum + Math.hypot(x - line[n - 1]![0], y - line[n - 1]![1]), 0); let gone = 0;
    for (let n = 1; n < line.length; n += 1) {
      const [ax, ay] = line[n - 1]!, [bx, by] = line[n]!, far = Math.hypot(bx - ax, by - ay);
      for (let along = Math.min(3, far); far > 0; along = Math.min(far, along + 3)) {
        const x = ax + (bx - ax) * along / far, y = ay + (by - ay) * along / far, free = Math.min(1, (gone + along) / 8, (long - gone - along) / 8) * 1.9;
        points.push([x + noise(x, y, 12) * free, y + noise(x + 300, y, 12) * free]); if (along >= far) break;
      }
      gone += far;
    }
    return points;
  };
  /** A way that ends at a crossing ends where the crossing begins on its side. */
  const met = (line: readonly Corner[], n: number): Corner[] => {
    let points = [...line];
    for (const last of [true, false]) {
      const [x, y] = last ? points.at(-1)! : points[0]!, meet = meets.find((one) => one.ends.has(n) && Math.hypot(one.at[0] - x, one.at[1] - y) < 5); if (meet === undefined) continue;
      const end = meet.ends.get(n)!, far = Math.hypot(end[0] - meet.at[0], end[1] - meet.at[1]) + 2, rest = points.filter((point) => Math.hypot(point[0] - meet.at[0], point[1] - meet.at[1]) > far); points = last ? [...rest, end] : [end, ...rest];
    }
    return points;
  };
  const places = [...plan.places.map(({ at: place }) => place), ...known.map(({ at: place }) => place)];
  for (const { n, ground } of parts) {
    const curved = curvedWays(ground.ways.map(({ line }) => line), [...places, ...(ground.bridges ?? []).map(({ at: place }) => place)]);
    for (const [k, { kind: of }] of ground.ways.entries()) { const line = curved[k]!; const laid = throughGates(met(strayed(line), n), hillAt, gates, gateOf); lay(laid, of === 'road', of === 'road' ? 2 : 1);
      // An old way: slabs that still lie, with grass where others are gone.
      if (of === 'old') alongLine(laid, 2, box, (i, far, x, y) => { if (far <= 1.2) slabs[i] = noise(x, y, 3) > -.12 ? 1 : 2; });
    }
    for (const { at: [x, y], dir, half = 6, later } of ground.bridges ?? []) if (later !== true && dir !== undefined) lay(dir === 'h' ? [[x - half, y], [x + half, y]] : [[x, y - half], [x, y + half]], false, 1);
  }
  for (const { line } of spans) lay(line, true, 2);
  for (const { gate: { route } } of climbs) lay(route, true, 2);

  // One height for each tile, then nothing narrower than the pieces of a cliff.
  const level = new Int16Array(size), clearing = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) if (kind[i] === LAND) level[i] = water[i]! >= 0 ? water[i]! : base[i]! + (!mine(zones[i]!) ? 0 : Math.max(hillOf[i]! < 0 ? 0 : hills[hillOf[i]!]!.steps, fromWay[i]! > (scarp[i] ? 2.6 : 2.2) ? rise[i]! : 0) + (fromWay[i]! > 2.6 ? wall[i]! : 0));
  const cut = (x0: number, x1: number, y0: number, y1: number, value: (x: number, y: number) => number | null) => { for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) { const i = at(x, y), next = i < 0 || kind[i] === SEA ? null : value(x, y); if (next !== null) level[i] = next; } };
  const cliffs = () => { for (const { x: cx, y: cy, high, low, half } of straight) cut(cx - half, cx + half, cy - 7, cy + 6, (_, y) => y < cy ? high : low); };
  const blocks = ({ high, low, mid }: HillGate, upper: number, lower: number, may: (zone: number) => boolean) => { for (const [rects, value] of [[high, upper], [mid === null ? [] : [mid.rect], lower + (mid?.up ?? 0)], [low, lower]] as const) for (const [x0, y0, x1, y1] of rects) cut(x0, x1, y0, y1, (x, y) => water[at(x, y)]! >= 0 || !may(zoneAt(x, y)) ? null : value); };
  const fronts = () => {
    for (const gate of gates) { const { zone, steps } = hills[gate.hill]!; blocks(gate, flat(zone) + steps, flat(zone), (n) => n === zone); }
    for (const { gate, high, low, zones: both } of climbs) blocks(gate, high, low, (n) => both.has(n));
  };
  // The bay of a climb belongs to the land one comes from, and what it was cut into to the other.
  for (const { gate, zones: both, high, low } of climbs) if (both.size === 2) for (const [rects, wanted] of [[gate.high, high], [gate.low, low]] as const) for (const [x0, y0, x1, y1] of rects) for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
    const i = at(x, y), n = [...both].find((zone) => flat(zone) === wanted); if (n !== undefined && i >= 0 && kind[i] === LAND && water[i]! < 0 && both.has(zones[i]!)) { zones[i] = n; base[i] = flat(n); }
  }
  /** Boards need shallow water below them, so a way may cross the tip of a bay but not the sea. */
  for (let i = 0; i < size; i += 1) if (water[i]! >= 0 && kind[i] === LAND) kind[i] = RIVER;
  /** Patches of tiles that belong together, up to a size. */
  const patches = (member: (i: number) => boolean, joined: (a: number, b: number) => boolean, most: number, change: (tiles: readonly number[]) => void) => {
    const seen = new Uint8Array(size);
    for (let first = 0; first < size; first += 1) {
      if (seen[first] === 1 || !member(first)) continue; const tiles = [first]; seen[first] = 1;
      for (const i of tiles) for (const next of [i - 1, i + 1, i - width, i + width]) if (next >= 0 && next < size && Math.abs(next % width - i % width) <= 1 && seen[next] === 0 && member(next) && joined(i, next)) { seen[next] = 1; tiles.push(next); }
      if (tiles.length <= most) change(tiles);
    }
  };
  const beside = (i: number): number[] => [i - 1, i + 1, i - width, i + width].filter((next) => next >= 0 && next < size && Math.abs(next % width - i % width) <= 1);
  const smooth = () => {
    for (let turn = 0; turn < 3; turn += 1) {
      const land = keepWide(Uint8Array.from(kind, (what) => what === SEA ? 0 : 1), 3, box), open = keepWide(land.map((on) => 1 - on), 3, box);
      for (let i = 0; i < size; i += 1) { const dry = open[i] === 0; if (!dry && kind[i] !== SEA) { kind[i] = SEA; zones[i] = -1; level[i] = 0; } else if (dry && kind[i] === SEA) { kind[i] = LAND; zones[i] = zones[i]! < 0 ? nearest(i) : zones[i]!; level[i] = 0; } }
      const wet = keepWide(Uint8Array.from(kind, (what) => what === LAND ? 0 : 1), 2, box), dry = keepWide(wet.map((on) => 1 - on), 2, box);
      for (let i = 0; i < size; i += 1) if (kind[i] === RIVER && wet[i] === 0) kind[i] = LAND; else if (kind[i] === LAND && dry[i] === 0) { kind[i] = RIVER; water[i] = level[i]!; }
      const highest = level.reduce((most, own) => Math.max(most, own), 0);
      const next = new Int16Array(size);
      for (let up = 1; up <= highest; up += 1) { let mask = keepWide(Uint8Array.from(level, (own) => own >= up ? 1 : 0), 2, box); mask = keepWide(mask.map((on) => 1 - on), 2, box).map((on) => 1 - on); mask = keepWide(mask, 2, box); for (let i = 0; i < size; i += 1) if (mask[i] === 1 && next[i] === up - 1) next[i] = up; }
      for (let i = 0; i < size; i += 1) level[i] = kind[i] === SEA ? 0 : next[i]!;
      // A step of a few tiles is no place to stand: it takes the height of what lies round it.
      patches((i) => kind[i] === LAND, (a, b) => level[a] === level[b], 14, (tiles) => { const round = tiles.flatMap(beside).filter((i) => kind[i] === LAND && level[i] !== level[tiles[0]!]).map((i) => level[i]!); if (round.length > 0) { const low = Math.min(...round); for (const i of tiles) level[i] = low; } });
      cliffs(); fronts();
    }
  };
  // Two rivers that meet at different heights without a fall that faces us are parted by an overgrown sill, on the higher side.
  const sill = new Uint8Array(size), crested = (x: number, y: number): boolean => falls.some(({ from, to, y: row }) => x >= from - 4 && x <= to + 4 && Math.abs(row - y) < 9);
  for (let i = 0; i < size; i += 1) if (kind[i] === RIVER && !crested(left + i % width, top + Math.floor(i / width))) for (let dy = -2; dy <= 2 && sill[i] === 0; dy += 1) for (let dx = -2; dx <= 2; dx += 1) { const next = at(left + i % width + dx, top + Math.floor(i / width) + dy); if (next >= 0 && kind[next] === RIVER && water[next]! < water[i]!) { sill[i] = 1; break; } }
  for (let i = 0; i < size; i += 1) if (sill[i] === 1) { kind[i] = LAND; level[i] = water[i]!; }
  cliffs(); fronts(); smooth();

  // Steps up.
  const transitions: TerrainTransition[] = [], heights = { width: left + width, height: top + height, elevationAt: (x: number, y: number) => level[at(x, y)] ?? 0 };
  const ramp = (name: string, x: number, y: number, needed: boolean): boolean => {
    for (const shift of [0, -1, 1, -2, 2, -3, 3]) { const found = planRamp(heights, { tileX: x + shift, tileY: y }, 2); if ('refused' in found) { if (shift === 3 && needed) notes.push(`${name}: no ramp at ${x},${y}: ${found.refused}`); continue; }
      for (const { tileX, tileY, elevation } of found.cells) level[at(tileX, tileY)] = elevation; transitions.push(...found.transitions); lay([[x + shift, y + 3], [x + shift, y - found.transitions.length / 2 - 3]], true, 2); return true; }
    return false;
  };
  for (const { id, gate: { feet } } of climbs) { const before = transitions.length; if (feet.map(([x, y]) => ramp(id, x, y, true)).every(Boolean) && known.some((one) => one.id === id && !crossings.has(id))) crossings.set(id, transitions.slice(before).map(({ upperTileX, upperTileY }) => at(upperTileX, upperTileY))); }
  for (const { hill, feet } of gates) for (const [x, y] of feet) ramp(hills[hill]!.id, x, y, true);

  // Woods: the border that is a dense wood, the closed woods of the plan, hedges, loose clumps, and the shut edge of the strip.
  const wood = new Uint8Array(size), fromSea = distanceTo((i) => kind[i] === SEA, box), fromWater = distanceTo((i) => kind[i] === RIVER, box), fromPlace = new Float32Array(size).fill(99);
  for (const { at: place } of plan.places) alongLine([place], 14, box, (i, far) => { fromPlace[i] = Math.min(fromPlace[i]!, far); });
  for (const { at: place } of known) alongLine([place], 14, box, (i, far) => { if (far <= CLEAR) clearing[i] = 1; });
  const shut = new Float32Array(size).fill(-99); const outside = distanceTo((i) => fromZone[i]! > STRIP - 1, box);
  for (let i = 0; i < size; i += 1) if (!mine(zones[i]!) && kind[i] === LAND) shut[i] = SHUT - outside[i]!;
  for (const { look, half, line, between } of plan.borders) if (look === 'dense wood' && between.some((id) => grounds.has(id))) alongLine(line, half + 2, box, (i, far, x, y) => { if (far <= half + noise(x, y, 6) * 1.2) wood[i] = 1; });
  // The woods of the plan, tile for tile where it draws them so.
  const planned = new Set(parts.filter(({ ground }) => ground.grid !== undefined).map(({ n }) => n));
  for (const { n, ground: { grid } } of parts) grid?.rows.forEach((row, down) => { for (let along = 0; along < row.length; along += 1) if (row[along] === '#' || row[along] === 'T') { const i = at(grid.from[0] + along, grid.from[1] + down); if (i >= 0 && zones[i] === n) wood[i] = 1; } });
  for (const { zone, n } of parts) if (!planned.has(n)) for (const { at: [wx, wy], radius: [rx, ry] } of zone.closedWoods) for (let y = wy - ry - 3; y <= wy + ry + 3; y += 1) for (let x = wx - rx - 3; x <= wx + rx + 3; x += 1) { const i = at(x, y); if (i >= 0 && zones[i] === n && Math.hypot((x - wx) / rx, (y - wy) / ry) + noise(x, y, 7) * .2 < 1) wood[i] = 1; }
  for (let i = 0; i < size; i += 1) {
    const x = left + i % width, y = top + Math.floor(i / width), look = zones[i]! < 0 ? null : LOOK[plan.zones[zones[i]!]!.biome]!;
    if (kind[i] !== LAND || look === null || look.wood === null) { wood[i] = 0; continue; }
    const loose = noise(x, y, 17) * .68 + noise(x + 500, y, 6) * .32, tall = plan.zones[zones[i]!]!.biome === 'tall forest', wanted = mine(zones[i]!) ? tall ? .16 : .4 : tall ? -.15 : .3;
    if (hedge[i] === 1 || shut[i]! > 0 || (!planned.has(zones[i]!) && loose > wanted && fromPlace[i]! > 9)) wood[i] = 1;
    const rim = [[-1, 0], [1, 0], [0, 1], [0, -1], [0, 2]].some(([dx, dy]) => { const beside = at(x + dx!, y + dy!); return beside >= 0 && level[beside] !== level[i]; });
    if (wall[i] === 1 || piece[i] === 1 || fromWay[i]! < 2.6 || clearing[i] === 1 || fromSea[i]! < 4 || fromWater[i]! < 2.5 || fromPlace[i]! < 7 || rim) wood[i] = 0;
  }
  // What no crossing opens stays closed: where two lands touch at one height, and where a ridge of the lower one runs up against the higher one.
  for (let i = 0; i < size; i += 1) {
    if (kind[i] !== LAND || way[i]! > 0 || clearing[i] === 1 || LOOK[plan.zones[zones[i]!]!.biome]!.wood === null) continue;
    if (sill[i] === 1) { wood[i] = 1; continue; }
    const x = left + i % width, y = top + Math.floor(i / width), far = level[i]! > base[i]! ? 4 : 2;
    for (let dy = -far; dy <= far && wood[i] === 0; dy += 1) for (let dx = -far; dx <= far; dx += 1) { const next = at(x + dx, y + dy); if (next >= 0 && kind[next] === LAND && zones[next] !== zones[i] && level[next] === level[i]) { wood[i] = 1; break; } }
  }
  const dense = keepWide(wood, 2, box);
  // No thickets of three trees, and no clearing that nobody gets into.
  patches((i) => dense[i] === 1, () => true, 13, (tiles) => { for (const i of tiles) dense[i] = 0; });
  patches((i) => kind[i] === LAND && dense[i] === 0, (a, b) => level[a] === level[b], 30, (tiles) => { if (tiles.some((i) => [i - 1, i + 1, i - width, i + width].some((next) => dense[next] === 1)) && tiles.every((i) => way[i] === 0)) for (const i of tiles) dense[i] = 1; });
  // Water beside boards is two tiles wide or has boards on it too.
  const flowing = keepWide(Uint8Array.from(kind, (what, i) => what === RIVER && way[i] === 0 ? 1 : 0), 2, box);
  for (let i = 0; i < size; i += 1) if (kind[i] === RIVER && way[i] === 0 && flowing[i] === 0) { if (beside(i).some((next) => way[next]! > 0)) way[i] = 1; else kind[i] = LAND; }

  // A few tiles between a cliff and the water hold whoever climbs down to them: they belong to the water.
  patches((i) => kind[i] === LAND && way[i] === 0, (a, b) => level[a] === level[b], 4, (tiles) => {
    const round = tiles.flatMap(beside); if (round.some((next) => kind[next] === LAND && level[next] === level[tiles[0]!] && !tiles.includes(next))) return;
    const wet = round.find((next) => kind[next] !== LAND); if (wet !== undefined) for (const i of tiles) { kind[i] = kind[wet]!; level[i] = level[wet]!; if (kind[i] === SEA) zones[i] = -1; }
  });
  // A few tiles of a river in the notch where it meets the sea lie as high as the river, not down at the sea.
  patches((i) => kind[i] === RIVER, (a, b) => level[a] === level[b], 4, (tiles) => { const next = tiles.flatMap(beside).find((one) => kind[one] === RIVER && level[one]! > level[tiles[0]!]!); if (next !== undefined) for (const i of tiles) level[i] = level[next]!; });
  // Boards that touch no bank at their own height lead nowhere: the way beside a deep river strayed over it.
  patches((i) => kind[i] === RIVER && way[i]! > 0, (a, b) => level[a] === level[b], size, (tiles) => { if (!tiles.some((i) => beside(i).some((next) => kind[next] === LAND && level[next] === level[i]))) for (const i of tiles) way[i] = 0; });

  // The ground between the ways. A patch of leaves, moss or peat is at least three tiles wide each way; what is less takes the ground round it.
  const fromWood = distanceTo((i) => dense[i] === 1, box), waterNear = distanceTo((i) => kind[i] === RIVER, box), floors: Floor[] = Array.from(kind, (what, i) => what !== LAND || zones[i]! < 0 ? null : floorOf(plan.zones[zones[i]!]!.biome, { x: left + i % width, y: top + Math.floor(i / width), water: waterNear[i]!, way: fromWay[i]!, wood: fromWood[i]!, noise }));
  const quilt: readonly Floor[] = ['lush', 'dry', 'sunny', 'shade', null, 'dry'];
  for (const { n, ground: { fields = [] } } of parts) for (const { at: [fx, fy], radius: [rx, ry], floor } of fields) for (let y = fy - ry; y <= fy + ry; y += 1) for (let x = fx - rx; x <= fx + rx; x += 1) {
    const i = at(x, y); if (i < 0 || kind[i] !== LAND || zones[i] !== n || Math.hypot((x - fx) / rx, (y - fy) / ry) > 1) continue;
    const row = Math.floor((y - fy + 200) / 11), column = Math.floor((x - fx + 400 + row * 6) / 15); floors[i] = floor as Floor | undefined ?? quilt[(column * 7 + row * 4) % quilt.length]!;
  }
  // Nobody made the tracks of the sheep: thin lines that wander over the open land, begin and end anywhere, and keep to one height.
  const track = new Uint8Array(size), wander = (x: number, y: number): number => noise(x + 3100, y, 37) * .8 + noise(x, y + 3100, 13) * .2;
  for (let i = 0; i < size; i += 1) if (kind[i] === LAND && zones[i]! >= 0 && SHEEP.has(plan.zones[zones[i]!]!.biome) && dense[i] === 0 && piece[i] !== 1 && way[i] === 0) {
    const x = left + i % width, y = top + Math.floor(i / width), here = wander(x, y); if (here > 0 && (wander(x + 1, y) <= 0 || wander(x, y + 1) <= 0 || wander(x - 1, y) <= 0) && noise(x + 50, y + 3100, 31) > -.05 && [i - 1, i + 1, i - width, i + width].every((next) => level[next] === level[i])) track[i] = 1;
  }
  for (const hard of HARD) { const wide = keepWide(Uint8Array.from(floors, (own) => own === hard ? 1 : 0), 3, box); for (let i = 0; i < size; i += 1) if (floors[i] === hard && wide[i] === 0) floors[i] = null; }
  // A few tiles of another ground in the middle of a patch look like a mistake.
  patches((i) => kind[i] === LAND, (a, b) => floors[a] === floors[b], 16, (tiles) => { const round = tiles.flatMap(beside).filter((i) => kind[i] === LAND && floors[i] !== floors[tiles[0]!] && zones[i] === zones[tiles[0]!]).map((i) => floors[i]!); if (round.length === 0) return; const most = [...new Set(round)].sort((a, b) => round.filter((one) => one === b).length - round.filter((one) => one === a).length)[0]!; for (const i of tiles) floors[i] = most; });

  // The cells of the map.
  // A fall is its crest and the two rows of water at its foot, as on the island: from their two heights the client knows it for a high one.
  const cells: Record<string, MapDocumentV3CellOverride> = {}, crest = new Set(falls.flatMap(({ from, to, y }) => Array.from({ length: to - from + 1 }, (_, n) => [at(from + n, y - 1), at(from + n, y), at(from + n, y + 1)]).flat()));
  let boards = 0, atSea = 0;
  for (let i = 0; i < size; i += 1) {
    const x = i % width, y = Math.floor(i / width), laid = way[i]! > 0;
    if (kind[i] === SEA) { if (laid) atSea += 1; continue; }
    const biome = plan.zones[zones[i]!]!.biome, look = LOOK[biome]!, parts: CellPart[] = [{ slot: 'land', family: look.land }], elevation = level[i]!;
    if (kind[i] === RIVER) {
      if (laid && !crest.has(i)) { boards += 1; /* The river runs on below; a part without a frame of its own would be dropped. */ parts.push({ slot: 'water', exact: { frame: 4 } }, { slot: 'path:boards', family: look.land }); cells[`${x},${y}`] = { elevation, surface: 'stone', biome: 'paving', parts }; }
      else cells[`${x},${y}`] = { elevation, surface: 'water', biome: crest.has(i) ? 'waterfall' : 'freshwater', parts };
      continue;
    }
    const beach = mine(zones[i]!) && elevation === 0 && fromSea[i]! <= 2.6 + noise(x + left, y + top, 8) * 1.3 && fromSea[i]! > 0;
    const floor = floors[i] ?? look.ground;
    if (floor !== undefined && !beach) parts.push({ slot: 'ground', family: floor });
    const old = slabs[i]!, kindOfWay = way[i] === 2 ? 'path:road' : old === 1 ? 'path:paved' : old === 2 ? 'path:track' : laid ? 'path:dirt' : track[i] === 1 && !beach ? 'path:track' : null;
    if (kindOfWay !== null) parts.push({ slot: kindOfWay, family: old > 0 || !laid ? look.land : look.road ?? look.land });
    if (dense[i] === 1) parts.push({ slot: 'forest', family: look.wood! });
    cells[`${x},${y}`] = { ...(elevation === 0 ? {} : { elevation }), biome: beach ? 'beach' : look.biome, surface: beach ? 'sand' : look.surface, parts, ...(dense[i] === 1 ? { collision: 'force_block', collisionReason: 'forest' } : piece[i] === 1 && !laid ? { collision: 'force_block', /* so that whoever lays the pieces knows which */ collisionReason: pieceLook.get(i)! } : {}) };
  }
  finish?.(cells, box);
  if (atSea > 0) notes.push(`${atSea} tiles of ways lie at sea and were left out`);
  notes.push(`${boards} tiles of boards`);
  const shifted = transitions.map((one) => ({ ...one, lowerTileX: one.lowerTileX - left, upperTileX: one.upperTileX - left, lowerTileY: one.lowerTileY - top, upperTileY: one.upperTileY - top }));
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'draft', title: parts.map(({ zone }) => zone.name).join(', '), width, height, baseSurface: 'water' }));
  const document = normalizeMapDocumentV3({ ...empty, baseBiome: 'water', cells, transitions: shifted });
  return { box, document, zones, crossings, notes };
}
export type { PlanCrossing };
