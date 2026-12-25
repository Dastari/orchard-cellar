/**
 * A first draft of the ground of one zone from the plan: heights, cliffs, rivers with falls, shores, woods, ways with ramps and boards, and a strip of every
 * zone beside it. The same plan always gives the same map. What the plan does not say (where a wood stands in the open, how a coast bends) is noise.
 */
import { MAP_BIOME_IDS, createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, planRamp, type CellPart, type MapDocumentV3, type MapDocumentV3CellOverride, type TerrainTransition } from '@orchard/sim';
import { hillGate, hillsOf, throughGates, type HillGate, type HillPlan } from './hills.js';
import { alongLine, distanceTo, fillRing, keepWide, noiseField, type Box, type Corner, type LandPlan, type PlanCrossing, type ZoneGround } from './plan.js';

type Biome = typeof MAP_BIOME_IDS[number];
/** How the lands of the plan look: names of the painter's table, and what feet find there. */
const LOOK: Readonly<Record<string, { readonly land: string; readonly biome: Biome; readonly surface: 'grass' | 'sand' | 'stone'; readonly wood: string | null; readonly ground?: string }>> = {
  green: { land: 'green', biome: 'meadow', surface: 'grass', wood: 'mixed' }, 'tall forest': { land: 'green', biome: 'forest', surface: 'grass', wood: 'pine_old', ground: 'forest' }, moor: { land: 'green', biome: 'highland', surface: 'grass', wood: 'pine', ground: 'heath' },
  swamp: { land: 'swamp', biome: 'meadow', surface: 'grass', wood: 'cypress' }, desert: { land: 'desert', biome: 'desert', surface: 'sand', wood: null }, jungle: { land: 'jungle', biome: 'meadow', surface: 'grass', wood: 'jungle' },
  mushroom: { land: 'mushroom', biome: 'meadow', surface: 'grass', wood: 'mushroom' }, volcanic: { land: 'volcanic', biome: 'volcanic_ash', surface: 'stone', wood: 'charred' }, snow: { land: 'snow', biome: 'meadow', surface: 'grass', wood: 'snowpine' },
  ethereal: { land: 'ethereal', biome: 'meadow', surface: 'grass', wood: 'ethereal' }, desolate: { land: 'desolate', biome: 'meadow', surface: 'grass', wood: 'dead' },
};
/** Tiles of the zones beside it that belong to the draft, and how many of them close it at its far edge. */
export const STRIP = 26, SHUT = 6;
/** How far a crossing keeps woods and bends away, and how wide the cliff at a stair is made straight. */
const CLEAR = 5, STRAIGHT = 8;
/** Bends that stand for a hill with a flat top, not for a line. */
const HILLS: ReadonlySet<string> = new Set(['low cliff', 'hill']);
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

export function draftZone(plan: LandPlan, ground: ZoneGround, zoneId: string, seed = 1225): LandDraft {
  const own = plan.zones.findIndex(({ id }) => id === zoneId), zone = plan.zones[own]!, notes: string[] = [], noise = noiseField(seed), step = (v: number) => Math.floor(v / 64) * 64;
  const corners = zone.areas.flat(), xs = corners.map(([x]) => x), ys = corners.map(([, y]) => y);
  const left = Math.max(0, step(Math.min(...xs) - STRIP - 8)), top = Math.max(0, step(Math.min(...ys) - STRIP - 8));
  const box: Box = { left, top, width: Math.min(plan.width, step(Math.max(...xs) + STRIP + 72)) - left, height: Math.min(plan.height, step(Math.max(...ys) + 28 + 64)) - top }, { width, height } = box, size = width * height;
  const at = (x: number, y: number): number => x < left || y < top || x >= left + width || y >= top + height ? -1 : (y - top) * width + x - left;

  // Whose tile it is. The strip beside the zone ends in a rough line.
  const zones = new Int8Array(size).fill(-1);
  plan.zones.forEach(({ areas }, n) => { for (const ring of areas) fillRing(ring, box, (i) => { zones[i] = n; }); });
  const fromZone = distanceTo((i) => zones[i] === own, box);
  for (let i = 0; i < size; i += 1) if (fromZone[i]! > STRIP + noise(i % width, Math.floor(i / width), 9) * 3) zones[i] = -1;
  // A coast that bends: no sea draws the straight lines of a plan.
  const inland = distanceTo((i) => zones[i]! < 0, box), offshore = distanceTo((i) => zones[i]! >= 0, box);
  for (let i = 0; i < size; i += 1) {
    const x = i % width, y = Math.floor(i / width), bend = noise(x, y, 4) * 1.6 + noise(x + 900, y, 10) * 2.2, far = inland[i]! - offshore[i]!;
    if (zones[i] === own && far + bend < 0) zones[i] = -1; else if (zones[i]! < 0 && far + bend > 0 && fromZone[i]! < 5) zones[i] = own;
  }
  const kind = new Uint8Array(size), base = new Int16Array(size); for (let i = 0; i < size; i += 1) { kind[i] = zones[i]! < 0 ? SEA : LAND; base[i] = zones[i]! < 0 ? 0 : plan.zones[zones[i]!]!.elevation; }

  // Heights: hills with their gates, long ridges and low scarps.
  const rise = new Int16Array(size), scarp = new Uint8Array(size), hedge = new Uint8Array(size), wall = new Uint8Array(size);
  const hills: HillPlan[] = ground.bends.filter(({ kind: bend }) => HILLS.has(bend)).map(({ id, line, gaps }) => ({ id, ring: line, gaps, steps: 2 })), hillOf = hillsOf(hills, box, (x, y) => [noise(x + 70, y, 9) * 2.4, noise(x, y + 70, 9) * 2.4]);
  const hillAt = (x: number, y: number): number => { const i = at(Math.round(x), Math.round(y)); return i < 0 ? -1 : hillOf[i]!; }, gateOf = (hill: number, place: Corner): HillGate => hillGate(hill, place, (x, y) => hillAt(x, y) === hill);
  const gates: HillGate[] = hills.flatMap((hill, n) => hill.gaps.map(([x, y]) => gateOf(n, [x, y])));
  for (const { zone: of, steps, half, line } of plan.ridges) if (of === zoneId) alongLine(line, half + 1.5, box, (i, far, x, y) => { if (far <= half + noise(x, y, 6)) { rise[i] = Math.max(rise[i]!, steps); scarp[i] = 1; } });
  for (const { kind: bend, line, gaps } of ground.bends) {
    if (HILLS.has(bend)) continue;
    const wood = bend === 'hedge' || bend === 'thicket' || bend === 'green', open = (x: number, y: number) => gaps.some(([gx, gy, half]) => Math.hypot(x - gx, y - gy) <= half + 1.5);
    alongLine(line, 3, box, (i, far, x, y) => { if (far > (wood ? 1.2 : 1.6) + noise(x, y, 5) * .5 || open(x, y)) return; if (wood) hedge[i] = 1; else wall[i] = 1; });
  }

  // Ways first: they cut through whatever stands in them. A crossing has a stub on its far side.
  const way = new Uint8Array(size), fromWay = new Float32Array(size).fill(99), crossings = new Map<string, number[]>();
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
  for (const { kind: of, line } of ground.ways) lay(throughGates(strayed(line), hillAt, gates, gateOf), of === 'road', of === 'road' ? 2 : 1);
  const mine = plan.crossings.filter(({ between }) => between.includes(zoneId)), climbs = mine.filter(({ kind: of }) => of === 'gate' || of === 'stair'), spans = mine.filter((crossing) => !climbs.includes(crossing));

  const water = new Int16Array(size).fill(-1), straight: { x: number; y: number; high: number; half: number }[] = [];
  const zoneAt = (x: number, y: number): number => { const i = at(x, y); return i < 0 ? -1 : zones[i]!; }, elevationOf = (n: number): number => n < 0 ? 0 : plan.zones[n]!.elevation;
  for (const { at: [x, y], between } of climbs) straight.push({ x, y, half: STRAIGHT, high: plan.zones.find(({ id }) => id === between.find((id) => id !== zoneId))!.elevation });

  // Rivers. One on a border lies as low as the lower of its two lands; one that leaves high ground falls straight down a cliff.
  const falls: { from: number; to: number; y: number }[] = [];
  for (const { id, width: wide, line, border } of [...plan.rivers].sort((a, b) => Number(a.border === true) - Number(b.border === true))) {
    const between = border === true ? plan.borders.find((one) => one.id === id)?.between ?? [] : [], level = between.length > 0 ? Math.min(...between.map((name) => plan.zones.find((one) => one.id === name)!.elevation)) : null;
    let above: { readonly y: number; readonly high: number } | null = null;
    const drop = border === true ? -1 : line.findIndex(([x, y], n) => n > 0 && zoneAt(x, y) === own && zoneAt(line[n - 1]![0], line[n - 1]![1]) !== own && elevationOf(zoneAt(line[n - 1]![0], line[n - 1]![1])) > zone.elevation);
    if (drop > 0) {
      const [x, y] = line[drop]!, from = x - Math.floor(wide / 2), high = Math.min(...plan.rivers.flatMap((other) => other.border === true && other.line.some(([ox, oy]) => oy < y && Math.hypot(ox - x, oy - y) < 8) ? [Math.min(...plan.borders.find((one) => one.id === other.id)!.between.map((name) => plan.zones.find((one) => one.id === name)!.elevation))] : [])
        , elevationOf(zoneAt(x, y - 7)));
      above = { y, high }; falls.push({ from, to: from + wide - 1, y }); straight.push({ x, y, half: wide + 3, high });
      for (let row = y - 6; row <= y + 4; row += 1) for (let column = from; column < from + wide; column += 1) { const i = at(column, row); if (i >= 0) water[i] = row < y ? high : zone.elevation; }
    }
    alongLine(line, wide / 2 + 3, box, (i, far, x, y) => {
      if (kind[i] === SEA) return;
      const fall = falls.find((one) => Math.abs(y - one.y) <= 6 && Math.abs(x - one.from) < 16); if (fall !== undefined) return;
      const near = falls.find((one) => border === true && y < one.y && one.y - y < 24 && Math.abs(x - one.from) < 24), half = (near === undefined ? wide : Math.min(wide, 4 + Math.max(0, near.y - 6 - y) * .5)) / 2;
      // Up to its fall a river keeps the height of the land it comes from, and the banks with it.
      if (above !== null && y < above.y && zones[i] !== own) base[i] = above.high;
      if (far <= half + noise(x, y, 7) * .7) { const surface = level ?? (above === null ? base[i]! : y < above.y ? above.high : zone.elevation); water[i] = water[i]! < 0 ? surface : Math.min(water[i]!, surface); }
    });
  }
  for (const { at: [lx, ly], radius: [rx, ry] } of zone.lakes) for (let y = ly - ry - 3; y <= ly + ry + 3; y += 1) for (let x = lx - rx - 3; x <= lx + rx + 3; x += 1) { const i = at(x, y); if (i >= 0 && kind[i] === LAND && Math.hypot((x - lx) / rx, (y - ly) / ry) + noise(x, y, 9) * .16 < 1) water[i] = zone.elevation; }

  // One height for each tile, then nothing narrower than the pieces of a cliff.
  const level = new Int16Array(size), clearing = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) if (kind[i] === LAND) level[i] = water[i]! >= 0 ? water[i]! : base[i]! + (zones[i] !== own ? 0 : Math.max(hillOf[i]! < 0 ? 0 : hills[hillOf[i]!]!.steps, fromWay[i]! > (scarp[i] ? 2.6 : 2.2) ? rise[i]! : 0) + (fromWay[i]! > 2.6 ? wall[i]! : 0));
  const cut = (x0: number, x1: number, y0: number, y1: number, value: (x: number, y: number) => number | null) => { for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) { const i = at(x, y), next = value(x, y); if (i >= 0 && next !== null && kind[i] !== SEA) level[i] = next; } };
  const cliffs = () => { for (const { x: cx, y: cy, high, half } of straight) cut(cx - half, cx + half, cy - 7, cy + 6, (x, y) => y < cy ? high : zone.elevation); };
  /** The far bank of a river that lies higher: a landing at the height of the boards, with a ramp up from it. */
  const banks: { x: number; y: number; high: number }[] = [];
  for (const { id, at: [cx, cy], between } of spans) {
    const other = between.find((id) => id !== zoneId)!, n = plan.zones.findIndex(({ id }) => id === other), high = plan.zones[n]!.elevation, ahead = [1, -1].find((way) => [8, 11, 14].some((far) => zoneAt(cx + way * far, cy) === n)) ?? 1;
    let bank = cx; while (Math.abs(bank - cx) < 22 && (kind[at(bank, cy)] === SEA || water[at(bank, cy)]! >= 0 || zoneAt(bank, cy) !== n)) bank += ahead;
    let back = cx; while (Math.abs(back - cx) < 22 && (kind[at(back, cy)] === SEA || water[at(back, cy)]! >= 0 || zoneAt(back, cy) !== own)) back -= ahead;
    lay([[back - ahead * 2, cy], [bank + ahead * 6, cy]], true, 2);
    const tiles: number[] = []; for (let x = Math.min(bank, back); x <= Math.max(bank, back); x += 1) for (const y of [cy - 1, cy, cy + 1]) tiles.push(at(x, y)); crossings.set(id, tiles.filter((i) => i >= 0));
    if (high > zone.elevation) banks.push({ x: bank + ahead * 5, y: cy - 4, high });
  }
  const landings = () => { for (const { x: bx, y: by, high } of banks) { cut(bx - 7, bx + 7, by, by + 9, (x, y) => water[at(x, y)]! >= 0 ? null : zone.elevation); cut(bx - 7, bx + 7, by - 5, by - 1, (x, y) => water[at(x, y)]! >= 0 ? null : high); } };
  const fronts = () => { for (const { hill, high, low } of gates) for (const [blocks, raised] of [[high, hills[hill]!.steps], [low, 0]] as const) for (const [x0, y0, x1, y1] of blocks) cut(x0, x1, y0, y1, (x, y) => water[at(x, y)]! >= 0 || zoneAt(x, y) !== own ? null : zone.elevation + raised); };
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
      for (let i = 0; i < size; i += 1) { const dry = open[i] === 0; if (!dry && kind[i] !== SEA) { kind[i] = SEA; zones[i] = -1; level[i] = 0; } else if (dry && kind[i] === SEA) { kind[i] = LAND; zones[i] = zones[i]! < 0 ? own : zones[i]!; level[i] = 0; } }
      const wet = keepWide(Uint8Array.from(kind, (what) => what === LAND ? 0 : 1), 2, box), dry = keepWide(wet.map((on) => 1 - on), 2, box);
      for (let i = 0; i < size; i += 1) if (kind[i] === RIVER && wet[i] === 0) kind[i] = LAND; else if (kind[i] === LAND && dry[i] === 0) { kind[i] = RIVER; water[i] = level[i]!; }
      const highest = level.reduce((most, own) => Math.max(most, own), 0);
      const next = new Int16Array(size);
      for (let up = 1; up <= highest; up += 1) { let mask = keepWide(Uint8Array.from(level, (own) => own >= up ? 1 : 0), 2, box); mask = keepWide(mask.map((on) => 1 - on), 2, box).map((on) => 1 - on); mask = keepWide(mask, 2, box); for (let i = 0; i < size; i += 1) if (mask[i] === 1 && next[i] === up - 1) next[i] = up; }
      for (let i = 0; i < size; i += 1) level[i] = kind[i] === SEA ? 0 : next[i]!;
      // A step of a few tiles is no place to stand: it takes the height of what lies round it.
      patches((i) => kind[i] === LAND, (a, b) => level[a] === level[b], 14, (tiles) => { const round = tiles.flatMap(beside).filter((i) => kind[i] === LAND && level[i] !== level[tiles[0]!]).map((i) => level[i]!); if (round.length > 0) { const low = Math.min(...round); for (const i of tiles) level[i] = low; } });
      cliffs(); landings(); fronts();
    }
  };
  cliffs(); landings(); fronts(); smooth();

  // Steps up.
  const transitions: TerrainTransition[] = [], heights = { width: left + width, height: top + height, elevationAt: (x: number, y: number) => level[at(x, y)] ?? 0 };
  const ramp = (name: string, x: number, y: number, needed: boolean): boolean => {
    for (const shift of [0, -1, 1, -2, 2, -3, 3]) { const found = planRamp(heights, { tileX: x + shift, tileY: y }, 2); if ('refused' in found) { if (shift === 3 && needed) notes.push(`${name}: no ramp at ${x},${y}: ${found.refused}`); continue; }
      for (const { tileX, tileY, elevation } of found.cells) level[at(tileX, tileY)] = elevation; transitions.push(...found.transitions); lay([[x + shift, y + 3], [x + shift, y - found.transitions.length / 2 - 3]], true, 2); return true; }
    return false;
  };
  for (const { id, at: [x, y] } of climbs) {
    const before = transitions.length;
    if (ramp(id, x, y, true)) crossings.set(id, transitions.slice(before).map(({ upperTileX, upperTileY }) => at(upperTileX, upperTileY)));
    lay([[x, y + 4], [x, y - 14]], true, 2);
  }
  for (const { x, y } of banks) { ramp('bank', x, y, true); lay([[x, y + 4], [x, y - 12]], true, 2); }
  for (const { hill, foot: [x, y] } of gates) ramp(hills[hill]!.id, x, y, true);

  // Woods: the border that is a dense wood, the closed woods of the plan, hedges, loose clumps, and the shut edge of the strip.
  const wood = new Uint8Array(size), fromSea = distanceTo((i) => kind[i] === SEA, box), fromWater = distanceTo((i) => kind[i] === RIVER, box), fromPlace = new Float32Array(size).fill(99);
  for (const { at: place } of plan.places) alongLine([place], 14, box, (i, far) => { fromPlace[i] = Math.min(fromPlace[i]!, far); });
  for (const { at: place } of mine) alongLine([place], 14, box, (i, far) => { if (far <= CLEAR) clearing[i] = 1; });
  const shut = new Float32Array(size).fill(-99); const outside = distanceTo((i) => fromZone[i]! > STRIP - 1, box);
  for (let i = 0; i < size; i += 1) if (zones[i] !== own && kind[i] === LAND) shut[i] = SHUT - outside[i]!;
  for (const { look, half, line, between } of plan.borders) if (look === 'dense wood' && between.includes(zoneId)) alongLine(line, half + 2, box, (i, far, x, y) => { if (far <= half + noise(x, y, 6) * 1.2) wood[i] = 1; });
  for (const { at: [wx, wy], radius: [rx, ry] } of zone.closedWoods) for (let y = wy - ry - 3; y <= wy + ry + 3; y += 1) for (let x = wx - rx - 3; x <= wx + rx + 3; x += 1) { const i = at(x, y); if (i >= 0 && Math.hypot((x - wx) / rx, (y - wy) / ry) + noise(x, y, 7) * .2 < 1) wood[i] = 1; }
  for (let i = 0; i < size; i += 1) {
    const x = left + i % width, y = top + Math.floor(i / width), look = zones[i]! < 0 ? null : LOOK[plan.zones[zones[i]!]!.biome]!;
    if (kind[i] !== LAND || look === null || look.wood === null) { wood[i] = 0; continue; }
    const loose = noise(x, y, 17) * .68 + noise(x + 500, y, 6) * .32, wanted = zones[i] === own ? .4 : plan.zones[zones[i]!]!.biome === 'tall forest' ? -.15 : .3;
    if (hedge[i] === 1 || shut[i]! > 0 || (loose > wanted && fromPlace[i]! > 9)) wood[i] = 1;
    const rim = [[-1, 0], [1, 0], [0, 1], [0, -1], [0, 2]].some(([dx, dy]) => { const beside = at(x + dx!, y + dy!); return beside >= 0 && level[beside] !== level[i]; });
    if (wall[i] === 1 || fromWay[i]! < 2.6 || clearing[i] === 1 || fromSea[i]! < 4 || fromWater[i]! < 2.5 || fromPlace[i]! < 7 || rim) wood[i] = 0;
  }
  const dense = keepWide(wood, 2, box);
  // No thickets of three trees, and no clearing that nobody gets into.
  patches((i) => dense[i] === 1, () => true, 13, (tiles) => { for (const i of tiles) dense[i] = 0; });
  patches((i) => kind[i] === LAND && dense[i] === 0, (a, b) => level[a] === level[b], 30, (tiles) => { if (tiles.some((i) => [i - 1, i + 1, i - width, i + width].some((next) => dense[next] === 1)) && tiles.every((i) => way[i] === 0)) for (const i of tiles) dense[i] = 1; });
  // Water beside boards is two tiles wide or has boards on it too.
  const flowing = keepWide(Uint8Array.from(kind, (what, i) => what === RIVER && way[i] === 0 ? 1 : 0), 2, box);
  for (let i = 0; i < size; i += 1) if (kind[i] === RIVER && way[i] === 0 && flowing[i] === 0) { if (beside(i).some((next) => way[next]! > 0)) way[i] = 1; else kind[i] = LAND; }

  // A single tile between a cliff and the water holds whoever climbs down to it: it belongs to the water.
  for (let i = 0; i < size; i += 1) {
    if (kind[i] !== LAND || way[i]! > 0 || beside(i).some((next) => kind[next] === LAND && level[next] === level[i])) continue;
    const water = beside(i).find((next) => kind[next] !== LAND); if (water !== undefined) { kind[i] = kind[water]!; level[i] = level[water]!; }
  }

  // The cells of the map.
  const cells: Record<string, MapDocumentV3CellOverride> = {}, crest = new Set(falls.flatMap(({ from, to, y }) => Array.from({ length: to - from + 1 }, (_, n) => at(from + n, y))));
  let boards = 0, atSea = 0;
  for (let i = 0; i < size; i += 1) {
    const x = i % width, y = Math.floor(i / width), laid = way[i]! > 0;
    if (kind[i] === SEA) { if (laid) atSea += 1; continue; }
    const biome = plan.zones[zones[i]!]!.biome, look = LOOK[biome]!, parts: CellPart[] = [{ slot: 'land', family: look.land }], elevation = level[i]!;
    if (kind[i] === RIVER) {
      if (laid && !crest.has(i)) { boards += 1; parts.push({ slot: 'water' }, { slot: 'path:boards', family: look.land }); cells[`${x},${y}`] = { elevation, surface: 'stone', biome: 'paving', parts }; }
      else cells[`${x},${y}`] = { elevation, surface: 'water', biome: crest.has(i) ? 'waterfall' : 'freshwater', parts };
      continue;
    }
    const beach = zones[i] === own && elevation === 0 && fromSea[i]! <= 2.6 + noise(x + left, y + top, 8) * 1.3 && fromSea[i]! > 0;
    if (look.ground !== undefined && !beach) parts.push({ slot: 'ground', family: look.ground });
    if (laid) parts.push({ slot: way[i] === 2 ? 'path:road' : 'path:dirt', family: look.land });
    if (dense[i] === 1) parts.push({ slot: 'forest', family: look.wood! });
    cells[`${x},${y}`] = { ...(elevation === 0 ? {} : { elevation }), biome: beach ? 'beach' : look.biome, surface: beach ? 'sand' : look.surface, parts, ...(dense[i] === 1 ? { collision: 'force_block', collisionReason: 'forest' } : {}) };
  }
  if (atSea > 0) notes.push(`${atSea} tiles of ways lie at sea and were left out`);
  notes.push(`${boards} tiles of boards`);
  const shifted = transitions.map((one) => ({ ...one, lowerTileX: one.lowerTileX - left, upperTileX: one.upperTileX - left, lowerTileY: one.lowerTileY - top, upperTileY: one.upperTileY - top }));
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: `draft-${zoneId.replace(/^zone:/u, '').replaceAll('_', '-')}`, title: zone.name, width, height, baseSurface: 'water' }));
  const document = normalizeMapDocumentV3({ ...empty, baseBiome: 'water', cells, transitions: shifted });
  return { box, document, zones, crossings, notes };
}
export type { PlanCrossing };
